// Imports every article in the plan into Neon so the built-in reader can show it.
//
//   node --env-file=.env.local scripts/ingest-papers.mjs            all articles
//   node --env-file=.env.local scripts/ingest-papers.mjs BR01 GU03  just these slots
//   add --force to rebuild articles that are already stored
//
// Text comes from PubMed Central's API (JATS XML). When a publisher bars the API, the
// article's PMC page is read instead, slowly. Figures are resized once (at most 1600 px
// wide, WebP) and stored next to the text. Downloads are cached in .cache/papers, so a
// second run never touches the network for things it already has.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { neon } from "@neondatabase/serverless";
import { DOMParser, parseHTML } from "linkedom";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CACHE = path.join(root, ".cache/papers");
const UA = "abr-core-reading-plan/1.0 (personal reader; one-time import)";
const PAGE_DELAY = 4000; // between PMC web pages
const IMG_DELAY = 1500; // between figure downloads
const MAX_W = 1400;

const args = process.argv.slice(2);
/** --text rebuilds the articles' text but keeps figures already stored; --force rebuilds figures too. */
const textOnly = args.includes("--text");
const force = args.includes("--force") || textOnly;
const only = new Set(args.filter((a) => !a.startsWith("--")));

const sql = neon(process.env.DATABASE_URL ?? "");
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set (run with --env-file=.env.local)");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const attr = (s) => esc(s).replace(/"/g, "&quot;");
const squash = (s) => String(s ?? "").replace(/\s+/g, " ").trim();

let lastNet = 0;
async function get(url, { delay = 0, binary = false } = {}) {
  const wait = lastNet + delay - Date.now();
  if (wait > 0) await sleep(wait);
  for (let attempt = 1; ; attempt++) {
    lastNet = Date.now();
    const res = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(60_000) }).catch((e) => ({ ok: false, status: e.message }));
    if (res.ok) {
      const type = res.headers.get("content-type") || "";
      const data = binary ? Buffer.from(await res.arrayBuffer()) : await res.text();
      // PMC answers too many requests with a bot-check page (HTTP 200). Never keep it: back off and ask again later.
      const blocked = binary ? /text\/html/.test(type) || /^\s*<(!doctype|html)/i.test(data.subarray(0, 64).toString("latin1")) : /Recaptcha|captcha/i.test(data) && !data.includes("main-article-body");
      if (!blocked) return data;
      if (attempt >= 4) throw new Error(`blocked by PMC rate limit: ${url}`);
      console.warn(`  PMC asked us to slow down; waiting ${90 * attempt} s`);
      await sleep(90_000 * attempt);
      continue;
    }
    if (attempt >= 3 || res.status === 404) throw new Error(`${res.status} ${url}`);
    await sleep(3000 * attempt);
  }
}

/* ---------------------------------------------------------------- sources */

async function cached(file, fetcher) {
  if (existsSync(file)) return readFile(file);
  const data = await fetcher();
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, data);
  return typeof data === "string" ? Buffer.from(data) : data;
}

async function loadXml(ids) {
  const missing = ids.filter((id) => !existsSync(path.join(CACHE, "xml", `${id}.xml`)));
  for (let i = 0; i < missing.length; i += 20) {
    const batch = missing.slice(i, i + 20);
    const xml = await get(`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pmc&id=${batch.join(",")}`, { delay: 1000 });
    const parts = xml.split(/(?=<article[\s>])/).slice(1);
    for (const part of parts) {
      const body = part.slice(0, part.lastIndexOf("</article>") + 10);
      const id = (body.match(/<article-id pub-id-type="pmc(?:id)?">(?:PMC)?(\d+)</) || [])[1];
      if (!id) continue;
      await mkdir(path.join(CACHE, "xml"), { recursive: true });
      await writeFile(path.join(CACHE, "xml", `${id}.xml`), `<?xml version="1.0"?>\n${body}`);
    }
    console.log(`  fetched XML for ${batch.length} articles`);
  }
}

/* ---------------------------------------------------- JATS XML to our HTML */

const BLOCKS = new Set(["p", "sec", "list", "fig", "fig-group", "table-wrap", "disp-quote", "boxed-text", "disp-formula", "def-list", "hr", "supplementary-material", "media", "graphic", "alternatives", "table-wrap-group", "fn", "statement"]);
const SKIP = new Set(["alt-text", "supplementary-material", "media", "object-id", "permissions", "attrib", "inline-graphic"]);

function jatsToHtml(doc, ctx) {
  const kids = (el) => [...el.childNodes];
  const tag = (el) => (el.nodeType === 1 ? el.localName || el.tagName.toLowerCase() : "");
  const first = (el, name) => kids(el).find((c) => tag(c) === name);

  function inline(el) {
    let out = "";
    for (const n of kids(el)) {
      if (n.nodeType === 3) out += esc(n.nodeValue);
      else if (n.nodeType === 1) out += inlineEl(n);
    }
    return out;
  }
  function inlineEl(el) {
    const t = tag(el);
    if (SKIP.has(t)) return "";
    switch (t) {
      case "italic": return `<em>${inline(el)}</em>`;
      case "bold": return `<strong>${inline(el)}</strong>`;
      case "sup": return `<sup>${inline(el)}</sup>`;
      case "sub": return `<sub>${inline(el)}</sub>`;
      case "sc": return `<span class="sc">${inline(el)}</span>`;
      case "underline": return `<u>${inline(el)}</u>`;
      case "monospace": return `<code>${inline(el)}</code>`;
      case "break": return "<br>";
      case "ext-link": case "uri": {
        const href = el.getAttribute("xlink:href") || el.textContent;
        return /^https?:\/\//.test(href) ? `<a href="${attr(href)}" target="_blank" rel="noopener">${inline(el)}</a>` : inline(el);
      }
      case "xref": {
        const rid = (el.getAttribute("rid") || "").split(/\s+/)[0];
        const type = el.getAttribute("ref-type");
        if (type === "bibr" && rid) return `<a class="cite" href="#ref-${attr(rid)}" data-rid="${attr(rid)}">${inline(el)}</a>`;
        if ((type === "fig" || type === "table") && rid) return `<a class="xref" href="#x-${attr(rid)}">${inline(el)}</a>`;
        return inline(el);
      }
      case "inline-formula": case "tex-math": return `<span class="formula">${esc(squash(el.textContent))}</span>`;
      default: return BLOCKS.has(t) ? "" : inline(el);
    }
  }

  // A JATS <p> may hold lists, figures or tables; those are lifted out between paragraphs.
  function para(el) {
    let buf = "";
    let out = "";
    const flush = () => {
      if (squash(buf.replace(/<[^>]+>/g, ""))) {
        out += `<p>${buf.trim()}</p>`;
        // Figures and tables kept in <floats-group> go right after the first paragraph that cites them.
        if (!ctx.inAbstract) for (const m of buf.matchAll(/href="#x-([^"]+)"/g)) {
          const f = floats.get(m[1]);
          if (f && !placed.has(m[1])) out += block(f, 1);
        }
      }
      buf = "";
    };
    for (const n of kids(el)) {
      if (n.nodeType === 1 && BLOCKS.has(tag(n))) {
        flush();
        out += block(n, 1);
      } else if (n.nodeType === 3) buf += esc(n.nodeValue);
      else if (n.nodeType === 1) buf += inlineEl(n);
    }
    flush();
    return out;
  }

  function blocks(el, depth) {
    let out = "";
    for (const n of kids(el)) {
      if (n.nodeType !== 1) continue;
      const t = tag(n);
      if (t === "title" || t === "label") continue;
      out += block(n, depth);
    }
    return out;
  }

  function heading(el, depth, cls = "") {
    const title = first(el, "title");
    const label = first(el, "label");
    const text = [label && inline(label), title && inline(title)].filter(Boolean).join(" ");
    if (!squash(text.replace(/<[^>]+>/g, ""))) return "";
    const level = Math.min(2 + depth, 4);
    const id = `s${++ctx.sec}`;
    ctx.toc.push({ id, title: squash((label ? label.textContent + " " : "") + (title ? title.textContent : "")), level });
    return `<h${level} id="${id}"${cls}>${text}</h${level}>`;
  }

  function caption(el, fallbackLabel) {
    const label = first(el, "label");
    const cap = first(el, "caption");
    let out = "";
    const lab = label ? squash(label.textContent) : fallbackLabel;
    if (lab) out += `<b class="cap-label">${esc(lab.replace(/[.:]?$/, "."))}</b> `;
    if (cap) {
      const t = first(cap, "title");
      if (t) out += `<span class="cap-title">${inline(t)}</span> `;
      for (const p of kids(cap)) if (tag(p) === "p") out += `<span class="cap-p">${inline(p)}</span> `;
    }
    return out.trim();
  }

  function graphicOf(el) {
    const g = el.getElementsByTagName("graphic")[0];
    if (!g) return null;
    let href = g.getAttribute("xlink:href") || "";
    if (!href) return null;
    if (!/\.(jpe?g|png|gif|tiff?|webp)$/i.test(href)) href += ".jpg";
    const alt = squash(el.getElementsByTagName("alt-text")[0]?.textContent || "");
    return ctx.image(`https://pmc.ncbi.nlm.nih.gov/articles/instance/${ctx.id}/bin/${href}`, href, alt);
  }

  function block(el, depth) {
    const t = tag(el);
    switch (t) {
      case "p": return para(el);
      case "sec": {
        const h = heading(el, depth);
        return `<section>${h}${blocks(el, depth + 1)}</section>`;
      }
      case "list": {
        const type = el.getAttribute("list-type") || "";
        const ordered = /order|alpha|roman/.test(type);
        const items = kids(el).filter((c) => tag(c) === "list-item").map((li) => {
          const ps = kids(li).filter((c) => c.nodeType === 1);
          const body = ps.length === 1 && tag(ps[0]) === "p" ? inline(ps[0]) : ps.map((c) => (tag(c) === "label" ? "" : tag(c) === "p" ? inline(c) + " " : block(c, depth))).join("");
          return `<li>${body.trim()}</li>`;
        });
        const plain = type === "simple" ? ' class="plain"' : "";
        return ordered ? `<ol${plain}>${items.join("")}</ol>` : `<ul${plain}>${items.join("")}</ul>`;
      }
      case "fig-group": return kids(el).filter((c) => tag(c) === "fig").map((f) => block(f, depth)).join("");
      case "table-wrap-group": return kids(el).filter((c) => tag(c) === "table-wrap").map((f) => block(f, depth)).join("");
      case "fig": {
        const id = el.getAttribute("id") || `f${++ctx.fig}`;
        if (placed.has(id)) return "";
        placed.add(id);
        const img = graphicOf(el);
        const cap = caption(el, "");
        return `<figure class="fig" id="x-${attr(id)}">${img || ""}${cap ? `<figcaption>${cap}</figcaption>` : ""}</figure>`;
      }
      case "table-wrap": {
        const id = el.getAttribute("id") || `t${++ctx.fig}`;
        if (placed.has(id)) return "";
        placed.add(id);
        const cap = caption(el, "");
        const table = el.getElementsByTagName("table")[0];
        const img = table ? "" : graphicOf(el);
        const foot = first(el, "table-wrap-foot");
        const footHtml = foot ? `<div class="tbl-foot">${kids(foot).map((c) => (tag(c) === "fn" || tag(c) === "p" ? `<p>${inline(tag(c) === "fn" ? first(c, "p") || c : c)}</p>` : "")).join("")}</div>` : "";
        return `<figure class="tbl" id="x-${attr(id)}">${cap ? `<figcaption>${cap}</figcaption>` : ""}${table ? `<div class="tbl-scroll">${tableHtml(table)}</div>` : img || ""}${footHtml}</figure>`;
      }
      case "disp-quote": return `<blockquote>${blocks(el, depth)}</blockquote>`;
      case "boxed-text": return `<aside class="box">${heading(el, depth) }${blocks(el, depth + 1)}</aside>`;
      case "disp-formula": return `<div class="formula">${esc(squash(el.textContent))}</div>`;
      case "def-list": return `<dl>${kids(el).filter((c) => tag(c) === "def-item").map((d) => `<dt>${inline(first(d, "term") || d)}</dt><dd>${inline(first(first(d, "def") || d, "p") || first(d, "def") || d)}</dd>`).join("")}</dl>`;
      case "hr": return "<hr>";
      case "graphic": {
        const wrap = { getElementsByTagName: (n) => (n === "graphic" ? [el] : []) };
        const img = graphicOf(wrap);
        return img ? `<figure class="fig">${img}</figure>` : "";
      }
      case "alternatives": return blocks(el, depth);
      case "fn": return `<p class="note">${inline(first(el, "p") || el)}</p>`;
      default: return SKIP.has(t) ? "" : blocks(el, depth);
    }
  }

  function tableHtml(table) {
    const cell = (c) => {
      const t = tag(c);
      const span = ["colspan", "rowspan"].map((a) => (c.getAttribute(a) && c.getAttribute(a) !== "1" ? ` ${a}="${attr(c.getAttribute(a))}"` : "")).join("");
      // Cells may hold paragraphs, lists or other blocks as well as plain text.
      const hasBlock = kids(c).some((n) => n.nodeType === 1 && tag(n) !== "p" && BLOCKS.has(tag(n)));
      const ps = kids(c).filter((n) => n.nodeType === 1 && tag(n) === "p");
      const body = hasBlock
        ? kids(c).map((n) => (n.nodeType === 3 ? esc(n.nodeValue) : n.nodeType !== 1 ? "" : BLOCKS.has(tag(n)) || tag(n) === "p" ? block(n, 1) : inlineEl(n))).join("")
        : ps.length ? ps.map((p) => inline(p)).join("<br>") : inline(c);
      return `<${t}${span}>${body}</${t}>`;
    };
    const walk = (el) => {
      let out = "";
      for (const n of kids(el)) {
        if (n.nodeType !== 1) continue;
        const t = tag(n);
        if (t === "thead" || t === "tbody" || t === "tfoot") out += `<${t}>${walk(n)}</${t}>`;
        else if (t === "tr") out += `<tr>${kids(n).filter((c) => ["td", "th"].includes(tag(c))).map(cell).join("")}</tr>`;
      }
      return out;
    };
    return `<table>${walk(table)}</table>`;
  }

  function citation(ref) {
    const c = ref.getElementsByTagName("mixed-citation")[0] || ref.getElementsByTagName("element-citation")[0] || ref.getElementsByTagName("citation")[0];
    if (!c) return "";
    const ids = {};
    for (const p of c.getElementsByTagName("pub-id")) ids[p.getAttribute("pub-id-type")] = squash(p.textContent);
    let text;
    if (tag(c) === "mixed-citation" && !c.getElementsByTagName("person-group").length) text = squash(inline(c).replace(/<(?!\/?(em|i|sup|sub)\b)[^>]+>/g, ""));
    else {
      const names = [...c.getElementsByTagName("name"), ...c.getElementsByTagName("string-name")].map((n) => squash(`${n.getElementsByTagName("surname")[0]?.textContent ?? n.textContent} ${(n.getElementsByTagName("given-names")[0]?.textContent ?? "").replace(/[^A-Z]/g, "")}`));
      const collab = c.getElementsByTagName("collab")[0]?.textContent;
      const authors = names.length ? names.slice(0, 3).join(", ") + (names.length > 3 || c.getElementsByTagName("etal").length ? ", et al" : "") : collab || "";
      const g = (n) => squash(c.getElementsByTagName(n)[0]?.textContent || "");
      const pages = g("fpage") ? `:${g("fpage")}${g("lpage") ? `–${g("lpage")}` : ""}` : "";
      text = [authors && esc(authors) + ".", g("article-title") && esc(g("article-title").replace(/\.?$/, ".")), g("source") && `<em>${esc(g("source"))}</em>.`, `${esc(g("year"))}${g("volume") ? `;${esc(g("volume"))}` : ""}${g("issue") ? `(${esc(g("issue"))})` : ""}${esc(pages)}`].filter(Boolean).join(" ");
    }
    const links = [];
    if (ids.doi) links.push(`<a href="https://doi.org/${attr(ids.doi)}" target="_blank" rel="noopener">DOI</a>`);
    if (ids.pmid) links.push(`<a href="https://pubmed.ncbi.nlm.nih.gov/${attr(ids.pmid)}/" target="_blank" rel="noopener">PubMed</a>`);
    return `${text}${links.length ? ` <span class="ref-links">${links.join(" ")}</span>` : ""}`;
  }

  /* --- assemble --- */
  const floats = new Map();
  const placed = new Set();
  for (const fg of doc.getElementsByTagName("floats-group"))
    for (const el of fg.querySelectorAll("fig, table-wrap"))
      if (["fig", "table-wrap"].includes(tag(el)) && el.getAttribute("id")) floats.set(el.getAttribute("id"), el);
  const meta = doc.getElementsByTagName("article-meta")[0];
  const journal = squash(doc.getElementsByTagName("journal-title")[0]?.textContent);
  const titleEl = meta?.getElementsByTagName("article-title")[0];
  const authors = [...(meta?.getElementsByTagName("contrib") ?? [])]
    .filter((c) => (c.getAttribute("contrib-type") || "author") === "author")
    .map((c) => {
      const n = c.getElementsByTagName("name")[0];
      if (n) return squash(`${n.getElementsByTagName("given-names")[0]?.textContent ?? ""} ${n.getElementsByTagName("surname")[0]?.textContent ?? ""}`);
      return squash(c.getElementsByTagName("collab")[0]?.textContent);
    })
    .filter(Boolean);
  const year = squash(meta?.getElementsByTagName("pub-date")[0]?.getElementsByTagName("year")[0]?.textContent);
  const doi = squash([...(meta?.getElementsByTagName("article-id") ?? [])].find((a) => a.getAttribute("pub-id-type") === "doi")?.textContent);
  const lic = meta?.getElementsByTagName("license")[0];
  const license = lic ? lic.getAttribute("xlink:href") || lic.getAttribute("license-type") || "" : "";

  let html = "";
  const abstracts = [...(meta?.getElementsByTagName("abstract") ?? [])].filter((a) => !/graphical|teaser|toc|summary/i.test(a.getAttribute("abstract-type") || ""));
  if (abstracts[0]) {
    ctx.toc.push({ id: "abstract", title: "Abstract", level: 2 });
    ctx.inAbstract = true;
    html += `<section class="abstract"><h2 id="abstract">Abstract</h2>${blocks(abstracts[0], 1)}</section>`;
    ctx.inAbstract = false;
  }
  const body = doc.getElementsByTagName("body")[0];
  html += blocks(body, 0);
  // Floats nobody cited still belong to the article: they close the body.
  const rest = [...floats].filter(([id]) => !placed.has(id)).map(([, el]) => block(el, 1)).join("");
  if (rest) html += `<section class="floats">${rest}</section>`;
  const back = doc.getElementsByTagName("back")[0];
  if (back) {
    for (const ack of back.getElementsByTagName("ack")) {
      ctx.toc.push({ id: "ack", title: "Acknowledgments", level: 2 });
      html += `<section class="ack"><h2 id="ack">Acknowledgments</h2>${blocks(ack, 1)}</section>`;
    }
    for (const app of back.getElementsByTagName("app")) html += `<section>${heading(app, 0)}${blocks(app, 1)}</section>`;
    const refs = [...back.getElementsByTagName("ref")];
    if (refs.length) {
      ctx.toc.push({ id: "references", title: "References", level: 2 });
      html += `<section class="refs"><h2 id="references">References</h2><ol>${refs.map((r) => `<li id="ref-${attr(r.getAttribute("id") || "")}">${citation(r)}</li>`).join("")}</ol></section>`;
    }
  }
  return { html, title: titleEl ? inline(titleEl) : "", authors, journal, year, doi, license };
}

/* ---------------------------------------- PMC web page to our HTML (fallback) */

function pmcPageToHtml(document, ctx) {
  const metaTag = (n) => document.querySelector(`meta[name="${n}"]`)?.getAttribute("content") || "";
  const authors = [...document.querySelectorAll('meta[name="citation_author"]')].map((m) => m.getAttribute("content"));

  const KEEP = { p: "p", em: "em", i: "em", strong: "strong", b: "strong", sup: "sup", sub: "sub", u: "u", code: "code", br: "br", hr: "hr", ul: "ul", ol: "ol", li: "li", dl: "dl", dt: "dt", dd: "dd", blockquote: "blockquote", table: "table", thead: "thead", tbody: "tbody", tfoot: "tfoot", tr: "tr", th: "th", td: "td" };
  const drop = (el) => el.matches?.("script,style,nav,button,svg,noscript,.goto,.headless,.permissions,.fm-sec,.ref-list .ref-links,[class*='open-in-new']") || /Open in a new tab/.test(el.textContent || "") && el.tagName === "DIV" && el.textContent.trim().length < 30;

  function walk(el, depth) {
    let out = "";
    for (const n of [...el.childNodes]) {
      if (n.nodeType === 3) { out += esc(n.nodeValue); continue; }
      if (n.nodeType !== 1 || drop(n)) continue;
      const t = n.tagName.toLowerCase();
      if (t === "section") {
        if (n.classList.contains("tw")) { out += tableWrap(n); continue; }
        out += `<section>${walk(n, depth + 1)}</section>`;
        continue;
      }
      if (/^h[1-6]$/.test(t)) {
        const level = Math.min(Math.max(2, depth + 1), 4);
        const id = `s${++ctx.sec}`;
        const text = squash(n.textContent);
        if (!text) continue;
        ctx.toc.push({ id, title: text, level });
        out += `<h${level} id="${id}">${walk(n, depth)}</h${level}>`;
        continue;
      }
      if (t === "figure") { out += figure(n); continue; }
      if (t === "a") {
        const href = n.getAttribute("href") || "";
        if (href.startsWith("#")) {
          const rid = href.slice(1);
          const isRef = document.getElementById(rid)?.closest?.(".ref-list") || /bib|ref|CR\d|B\d/i.test(rid);
          out += isRef ? `<a class="cite" href="#ref-${attr(rid)}" data-rid="${attr(rid)}">${squash(walk(n, depth))}</a>` : `<a class="xref" href="#x-${attr(rid)}">${walk(n, depth)}</a>`;
        } else if (/^https?:\/\//.test(href)) out += `<a href="${attr(href)}" target="_blank" rel="noopener">${walk(n, depth)}</a>`;
        else out += walk(n, depth);
        continue;
      }
      if (t === "img") continue;
      if (t === "td" || t === "th") {
        const span = ["colspan", "rowspan"].map((a) => (n.getAttribute(a) && n.getAttribute(a) !== "1" ? ` ${a}="${attr(n.getAttribute(a))}"` : "")).join("");
        out += `<${t}${span}>${walk(n, depth)}</${t}>`;
        continue;
      }
      const keep = KEEP[t];
      if (keep === "br" || keep === "hr") out += `<${keep}>`;
      else if (keep === "table") out += `<div class="tbl-scroll"><table>${walk(n, depth)}</table></div>`;
      else if (keep) out += `<${keep}>${walk(n, depth)}</${keep}>`;
      else out += walk(n, depth);
    }
    return out;
  }
  function figure(n) {
    const id = n.getAttribute("id") || `f${++ctx.fig}`;
    const label = squash(n.querySelector(".obj_head")?.textContent || "");
    const imgEl = n.querySelector("img");
    const img = imgEl ? ctx.image(new URL(imgEl.getAttribute("src"), "https://pmc.ncbi.nlm.nih.gov/").href, path.basename(new URL(imgEl.getAttribute("src"), "https://x/").pathname), imgEl.getAttribute("alt") || "") : "";
    const cap = n.querySelector("figcaption");
    const capHtml = cap ? [...cap.children].map((p) => `<span class="cap-p">${walk(p, 9)}</span>`).join(" ") || walk(cap, 9) : "";
    const lab = label ? `<b class="cap-label">${esc(label.replace(/[.:]?$/, "."))}</b> ` : "";
    return `<figure class="fig" id="x-${attr(id)}">${img}${lab || capHtml ? `<figcaption>${lab}${capHtml}</figcaption>` : ""}</figure>`;
  }
  function tableWrap(n) {
    const id = n.getAttribute("id") || `t${++ctx.fig}`;
    const label = squash(n.querySelector(".obj_head")?.textContent || "");
    const cap = n.querySelector(".caption");
    const table = n.querySelector("table");
    const foot = n.querySelector(".tw-foot, .tfoot, [class*='foot']");
    const imgEl = table ? null : n.querySelector("img");
    const img = imgEl ? ctx.image(new URL(imgEl.getAttribute("src"), "https://pmc.ncbi.nlm.nih.gov/").href, path.basename(new URL(imgEl.getAttribute("src"), "https://x/").pathname), "") : "";
    return `<figure class="tbl" id="x-${attr(id)}"><figcaption>${label ? `<b class="cap-label">${esc(label.replace(/[.:]?$/, "."))}</b> ` : ""}${cap ? `<span class="cap-title">${walk(cap, 9)}</span>` : ""}</figcaption>${table ? `<div class="tbl-scroll"><table>${walk(table, 9)}</table></div>` : img}${foot ? `<div class="tbl-foot">${walk(foot, 9)}</div>` : ""}</figure>`;
  }
  function refs() {
    const items = [...document.querySelectorAll(".ref-list li[id]")];
    if (!items.length) return "";
    ctx.toc.push({ id: "references", title: "References", level: 2 });
    return `<section class="refs"><h2 id="references">References</h2><ol>${items
      .map((li) => {
        const text = squash(li.querySelector("cite")?.textContent || li.textContent.replace(/\[(DOI|PubMed|PMC free article|Google Scholar)\]/g, ""));
        const links = [...li.querySelectorAll("a")].filter((a) => /doi\.org|pubmed\.ncbi/.test(a.getAttribute("href") || "")).map((a) => `<a href="${attr(a.getAttribute("href"))}" target="_blank" rel="noopener">${/doi/.test(a.getAttribute("href")) ? "DOI" : "PubMed"}</a>`);
        return `<li id="ref-${attr(li.id)}">${esc(text)}${links.length ? ` <span class="ref-links">${links.join(" ")}</span>` : ""}</li>`;
      })
      .join("")}</ol></section>`;
  }

  let html = "";
  const abs = document.querySelector("section.abstract, section[id^='abstract'], section[id*='abs']");
  if (abs) {
    ctx.toc.push({ id: "abstract", title: "Abstract", level: 2 });
    const clone = abs.cloneNode(true);
    clone.querySelector("h2")?.remove();
    html += `<section class="abstract"><h2 id="abstract">Abstract</h2>${walk(clone, 1)}</section>`;
  }
  const body = document.querySelector("section.body.main-article-body") || document.querySelector(".main-article-body");
  if (!body) throw new Error("no article body on the PMC page");
  html += walk(body, 0);
  html += refs();
  return {
    html,
    title: esc(metaTag("citation_title")),
    authors,
    journal: metaTag("citation_journal_title"),
    year: (metaTag("citation_publication_date").match(/\d{4}/) || [""])[0],
    doi: metaTag("citation_doi"),
    license: "",
  };
}

/* ------------------------------------------------------------------ images */

// Open-access papers have their original figures in PMC's public AWS bucket, made for bulk download.
// Those are full resolution and come with no rate limit, so they are tried first.
const OA = "https://pmc-oa-opendata.s3.amazonaws.com";
const oaLists = new Map();
function oaFiles(pmcid) {
  if (!oaLists.has(pmcid))
    oaLists.set(
      pmcid,
      cached(path.join(CACHE, "oa", `${pmcid}.xml`), () => get(`${OA}/?list-type=2&prefix=PMC${pmcid}.`, { delay: 150 })).then((buf) => {
        const map = new Map();
        for (const [, key] of buf.toString().matchAll(/<Key>([^<]+)<\/Key>/g)) {
          const file = key.split("/").pop();
          map.set(file.replace(/\.[a-z0-9]+$/i, "").toLowerCase(), { url: `${OA}/${key}`, file });
        }
        return map;
      }),
    );
  return oaLists.get(pmcid);
}

async function storeImage(slot, pmcid, src, name) {
  const base = name.replace(/\.[a-z0-9]+$/i, "");
  const key = `${pmcid}/${base}.webp`;
  const existing = await sql`SELECT w, h FROM abr_images WHERE k = ${key}`;
  if (existing.length && (!force || textOnly)) return { key, w: existing[0].w, h: existing[0].h };
  const oa = (await oaFiles(pmcid).catch(() => new Map())).get(base.toLowerCase());
  const raw = oa
    ? await cached(path.join(CACHE, "img-oa", pmcid, oa.file), () => get(oa.url, { delay: 150, binary: true }))
    : await cached(path.join(CACHE, "img", pmcid, name), () => get(src, { delay: IMG_DELAY, binary: true }));
  const { data, info } = await sharp(raw, { failOn: "none" })
    .rotate()
    .resize({ width: MAX_W, withoutEnlargement: true })
    .webp({ quality: 78, effort: 5 })
    .toBuffer({ resolveWithObject: true });
  await sql`INSERT INTO abr_images (k, slot, w, h, bytes) VALUES (${key}, ${slot}, ${info.width}, ${info.height}, ${"\\x" + data.toString("hex")}::bytea)
            ON CONFLICT (k) DO UPDATE SET slot = EXCLUDED.slot, w = EXCLUDED.w, h = EXCLUDED.h, bytes = EXCLUDED.bytes`;
  return { key, w: info.width, h: info.height };
}

/* -------------------------------------------------------------------- main */

async function main() {
  await sql`CREATE TABLE IF NOT EXISTS abr_articles (
    slot text PRIMARY KEY, pmcid text NOT NULL, source text NOT NULL, title text NOT NULL,
    meta jsonb NOT NULL, html text NOT NULL, words int NOT NULL, updated_at timestamptz NOT NULL DEFAULT now())`;
  await sql`CREATE TABLE IF NOT EXISTS abr_images (
    k text PRIMARY KEY, slot text NOT NULL, w int NOT NULL, h int NOT NULL, bytes bytea NOT NULL)`;

  const plan = JSON.parse(await readFile(path.join(root, "data/plan.json"), "utf8"));
  const days = Array.isArray(plan) ? plan : plan.days ?? Object.values(plan)[0];
  const articles = days.filter((d) => d.slot && d.url && (!only.size || only.has(d.slot)));
  const done = new Set(force ? [] : (await sql`SELECT slot FROM abr_articles`).map((r) => r.slot));
  const todo = articles.filter((a) => !done.has(a.slot));
  console.log(`${articles.length} articles, ${todo.length} to import`);

  const idOf = (a) => (a.url.match(/PMC(\d+)/) || [])[1];
  await loadXml([...new Set(todo.map(idOf))]);

  let ok = 0;
  const failed = [];
  for (const a of todo) {
    const pmcid = idOf(a);
    try {
      const xml = (await readFile(path.join(CACHE, "xml", `${pmcid}.xml`))).toString();
      const pending = [];
      const ctx = {
        id: pmcid, sec: 0, fig: 0, toc: [],
        image(src, name, alt) {
          const token = `@@IMG${pending.length}@@`;
          pending.push({ src, name: name.replace(/[^\w.-]/g, "_"), alt, token });
          return token;
        },
      };
      let out;
      let source;
      if (/<body[\s>]/.test(xml)) {
        out = jatsToHtml(new DOMParser().parseFromString(xml, "text/xml"), ctx);
        source = "pmc-xml";
      } else {
        const page = (await cached(path.join(CACHE, "html", `${pmcid}.html`), () => get(`https://pmc.ncbi.nlm.nih.gov/articles/PMC${pmcid}/`, { delay: PAGE_DELAY }))).toString();
        out = pmcPageToHtml(parseHTML(page).document, ctx);
        source = "pmc-page";
      }
      let html = out.html;
      for (const img of pending) {
        try {
          const { key, w, h } = await storeImage(a.slot, pmcid, img.src, img.name);
          html = html.replace(img.token, `<img src="/api/img?k=${encodeURIComponent(key)}" width="${w}" height="${h}" alt="${attr(img.alt)}" loading="lazy" decoding="async">`);
        } catch (e) {
          console.warn(`  ${a.slot}: figure ${img.name} skipped (${e.message})`);
          html = html.replace(img.token, "");
        }
      }
      const words = html.replace(/<section class="refs">[\s\S]*$/, "").replace(/<[^>]+>/g, " ").split(/\s+/).filter(Boolean).length;
      const meta = { authors: out.authors, journal: out.journal || a.journal, year: out.year || String(a.year ?? ""), doi: out.doi || a.doi || "", license: out.license, toc: ctx.toc, url: a.url, figures: pending.length };
      await sql`INSERT INTO abr_articles (slot, pmcid, source, title, meta, html, words, updated_at)
                VALUES (${a.slot}, ${pmcid}, ${source}, ${out.title || esc(a.title)}, ${JSON.stringify(meta)}::jsonb, ${html}, ${words}, now())
                ON CONFLICT (slot) DO UPDATE SET pmcid = EXCLUDED.pmcid, source = EXCLUDED.source, title = EXCLUDED.title,
                  meta = EXCLUDED.meta, html = EXCLUDED.html, words = EXCLUDED.words, updated_at = now()`;
      ok++;
      console.log(`  ${a.slot} ${source === "pmc-xml" ? "API " : "page"} ${String(words).padStart(5)} words, ${pending.length} figures  ${squash(a.title).slice(0, 60)}`);
    } catch (e) {
      failed.push(a.slot);
      console.error(`  ${a.slot} FAILED: ${e.message}`);
    }
  }
  console.log(`\nImported ${ok}. ${failed.length ? `Failed: ${failed.join(", ")}` : "No failures."}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

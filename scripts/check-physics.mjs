// Checks physics book chapters against content/physics/STYLE.md.
//
//   node scripts/check-physics.mjs            all chapters that exist
//   node scripts/check-physics.mjs PHY11 PHY12
//
// Reports problems per chapter and exits 1 if there are any. Checks: markup (allowed tags, nesting, ids),
// curriculum coverage (an <h2>/<h3> for every section and third-level topic), references and cross-links,
// figures (SVG rules, paper-figure records), word count, the quiz, and copying from the source papers
// or the curriculum (shared runs of 10 words).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const BOOK = path.join(ROOT, "content/physics");
// The reviewed 40-chapter master text; the 89 lessons the app shows are rewritten from it (see LESSONS.md).
const DIR = path.join(BOOK, "master");
const SRC = path.join(ROOT, ".cache/physics-src");
const PDFS = path.join(os.homedir(), "Downloads/Physics");
const outline = JSON.parse(fs.readFileSync(path.join(BOOK, "outline.json"), "utf8"));

const ALLOWED = new Set(["section", "h2", "h3", "h4", "p", "strong", "em", "b", "sub", "sup", "ul", "ol", "li", "br", "a", "figure", "img", "figcaption", "span", "div", "table", "caption", "thead", "tbody", "tr", "th", "td"]);
const VOID = new Set(["img", "br"]);
const CLASSES = new Set(["xref", "callout", "fig", "tbl", "cap-label", "cap-p", "cap-title", "cap-src", "tbl-scroll", "tbl-foot", "refs"]);
const KINDS = new Set(["concept", "numbers", "calculation", "scenario", "pitfall", "regulation"]);
const WORDS = [3500, 4500];
const QUESTIONS = 24;
const SHINGLE = 10;

const norm = (s) => s.toLowerCase().replace(/<[^>]+>/g, " ").replace(/&[a-z]+;/g, " ").replace(/[^a-z0-9]+/g, " ").trim().split(/\s+/).filter(Boolean);
function shingles(words, n = SHINGLE) {
  const out = new Set();
  for (let i = 0; i + n <= words.length; i++) out.add(words.slice(i, i + n).join(" "));
  return out;
}
let sourceShingles = null;
function sources() {
  if (sourceShingles) return sourceShingles;
  sourceShingles = new Map();
  const files = [path.join(SRC, "guide.txt"), ...fs.readdirSync(path.join(SRC, "articles")).map((f) => path.join(SRC, "articles", f))];
  for (const f of files) sourceShingles.set(path.basename(f), shingles(norm(fs.readFileSync(f, "utf8"))));
  return sourceShingles;
}

function checkSvg(file, problems) {
  const svg = fs.readFileSync(file, "utf8");
  const name = path.basename(file);
  const head = svg.match(/<svg\b[^>]*>/);
  if (!head) return problems.push(`${name}: no <svg> element`);
  const vb = head[0].match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
  const w = head[0].match(/\bwidth="([\d.]+)"/), h = head[0].match(/\bheight="([\d.]+)"/);
  if (!vb || !w || !h) problems.push(`${name}: needs viewBox="0 0 W H" plus width and height on <svg>`);
  else if (+w[1] < 560 || +w[1] > 900) problems.push(`${name}: width ${w[1]} outside 560–900`);
  const first = svg.slice(head.index + head[0].length).replace(/<!--[\s\S]*?-->/g, "").match(/<(\w+)[^>]*>/);
  if (!first || first[1] !== "rect" || !/fill="#fff(fff)?"/i.test(first[0])) problems.push(`${name}: first element must be a white background <rect>`);
  if (/<(image|script|foreignObject)\b|href="http/i.test(svg)) problems.push(`${name}: embedded image, script, foreignObject or external link`);
  for (const m of svg.matchAll(/font-size="([\d.]+)"/g)) if (+m[1] < 12) { problems.push(`${name}: font-size ${m[1]} below 12`); break; }
  return [vb ? +vb[1] : 0, vb ? +vb[2] : 0];
}

function checkChapter(ch) {
  const p = [];
  const file = path.join(DIR, `${ch.slot}.html`);
  if (!fs.existsSync(file)) return ["missing chapter file"];
  const html = fs.readFileSync(file, "utf8");
  const lower = ch.slot.toLowerCase();

  // Tags, nesting, attributes.
  const stack = [];
  for (const m of html.matchAll(/<(\/?)([a-zA-Z0-9]+)([^>]*)>/g)) {
    const [, close, tagRaw, attrs] = m;
    const tag = tagRaw.toLowerCase();
    if (!ALLOWED.has(tag)) { p.push(`tag <${tag}> not allowed`); continue; }
    if (/\bstyle=/.test(attrs)) p.push(`inline style on <${tag}>`);
    for (const c of attrs.matchAll(/class="([^"]*)"/g)) for (const k of c[1].split(/\s+/)) if (k && !CLASSES.has(k)) p.push(`class "${k}" not allowed`);
    if (VOID.has(tag)) continue;
    if (close) {
      const top = stack.pop();
      if (top !== tag) { p.push(`mismatched </${tag}> (open: <${top ?? "none"}>) near: ${html.slice(Math.max(0, m.index - 60), m.index).replace(/\s+/g, " ")}`); break; }
    } else stack.push(tag);
  }
  if (stack.length) p.push(`unclosed tags: ${stack.join(", ")}`);

  // Ids.
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  const seen = new Set();
  for (const id of ids) {
    if (seen.has(id)) p.push(`duplicate id ${id}`);
    seen.add(id);
    if (!/^[a-z0-9-]+$/.test(id)) p.push(`bad id "${id}"`);
  }
  const headings = [...html.matchAll(/<h([234])(?: id="([^"]*)")?[^>]*>([\s\S]*?)<\/h\1>/g)];
  for (const h of headings) if (!h[2]) p.push(`heading without id: ${h[3].replace(/<[^>]+>/g, "").slice(0, 50)}`);

  // Curriculum coverage: an h2 per section, an h3 per third-level topic.
  const hid = new Set(headings.map((h) => h[2]));
  const toId = (t) => "s" + t.replace(/\./g, "-");
  for (const s of ch.sections) {
    const parts = s.id.split(".");
    const h2 = toId(parts.slice(0, 2).join("."));
    if (!hid.has(h2)) p.push(`no <h2 id="${h2}"> for section ${parts.slice(0, 2).join(".")}`);
  }
  for (const t of ch.topics) if (t.id.split(".").length === 3 && !hid.has(toId(t.id))) p.push(`no heading id="${toId(t.id)}" for ${t.id} ${t.title}`);
  for (const t of ch.topics) {
    const words = t.title.toLowerCase().replace(/\(.*?\)/g, "").split(/[^a-z0-9]+/).filter((w) => w.length > 4);
    if (t.score >= 2.5 && words.length && !words.some((w) => html.toLowerCase().includes(w.slice(0, 6)))) p.push(`topic ${t.id} "${t.title}" (score ${t.score}) may be missing`);
  }
  if (!hid.has(`${lower}-key`)) p.push(`no Key Points section (id ${lower}-key)`);
  if (!hid.has(`${lower}-refs`) || !/<section class="refs">/.test(html)) p.push(`no references section (<section class="refs"> with h2 id ${lower}-refs)`);

  // Links.
  for (const m of html.matchAll(/href="#([^"]+)"/g)) if (!seen.has(m[1])) p.push(`link to missing #${m[1]}`);
  for (const m of html.matchAll(/<a\b(?![^>]*class="xref")[^>]*>/g)) p.push(`<a> without class="xref": ${m[0].slice(0, 60)}`);
  const refIds = ids.filter((i) => /^ref-\d+$/.test(i));
  for (const r of refIds) if (!html.includes(`href="#${r}"`)) p.push(`${r} is never cited`);
  if (refIds.length < 3) p.push(`only ${refIds.length} references`);

  // Figures.
  const figs = [...html.matchAll(/<figure class="fig" id="([^"]+)"><img src="([^"]+)"([^>]*)>([\s\S]*?)<\/figure>/g)];
  const allFig = (html.match(/<figure class="fig"/g) ?? []).length + (html.match(/<figure(?! class="(fig|tbl)")/g) ?? []).length;
  if (figs.length !== allFig) p.push(`${allFig - figs.length} figure(s) not in the form <figure class="fig" id=…><img src=…>`);
  let diagrams = 0, paper = 0, n = 0;
  const paperFile = path.join(DIR, `${ch.slot}.paperfigs.json`);
  const paperRecs = fs.existsSync(paperFile) ? JSON.parse(fs.readFileSync(paperFile, "utf8")) : null;
  if (!paperRecs) p.push(`missing ${ch.slot}.paperfigs.json (write [] if none)`);
  for (const [, id, src, attrs, rest] of figs) {
    n++;
    if (!/\balt="[^"]{12,}"/.test(attrs)) p.push(`${id}: needs a descriptive alt`);
    if (!/\bwidth="\d+"/.test(attrs) || !/\bheight="\d+"/.test(attrs)) p.push(`${id}: img needs width and height`);
    const label = rest.match(/<b class="cap-label">Figure (\d+)\.(\d+)\.<\/b>/);
    if (!label) p.push(`${id}: caption needs <b class="cap-label">Figure ${ch.num}.${n}.</b>`);
    else if (+label[1] !== ch.num || +label[2] !== n) p.push(`${id}: labelled Figure ${label[1]}.${label[2]}, expected ${ch.num}.${n}`);
    if (!html.includes(`href="#${id}"`)) p.push(`${id} is never referred to in the text`);
    let m;
    if ((m = src.match(/^\/physics\/img\/(PHY\d\d-d\d+)\.svg$/))) {
      diagrams++;
      const svgPath = path.join(ROOT, "public", src);
      if (!fs.existsSync(svgPath)) p.push(`${id}: ${src} does not exist`);
      else checkSvg(svgPath, p);
    } else if ((m = src.match(/^\/api\/img\?k=phys\/(PHY\d\d-p\d+)\.webp$/))) {
      paper++;
      if (!/class="cap-src"/.test(rest)) p.push(`${id}: paper figure needs a <span class="cap-src">Source: …</span> credit`);
      const rec = paperRecs?.find((r) => r.file === m[1]);
      if (!rec) p.push(`${id}: no record for ${m[1]} in ${ch.slot}.paperfigs.json`);
      else {
        if (!fs.existsSync(path.join(PDFS, rec.pdf))) p.push(`${m[1]}: PDF not found: ${rec.pdf}`);
        if (!Number.isInteger(rec.page) || rec.page < 1) p.push(`${m[1]}: page must be a 1-based integer`);
        const c = rec.crop;
        if (!Array.isArray(c) || c.length !== 4 || !(c[0] >= 0 && c[1] >= 0 && c[2] <= 1 && c[3] <= 1 && c[2] > c[0] && c[3] > c[1])) p.push(`${m[1]}: needs "crop": [left, top, right, bottom] in fractions of the page`);
        else if (!fs.existsSync(path.join(ROOT, ".cache/physics-figs", `${m[1]}.webp`))) p.push(`${m[1]}: not cropped yet; run node scripts/crop-physics-figs.mjs ${ch.slot} and look at the result`);
      }
    } else p.push(`${id}: src must be /physics/img/${ch.slot}-dK.svg or /api/img?k=phys/${ch.slot}-pK.webp`);
  }
  if (diagrams < 2) p.push(`only ${diagrams} original diagram(s); need 2–5`);
  if (paperRecs) for (const r of paperRecs) if (!html.includes(`phys/${r.file}.webp`)) p.push(`paperfigs.json lists ${r.file}, not used in the chapter`);
  const tables = [...html.matchAll(/<figure class="tbl" id="([^"]+)"><figcaption><b class="cap-label">Table (\d+)\.(\d+)\.<\/b> <span class="cap-title">/g)];
  tables.forEach((t, i) => {
    if (+t[2] !== ch.num || +t[3] !== i + 1) p.push(`table labelled ${t[2]}.${t[3]}, expected ${ch.num}.${i + 1}`);
    if (!html.includes(`href="#${t[1]}"`)) p.push(`${t[1]} is never referred to in the text`);
  });
  if ((html.match(/<table>/g) ?? []).length !== tables.length) p.push(`every <table> must sit in <figure class="tbl" id=…><figcaption><b class="cap-label">Table ${ch.num}.N.</b> <span class="cap-title">…</span></figcaption>`);

  // Length.
  const body = html.replace(/<section class="refs">[\s\S]*$/, "");
  const words = body.replace(/<[^>]+>/g, " ").split(/\s+/).filter(Boolean).length;
  if (words < WORDS[0] || words > WORDS[1]) p.push(`${words} words, target ${WORDS[0]}–${WORDS[1]}`);

  // Copying: runs of SHINGLE words shared with the papers or the curriculum.
  const mine = shingles(norm(body));
  for (const [name, set] of sources()) {
    const shared = [...mine].filter((s) => set.has(s));
    if (shared.length) p.push(`${shared.length} ${SHINGLE}-word run(s) shared with ${name}: "${shared[0]}"`);
  }

  // Quiz.
  const qfile = path.join(DIR, "quiz", `${ch.slot}.json`);
  if (!fs.existsSync(qfile)) p.push("missing quiz");
  else {
    let quiz;
    try { quiz = JSON.parse(fs.readFileSync(qfile, "utf8")); } catch (e) { p.push(`quiz is not valid JSON: ${e.message}`); }
    if (quiz) {
      if (quiz.slot !== ch.slot) p.push(`quiz slot ${quiz.slot}`);
      const qs = quiz.questions ?? [];
      if (qs.length !== QUESTIONS) p.push(`${qs.length} questions, need ${QUESTIONS}`);
      const stems = new Set();
      let applied = 0;
      const pos = [0, 0, 0, 0];
      qs.forEach((q, i) => {
        const tag = q.id ?? `#${i + 1}`;
        if (q.id !== `${ch.slot}-${String(i + 1).padStart(3, "0")}`) p.push(`${tag}: id should be ${ch.slot}-${String(i + 1).padStart(3, "0")}`);
        if (!KINDS.has(q.kind)) p.push(`${tag}: kind "${q.kind}"`);
        if (q.kind === "scenario" || q.kind === "calculation") applied++;
        if (!q.topic || !q.stem || !q.explain) p.push(`${tag}: needs topic, stem and explain`);
        if (!Array.isArray(q.options) || q.options.length !== 4 || q.options.some((o) => typeof o !== "string" || !o.trim())) p.push(`${tag}: needs 4 non-empty options`);
        else if (new Set(q.options.map((o) => o.trim().toLowerCase())).size !== 4) p.push(`${tag}: duplicate options`);
        if (q.options?.some((o) => /\b(all|none) of the above\b/i.test(o))) p.push(`${tag}: no all/none of the above`);
        if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer > 3) p.push(`${tag}: answer must be 0–3`);
        else pos[q.answer]++;
        if (!seen.has(q.ref)) p.push(`${tag}: ref "${q.ref}" is not an id in the chapter`);
        const k = (q.stem ?? "").toLowerCase().replace(/\W+/g, " ").trim();
        if (stems.has(k)) p.push(`${tag}: duplicate stem`);
        stems.add(k);
      });
      if (qs.length && applied < 8) p.push(`only ${applied} scenario/calculation questions, need at least 8`);
      if (qs.length && Math.max(...pos) > qs.length * 0.45) p.push(`answers bunched in one position: ${pos.join("/")}`);
    }
  }
  return p;
}

const want = process.argv.slice(2);
const chapters = outline.chapters.filter((c) => (want.length ? want.includes(c.slot) : fs.existsSync(path.join(DIR, `${c.slot}.html`))));
let bad = 0;
for (const ch of chapters) {
  const problems = checkChapter(ch);
  if (problems.length) {
    bad++;
    console.log(`${ch.slot} ✗ ${problems.length} problem(s)`);
    for (const x of problems) console.log(`  - ${x}`);
  } else console.log(`${ch.slot} ✓`);
}
if (!chapters.length) console.log("no chapters found");
process.exit(bad ? 1 : 0);

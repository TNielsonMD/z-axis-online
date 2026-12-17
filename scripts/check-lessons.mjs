// Checks the physics lessons (content/physics/PLnn.html) against content/physics/LESSONS.md and their
// master chapters (content/physics/master/PHYnn.html):
//
//   node scripts/check-lessons.mjs [PL03 PL04 …]
//
// Format problems fail the check. Numbers that appear in a lesson but nowhere in its master chapter are
// listed separately: each is a mistake or a harmless count, and a person (or reviewer) has to say which.
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const BOOK = path.join(ROOT, "content/physics");
const { lessons } = JSON.parse(fs.readFileSync(path.join(BOOK, "lessons.json"), "utf8"));

const ALLOWED = new Set(["section", "h2", "h3", "h4", "p", "strong", "em", "b", "sub", "sup", "ul", "ol", "li", "br", "a", "figure", "img", "figcaption", "span", "div", "table", "thead", "tbody", "tr", "th", "td"]);
const VOID = new Set(["img", "br"]);
const CLASSES = new Set(["xref", "callout", "lowyield", "fig", "tbl", "cap-label", "cap-p", "cap-title", "cap-src", "tbl-scroll", "tbl-foot"]);
const WORDS = [1100, 2200];

const text = (html) => html.replace(/<!--[\s\S]*?-->/g, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim();
/** Numbers as written, with thousands separators and spaces inside them removed: "1,159" and "1 159" are 1159. */
function numbers(s) {
  const out = new Set();
  const t = s.replace(/(\d)[,   ](?=\d{3}\b)/g, "$1").replace(/[−–]/g, "-");
  for (const m of t.matchAll(/\d+(?:\.\d+)?/g)) out.add(m[0].replace(/^0+(?=\d)/, ""));
  return out;
}

const masters = new Map();
function master(slot) {
  if (!masters.has(slot)) {
    const html = fs.readFileSync(path.join(BOOK, "master", `${slot}.html`), "utf8");
    const figs = new Map();
    for (const m of html.matchAll(/<figure class="fig" id="([^"]+)"><img src="([^"]+)" width="(\d+)" height="(\d+)"/g)) figs.set(m[1], { src: m[2], w: m[3], h: m[4] });
    const tbls = new Set([...html.matchAll(/<figure class="tbl" id="([^"]+)"/g)].map((m) => m[1]));
    const ids = new Set([...html.matchAll(/<h[234] id="([^"]+)"/g)].map((m) => m[1]));
    let quiz = "";
    try { quiz = JSON.stringify(JSON.parse(fs.readFileSync(path.join(BOOK, "master/quiz", `${slot}.json`), "utf8")).questions); } catch { /* none */ }
    masters.set(slot, { nums: numbers(text(html) + " " + quiz), figs, tbls, ids });
  }
  return masters.get(slot);
}

function check(L) {
  const p = [], notes = [];
  const file = path.join(BOOK, `${L.slot}.html`);
  if (!fs.existsSync(file)) return { p: ["missing " + path.relative(ROOT, file)], notes };
  // the Sources list at the end is added by scripts/physics-meta.mjs, not written by hand
  const html = fs.readFileSync(file, "utf8").replace(/\n*<section class="refs">[\s\S]*$/, "\n");
  const M = master(L.chapter);
  const key = `pl${L.slot.slice(2)}-key`;

  const title = html.match(/^<!--title: (.+?)-->/);
  if (!title) p.push("first line must be <!--title: … -->");
  else if (title[1].trim().length > 60 || /lesson \d/i.test(title[1])) p.push(`title too long or says "Lesson N": ${title[1].trim()}`);

  // tags, nesting, classes
  const stack = [];
  for (const m of html.replace(/<!--[\s\S]*?-->/g, "").matchAll(/<(\/?)([a-zA-Z0-9]+)([^>]*)>/g)) {
    const [, close, tag, attrs] = m;
    if (!ALLOWED.has(tag)) { p.push(`tag <${tag}> not allowed`); continue; }
    if (/\sstyle=|\son\w+=/.test(attrs)) p.push(`inline style or handler on <${tag}>`);
    for (const c of (attrs.match(/class="([^"]*)"/)?.[1] ?? "").split(/\s+/).filter(Boolean)) if (!CLASSES.has(c)) p.push(`class "${c}" not allowed`);
    if (VOID.has(tag)) continue;
    if (close) { if (stack.pop() !== tag) { p.push(`mismatched </${tag}>`); break; } } else stack.push(tag);
  }
  if (stack.length) p.push(`unclosed <${stack.at(-1)}>`);

  // headings and ids
  const heads = [...html.matchAll(/<h([234]) id="([^"]+)">([\s\S]*?)<\/h\1>/g)].map((m) => ({ id: m[2], title: text(m[3]) }));
  const seen = new Set();
  for (const h of heads) {
    if (seen.has(h.id)) p.push(`duplicate id ${h.id}`);
    seen.add(h.id);
    if (h.id !== key && !L.headings.includes(h.id)) p.push(`heading id ${h.id} is not one of this lesson's master headings (lessons.json: headings)`);
    if (/^\d+(\.\d+)+\s/.test(h.title)) p.push(`heading "${h.title}" still carries its curriculum number`);
  }
  let at = -1;
  for (const id of L.ids) {
    const i = heads.findIndex((h) => h.id === id);
    if (i < 0) p.push(`no heading with id="${id}" (${L.titles[L.ids.indexOf(id)]})`);
    else if (i < at) p.push(`heading ${id} is out of order`);
    else at = i;
  }
  if (heads.at(-1)?.id !== key) p.push(`last section must be <h2 id="${key}">If you remember nothing else</h2>`);
  const bullets = (html.slice(html.indexOf(`id="${key}"`)).match(/<li>/g) ?? []).length;
  if (heads.at(-1)?.id === key && (bullets < 5 || bullets > 8)) p.push(`key section has ${bullets} bullets; need 5–8`);
  if (/class="refs"|href="#ref-/.test(html)) p.push("no references section or citation links: sources are added by script");
  if (/\(\d{1,2}(,\s?\d{1,2})*\)(?=[\s.,;])/.test(text(html).replace(/\(\d\) /g, ""))) notes.push("looks like a leftover citation number in parentheses");

  // links
  const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
  for (const m of html.matchAll(/href="#([^"]+)"/g)) if (!ids.has(m[1])) p.push(`link to #${m[1]}, which is not in the lesson`);
  if (/href="(?!#)/.test(html)) p.push("external link in the lesson");

  // figures and tables
  const n = Number(L.slot.slice(2));
  const figs = [...html.matchAll(/<figure class="fig" id="([^"]+)"><img src="([^"]+)" width="(\d+)" height="(\d+)" alt="([^"]*)"><figcaption><b class="cap-label">Figure (\d+)\.(\d+)\.<\/b> <span class="cap-p">([\s\S]*?)<\/figure>/g)];
  if ((html.match(/<figure class="fig"/g) ?? []).length !== figs.length) p.push("a figure does not follow the format (copy the <figure> and <img> from the master, change only the label and caption)");
  figs.forEach((f, i) => {
    const m = M.figs.get(f[1]);
    if (!m) p.push(`${f[1]}: not a figure of the master chapter`);
    else if (m.src !== f[2] || m.w !== f[3] || m.h !== f[4]) p.push(`${f[1]}: src, width or height differs from the master`);
    if (+f[6] !== n || +f[7] !== i + 1) p.push(`figure labelled ${f[6]}.${f[7]}, expected ${n}.${i + 1}`);
    if (f[2].startsWith("/api/img") && !/class="cap-src"/.test(f[8])) p.push(`${f[1]}: paper figure lost its cap-src credit`);
    if (!html.includes(`href="#${f[1]}"`)) p.push(`${f[1]} is never referred to in the text`);
  });
  const tbls = [...html.matchAll(/<figure class="tbl" id="([^"]+)"><figcaption><b class="cap-label">Table (\d+)\.(\d+)\.<\/b> <span class="cap-title">/g)];
  if ((html.match(/<table>/g) ?? []).length !== tbls.length || (html.match(/<figure class="tbl"/g) ?? []).length !== tbls.length) p.push("a table does not follow the format (<figure class=\"tbl\" id=…><figcaption><b class=\"cap-label\">Table L.n.</b> <span class=\"cap-title\">…)");
  tbls.forEach((t, i) => {
    if (!M.tbls.has(t[1])) p.push(`${t[1]}: not a table of the master chapter`);
    if (+t[2] !== n || +t[3] !== i + 1) p.push(`table labelled ${t[2]}.${t[3]}, expected ${n}.${i + 1}`);
    if (!html.includes(`href="#${t[1]}"`)) p.push(`${t[1]} is never referred to in the text`);
  });

  // callouts and boxes
  const callouts = (html.match(/<p class="callout"><strong>What they ask\.<\/strong>/g) ?? []).length;
  if ((html.match(/class="callout"/g) ?? []).length !== callouts) p.push('callouts must start <p class="callout"><strong>What they ask.</strong>');
  if (callouts < 2 || callouts > 4) p.push(`${callouts} callouts; need 2–4`);
  const low = (html.match(/<p class="lowyield"><strong>Low-yield, read once\.<\/strong>/g) ?? []).length;
  if ((html.match(/class="lowyield"/g) ?? []).length !== low) p.push('low-yield boxes must start <p class="lowyield"><strong>Low-yield, read once.</strong>');
  if (low > 3) p.push(`${low} low-yield boxes; at most 3`);

  // length
  // table cells are looked up, not read through, so they are left out of the reading length
  const words = text(html.replace(/<table>[\s\S]*?<\/table>/g, " ")).split(" ").filter(Boolean).length;
  if (words < WORDS[0] || words > WORDS[1]) p.push(`${words} words, limits ${WORDS[0]}–${WORDS[1]}`);
  if (/\bChapter \d/.test(text(html))) p.push('says "Chapter N": point to a lesson or a topic instead');

  // numbers that the master chapter never states
  const body = html.replace(/<b class="cap-label">[^<]*<\/b>/g, " ").replace(/<a class="xref"[^>]*>[^<]*<\/a>/g, " ").replace(/Lessons? \d+(?:[–-]\d+| and \d+|, \d+)*/g, " ");
  const fresh = [...numbers(text(body))].filter((x) => !M.nums.has(x) && !(Number.isInteger(+x) && +x <= 10));
  return { p, notes, fresh, words };
}

const want = process.argv.slice(2).filter((a) => /^PL\d\d$/.test(a));
const todo = lessons.filter((l) => (want.length ? want.includes(l.slot) : fs.existsSync(path.join(BOOK, `${l.slot}.html`))));
let bad = 0;
for (const L of todo) {
  const { p, notes, fresh = [], words } = check(L);
  if (p.length) bad++;
  console.log(`${L.slot} ${p.length ? `✗ ${p.length} problem(s)` : "✓"}${words ? ` · ${words} words` : ""}`);
  for (const x of p) console.log(`  - ${x}`);
  for (const x of notes) console.log(`  ? ${x}`);
  if (fresh.length) console.log(`  ? numbers not in master ${L.chapter} (verify each): ${fresh.join(", ")}`);
}
if (!todo.length) console.log("no lessons written yet");
process.exitCode = bad ? 1 : 0;

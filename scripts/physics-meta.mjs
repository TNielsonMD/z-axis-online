// Builds what the app needs from the physics lessons (content/physics/PLnn.html):
//
//   node scripts/physics-meta.mjs
//
// 1. content/physics/quiz/PLnn.json: each lesson's questions, taken from its master chapter's reviewed
//    bank (content/physics/master/quiz/) by the ids in lessons.json, minus the ones a reviewer dropped
//    (lessons.json: dropped). Each question's "read it in the lesson" heading is moved to one the lesson has.
// 2. The Sources list at the end of each lesson: the references its master chapter cites in that slice.
// 3. content/physics/chapters.json, the small index the plan page reads: title, module, words (for the
//    reading time), question count and a "covers" line. Lessons not written yet get placeholders, so the
//    plan still lays out all 90 days.
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const DIR = path.join(ROOT, "content/physics");
const plan = JSON.parse(fs.readFileSync(path.join(DIR, "lessons.json"), "utf8"));
const dropped = plan.dropped ?? {};

const strip = (s) => s.replace(/<!--[\s\S]*?-->/g, " ").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
const masters = new Map();
function master(slot) {
  if (!masters.has(slot)) {
    const html = fs.readFileSync(path.join(DIR, "master", `${slot}.html`), "utf8");
    const refs = new Map([...html.matchAll(/<li id="ref-(\d+)">([\s\S]*?)<\/li>/g)].map((m) => [m[1], m[2].trim()]));
    const quiz = JSON.parse(fs.readFileSync(path.join(DIR, "master/quiz", `${slot}.json`), "utf8")).questions;
    masters.set(slot, { html, refs, quiz });
  }
  return masters.get(slot);
}

fs.mkdirSync(path.join(DIR, "quiz"), { recursive: true });
const out = [];
let written = 0, questions = 0;
for (const [i, L] of plan.lessons.entries()) {
  const M = master(L.chapter);
  const file = path.join(DIR, `${L.slot}.html`);
  const ready = fs.existsSync(file);
  // curriculum numbers of the slice, e.g. "2.1.1–2.2.3"
  const nums = L.titles.map((t) => t.match(/\d+(?:\.\d+)+/g)?.at(-1)).filter(Boolean);
  const sections = nums.length > 1 && nums[0] !== nums.at(-1) ? `${nums[0]}–${nums.at(-1)}` : nums[0] ?? "";
  let title = `${L.chapterTitle}, part ${L.part}`, words = 1600, covers = L.titles.map((t) => t.replace(/^[\d.]+\s+(›\s+[\d.]+\s+)?/, "")).join(", ");
  let heads = new Set(L.headings);

  if (ready) {
    let html = fs.readFileSync(file, "utf8").replace(/\n*<section class="refs">[\s\S]*$/, "\n");
    // sources: what the master cites between this lesson's first heading and the next lesson's
    const from = M.html.indexOf(`id="${L.headings[0]}"`);
    const next = plan.lessons[i + 1]?.chapter === L.chapter ? M.html.indexOf(`id="${plan.lessons[i + 1].headings[0]}"`) : M.html.search(/<h2 id="phy\d+-key"/);
    const cited = [...new Set([...M.html.slice(from, next).matchAll(/href="#ref-(\d+)"/g)].map((m) => m[1]))];
    if (cited.length) html = html.trimEnd() + `\n<section class="refs"><h2 id="pl${L.slot.slice(2)}-refs">Sources</h2>\n<ol>\n${cited.map((n) => `<li>${M.refs.get(n)}</li>`).join("\n")}\n</ol></section>\n`;
    fs.writeFileSync(file, html);
    const body = html.replace(/<section class="refs">[\s\S]*$/, "");
    title = body.match(/^<!--title: (.+?)-->/)?.[1].trim() ?? title;
    words = strip(body.replace(/<table>[\s\S]*?<\/table>/g, " ")).split(" ").filter(Boolean).length;
    const key = `pl${L.slot.slice(2)}-key`;
    const hs = [...body.matchAll(/<h([23]) id="([^"]+)">([\s\S]*?)<\/h\1>/g)].filter((m) => m[2] !== key);
    const h3 = hs.filter((m) => m[1] === "3").map((m) => strip(m[3]));
    covers = (h3.length > 1 ? h3 : hs.map((m) => strip(m[3]))).join(", ");
    heads = new Set([...body.matchAll(/<h[234] id="([^"]+)"/g)].map((m) => m[1]));
    written++;
  }

  // questions: the nearest heading at or before the question's own that the lesson kept
  const qs = M.quiz.filter((q) => L.questions.includes(q.id) && !(q.id in dropped)).map((q) => {
    let at = L.headings.indexOf(q.ref);
    while (at > 0 && !heads.has(L.headings[at])) at--;
    return { ...q, ref: heads.has(L.headings[at]) ? L.headings[at] : [...heads][0] };
  });
  fs.writeFileSync(path.join(DIR, "quiz", `${L.slot}.json`), JSON.stringify({ slot: L.slot, questions: qs }, null, 1) + "\n");
  questions += qs.length;

  out.push({
    slot: L.slot,
    num: L.lesson,
    module: L.module,
    title,
    sections,
    words,
    questions: qs.length,
    covers: covers.length > 220 ? covers.slice(0, covers.lastIndexOf(",", 217)) + ", …" : covers,
    ready,
  });
}
fs.writeFileSync(path.join(DIR, "chapters.json"), JSON.stringify(out, null, 1) + "\n");
console.log(`chapters.json: ${written} of ${out.length} lessons written · ${questions} questions (${Object.keys(dropped).length} dropped)`);

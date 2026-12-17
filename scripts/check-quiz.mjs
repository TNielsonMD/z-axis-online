// Checks quiz files in content/quiz against the papers they came from.
//   node scripts/check-quiz.mjs [SLOTS]     (no slots: every file)
// Needs .cache/quiz-src (made by the export step) for section ids and figure keys.
import fs from "node:fs";
import path from "node:path";

const DIR = "content/quiz";
const SRC = ".cache/quiz-src";
const KINDS = new Set(["image-dx", "image-finding", "image-association", "image-pattern", "image-next", "hotspot", "concept", "management", "physics", "pitfall"]);
const want = (words) => (words < 2500 ? 10 : words <= 4500 ? 12 : 15);

const args = process.argv.slice(2);
const slots = args.length ? args : fs.readdirSync(DIR).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)).sort();
let bad = 0;
for (const slot of slots) {
  const errs = [];
  const md = fs.readFileSync(path.join(SRC, `${slot}.md`), "utf8");
  const words = Number(md.match(/· (\d+) words/)?.[1] || 0);
  const ids = new Set([...md.matchAll(/^#+ \[([^\]]+)\]/gm)].map((m) => m[1]));
  const keys = new Set([...md.matchAll(/key=(\S+)/g)].map((m) => m[1]));
  let q;
  try {
    q = JSON.parse(fs.readFileSync(path.join(DIR, `${slot}.json`), "utf8"));
  } catch (e) {
    console.log(`${slot}: ${e.message}`);
    bad++;
    continue;
  }
  if (q.slot !== slot) errs.push(`slot is ${q.slot}`);
  const list = q.questions || [];
  const n = want(words);
  if (list.length < n || list.length > n + 1) errs.push(`${list.length} questions, want ${n}`);
  const frac = (a) => Array.isArray(a) && a.length === 4 && a.every((v) => typeof v === "number" && v >= 0 && v <= 1) && a[0] < a[2] && a[1] < a[3];
  let images = 0;
  list.forEach((x, i) => {
    const at = `Q${i + 1}`;
    if (!KINDS.has(x.kind)) errs.push(`${at} kind "${x.kind}"`);
    if (!x.stem || x.stem.length < 20) errs.push(`${at} stem too short`);
    if (!x.explain || x.explain.length < 60) errs.push(`${at} explanation too short`);
    if (!ids.has(x.ref)) errs.push(`${at} ref "${x.ref}" is not a section id`);
    const isImage = x.kind.startsWith("image") || x.kind === "hotspot";
    if (isImage) {
      images++;
      if (!x.image || !keys.has(x.image.src)) errs.push(`${at} image src "${x.image?.src}" is not one of this paper's figures`);
      else {
        if (x.image.crop != null && !frac(x.image.crop)) errs.push(`${at} crop must be [x0,y0,x1,y1] fractions`);
        if (!x.image.alt) errs.push(`${at} image needs alt text`);
      }
    } else if (x.image) errs.push(`${at} has an image but kind ${x.kind}`);
    if (x.kind === "hotspot") {
      if (!frac(x.spot)) errs.push(`${at} hotspot needs spot [x0,y0,x1,y1]`);
      if (x.options) errs.push(`${at} hotspot takes no options`);
    } else {
      if (!Array.isArray(x.options) || x.options.length < 4 || x.options.length > 5) errs.push(`${at} needs 4 or 5 options`);
      else {
        if (!Number.isInteger(x.answer) || x.answer < 0 || x.answer >= x.options.length) errs.push(`${at} answer index`);
        if (new Set(x.options.map((o) => o.toLowerCase().trim())).size !== x.options.length) errs.push(`${at} duplicate options`);
        if (x.options.some((o) => /\b(all|none) of the above\b/i.test(o))) errs.push(`${at} uses all/none of the above`);
      }
    }
  });
  const usable = keys.size;
  // Not an error: a paper's figures may all be diagrams, charts or photos too poor to ask about.
  const warn = usable >= 4 && images < Math.round(list.length * 0.4) ? ` (note: only ${images} image questions; paper has ${usable} figures)` : "";
  if (errs.length) {
    bad++;
    console.log(`${slot}: ${errs.join("; ")}`);
  } else console.log(`${slot}: ok (${list.length} questions, ${images} with images)${warn}`);
}
console.log(bad ? `\n${bad} file(s) need fixing` : `\nAll ${slots.length} good`);
process.exit(bad ? 1 : 0);

import { PHYS_DOMAINS } from "./plan";
import { makeBook, type BookChapter } from "./book";
import index from "../../content/physics/chapters.json";

/* The physics book: 89 short lessons that follow the AAPM Diagnostic Radiology Residents Physics Curriculum
   (Dec 2018), one a day, then a cumulative final on day 90. Each lesson is a 10–15 minute read rewritten
   from a slice of the 40 reviewed master chapters (content/physics/master/, LESSONS.md). The lessons, their
   diagrams and their question banks ship with the site (content/physics/, public/physics/img/); figures
   cut from the RadioGraphics papers are served by /api/img behind the passcode. chapters.json and the
   lesson quizzes are written by scripts/physics-meta.mjs. */

/** The day the book changed from 40 chapters to 89 lessons. A sprint begun before it restarts from this day. */
export const PHYS_EDITION = "2026-12-13";

type Entry = { slot: string; num: number; module: number; title: string; sections: string; words: number; questions: number; covers: string };

const MODULE = PHYS_DOMAINS.slice(0, 14).map(([n]) => n);

const chapters: BookChapter[] = (index as Entry[]).map((c) => ({
  slot: c.slot,
  domain: MODULE[c.module - 1],
  tag: `Lesson ${c.num}`,
  num: c.num,
  title: c.title,
  words: c.words,
  questions: c.questions,
  covers: c.covers,
  pages: "",
  journal: `Physics · Module ${c.module}`,
  meta: `Module ${c.module} · curriculum ${c.sections} · ${Math.ceil(c.questions / 2)}-question quiz`,
  byline: `ABR Core Physics, Lesson ${c.num}`,
}));

const htmlFiles = import.meta.glob<string>("/content/physics/*.html", { query: "?raw", import: "default" });
const quizFiles = import.meta.glob<{ slot: string; questions: never[] }>("/content/physics/quiz/*.json", { import: "default" });

export const PHYS_BOOK = makeBook({
  id: "phys",
  dir: "/content/physics",
  chapters,
  unit: "lesson",
  wpm: 150,
  tablesAside: true,
  domains: PHYS_DOMAINS.map(([n]) => n),
  final: {
    slot: "PFE1",
    domain: PHYS_DOMAINS[14][0],
    title: "Physics final exam",
    byline: "Day 90",
    label: "the physics book",
    why: "The other half of every lesson's questions, mixed together. Tutor mode: each answer is checked as you go.",
  },
  htmlFiles,
  quizFiles,
  finalIntro: (n) =>
    `<p>Every lesson's questions are split in half at the start of each round. One half was its end-of-lesson quiz; the other half is here, ${n} questions from all 89 lessons, mixed together.</p><p>It is tutor mode: each answer is checked as you go, with an explanation. Your answers are kept on this device, so you can stop and come back over several sittings. Finishing it marks day 90 done.</p>`,
});

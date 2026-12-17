import { SPRINT_DOMAINS } from "./plan";
import { makeBook, roundKey, addDays, type BookChapter } from "./book";

/* The NIS / RISC sprint: the two ABR study guides read one chapter a day (NIS first, then RISC),
   with a cumulative final exam on day 14. See book.ts for how chapters, quizzes and rounds work. */

type Chapter = {
  slot: string;
  guide: "NIS" | "RISC";
  num: number;
  title: string;
  /** PDF pages */
  pages: string;
  /** words of body text, for the reading time */
  words: number;
  /** questions in the bank; half go to the chapter quiz */
  questions: number;
  /** what the chapter covers, for the list and search */
  covers: string;
};

export const CHAPTERS: Chapter[] = [
  { slot: "NIS1", guide: "NIS", num: 1, title: "Core Elements of Professionalism", pages: "4–8", words: 1500, questions: 20, covers: "ABIM Physician Charter: 3 principles, 10 commitments; ACR Code of Ethics for radiology" },
  { slot: "NIS2", guide: "NIS", num: 2, title: "Core Concepts of Quality and Safety", pages: "9–19", words: 4500, questions: 40, covers: "IOM reports (To Err Is Human, Quality Chasm, Improving Diagnosis), human factors, human error, just culture, high reliability" },
  { slot: "NIS3", guide: "NIS", num: 3, title: "Practical Quality and Safety Applications in Healthcare", pages: "20–32", words: 4800, questions: 40, covers: "Daily management, PDSA and Lean/Six Sigma, Universal Protocol, sedation, hand hygiene, root cause analysis" },
  { slot: "NIS4", guide: "NIS", num: 4, title: "Practical Safety Applications in Radiology", pages: "33–58", words: 11000, questions: 80, covers: "MR safety: zones, screening, implants, pregnancy, burns, quench; iodinated and gadolinium contrast, reactions and treatment" },
  { slot: "NIS5", guide: "NIS", num: 5, title: "Reimbursement, Regulatory Compliance, and Legal Considerations in Radiology", pages: "59–68", words: 4700, questions: 40, covers: "Coding and billing, HIPAA, human subjects research, malpractice, communication of findings" },
  { slot: "NIS6", guide: "NIS", num: 6, title: "Core Concepts of Imaging Informatics", pages: "69–74", words: 2500, questions: 24, covers: "DICOM and HL7, the reading room, order-to-report workflow, data security, post-processing and AI" },
  { slot: "RISC1", guide: "RISC", num: 1, title: "Radiation Protection", pages: "5–8", words: 1100, questions: 20, covers: "ALARA program, radiation protection and audit programs, restricted and public areas, caution signs" },
  { slot: "RISC2", guide: "RISC", num: 2, title: "Radiation Biology", pages: "8–15", words: 2100, questions: 30, covers: "Radioactivity and half-life, absorbed dose, dose equivalent, effective dose, tissue reactions, stochastic risk" },
  { slot: "RISC3", guide: "RISC", num: 3, title: "Transport and Management of Radioactive Materials", pages: "15–21", words: 2400, questions: 30, covers: "Package labels and transport index, receiving shipments, sealed sources, exempt quantities, surveys, waste" },
  { slot: "RISC4", guide: "RISC", num: 4, title: "Regulatory Exposure Limits to Radioactive Materials", pages: "21–25", words: 1200, questions: 24, covers: "Occupational limits, minors, declared pregnant workers, the public and caregivers, embryo/fetus, dosimetry" },
  { slot: "RISC5", guide: "RISC", num: 5, title: "Radiopharmaceutical Administration", pages: "25–30", words: 2150, questions: 30, covers: "Dosage confirmation and labeling, the ±20% range, patient identity, fetal dose, breastfeeding, handling and shielding" },
  { slot: "RISC6", guide: "RISC", num: 6, title: "Administrative and Practice Regulations, Responsibilities and Training", pages: "30–44", words: 6300, questions: 60, covers: "NRC and Agreement States, RSO, AU, ANP, AMP, licenses, written directives, I-131 therapy and release, hot lab, generators" },
  { slot: "RISC7", guide: "RISC", num: 7, title: "Emergency Procedures, Accidents and Incidents, Special Circumstances", pages: "44–58", words: 3800, questions: 40, covers: "Medical events, major and minor spills, contamination limits, dirty bombs; appendices: instruments, radiopharmaceuticals, radionuclides" },
];

const htmlFiles = import.meta.glob<string>("/content/guide/*.html", { query: "?raw", import: "default" });
const quizFiles = import.meta.glob<{ slot: string; questions: never[] }>("/content/guide/quiz/*.json", { import: "default" });
const figSizes = import.meta.glob<Record<string, [number, number]>>("/content/guide/figsizes.json", { import: "default", eager: true });

/** Image sizes are written by scripts/crop-guide-figs.mjs; the reader needs them to fit figures to a page. */
function withSizes(html: string) {
  const sizes = Object.values(figSizes)[0] ?? {};
  return html.replace(/<img src="\/guide\/img\/([\w-]+)\.webp"/g, (all, name: string) => {
    const s = sizes[name];
    return s ? `${all} width="${s[0]}" height="${s[1]}"` : all;
  });
}

const chapters: BookChapter[] = CHAPTERS.map((c) => ({
  slot: c.slot,
  domain: c.guide,
  tag: `${c.guide} ${c.num}`,
  num: c.num,
  title: c.title,
  words: c.words,
  questions: c.questions,
  covers: c.covers,
  pages: c.pages,
  journal: c.guide === "NIS" ? "NIS Study Guide 2026" : "RISC Study Guide 2026",
  meta: `${c.guide} Study Guide 2026 · Chapter ${c.num} · pp. ${c.pages} · ${Math.ceil(c.questions / 2)}-question quiz`,
  byline: `Study Guide 2026, Chapter ${c.num}`,
}));

export const NIS_BOOK = makeBook({
  id: "nis",
  dir: "/content/guide",
  chapters,
  domains: SPRINT_DOMAINS.map(([n]) => n),
  final: {
    slot: "FIN1",
    domain: "Final exam",
    title: "NIS & RISC final exam",
    byline: "Day 14",
    label: "NIS and RISC",
    why: "The other half of every chapter's questions, mixed together. Tutor mode: each answer is checked as you go.",
  },
  htmlFiles,
  quizFiles,
  withSizes,
  finalIntro: (n) =>
    `<p>Every chapter's question bank is split in half at the start of each round. One half was its end-of-chapter quiz; the other half is here, ${n} questions from all 13 chapters, mixed together.</p><p>It is tutor mode: each answer is checked as you go, with an explanation. Your answers are kept on this device, so you can stop and come back. Finishing it marks day 14 done.</p>`,
});

export { roundKey, addDays };
export type { Sprint, GuideQuestion } from "./book";

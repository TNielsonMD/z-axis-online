import { addDays, layOut, type Article, type Catchup, type Day } from "./plan";

export { addDays };

/* A study "book" read one chapter a day with a cumulative final: the NIS / RISC sprint (guide.ts) and the
   physics book (physics.ts). Each chapter's question bank is split in half every round: one half is the
   end-of-chapter quiz, the other half goes into the final. A reset starts a new round, which re-splits
   the questions and clears that round's ticks and scores. Chapters and questions ship with the site. */

export type BookChapter = {
  slot: string;
  /** its section in the plan (a colour in COLOR) */
  domain: string;
  /** short tag for calendar cells and quiz references, e.g. "NIS 4" or "Ch 33" */
  tag: string;
  num: number;
  title: string;
  /** words of body text, for the reading time */
  words: number;
  /** questions in the bank; half go to the chapter quiz */
  questions: number;
  /** what the chapter covers, for the list and search */
  covers: string;
  /** the list row's source line, e.g. "NIS Study Guide 2026 · Chapter 4 · pp. 33–58" */
  journal: string;
  meta: string;
  /** the reader's byline, e.g. "Study Guide 2026, Chapter 4" */
  byline: string;
  pages?: string;
};

type BankQuestion = { id: string; kind: string; topic?: string; stem: string; options: string[]; answer: number; explain: string; ref: string };

/** A question as the quiz shows it (same shape as /api/quiz serves, plus its topic). */
export type GuideQuestion = { kind: string; topic?: string; stem: string; options: string[]; answer: number; explain: string; ref: string; refTitle: string };

/** One sprint round: which pass this is, and the day it started. */
export type Sprint = { round: number; start: string; catchup?: Catchup };
/** Progress keys carry the round, so a reset leaves the old round's ticks and scores behind. */
export const roundKey = (slot: string, round: number) => `${slot}@${round}`;

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
/** Small seeded generator, so a round splits and orders the questions the same way on every device. */
function rng(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffle<T>(xs: T[], rand: () => number) {
  const out = [...xs];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const strip = (s: string) => s.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").trim();

/** Heading id to its text, for "Read it in the chapter: 4.1.1 Zoning and Screening". */
function headings(html: string) {
  const out: Record<string, { title: string; level: number }> = {};
  for (const m of html.matchAll(/<h([2-4]) id="([^"]+)"[^>]*>([\s\S]*?)<\/h\1>/g)) out[m[2]] = { title: strip(m[3]), level: Number(m[1]) };
  return out;
}

type Glob<T> = Record<string, () => Promise<T>>;

export type BookConfig = {
  id: string;
  /** directory of the chapter files, e.g. "/content/guide" */
  dir: string;
  chapters: BookChapter[];
  /** the sections in plan order, the final's last */
  domains: string[];
  final: { slot: string; domain: string; title: string; byline: string; why: string; label: string };
  htmlFiles: Glob<string>;
  quizFiles: Glob<{ slot: string; questions: BankQuestion[] }>;
  /** adds width and height to figures that need them (the NIS/RISC crops) */
  withSizes?: (html: string) => string;
  /** the final page's first paragraphs (HTML) */
  finalIntro: (count: number) => string;
  /** what one day's reading is called; "chapter" unless given */
  unit?: "chapter" | "lesson";
  /** reading speed for the time estimates; 230 unless given (dense physics reads slower) */
  wpm?: number;
  /** leave table cells out of the reading length: they are looked up, not read through */
  tablesAside?: boolean;
};

export type Book = ReturnType<typeof makeBook>;

/** Every book's final-exam slot, for rows and cells that show questions rather than minutes. */
export const FINAL_SLOTS = new Set<string>();

export function makeBook(cfg: BookConfig) {
  const { chapters, final } = cfg;
  const FINAL_SLOT = final.slot;
  FINAL_SLOTS.add(FINAL_SLOT);
  const DAYS = chapters.length + 1;
  const WPM = cfg.wpm ?? 230;
  const unit = cfg.unit ?? "chapter";
  const finalCount = chapters.reduce((a, c) => a + (c.questions - Math.ceil(c.questions / 2)), 0);
  const chapterOf = (slot: string) => chapters.find((c) => c.slot === slot);

  /** Chapters as plan articles, so the calendar, list, search and reader treat them like papers. */
  const ARTICLES: Article[] = [
    ...chapters.map((c) => ({
      slot: c.slot,
      domain: c.domain,
      title: c.title,
      url: "",
      journal: c.journal,
      year: "2026",
      topic: c.tag,
      why: c.covers,
      pages: c.pages ?? "",
      figs: 0,
      min: Math.round((c.words / WPM) * 2) / 2,
      meta: c.meta,
    })),
    {
      slot: FINAL_SLOT,
      domain: final.domain,
      title: final.title,
      url: "",
      journal: "Cumulative",
      year: "2026",
      topic: `final exam, all ${unit}s`,
      why: final.why,
      pages: "",
      figs: 0,
      min: finalCount,
      meta: `All ${chapters.length} ${unit}s · ${finalCount} questions`,
    },
  ];
  const BY_DOMAIN: Record<string, Article[]> = {};
  for (const a of ARTICLES) (BY_DOMAIN[a.domain] ??= []).push(a);
  const isSlot = (slot: string) => ARTICLES.some((a) => a.slot === slot);

  /** One chapter a day, then the final. No rest days; after a catch-up the unread ones run on from that day. */
  function buildSprint(start: string, catchup: Catchup | null = null): Day[] {
    return layOut(ARTICLES.map((_, i) => ({ date: addDays(start, i), rest: false })), ARTICLES, catchup);
  }

  const htmlCache = new Map<string, Promise<string>>();
  function loadHtml(slot: string) {
    let p = htmlCache.get(slot);
    if (!p) {
      const f = cfg.htmlFiles[`${cfg.dir}/${slot}.html`];
      p = f ? f().then((h) => (cfg.withSizes ? cfg.withSizes(h) : h)) : Promise.reject(new Error("missing"));
      p.catch(() => htmlCache.delete(slot));
      htmlCache.set(slot, p);
    }
    return p;
  }
  async function loadBank(slot: string) {
    const f = cfg.quizFiles[`${cfg.dir}/quiz/${slot}.json`];
    return f ? (await f()).questions : [];
  }

  /** A chapter in the shape the reader takes from /api/article. */
  async function loadArticle(slot: string) {
    if (slot === FINAL_SLOT) return finalPage();
    const c = chapterOf(slot);
    if (!c) throw new Error("not a chapter");
    const html = await loadHtml(slot);
    const toc = Object.entries(headings(html)).map(([id, h]) => ({ id, title: h.title, level: h.level }));
    const body = html.replace(/<section class="refs">[\s\S]*$/, "").replace(/<!--[\s\S]*?-->/g, " ");
    const words = (cfg.tablesAside ? body.replace(/<table>[\s\S]*?<\/table>/g, " ") : body).replace(/<[^>]+>/g, " ").split(/\s+/).filter(Boolean).length;
    return {
      slot,
      title: c.title,
      html,
      words,
      wpm: WPM,
      meta: { authors: [], journal: c.byline, year: "", doi: "", license: "", url: "", figures: (html.match(/<figure class="fig"/g) ?? []).length, toc },
    };
  }

  /** The final exam's "paper": what is in it, chapter by chapter. Its quiz links land on these headings. */
  function finalPage() {
    const html =
      `<section><h2 id="ch-intro">How the final works</h2>${cfg.finalIntro(finalCount)}</section>` +
      chapters
        .map((c) => `<section><h2 id="ch-${c.slot}">${c.tag} · ${c.title}</h2><p>${c.covers}.</p><p>${c.questions - Math.ceil(c.questions / 2)} questions in the final. Open the ${unit} from the plan to read it again.</p></section>`)
        .join("");
    return {
      slot: FINAL_SLOT,
      title: final.title.replace(/&/g, "&amp;"),
      html,
      words: 0,
      meta: { authors: [], journal: final.byline, year: "", doi: "", license: "", url: "", figures: 0, toc: [{ id: "ch-intro", title: "How the final works", level: 2 }, ...chapters.map((c) => ({ id: `ch-${c.slot}`, title: `${c.tag} · ${c.title}`, level: 2 }))] },
    };
  }

  /** Splits one chapter's bank for a round: [chapter quiz half, final half], options shuffled. */
  async function splitChapter(slot: string, round: number, forFinal: boolean): Promise<GuideQuestion[]> {
    const c = chapterOf(slot)!;
    const [bank, html] = await Promise.all([loadBank(slot), loadHtml(slot).catch(() => "")]);
    const heads = headings(html);
    const rand = rng(hash(`${slot}:${round}`));
    const order = shuffle(bank, rand);
    const half = Math.ceil(order.length / 2);
    const mine = forFinal ? order.slice(half) : order.slice(0, half);
    return mine.map((q) => {
      const r2 = rng(hash(`${q.id}:${round}`));
      const perm = shuffle(q.options.map((_, i) => i), r2);
      const title = heads[q.ref]?.title ?? "";
      return {
        kind: q.kind,
        topic: q.topic,
        stem: q.stem,
        options: perm.map((i) => q.options[i]),
        answer: perm.indexOf(q.answer),
        explain: q.explain,
        ref: forFinal ? `ch-${slot}` : q.ref,
        refTitle: forFinal ? `${c.tag}${title ? `, ${title}` : ""}` : title,
      };
    });
  }

  /** This round's end-of-chapter quiz, or the final (every chapter's other half, mixed). */
  async function loadQuiz(slot: string, round: number): Promise<GuideQuestion[] | null> {
    if (slot === FINAL_SLOT) {
      const all = (await Promise.all(chapters.map((c) => splitChapter(c.slot, round, true)))).flat();
      return all.length ? shuffle(all, rng(hash(`${cfg.id}-final:${round}`))) : null;
    }
    if (!chapterOf(slot)) return null;
    const qs = await splitChapter(slot, round, false);
    return qs.length ? qs : null;
  }

  function prefetch(slot: string) {
    if (chapterOf(slot)) void loadHtml(slot).catch(() => {});
  }

  return { id: cfg.id, unit, WPM, CHAPTERS: chapters, FINAL_SLOT, DAYS, ORDER: cfg.domains, ARTICLES, BY_DOMAIN, finalCount, final, isSlot, chapterOf, buildSprint, loadArticle, loadQuiz, prefetch };
}

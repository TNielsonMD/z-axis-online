import { authHeaders } from "@/lib/sync";
import { NIS_BOOK } from "@/lib/guide";
import { PHYS_BOOK } from "@/lib/physics";

/** The study book a slot belongs to (NIS/RISC or physics), or undefined for a paper. */
export const bookOf = (slot: string) => [NIS_BOOK, PHYS_BOOK].find((b) => b.isSlot(slot));

/** What /api/article returns. `html` is clean, trusted markup made by scripts/ingest-papers.mjs. */
export type Article = {
  slot: string;
  title: string;
  html: string;
  words: number;
  /** reading speed for this text's time estimates, when it isn't the reader's usual one */
  wpm?: number;
  meta: {
    authors: string[];
    journal: string;
    year: string;
    doi: string;
    license: string;
    url: string;
    figures: number;
    toc: { id: string; title: string; level: number }[];
  };
};

export class ArticleError extends Error {
  /** status 0 = the request never got an answer; `unset` = this copy of the site has no library connected */
  constructor(public status: number, public unset = false) {
    super(status === 404 ? "not imported" : status === 401 ? "locked" : "unavailable");
  }
}

const articles = new Map<string, Promise<Article>>();

/** Fetches a paper once per visit. Hovering a title starts it, so the reader usually opens with the text already here. */
export function loadArticle(slot: string): Promise<Article> {
  let p = articles.get(slot);
  const book = bookOf(slot);
  if (!p && book) {
    // Study-book chapters ship with the site; nothing to fetch from the library.
    p = book.loadArticle(slot).catch(() => {
      throw new ArticleError(404);
    });
    articles.set(slot, p);
  }
  if (!p) {
    p = fetch(`/api/article?slot=${encodeURIComponent(slot)}`, { headers: authHeaders() }).then(async (res) => {
      if (!res.ok) {
        const body = res.status === 503 ? ((await res.json().catch(() => null)) as { configured?: boolean } | null) : null;
        throw new ArticleError(res.status, body?.configured === false);
      }
      return (await res.json()) as Article;
    });
    p.catch(() => articles.delete(slot));
    articles.set(slot, p);
  }
  return p;
}

type ReaderModule = typeof import("./Reader");
let mod: Promise<ReaderModule> | null = null;
/** The reader's code and fonts load on first use, never with the plan page. */
export const loadReader = () => (mod ??= import("./Reader"));

/** Loads the reader, its typeface and these papers in the background, so the first open is quick even on a phone,
    where there is no hover to start it early. Skipped when the browser asks to save data. */
export function warmReader(slots: string[]) {
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  if (conn?.saveData) return;
  void loadReader()
    .then(() => Promise.all([document.fonts.load('16px "Literata Variable"'), document.fonts.load('italic 16px "Literata Variable"')]))
    .catch(() => {});
  for (const s of slots) prefetch(s);
}

export function prefetch(slot: string) {
  void loadReader();
  const book = bookOf(slot);
  if (book) return book.prefetch(slot);
  void loadArticle(slot).catch(() => {});
}

/** #read/SLOT opens a paper, #quiz/SLOT opens its quiz. */
export const routeFromHash = () => {
  const m = /^#(read|quiz)\/([A-Za-z]{1,4}\d{1,3})$/.exec(window.location.hash);
  return m ? { slot: m[2].toUpperCase(), quiz: m[1] === "quiz" } : null;
};
export const slotFromHash = () => routeFromHash()?.slot ?? null;

/** One question as /api/quiz serves it: options already shuffled, `answer` the index of the right one. */
export type Question = {
  kind: string;
  stem: string;
  img?: { k: string; w: number; h: number; alt: string };
  options?: string[];
  answer?: number;
  /** hot spot: the box to click, as fractions of the image */
  spot?: [number, number, number, number];
  explain: string;
  ref: string;
  refTitle: string;
  /** header label for study-guide questions, e.g. "MR Safety" */
  topic?: string;
};

const quizzes = new Map<string, Promise<Question[] | null>>();
/** A paper's quiz, or null when it has none yet. Study-guide quizzes depend on the sprint round. */
export function loadQuiz(slot: string, round = 0): Promise<Question[] | null> {
  const book = bookOf(slot);
  if (book) {
    const key = `${slot}@${round}`;
    let g = quizzes.get(key);
    if (!g) {
      g = book.loadQuiz(slot, round);
      g.catch(() => quizzes.delete(key));
      quizzes.set(key, g);
    }
    return g;
  }
  let p = quizzes.get(slot);
  if (!p) {
    p = fetch(`/api/quiz?slot=${encodeURIComponent(slot)}`, { headers: authHeaders() }).then(async (res) => {
      if (res.status === 404) return null;
      if (!res.ok) throw new ArticleError(res.status);
      return ((await res.json()) as { questions: Question[] }).questions;
    });
    p.catch(() => quizzes.delete(slot));
    quizzes.set(slot, p);
  }
  return p;
}

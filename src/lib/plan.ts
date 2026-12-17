import raw from "../../data/plan.json";

export type RawDay = {
  day: number;
  date: string;
  dow: string;
  sunday: boolean;
  code?: string;
  domain?: string;
  slot?: string;
  topic?: string;
  title?: string;
  journal?: string;
  year?: string;
  url?: string;
  doi?: string;
  pmcid?: string;
  pages?: string;
  figs?: number;
  min?: number;
  why?: string;
  alt?: string;
};

export type Article = Required<Pick<RawDay, "slot" | "domain" | "title" | "url" | "journal" | "year" | "topic" | "why">> & {
  pages: string;
  figs: number;
  min: number;
  /** replaces the journal, pages and figures line in the list (study-guide chapters) */
  meta?: string;
};

/** One calendar day after the domain order has been applied. */
export type Day = {
  day: number;
  date: string;
  dow: string;
  sunday: boolean;
  /** Domain block this day sits in (Sundays inherit the block around them). */
  section: string;
  article?: Article;
};

export const DOMAINS: [string, string][] = [
  ["Breast", "#d64f8a"],
  ["Cardiovascular", "#d2452f"],
  ["GI", "#c98a12"],
  ["GU", "#8b9a1c"],
  ["IR", "#2f9e5b"],
  ["MSK", "#17958f"],
  ["Neuro", "#2b7bd0"],
  ["Nuclear", "#5b5fd6"],
  ["Peds", "#9a4fd0"],
  ["RISC/physics", "#7d6a58"],
  ["Thoracic", "#3f8fb0"],
  ["Ultrasound", "#c0663a"],
];
/** The NIS / RISC sprint's sections (see guide.ts). */
export const SPRINT_DOMAINS: [string, string][] = [
  ["NIS", "#2b8fd6"],
  ["RISC", "#d4762c"],
  ["Final exam", "#b0428f"],
];
/** The physics book's sections: the 14 curriculum modules, then the final (see physics.ts). */
export const PHYS_DOMAINS: [string, string][] = [
  ["1 · Basic science", "#6b7f99"],
  ["2 · Interactions", "#3f8fb0"],
  ["3 · Units", "#17958f"],
  ["4 · X-ray production", "#c98a12"],
  ["5 · Imaging & informatics", "#8b9a1c"],
  ["6 · Radiobiology", "#d2452f"],
  ["7 · Protection", "#b5652e"],
  ["8 · Radiography", "#7d6a58"],
  ["9 · Mammography", "#d64f8a"],
  ["10 · Fluoroscopy", "#2f9e5b"],
  ["11 · CT", "#2b7bd0"],
  ["12 · Ultrasound", "#c0663a"],
  ["13 · MRI", "#5b5fd6"],
  ["14 · Nuclear medicine", "#9a4fd0"],
  ["Physics final", "#b0428f"],
];
export const COLOR: Record<string, string> = Object.fromEntries([...DOMAINS, ...SPRINT_DOMAINS, ...PHYS_DOMAINS]);
export const DEFAULT_ORDER = DOMAINS.map(([name]) => name);
const CORE = new Set(DEFAULT_ORDER);
export const EXAM_DATE = "2027-06-08";

const RAW = raw as RawDay[];

/** Articles grouped by domain, in their original reading order. */
export const ARTICLES_BY_DOMAIN: Record<string, Article[]> = {};
for (const d of RAW) {
  if (!d.slot || !d.domain) continue;
  (ARTICLES_BY_DOMAIN[d.domain] ??= []).push({
    slot: d.slot,
    domain: d.domain,
    title: d.title ?? "",
    url: d.url ?? "",
    journal: d.journal ?? "",
    year: d.year ?? "",
    topic: d.topic ?? "",
    why: d.why ?? "",
    pages: d.pages ?? "",
    figs: d.figs ?? 0,
    min: d.min ?? 0,
  });
}
export const ALL_ARTICLES = DEFAULT_ORDER.flatMap((name) => ARTICLES_BY_DOMAIN[name] ?? []);

/** Slot id for each original day number, used to migrate old day-keyed progress. */
export const SLOT_BY_ORIGINAL_DAY: Record<string, string> = Object.fromEntries(
  RAW.filter((d) => d.slot).map((d) => [String(d.day), d.slot!]),
);

/** Keep a saved order valid: known domains only, each once, any missing ones appended. */
export function normalizeOrder(order: unknown): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  if (Array.isArray(order)) {
    for (const name of order) {
      if (typeof name === "string" && CORE.has(name) && !seen.has(name)) {
        seen.add(name);
        out.push(name);
      }
    }
  }
  for (const name of DEFAULT_ORDER) if (!seen.has(name)) out.push(name);
  return out;
}

/** A catch-up: on the day `at` the unread items moved to that day onward. `kept` is what had been read by then. */
export type Catchup = { at: string; kept: string[] };

/**
 * Lays a plan's items over its calendar, one a day in order, skipping rest days (the core plan's Sundays).
 * After a catch-up the days before it hold what had been read, and the unread items run from that day on.
 * Any that no longer fit take the nearest rest days first, then days added past the end.
 */
export function layOut(cal: { date: string; rest: boolean }[], queue: Article[], catchup: Catchup | null): Day[] {
  const days = cal.map((d) => ({ ...d, article: undefined as Article | undefined }));
  const add = (rest: boolean) => {
    const last = days[days.length - 1].date;
    days.push({ date: addDays(last, 1), rest, article: undefined });
    return days[days.length - 1];
  };
  if (!catchup) {
    let next = 0;
    for (const d of days) if (!d.rest && next < queue.length) d.article = queue[next++];
    while (next < queue.length) add(false).article = queue[next++];
  } else {
    const { at } = catchup;
    const keptSet = new Set(catchup.kept);
    const kept = queue.filter((a) => keptSet.has(a.slot));
    const todo = queue.filter((a) => !keptSet.has(a.slot));
    // A plan that ended before the catch-up gets empty days up to it.
    while (addDays(days[days.length - 1].date, 1) < at) add(true);
    const past = days.filter((d) => d.date < at);
    const future = days.filter((d) => d.date >= at);
    // Read items: the past reading days in order, then the past rest days.
    const spare = [...kept];
    for (const d of past) if (!d.rest && spare.length) d.article = spare.shift();
    for (const d of past) if (d.rest && !d.article && spare.length) d.article = spare.shift();
    // Unread items: from the catch-up day on. The overflow takes the nearest rest days.
    let over = todo.length - future.filter((d) => !d.rest).length;
    let next = 0;
    for (const d of future) {
      if (next >= todo.length) break;
      if (d.rest && over <= 0) continue;
      if (d.rest) over--;
      d.article = todo[next++];
    }
    while (next < todo.length) add(false).article = todo[next++];
    // Anything read further ahead than the past has room for sits on the free days at the end.
    for (const d of future) if (!d.rest && !d.article && spare.length) d.article = spare.shift();
    while (spare.length) add(false).article = spare.shift();
  }
  let section = queue[0]?.domain ?? "";
  return days.map((d, i) => {
    if (d.article) section = d.article.domain;
    return { day: i + 1, date: d.date, dow: parseISO(d.date).toLocaleDateString("en-US", { weekday: "short" }), sunday: !d.article, section, article: d.article };
  });
}

const CORE_CAL = RAW.map((d) => ({ date: d.date, rest: !!d.sunday }));

/** Lay the articles over the fixed calendar: Sundays stay catch-up days, weekdays take articles in section order. */
export function buildSchedule(order: string[], catchup: Catchup | null = null): Day[] {
  return layOut(CORE_CAL, order.flatMap((name) => ARTICLES_BY_DOMAIN[name] ?? []), catchup);
}

const pad = (n: number) => String(n).padStart(2, "0");
export function localISO(date = new Date()) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
export function parseISO(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}
/** A section's name as the page shows it: physics modules say "Module 2 · Interactions" rather than a bare number, and
    the core plan's physics papers don't read like the NIS / RISC and Physics plans. The data keeps its own keys. */
export function sectionName(s: string) {
  if (/^\d+ · /.test(s)) return `Module ${s}`;
  if (s === "RISC/physics") return "RISC & physics papers";
  return s;
}

export function addDays(iso: string, n: number) {
  const d = parseISO(iso);
  d.setDate(d.getDate() + n);
  return localISO(d);
}

export function fmtShort(iso: string) {
  return parseISO(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

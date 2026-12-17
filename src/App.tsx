import { lazy, memo, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import CipherReveal from "@/components/react-bits/cipher-reveal";
import { Alert02Icon, BookOpen01Icon, Calendar03Icon, CalendarSyncIcon, CheckmarkCircle02Icon, Clock01Icon, RefreshIcon } from "@hugeicons/core-free-icons";
import { StatCards, type Stat } from "@/components/blocks/stat-cards";
import { AppDialog } from "@/components/blocks/app-dialog";
import { Segmented } from "@/components/blocks/segmented";
import ShinyText from "@/components/ShinyText";
import SwipeToast from "@/components/SwipeToast";
import { ALL_ARTICLES, ARTICLES_BY_DOMAIN, COLOR, EXAM_DATE, buildSchedule, fmtShort, localISO, parseISO, sectionName, type Catchup, type Day } from "@/lib/plan";
import { NIS_BOOK } from "@/lib/guide";
import { PHYS_BOOK, PHYS_EDITION } from "@/lib/physics";
import { FINAL_SLOTS, addDays, roundKey, type Book } from "@/lib/book";
import { usePlanState } from "@/lib/sync";
import { introNow } from "@/lib/intro";
import { useTheme, type Theme } from "@/lib/theme";
import { Calendar } from "@/ui/Calendar";
import { Sections } from "@/ui/Sections";
import { Row, TitleArrow, WorkList } from "@/ui/WorkList";
import { Find, type FindPlan } from "@/ui/Find";
import { Unlock } from "@/ui/Unlock";
import { FillButton, SyncNote, ThemeSwitch, Tick } from "@/ui/bits";
import { bookOf, loadReader, prefetch, routeFromHash, warmReader } from "@/reader/load";

type ReaderComponent = ComponentType<React.ComponentProps<Awaited<ReturnType<typeof loadReader>>["default"]>>;

/** Runs a DOM update inside a View Transition when the browser has them; the reader's open and close use it. */
function readerTransition(update: () => void) {
  const doc = document as Document & { startViewTransition?: (cb: () => void) => { finished: Promise<void>; ready: Promise<void> } };
  if (!doc.startViewTransition || reduceMotion()) {
    update();
    return null;
  }
  document.documentElement.classList.add("vt-read");
  const vt = doc.startViewTransition(update);
  vt.ready.catch(() => {}); // skipped when another transition (a view cross-fade) starts on top: the update still runs
  vt.finished.finally(() => document.documentElement.classList.remove("vt-read"));
  return vt;
}

/* The WebGL background is not needed for first paint: load it after the page is up. */
const Iridescence = lazy(() => import("@/components/Iridescence"));
function useAfterFirstPaint() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const go = () => setReady(true);
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
    if (w.requestIdleCallback) w.requestIdleCallback(go, { timeout: 600 });
    else window.setTimeout(go, 200);
  }, []);
  return ready;
}

const APP_NAME = "Z-Axis";
const COLLAPSE_KEY = "abr-collapsed";
const MODE_KEY = "abr-mode";
type Mode = "core" | "nis" | "phys";
/** Which plan a paper or chapter belongs to. */
const planOfSlot = (slot: string): Mode => {
  const b = bookOf(slot);
  return b === NIS_BOOK ? "nis" : b === PHYS_BOOK ? "phys" : "core";
};
const BOOKS: Record<Exclude<Mode, "core">, Book> = { nis: NIS_BOOK, phys: PHYS_BOOK };
/** The mode switch: each mode's name, its button label and what the button says it does. */
const MODES: { m: Mode; label: string; title: string }[] = [
  { m: "core", label: "Core", title: "Core radiology: the 182-day reading plan" },
  { m: "nis", label: "NIS/RISC", title: "NIS / RISC: the 14-day sprint" },
  { m: "phys", label: "Physics", title: "Physics: the 90-day book" },
];
const examMonth = parseISO(EXAM_DATE).toLocaleDateString(undefined, { month: "short", year: "numeric" });
type View = "today" | "plan";
const viewFromHash = (): View | null => (window.location.hash === "#plan" ? "plan" : window.location.hash === "#today" ? "today" : null);
/** Swaps what's on screen inside a view transition (the plans' cross-fade); a hidden tab or reduced motion just swaps. */
function crossFade(update: () => void) {
  const doc = document as Document & { startViewTransition?: (cb: () => void) => { ready: Promise<void> } };
  if (doc.startViewTransition && !reduceMotion() && document.visibilityState === "visible") doc.startViewTransition(() => flushSync(update)).ready.catch(() => {});
  else update();
}
const reduceMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/* Background ramps, dark to light, from the page's own steel, graphite and violet. */
const BG_PALETTE: Record<Theme, string[]> = {
  dark: ["#121518", "#1b252d", "#2a4757", "#4a4f86"],
  light: ["#c3ccd3", "#d3dbe1", "#b2cbd9", "#cfc8e3"],
};

type Toast = { id: number; title: string; description: string; color: string };


export default function App() {
  const { done, order, setDone, setOrder, status, unlock, notes, pos, setNote, setPos, quiz, setQuiz, sprint: nisSprint, setSprint: setNisSprint, psprint: savedPsprint, setPsprint, catchup, catchUp } = usePlanState();
  // The physics book became 89 lessons on PHYS_EDITION: a round begun on the old 40 chapters no longer counts, and the
  // book starts again at day 1 (in a new round) the next time it is opened.
  const psprint = savedPsprint && savedPsprint.start < PHYS_EDITION ? null : savedPsprint;
  /** slot to its latest quiz score, for the plan's rows */
  const scores = useMemo(() => {
    const out: Record<string, { s: number; n: number }> = {};
    for (const [k, e] of Object.entries(quiz)) if (e.v) out[k] = { s: e.v.s, n: e.v.n };
    return out;
  }, [quiz]);

  /* ---------- Core radiology, the NIS / RISC sprint or the physics book ---------- */
  const [mode, setModeState] = useState<Mode>(() => {
    const m = localStorage.getItem(MODE_KEY);
    return m === "nis" || m === "phys" ? m : "core";
  });
  const setMode = useCallback((m: Mode) => {
    localStorage.setItem(MODE_KEY, m);
    // The plans cross-fade; a skipped transition (hidden tab) still switches.
    crossFade(() => setModeState(m));
    window.scrollTo({ top: 0 });
  }, []);

  /* ---------- Today or Plan: #today / #plan, Today each time the app opens ---------- */
  const [view, setViewState] = useState<View>(() => viewFromHash() ?? "today");
  const viewRef = useRef(view);
  viewRef.current = view;
  const setView = useCallback((v: View) => {
    if (v === viewRef.current) return;
    history.pushState({ view: v }, "", `#${v}`);
    crossFade(() => setViewState(v));
    window.scrollTo({ top: 0 });
  }, []);
  useEffect(() => {
    const onPop = () => {
      if (routeFromHash()) return; // the reader opening or closing over the view
      const v = viewFromHash() ?? "today";
      if (v !== viewRef.current) crossFade(() => setViewState(v));
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  /** the study book on show (NIS / RISC or physics), or null for the core plan */
  const book = mode === "core" ? null : BOOKS[mode];
  const nis = !!book;
  /** the page heading and tab title for the plan on show */
  const planTitle = mode === "nis" ? "NIS & RISC sprint" : mode === "phys" ? "ABR Core physics" : "ABR Core reading plan";
  const todayISO0 = localISO();
  const savedSprint = mode === "phys" ? psprint : nisSprint;
  const setSprint = mode === "phys" ? setPsprint : setNisSprint;
  // A book's sprint starts the first time it is opened, once the saved progress has loaded (so a second Mac doesn't restart it).
  useEffect(() => {
    if (book && !savedSprint && (status === "synced" || status === "local")) setSprint({ round: mode === "phys" && savedPsprint ? savedPsprint.round + 1 : 1, start: todayISO0 });
  }, [book, mode, savedSprint, savedPsprint, status, setSprint, todayISO0]);
  const sprint = savedSprint ?? { round: 1, start: todayISO0 };
  const round = sprint.round;
  /** each book's own round, for the reader, which may open a chapter of either */
  const roundOf = useCallback((b: Book) => (b === PHYS_BOOK ? psprint : nisSprint)?.round ?? 1, [psprint, nisSprint]);
  const nisSchedule = useMemo(() => (nisSprint ? NIS_BOOK.buildSprint(nisSprint.start, nisSprint.catchup) : null), [nisSprint]);
  const physSchedule = useMemo(() => (psprint ? PHYS_BOOK.buildSprint(psprint.start, psprint.catchup) : null), [psprint]);
  const sprintSchedule = useMemo(() => (book ? book.buildSprint(sprint.start, sprint.catchup) : null), [book, sprint.start, sprint.catchup]);
  /** this round's ticks and scores, keyed by plain chapter slot like the core plan's */
  const sprintDone = useMemo(() => {
    const out: Record<string, boolean> = {};
    for (const b of [NIS_BOOK, PHYS_BOOK]) {
      const r = roundOf(b);
      for (const a of b.ARTICLES) if (done[roundKey(a.slot, r)]) out[a.slot] = true;
    }
    return out;
  }, [done, roundOf]);
  const sprintScores = useMemo(() => {
    const out: Record<string, { s: number; n: number }> = {};
    if (!book) return out;
    for (const a of book.ARTICLES) {
      const v = quiz[roundKey(a.slot, round)]?.v;
      if (v) out[a.slot] = { s: v.s, n: v.n };
    }
    return out;
  }, [quiz, round, book]);
  const setSprintQuiz = useCallback(
    (slot: string, r: Parameters<typeof setQuiz>[1]) => {
      const b = bookOf(slot);
      if (b) setQuiz(roundKey(slot, roundOf(b)), r);
    },
    [setQuiz, roundOf],
  );
  const resetSprint = useCallback(() => {
    if (!book) return;
    // Unfinished quiz answers from this book's old round are dropped too.
    for (const k of Object.keys(localStorage)) if (k.startsWith("abr-quiz-progress:") && k.endsWith(`@${round}`) && book.isSlot(k.slice(18, -`@${round}`.length))) localStorage.removeItem(k);
    setSprint({ round: round + 1, start: localISO() });
    window.scrollTo({ top: 0, behavior: reduceMotion() ? "auto" : "smooth" });
  }, [round, setSprint, book]);
  // The passcode prompt opens by itself the first time the server asks for it; "Not now" keeps it closed.
  const [unlockOpen, setUnlockOpen] = useState(false);
  const askedRef = useRef(false);
  useEffect(() => {
    if (status === "locked" && !askedRef.current) {
      askedRef.current = true;
      setUnlockOpen(true);
    }
  }, [status]);
  const closeUnlock = useCallback(() => setUnlockOpen(false), []);
  const { theme, setTheme } = useTheme();
  const coreSchedule = useMemo(() => buildSchedule(order, catchup), [order, catchup]);
  const schedule = sprintSchedule ?? coreSchedule;
  const shownDone = nis ? sprintDone : done;
  const todayISO = localISO();
  /** every plan's today, for the tabs' badges and the Today view's other plans: today's day, the days left unticked, whether today is done */
  const planToday = useMemo(() => {
    const of = (sched: Day[] | null, d: Record<string, boolean>): PlanToday => {
      if (!sched) return { started: false, day: null, late: 0, done: false, end: "" };
      const day = sched.find((x) => x.date === todayISO) ?? null;
      const late = sched.filter((x) => x.article && x.date < todayISO && !d[x.article.slot]).length;
      return { started: true, day, late, done: !!day?.article && !!d[day.article.slot], end: sched[sched.length - 1].date };
    };
    return {
      core: of(coreSchedule, done),
      nis: of(nisSchedule, sprintDone),
      phys: of(physSchedule, sprintDone),
    } as Record<Mode, PlanToday>;
  }, [coreSchedule, done, sprintDone, nisSchedule, physSchedule, todayISO]);
  /** What "Catch up" would do to each plan that is behind: the new layout from today, and what that costs. */
  const catchPlan = useMemo(() => {
    const out: CatchMove[] = [];
    const add = (m: Mode, now: Day[] | null, arts: { slot: string }[], d: Record<string, boolean>, build: (c: Catchup) => Day[]) => {
      const late = planToday[m].late;
      if (!now || !late) return;
      const c: Catchup = { at: todayISO, kept: arts.filter((a) => d[a.slot]).map((a) => a.slot) };
      const next = build(c);
      const end = (s: Day[]) => [...s].reverse().find((x) => x.article)!.date;
      const sundays = (s: Day[]) => s.filter((x) => x.article && x.dow === "Sun" && x.date >= todayISO).length;
      out.push({ m, label: MODES.find((x) => x.m === m)!.label, late, catchup: c, from: end(now), to: end(next), sundays: m === "core" ? sundays(next) - sundays(now) : 0 });
    };
    add("core", coreSchedule, ALL_ARTICLES, done, (c) => buildSchedule(order, c));
    add("nis", nisSchedule, NIS_BOOK.ARTICLES, sprintDone, (c) => NIS_BOOK.buildSprint(nisSprint!.start, c));
    add("phys", physSchedule, PHYS_BOOK.ARTICLES, sprintDone, (c) => PHYS_BOOK.buildSprint(psprint!.start, c));
    return out;
  }, [planToday, todayISO, coreSchedule, nisSchedule, physSchedule, done, sprintDone, order, nisSprint, psprint]);
  const catchUpAll = useCallback(() => {
    const by = (m: Mode) => catchPlan.find((x) => x.m === m)?.catchup;
    const [core, n, p] = [by("core"), by("nis"), by("phys")];
    if (!core && !n && !p) return;
    catchUp({ core, sprint: n && nisSprint ? { ...nisSprint, catchup: n } : undefined, psprint: p && psprint ? { ...psprint, catchup: p } : undefined });
    const moved = catchPlan.reduce((a, x) => a + x.late, 0);
    setToast({ id: Date.now(), title: "Back on track", description: `${moved} ${moved === 1 ? "item" : "items"} rescheduled from today. Nothing is behind.`, color: "#2f9e5b" });
  }, [catchPlan, catchUp, nisSprint, psprint]);
  const todayIdx = useMemo(() => {
    const i = schedule.findIndex((d) => d.date === todayISO);
    if (i >= 0) return i;
    return todayISO < schedule[0].date ? 0 : schedule.length - 1;
  }, [schedule, todayISO]);
  const inPlan = schedule[todayIdx]?.date === todayISO;
  // For the "done for today" card: the oldest unticked past day first, then the next unticked one after today.
  const late = useMemo(() => schedule.filter((d) => d.article && d.date < todayISO && !shownDone[d.article.slot]), [schedule, todayISO, shownDone]);
  const ahead = useMemo(() => schedule.slice(todayIdx + 1).find((d) => d.article && !shownDone[d.article.slot]), [schedule, todayIdx, shownDone]);

  const [domain, setDomain] = useState<string | null>(null);
  useEffect(() => setDomain(null), [mode]);
  const [hideDone, setHideDone] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(COLLAPSE_KEY) || "[]"));
    } catch {
      return new Set();
    }
  });
  const [flash, setFlash] = useState<number | null>(null);
  const [justSigned, setJustSigned] = useState<string | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const signTimer = useRef(0);
  const doneRef = useRef(done);
  doneRef.current = done;
  const bgReady = useAfterFirstPaint();
  const searchRef = useRef<HTMLInputElement>(null);

  /* ---------- the reader: #read/SLOT opens it, Back closes it ---------- */
  const [reading, setReading] = useState<string | null>(null);
  /** opened at its quiz (#quiz/SLOT) rather than its first page */
  const [quizFirst, setQuizFirst] = useState(false);
  /** opened from a "Continue" link: the reader starts where you stopped */
  const [resumeFirst, setResumeFirst] = useState(false);
  const [ReaderView, setReaderView] = useState<ReaderComponent | null>(null);
  const readingRef = useRef(reading);
  readingRef.current = reading;
  const fromRef = useRef<HTMLElement | null>(null);
  const pushedRef = useRef(false);

  useLayoutEffect(() => {
    document.documentElement.classList.toggle("reading", !!reading);
  }, [reading]);

  const ensureReader = useCallback(async () => {
    const mod = await loadReader();
    flushSync(() => setReaderView(() => mod.default as ReaderComponent));
  }, []);

  const showReader = useCallback(
    async (slot: string, from: HTMLElement | null) => {
      try {
        await ensureReader();
      } catch {
        const url = ALL_ARTICLES.find((a) => a.slot === slot)?.url;
        if (url) window.open(url, "_blank", "noopener");
        return;
      }
      fromRef.current = from;
      if (from) from.style.viewTransitionName = "reader-title";
      readerTransition(() => {
        if (from) from.style.viewTransitionName = "";
        flushSync(() => setReading(slot));
      });
    },
    [ensureReader],
  );

  const hideReader = useCallback(() => {
    const slot = readingRef.current;
    if (!slot) return;
    const from = fromRef.current;
    const target = from?.isConnected ? from : document.querySelector<HTMLElement>(`a[data-read="${slot}"] .ttl-text`);
    const vt = readerTransition(() => {
      flushSync(() => setReading(null));
      if (target) target.style.viewTransitionName = "reader-title";
      // Back on the plan, keyboard focus returns to the article that was open.
      target?.closest("a")?.focus({ preventScroll: true });
    });
    const clear = () => {
      if (target) target.style.viewTransitionName = "";
    };
    if (vt) vt.finished.finally(clear);
    else clear();
  }, []);

  /** A paper opened from a link (not from the page): closing it shows its row in its own plan. */
  const deepRef = useRef<string | null>(null);
  const showDeepRef = useRef<(slot: string) => void>(() => {});
  const closeReader = useCallback(() => {
    if (pushedRef.current) {
      pushedRef.current = false;
      history.back();
    } else {
      const s = readingRef.current;
      history.replaceState(null, "", window.location.pathname + window.location.search + (viewRef.current === "plan" ? "#plan" : ""));
      hideReader();
      if (s && s === deepRef.current) {
        deepRef.current = null;
        window.setTimeout(() => showDeepRef.current(s), 360);
      }
    }
  }, [hideReader]);

  useEffect(() => {
    const first = routeFromHash();
    if (first) {
      // Opened from a link: the plan behind the reader is the paper's own, and closing it finds its row.
      deepRef.current = first.slot;
      setMode(planOfSlot(first.slot));
      setQuizFirst(first.quiz);
      void ensureReader().then(() => setReading(first.slot), () => {});
    }
    const onPop = () => {
      const r = routeFromHash();
      const s = r?.slot ?? null;
      if (r && s !== readingRef.current) {
        setQuizFirst(r.quiz);
        setResumeFirst(false);
        void showReader(r.slot, null);
      }
      else if (!s && readingRef.current) {
        pushedRef.current = false;
        hideReader();
      }
    };
    // Any title link marked data-read opens the reader; ⌘/Ctrl/middle click keep their usual meaning.
    const onClick = (e: MouseEvent) => {
      const a = (e.target as HTMLElement).closest<HTMLAnchorElement>("a[data-read]");
      if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      const slot = a.dataset.read!;
      const toQuiz = a.dataset.quiz != null;
      setQuizFirst(toQuiz);
      setResumeFirst(a.dataset.resume != null);
      history.pushState({ read: slot }, "", `#${toQuiz ? "quiz" : "read"}/${slot}`);
      pushedRef.current = true;
      void showReader(slot, a.querySelector<HTMLElement>(".ttl-text") ?? a);
    };
    const onOver = (e: PointerEvent | FocusEvent) => {
      const a = (e.target as HTMLElement | null)?.closest?.<HTMLAnchorElement>("a[data-read]");
      if (a) prefetch(a.dataset.read!);
    };
    window.addEventListener("popstate", onPop);
    document.addEventListener("click", onClick);
    document.addEventListener("pointerover", onOver);
    document.addEventListener("focusin", onOver);
    return () => {
      window.removeEventListener("popstate", onPop);
      document.removeEventListener("click", onClick);
      document.removeEventListener("pointerover", onOver);
      document.removeEventListener("focusin", onOver);
    };
  }, [ensureReader, showReader, hideReader]);

  const readingBook = reading ? bookOf(reading) : undefined;
  const readingGuide = !!readingBook;
  const readingArticle = reading ? (readingBook ? readingBook.ARTICLES : ALL_ARTICLES).find((a) => a.slot === reading) : undefined;

  // The tab names what's on screen: the quiz or the open paper, or the view and plan ("Today · Core", "Plan · Physics · Round 2").
  const [quizOn, setQuizOn] = useState(false);
  useEffect(() => {
    const plan = MODES.find((x) => x.m === mode)!.label;
    const pageTitle = readingArticle
      ? quizOn
        ? `Quiz · ${readingArticle.title}`
        : `${readingArticle.title} · Reader`
      : `${view === "plan" ? "Plan" : "Today"} · ${plan}${book ? ` · Round ${round}` : ""}`;
    document.title = `${pageTitle} · ${APP_NAME}`;
  }, [readingArticle, mode, view, book, round, quizOn]);

  useEffect(() => {
    localStorage.setItem(COLLAPSE_KEY, JSON.stringify([...collapsed]));
  }, [collapsed]);

  // ⌘K / Ctrl+K or "/" focuses search
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.documentElement.classList.contains("reading")) return;
      const typing = (e.target as HTMLElement)?.closest("input, textarea, select");
      if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !typing)) {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  /** Signing off a study: tick it, sweep its row and calendar cell, and celebrate a finished section. */
  const sign = useCallback(
    (slot: string, value: boolean) => {
      const b = bookOf(slot);
      const guide = !!b;
      const r = b ? roundOf(b) : 0;
      const key = guide ? roundKey(slot, r) : slot;
      setDone(key, value);
      if (!value) return;
      setJustSigned(slot);
      window.clearTimeout(signTimer.current);
      signTimer.current = window.setTimeout(() => setJustSigned(null), 1400);
      const art = (b ? b.ARTICLES : ALL_ARTICLES).find((a) => a.slot === slot);
      if (!art) return;
      if (b && slot === b.FINAL_SLOT) {
        setToast({ id: Date.now(), title: "Sprint complete", description: `Round ${r} of ${b.final.label} is done. Reset to run it again.`, color: COLOR[art.domain] });
        return;
      }
      const arts = (b ? b.BY_DOMAIN : ARTICLES_BY_DOMAIN)[art.domain];
      const isDone = (s: string) => !!doneRef.current[guide ? roundKey(s, r) : s];
      if (arts.every((a) => a.slot === slot || isDone(a.slot))) {
        setToast({ id: Date.now(), title: b === PHYS_BOOK ? `${art.domain.replace(/^\d+ · /, "")} module complete` : `${art.domain} ${guide ? "guide" : "section"} complete`, description: `All ${arts.length} ${b ? b.unit + (arts.length === 1 ? "" : "s") : "articles"} read.`, color: COLOR[art.domain] });
      }
    },
    [setDone, roundOf],
  );

  const sectionNames = book ? book.ORDER : order;
  const allCollapsed = sectionNames.every((n: string) => collapsed.has(n));
  /** a section picked in Sections opens if it was folded, and its chip scrolls into view on a phone */
  const pickDomain = useCallback((d: string | null) => {
    setDomain(d);
    if (d)
      setCollapsed((prev) => {
        if (!prev.has(d)) return prev;
        const next = new Set(prev);
        next.delete(d);
        return next;
      });
    requestAnimationFrame(() => document.querySelector(".sections .dom[aria-pressed=true]")?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: reduceMotion() ? "auto" : "smooth" }));
  }, []);
  // On a phone the Plan view opens on today's section only; the rest start folded so the list stays short.
  useEffect(() => {
    if (view !== "plan" || !window.matchMedia("(max-width: 600px)").matches) return;
    const keep = schedule[todayIdx]?.section;
    setCollapsed(new Set(sectionNames.filter((n: string) => n !== keep)));
    // Runs only on entering Plan or switching plan, not on every tick.
  }, [view, mode]);

  const toggleSection = (name: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });

  const shownDoneRef = useRef(shownDone);
  shownDoneRef.current = shownDone;
  const live = useRef({ collapsed, domain, hideDone });
  live.current = { collapsed, domain, hideDone };
  const jumpTo = useCallback(
    (day: Day) => {
      const { collapsed, domain, hideDone } = live.current;
      const wait = collapsed.has(day.section) ? 480 : 0;
      if (wait)
        setCollapsed((prev) => {
          const next = new Set(prev);
          next.delete(day.section);
          return next;
        });
      if (domain && domain !== day.section) setDomain(null);
      if (hideDone && day.article && shownDoneRef.current[day.article.slot]) setHideDone(false);
      window.setTimeout(() => {
        const el = document.getElementById(`d${day.day}`);
        if (!el) return;
        const target = () => {
          const r = el.getBoundingClientRect();
          return Math.max(0, Math.round(window.scrollY + r.top + r.height / 2 - window.innerHeight / 2));
        };
        const land = () => {
          const t = target();
          if (Math.abs(t - window.scrollY) > 2) window.scrollTo({ top: t });
          setFlash(day.day);
          window.setTimeout(() => setFlash(null), 1600);
        };
        const top = target();
        const dist = top - window.scrollY;
        if (reduceMotion() || Math.abs(dist) < 4) return land();
        // Long trips cut to one screen away, then glide the rest, so every jump feels the same length.
        const glide = window.innerHeight;
        if (Math.abs(dist) > glide * 1.5) window.scrollTo({ top: top - Math.sign(dist) * glide });
        let ended = false;
        const finish = () => {
          if (ended) return;
          ended = true;
          land();
        };
        window.addEventListener("scrollend", finish, { once: true });
        window.setTimeout(finish, 1500); // browsers without scrollend
        window.scrollTo({ top, behavior: "smooth" });
      }, wait || 60);
    },
    [],
  );
  const goTo = useCallback(
    (day: Day) => {
      if (viewRef.current === "plan") return jumpTo(day);
      setView("plan");
      window.setTimeout(() => jumpTo(day), 120);
    },
    [jumpTo, setView],
  );

  // Once the page has settled, load the reader and today's readings in the background.
  const todaySlots = useMemo(
    () => (Object.values(planToday) as PlanToday[]).map((p) => p.day?.article?.slot).filter((x): x is string => !!x && !done[x] && !sprintDone[x]),
    [planToday, done, sprintDone],
  );
  const todaySlotsRef = useRef(todaySlots);
  todaySlotsRef.current = todaySlots;
  useEffect(() => {
    const idle = window.requestIdleCallback ?? ((f: () => void) => window.setTimeout(f, 1));
    const t = window.setTimeout(() => idle(() => warmReader(todaySlotsRef.current)), 1500);
    return () => window.clearTimeout(t);
  }, []);

  /* ---------- the finder: every plan, Enter reads, Shift+Enter shows the row ---------- */
  const findPlans = useMemo<FindPlan[]>(
    () => [
      { id: "core", label: "Core", schedule: coreSchedule, done },
      { id: "nis", label: "NIS/RISC", schedule: nisSchedule ?? NIS_BOOK.buildSprint(todayISO), done: sprintDone },
      { id: "phys", label: "Physics", schedule: physSchedule ?? PHYS_BOOK.buildSprint(todayISO), done: sprintDone },
    ],
    [coreSchedule, done, sprintDone, nisSchedule, physSchedule, todayISO],
  );
  const openFound = useCallback(
    (slot: string) => {
      setQuizFirst(false);
      setResumeFirst(false);
      history.pushState({ read: slot }, "", `#read/${slot}`);
      pushedRef.current = true;
      void showReader(slot, null);
    },
    [showReader],
  );
  const showFound = useCallback(
    (m: string, d: Day) => {
      if (m === mode) return goTo(d);
      setMode(m as Mode);
      window.setTimeout(() => goTo(d), 220);
    },
    [mode, setMode, goTo],
  );
  showDeepRef.current = (slot: string) => {
    const m = planOfSlot(slot);
    const d = findPlans.find((p) => p.id === m)?.schedule.find((x) => x.article?.slot === slot);
    if (d) showFound(m, d);
  };

  /* ---------- the Today view ---------- */
  const weekStart = Math.max(0, Math.min(todayIdx - 3, schedule.length - 7));
  const weekDays = useMemo(() => schedule.slice(weekStart, weekStart + 7), [schedule, weekStart]);
  /** the paper or chapter last opened and left part-read, other than today's */
  const resume = useMemo(() => {
    let best: { d: Day; t: number } | null = null;
    for (const d of schedule) {
      const a = d.article;
      if (!a || shownDone[a.slot] || d === schedule[todayIdx]) continue;
      const p = pos[a.slot];
      if (p && p.v > 0 && (!best || p.t > best.t)) best = { d, t: p.t };
    }
    return best?.d;
  }, [schedule, shownDone, pos, todayIdx]);
  const rowScores = nis ? sprintScores : scores;

  return (
    <MotionConfig reducedMotion="user">
      <a
        className="skip"
        href={view === "plan" ? "#list" : "#today-card"}
        onClick={(e) => {
          // Focus moves without touching the address, which holds the view (#today / #plan).
          e.preventDefault();
          document.getElementById(view === "plan" ? "list" : "today-card")?.focus();
        }}
      >
        {view === "plan" ? "Skip to the reading list" : "Skip to today's reading"}
      </a>
      <div className={`bg${bgReady ? " on" : ""}`} aria-hidden="true">
        {bgReady ? (
        <Suspense fallback={null}>
        <Iridescence
          palette={BG_PALETTE[theme]}
          paletteSheen={theme === "dark" ? 0.12 : 0.08}
          speed={0.12}
          scale={1.6}
          amplitude={0.04}
          detail={5}
          warp={0.8}
          brightness={1}
          mouseReact
          stir={0.25}
          sheen={0.12}
          clickSwirl
          grain={0.15}
          opacity={theme === "dark" ? 0.85 : 0.9}
          resolution={0.5}
          maxFps={40}
        />
        </Suspense>
        ) : null}
      </div>

      <header className="band" inert={!!reading}>
        <div className="wrap">
          <div className="bar-top">
            <span className="brand"><span className="pulse" aria-hidden="true" />{APP_NAME} · exam {examMonth}</span>
            <div className="bar-r">
              <Find key={mode} inputRef={searchRef} plans={findPlans} current={mode} todayIdx={inPlan ? todayIdx : -1} onOpen={openFound} onShow={showFound} />
              <Segmented
                className="plan-tabs"
                label="Study plan"
                value={mode}
                onChange={setMode}
                items={MODES.map((x) => {
                  const b = planBadge(planToday[x.m]);
                  return { id: x.m, label: x.label, title: b.say ? `${x.title}. ${b.say}` : x.title, count: b.node, countTone: b.tone, mark: <span className={`mode-dot is-${x.m}`} aria-hidden="true" /> };
                })}
              />
              <ThemeSwitch theme={theme} setTheme={setTheme} inBar />
            </div>
          </div>
          <div className="top" key={mode}>
            <CipherReveal as="h1" ariaLabel={planTitle} text={planTitle} trigger={introNow() ? "mount" : "manual"} hover="trail" align="left" color="var(--ink)" scrambleColor="var(--red)" className="title" />
            <Segmented size="sm" className="view-switch" label="View" value={view} onChange={setView} items={[{ id: "today", label: "Today" }, { id: "plan", label: "Plan" }]} />
          </div>
          {view === "plan" ? (
            <>
              {book ? <SprintFigures key={`fig-${mode}`} book={book} schedule={schedule} done={shownDone} todayISO={todayISO} inPlan /> : <KeyFigures key="fig-core" schedule={schedule} done={done} todayISO={todayISO} inPlan />}
              <CalendarFold>
                <Calendar key={`cal-${mode}`} schedule={schedule} done={shownDone} order={book ? book.ORDER : order} todayIdx={inPlan ? todayIdx : -1} todayISO={todayISO} justSigned={justSigned} onPick={goTo} sprint={nis} />
              </CalendarFold>
            </>
          ) : (
            <div className="today-view">
              <TodayCard day={schedule[todayIdx]} label={inPlan ? "Today" : todayISO < schedule[0].date ? "Starts" : "Last day"} done={shownDone} sign={sign} theme={theme} late={late} ahead={ahead} pos={schedule[todayIdx]?.article ? pos[schedule[todayIdx].article!.slot]?.v : undefined} score={schedule[todayIdx]?.article ? rowScores[schedule[todayIdx].article!.slot] : undefined} />
              <CatchUp moves={catchPlan} onCatchUp={catchUpAll} />
              <OtherPlans plans={MODES.filter((x) => x.m !== mode)} today={planToday} sign={sign} onOpen={setMode} />
              {late.length || resume ? (
                <div className={`today-more${late.length && resume ? " is-two" : ""}`}>
                  {late.length ? (
                    <section className="panel side-list overdue" aria-labelledby="overdue-h">
                      <div className="side-head">
                        <h2 id="overdue-h">Overdue</h2>
                        <span className={`side-n${late.length <= SMALL_BACKLOG ? " is-warn" : ""}`}>{late.length}</span>
                        {late.length > 4 ? <button type="button" className="side-more" onClick={() => setView("plan")}>All in Plan</button> : null}
                      </div>
                      <p className={`pace${late.length <= SMALL_BACKLOG ? " is-warn" : ""}`}>{paceLine(late.length, todayISO, schedule[schedule.length - 1].date)}</p>
                      {late.slice(0, 4).map((d) => (
                        <div key={d.day} className="side-row" style={{ "--c": COLOR[d.section] } as React.CSSProperties}>
                          <Row d={d} isDone={false} score={rowScores[d.article!.slot]?.s} of={rowScores[d.article!.slot]?.n} setDone={sign} today={false} flash={false} just={justSigned === d.article!.slot} />
                        </div>
                      ))}
                    </section>
                  ) : null}
                  {resume ? (
                    <section className="panel side-list resume" aria-labelledby="resume-h">
                      <div className="side-head">
                        <h2 id="resume-h">Continue reading</h2>
                      </div>
                      <div className="side-row" style={{ "--c": COLOR[resume.section] } as React.CSSProperties}>
                      <Row d={resume} isDone={false} score={rowScores[resume.article!.slot]?.s} of={rowScores[resume.article!.slot]?.n} setDone={sign} today={false} flash={false} just={justSigned === resume.article!.slot} />
                      </div>
                    </section>
                  ) : null}
                </div>
              ) : null}
              <Calendar key={`wk-${mode}`} week schedule={weekDays} done={shownDone} order={[]} todayIdx={inPlan ? todayIdx - weekStart : -1} todayISO={todayISO} justSigned={justSigned} onPick={goTo} sprint={nis} />
              {book ? <SprintFigures key={`fig-${mode}`} book={book} schedule={schedule} done={shownDone} todayISO={todayISO} /> : <KeyFigures key="fig-core" schedule={schedule} done={done} todayISO={todayISO} />}
            </div>
          )}
        </div>
      </header>

      {view === "plan" ? (
      <main className="band" inert={!!reading}>
        <div className="wrap cols">
          <aside>
            {book ? (
              <Sections key={mode} order={book.ORDER} setOrder={() => {}} done={shownDone} schedule={schedule} active={domain} setActive={pickDomain} byDomain={book.BY_DOMAIN} fixed />
            ) : (
              <Sections order={order} setOrder={setOrder} done={done} schedule={schedule} active={domain} setActive={pickDomain} />
            )}
            <CatchUp moves={catchPlan} onCatchUp={catchUpAll} aside />
            {book ? <ResetSprint round={round} start={sprint.start} end={schedule[schedule.length - 1].date} days={book.DAYS} unit={book.unit} onReset={resetSprint} /> : null}
            <SyncNote status={status} onUnlock={() => setUnlockOpen(true)} />
            <JumpToday day={schedule[todayIdx]} onJump={() => jumpTo(schedule[todayIdx])} />
          </aside>
          <section id="list" tabIndex={-1} aria-label="Reading list">
            <div className="tools">
              <label className="chk">
                <input type="checkbox" checked={hideDone} onChange={(e) => setHideDone(e.target.checked)} /> Hide done
              </label>
              <span className="spacer" />
              <FillButton onClick={() => setCollapsed(allCollapsed ? new Set() : new Set(sectionNames))} aria-pressed={allCollapsed}>
                {allCollapsed ? "Expand all" : "Collapse all"}
              </FillButton>
            </div>
            <WorkList
              key={mode}
              schedule={schedule}
              done={shownDone}
              quiz={nis ? sprintScores : scores}
              setDone={sign}
              domain={domain}
              hideDone={hideDone}
              collapsed={collapsed}
              toggleSection={toggleSection}
              todayIdx={inPlan ? todayIdx : -1}
              flash={flash}
              justSigned={justSigned}
              clearFilters={() => {
                setDomain(null);
                setHideDone(false);
              }}
            />
          </section>
        </div>
      </main>
      ) : null}
      <Unlock open={unlockOpen} onUnlock={unlock} onClose={closeUnlock} />
      {reading && ReaderView ? (
        <ReaderView
          key={reading}
          slot={reading}
          title={readingArticle?.title ?? reading}
          url={readingArticle?.url ?? ""}
          section={readingArticle?.domain ?? ""}
          color={readingArticle ? COLOR[readingArticle.domain] : "var(--mute)"}
          siteTheme={theme}
          done={readingGuide ? !!sprintDone[reading] : !!done[reading]}
          onDone={sign}
          notes={notes}
          setNote={setNote}
          pos={pos[reading]?.v}
          setPos={setPos}
          quiz={(readingBook ? quiz[roundKey(reading, roundOf(readingBook))]?.v : quiz[reading]?.v) ?? null}
          setQuiz={readingGuide ? setSprintQuiz : setQuiz}
          startQuiz={quizFirst}
          onClose={closeReader}
          onQuizChange={setQuizOn}
          round={readingBook ? roundOf(readingBook) : undefined}
          resumeFirst={resumeFirst}
          noun={FINAL_SLOTS.has(reading) ? "exam" : readingBook ? readingBook.unit : "paper"}
        />
      ) : null}

      <footer className="band" inert={!!reading}>
        <div className="wrap">
          {mode === "phys" ? (
            <p>
              Eighty-nine short lessons that follow the AAPM Diagnostic Radiology Residents Physics Curriculum, module by module, drawing on the RadioGraphics physics papers; figures from
              the papers need the passcode. One lesson a day; each lesson&apos;s questions are split in half every round, one half for its quiz and the other for the day-90 final. Minutes ≈
              words ÷ 150 wpm.
            </p>
          ) : nis ? (
            <p>
              From the ABR 2026 Noninterpretive Skills and Radioisotope Safety Content study guides. One chapter a day, NIS then RISC; each chapter&apos;s questions are split in
              half every round, one half for its quiz and the other for the day-14 final. Reading times are estimates: minutes ≈ words ÷ 230 wpm.
            </p>
          ) : (
            <p>
              Free full text on PubMed Central. Reading times are estimates: minutes ≈ (body + caption words) ÷ 275 wpm + 15 s per figure. Total ≈{" "}
              {Math.round(ALL_ARTICLES.reduce((a, x) => a + x.min, 0) / 60)} h over {ALL_ARTICLES.length} articles.
            </p>
          )}
        </div>
      </footer>

      <div className="edge-fade" aria-hidden="true" />
      {!reading && <ThemeSwitch theme={theme} setTheme={setTheme} />}
      {toast ? (
        <SwipeToast
          key={toast.id}
          title={toast.title}
          description={toast.description}
          icon={<span className="toast-dot" style={{ background: toast.color }} />}
          background="var(--tip-bg)"
          color="var(--tip-ink)"
          fuseColor={toast.color}
          duration={4200}
          className="toast-pos"
          onClose={() => setToast(null)}
        />
      ) : null}
    </MotionConfig>
  );
}

/* ---------- Key figures ---------- */

/** Each section's stretch of the "read" bar, in the plan's order and the section's own colour. */
function sectionBar(arts: Day[], done: Record<string, boolean>) {
  const bySec = new Map<string, { n: number; read: number }>();
  for (const d of arts) {
    const e = bySec.get(d.section) ?? { n: 0, read: 0 };
    e.n++;
    if (done[d.article!.slot]) e.read++;
    bySec.set(d.section, e);
  }
  return [...bySec].map(([sec, e]) => ({ w: e.n, fill: e.read / e.n, color: COLOR[sec], label: `${sectionName(sec)}: ${e.read} of ${e.n}` }));
}

/** Behind: past days still unticked. Green and "On track" at zero; otherwise red, naming the oldest one. */
function behindStat(due: Day[], done: Record<string, boolean>): Stat {
  const late = due.filter((d) => !done[d.article!.slot]);
  const n = late.length;
  return {
    id: "behind",
    label: "Behind",
    icon: n ? Alert02Icon : CheckmarkCircle02Icon,
    value: n,
    sub: n ? `Oldest: Day ${late[0].day}` : "On track",
    spoken: n ? `${n} behind. The oldest is day ${late[0].day}.` : "On track: nothing behind.",
    short: n ? `${n} behind` : "on track",
    tone: !n ? "ok" : n <= SMALL_BACKLOG ? "warn" : "alert",
    bar: [{ w: 1, fill: due.length ? 1 - n / due.length : 1, color: !n ? "#2f9e5b" : n <= SMALL_BACKLOG ? "var(--score-mid)" : "var(--red)" }],
  };
}

function hoursStat(arts: Day[], done: Record<string, boolean>): Stat {
  const totalMin = arts.reduce((a, d) => a + d.article!.min, 0);
  const minLeft = arts.filter((d) => !done[d.article!.slot]).reduce((a, d) => a + d.article!.min, 0);
  const left = Math.round((minLeft / 60) * 10) / 10;
  const total = Math.round((totalMin / 60) * 10) / 10;
  return {
    id: "hours",
    label: "Hours left",
    icon: Clock01Icon,
    value: left,
    decimals: 1,
    suffix: " h",
    sub: `of ${total} h reading`,
    spoken: `${left} hours of reading left, of ${total}.`,
    short: `${left} h left`,
    bar: [{ w: 1, fill: totalMin ? 1 - minLeft / totalMin : 0, color: "var(--ink)" }],
  };
}

const KeyFigures = memo(function KeyFigures({ schedule, done, todayISO, inPlan = false }: { schedule: Day[]; done: Record<string, boolean>; todayISO: string; inPlan?: boolean }) {
  const arts = schedule.filter((d) => d.article);
  const read = arts.filter((d) => done[d.article!.slot]).length;
  const due = arts.filter((d) => d.date < todayISO);
  const toExam = Math.max(0, Math.round((parseISO(EXAM_DATE).getTime() - parseISO(todayISO).getTime()) / 864e5));
  const span = Math.max(1, Math.round((parseISO(EXAM_DATE).getTime() - parseISO(schedule[0].date).getTime()) / 864e5));
  const stats: Stat[] = [
    {
      id: "read",
      label: "Articles read",
      icon: BookOpen01Icon,
      value: read,
      suffix: ` / ${arts.length}`,
      sub: `${Math.round((read / arts.length) * 100)}% of the plan`,
      spoken: `${read} of ${arts.length} articles read.`,
      short: `${read}/${arts.length} read`,
      bar: sectionBar(arts, done),
    },
    behindStat(due, done),
    hoursStat(arts, done),
    {
      id: "exam",
      label: "Days to exam",
      icon: Calendar03Icon,
      value: toExam,
      sub: `Exam ${fmtShort(EXAM_DATE)}`,
      spoken: `${toExam} days to the exam on ${fmtShort(EXAM_DATE)}.`,
      short: `${toExam} days to go`,
      bar: [{ w: 1, fill: 1 - toExam / span, color: "var(--red)" }],
    },
  ];
  return <StatCards stats={stats} label="Key figures" className={inPlan ? "in-plan" : ""} />;
});

/* ---------- Today ---------- */


function TodayCard({ day, label, done, sign, theme, late, ahead, pos, score }: { day: Day; label: string; done: Record<string, boolean>; sign: (slot: string, v: boolean) => void; theme: Theme; late: Day[]; ahead?: Day; pos?: number; score?: { s: number; n: number } }) {
  const c = day.sunday ? "var(--mute)" : COLOR[day.section];
  // Once today's article is ticked, the card says so and offers what to do next (React Bits empty-state-3, "all caught up").
  const finished = label === "Today" && !!day.article && !!done[day.article.slot];
  const unit = (d: Day) => (FINAL_SLOTS.has(d.article!.slot) ? "questions" : "min");
  const slot = day.article?.slot;
  const isFinal = !!slot && FINAL_SLOTS.has(slot);
  const quizText = isFinal ? (score ? `Final · last ${score.s}/${score.n}` : "Start the final") : score ? `Quiz · last ${score.s}/${score.n}` : "Take the quiz";
  return (
    <div className="today-wrap" id="today-card" tabIndex={-1}>
      <div className="glow-frame" style={{ "--c": c } as React.CSSProperties}>
        <div className={`today-card${finished ? " is-done" : ""}`} style={{ "--c": c } as React.CSSProperties}>
          <div className="dn">Day {day.day}</div>
          {finished ? (
            <div className="today-done" key="done">
              <div className="lab">
                <ShinyText text="Done for today" color={theme === "dark" ? "#5cc98a" : "#23804a"} shineColor={theme === "dark" ? "#c8f5da" : "#5fc98b"} speed={2.4} delay={1.5} className="shiny" /> · {day.dow} {fmtShort(day.date)}
              </div>
              <div className="t">
                <a href={`#read/${day.article!.slot}`} data-read={day.article!.slot}>
                  <TitleArrow title={day.article!.title} />
                </a>
              </div>
              {!isFinal ? (
                <a className="today-quiz" href={`#quiz/${slot}`} data-read={slot} data-quiz="">
                  {score ? `Quiz · ${score.s}/${score.n} · review it` : "Test yourself: take the quiz"}
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
                </a>
              ) : null}
              {late.length || ahead ? (
                <ul className="next-up" aria-label="What next">
                  {late.length ? (
                    <li>
                      <a href={`#read/${late[0].article!.slot}`} data-read={late[0].article!.slot} style={{ "--c": COLOR[late[0].section] } as React.CSSProperties}>
                        <span className="nu-k is-late">Catch up</span>
                        <span className="nu-t"><TitleArrow title={late[0].article!.title} /></span>
                        <span className="nu-m">Day {late[0].day} · {sectionName(late[0].section)}{late.length > 1 ? ` · ${late.length - 1} more behind` : ""}</span>
                      </a>
                    </li>
                  ) : null}
                  {ahead ? (
                    <li>
                      <a href={`#read/${ahead.article!.slot}`} data-read={ahead.article!.slot} style={{ "--c": COLOR[ahead.section] } as React.CSSProperties}>
                        <span className="nu-k">{ahead.date === addDays(day.date, 1) ? "Read ahead" : "Next up"}</span>
                        <span className="nu-t"><TitleArrow title={ahead.article!.title} /></span>
                        <span className="nu-m">{ahead.dow} {fmtShort(ahead.date)} · {sectionName(ahead.section)} · {ahead.article!.min} {unit(ahead)}</span>
                      </a>
                    </li>
                  ) : null}
                </ul>
              ) : (
                <p className="nu-end">That was the last one. Nothing left in this plan.</p>
              )}
            </div>
          ) : (
            <div key="todo">
              <div className="lab">
                <ShinyText text={label} color={theme === "dark" ? "#ff5a4c" : "#d01f12"} shineColor={theme === "dark" ? "#ffd2cd" : "#ff6f63"} speed={2.4} delay={1.5} className="shiny" /> · {day.dow} {fmtShort(day.date)}
                {day.article ? ` · ${sectionName(day.section)} · ${day.article.min} ${unit(day)}` : ""}
              </div>
              <div className="t">
                {day.article ? (
                  <a href={`#read/${day.article.slot}`} data-read={day.article.slot}>
                    <TitleArrow title={day.article.title} />
                  </a>
                ) : (
                  "Catch-up and Q-bank day"
                )}
              </div>
              {!day.article ? <p className="today-sub">No new reading. Catch up on anything late, or do question-bank practice.</p> : null}
              {slot ? (
                <div className="today-acts">
                  {pos && pos > 300 ? (
                    <a className="ta is-main" href={`#read/${slot}`} data-read={slot} data-resume="">
                      Continue where you left off
                      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
                    </a>
                  ) : null}
                  <a className="ta" href={`#quiz/${slot}`} data-read={slot} data-quiz="">
                    {quizText}
                  </a>
                </div>
              ) : null}
            </div>
          )}
          {day.article ? <Tick slot={day.article.slot} checked={!!done[day.article.slot]} color={c} label={finished ? "Today's article is done. Untick to undo" : "Mark today's article done"} onChange={sign} /> : <span />}
        </div>
      </div>
    </div>
  );
}

/* ---------- falling behind ---------- */

/** Up to this many late days reads as a small backlog (amber); more is red. */
const SMALL_BACKLOG = 3;

/** One calm sentence on how to catch up: a pace and the day you'd be back on track, never past the plan's last day. */
function paceLine(n: number, todayISO: string, endISO: string) {
  const daysLeft = Math.max(1, Math.round((parseISO(endISO).getTime() - parseISO(todayISO).getTime()) / 864e5) + 1);
  let per = n <= SMALL_BACKLOG ? 2 : n <= 8 ? 3 : 4;
  let days = Math.ceil(n / (per - 1));
  if (days > daysLeft) {
    per = 1 + Math.ceil(n / daysLeft);
    days = Math.ceil(n / (per - 1));
  }
  if (days <= 1) return `Read ${per} today and you're back on track.`;
  const by = addDays(todayISO, days - 1);
  const when = days <= 6 ? parseISO(by).toLocaleDateString(undefined, { weekday: "long" }) : fmtShort(by);
  return `Read ${per} a day and you're back on track by ${when}.`;
}

/** One plan's part of a catch-up: how many unread items move, and where the plan ends before and after. */
type CatchMove = { m: Mode; label: string; late: number; catchup: Catchup; from: string; to: string; sundays: number };

/** "Catch up": every plan that is behind is laid out again from today, so nothing is late. Shown only when something is. */
function CatchUp({ moves, onCatchUp, aside = false }: { moves: CatchMove[]; onCatchUp: () => void; aside?: boolean }) {
  const [asking, setAsking] = useState(false);
  const stop = useCallback(() => setAsking(false), []);
  const total = moves.reduce((a, x) => a + x.late, 0);
  if (!total && !asking) return null;
  const s = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
  return (
    <div className={`panel catch-up${aside ? " is-aside" : ""}`}>
      <p>
        <b>{total} behind</b>
        {moves.length > 1 || aside ? <> · {moves.map((x) => `${x.late} ${x.label}`).join(", ")}</> : null}
      </p>
      <FillButton onClick={() => setAsking(true)} aria-haspopup="dialog">Catch up the schedule</FillButton>
      <AppDialog
        open={asking}
        onClose={stop}
        icon={CalendarSyncIcon}
        title="Reschedule from today?"
        description={<>What you&apos;re behind on moves to today and the days after it, in the same order, and the rest of each plan moves later to make room. Nothing is ticked, cleared or skipped.</>}
        footer={
          <>
            <FillButton onClick={stop}>Cancel</FillButton>
            <FillButton variant="solid" onClick={() => { stop(); onCatchUp(); }}>Reschedule from today</FillButton>
          </>
        }
      >
        <ul className="catch-list">
          {moves.map((x) => (
            <li key={x.m}>
              <b>{x.label}</b>: {s(x.late, "item")} {x.late === 1 ? "moves" : "move"}.{" "}
              {x.m !== "core"
                ? x.to === x.from ? `It still ends ${fmtShort(x.to)}.` : `It ends ${fmtShort(x.to)} instead of ${fmtShort(x.from)}.`
                : x.to > x.from
                  ? `There are not enough days left: every Sunday becomes a reading day and the plan runs to ${fmtShort(x.to)}, past the exam.`
                  : x.sundays > 0
                    ? `${s(x.sundays, "Sunday")} from now ${x.sundays === 1 ? "becomes a reading day" : "become reading days"}, so the plan still ends ${fmtShort(x.to)}.`
                    : `The plan still ends ${fmtShort(x.to)}.`}
            </li>
          ))}
        </ul>
      </AppDialog>
    </div>
  );
}

/* ---------- every plan's today ---------- */

type PlanToday = { started: boolean; day: Day | null; late: number; done: boolean; end: string };

/** A plan tab's badge: days late first, then today's state; nothing for a plan not yet started or a day with nothing due. */
function planBadge(p: PlanToday): { node?: ReactNode; tone?: string; say?: string } {
  if (!p.started) return { say: "Not started" };
  if (p.late) return { node: `${p.late} late`, tone: p.late <= SMALL_BACKLOG ? "warn" : "late", say: `${p.late} ${p.late === 1 ? "day" : "days"} late` };
  if (p.done)
    return {
      node: (
        <>
          <svg className="seg-check" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5 6.5 11.5 12.5 4.5" /></svg>
          <span className="sr-only">done today</span>
        </>
      ),
      tone: "done",
      say: "Today is done",
    };
  if (p.day?.article) return { node: "Due", tone: "due", say: "Today's reading is due" };
  return {};
}

/** The Today view's other plans: each one's item for today, ticked here like the main card, and its late days. */
function OtherPlans({ plans, today, sign, onOpen }: { plans: typeof MODES; today: Record<Mode, PlanToday>; sign: (slot: string, v: boolean) => void; onOpen: (m: Mode) => void }) {
  return (
    <section className="panel side-list others" aria-labelledby="others-h">
      <div className="side-head">
        <h2 id="others-h">Also today</h2>
      </div>
      {plans.map(({ m, label }) => {
        const p = today[m];
        const a = p.day?.article;
        const c = a ? COLOR[p.day!.section] : "var(--mute)";
        return (
          <div key={m} className={`oth-row${p.done ? " is-done" : ""}`} style={{ "--c": c } as React.CSSProperties}>
            <button type="button" className="oth-plan" onClick={() => onOpen(m)} title={`Open ${label}`}>
              <span className={`mode-dot is-${m}`} aria-hidden="true" />
              <span className="oth-name">{label}</span>
            </button>
            <div className="oth-item">
              {a ? (
                <>
                  <a className="oth-t" href={`#read/${a.slot}`} data-read={a.slot}>
                    <TitleArrow title={a.title} />
                  </a>
                  <span className="oth-m">
                    {sectionName(p.day!.section)} · {a.min} {FINAL_SLOTS.has(a.slot) ? "questions" : "min"}
                  </span>
                </>
              ) : (
                <span className="oth-none">
                  {!p.started ? "Not started. Opening it starts day 1." : p.day ? "Catch-up day" : `Ended ${fmtShort(p.end)}`}
                </span>
              )}
            </div>
            {p.late ? (
              <button type="button" className={`oth-late${p.late <= SMALL_BACKLOG ? " is-warn" : ""}`} onClick={() => onOpen(m)}>
                {p.late} late
              </button>
            ) : (
              <span />
            )}
            {a ? <Tick slot={a.slot} checked={p.done} color={c} label={p.done ? `${label}: today is done. Untick to undo` : `Mark ${label}'s reading for today done`} onChange={sign} /> : <span />}
          </div>
        );
      })}
    </section>
  );
}

/** Whether a media query matches, kept up to date. */
function useMedia(query: string) {
  const [on, setOn] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const change = () => setOn(mq.matches);
    mq.addEventListener("change", change);
    return () => mq.removeEventListener("change", change);
  }, [query]);
  return on;
}

/** Plan view on a phone: the full calendar folds away behind a button, so the list starts near the top. It mounts on
    opening, so it lands on today's four weeks and its scan line plays. */
function CalendarFold({ children }: { children: ReactNode }) {
  const phone = useMedia("(max-width: 600px)");
  const [open, setOpen] = useState(false);
  if (!phone) return <>{children}</>;
  return (
    <div className={`cal-fold${open ? " open" : ""}`}>
      <button type="button" className="cal-toggle" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6.5 8 10.5 12 6.5" /></svg>
        {open ? "Hide the calendar" : "Show the calendar"}
      </button>
      {open ? children : null}
    </div>
  );
}

/** Plan view: a quiet button that appears only while today's row is off screen, pointing the way to it. */
function JumpToday({ day, onJump }: { day: Day; onJump: () => void }) {
  const [dir, setDir] = useState<"up" | "down" | null>(null);
  useEffect(() => {
    let raf = 0;
    const check = () => {
      raf = 0;
      const el = document.getElementById(`d${day.day}`);
      const list = document.getElementById("list");
      if (!list || list.getBoundingClientRect().top > window.innerHeight) return setDir(null); // still above the list
      if (!el) return setDir("down");
      const r = el.getBoundingClientRect();
      setDir(r.bottom < 0 ? "up" : r.top > window.innerHeight ? "down" : null);
    };
    const onScroll = () => (raf ||= requestAnimationFrame(check));
    check();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [day.day]);
  return (
    <AnimatePresence>
      {dir ? (
        <motion.button key="jump" type="button" className="jump-fab" onClick={onJump} initial={{ opacity: 0, y: 12, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 12, scale: 0.96 }} transition={{ type: "spring", stiffness: 500, damping: 34 }}>
          <svg viewBox="0 0 16 16" aria-hidden="true" style={{ transform: dir === "up" ? "rotate(180deg)" : undefined }}><path d="M8 3v10M3.5 8.5 8 13l4.5-4.5" /></svg>
          Today
        </motion.button>
      ) : null}
    </AnimatePresence>
  );
}

/* ---------- The NIS / RISC sprint ---------- */

const SprintFigures = memo(function SprintFigures({ book, schedule, done, todayISO, inPlan = false }: { book: Book; schedule: Day[]; done: Record<string, boolean>; todayISO: string; inPlan?: boolean }) {
  const chapters = schedule.filter((d) => d.article && d.article.slot !== book.FINAL_SLOT);
  const what = book === PHYS_BOOK ? "book" : "sprint";
  const read = chapters.filter((d) => done[d.article!.slot]).length;
  const due = schedule.filter((d) => d.article && d.date < todayISO);
  const end = schedule[schedule.length - 1].date;
  const left = Math.min(book.DAYS, Math.max(0, Math.round((parseISO(end).getTime() - parseISO(todayISO).getTime()) / 864e5) + 1));
  const all = schedule.filter((d) => d.article);
  const doneAll = all.filter((d) => done[d.article!.slot]).length;
  const stats: Stat[] = [
    {
      id: "read",
      label: "Done",
      icon: BookOpen01Icon,
      value: doneAll,
      suffix: ` / ${all.length}`,
      sub: `${chapters.length} ${book.unit}s + the final`,
      spoken: `${doneAll} of ${all.length} done: ${chapters.length} ${book.unit}s and the final on day ${book.DAYS}. ${read} ${book.unit}s read.`,
      short: `${doneAll}/${all.length} done`,
      bar: sectionBar(all, done),
    },
    behindStat(due, done),
    hoursStat(chapters, done),
    {
      id: "left",
      label: "Days left",
      icon: Calendar03Icon,
      value: left,
      sub: `Ends ${fmtShort(end)}`,
      spoken: `${left} days left in the ${what}, which ends ${fmtShort(end)}.`,
      short: `${left} days left`,
      bar: [{ w: 1, fill: 1 - left / book.DAYS, color: "var(--red)" }],
    },
  ];
  return <StatCards stats={stats} label="Key figures" className={inPlan ? "in-plan" : ""} />;
});

/** Starts the sprint over: a new round from today, with fresh ticks and scores and a new split of the questions. */
function ResetSprint({ round, start, end, days, unit, onReset }: { round: number; start: string; end: string; days: number; unit: string; onReset: () => void }) {
  const [asking, setAsking] = useState(false);
  const stop = useCallback(() => setAsking(false), []);
  return (
    <div className="panel sprint-reset">
      <p>
        <b>Round {round}</b> · {fmtShort(start)} to {fmtShort(end)}
      </p>
      <p className="sr-hint">
        A round is one pass through the book. Each {unit}&apos;s questions are split in half: one half for its quiz, the other for the day-{days} final. Resetting starts a new round with a new split.
      </p>
      <button type="button" className="reset" onClick={() => setAsking(true)} aria-haspopup="dialog">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /></svg>
        Reset progress
      </button>
      <AppDialog
        open={asking}
        onClose={stop}
        tone="danger"
        icon={RefreshIcon}
        title={`Start round ${round + 1} today?`}
        description={<>Round {round}&apos;s ticks and quiz scores are cleared, and the {days} days start again from today, {fmtShort(localISO())} to {fmtShort(addDays(localISO(), days - 1))}. Your highlights and notes stay.</>}
        footer={
          <>
            <FillButton onClick={stop}>Cancel</FillButton>
            <FillButton variant="solid" className="danger" onClick={() => { stop(); onReset(); }}>Reset and start round {round + 1}</FillButton>
          </>
        }
      />
    </div>
  );
}

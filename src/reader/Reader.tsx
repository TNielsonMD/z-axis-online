import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import "@fontsource-variable/literata/wght.css";
import "@fontsource-variable/literata/wght-italic.css";
import "./reader.css";
import type { Note, NoteColor, QuizResult, Stamped } from "@/lib/sync";
import type { Theme } from "@/lib/theme";
import { loadArticle, loadQuiz, ArticleError, type Article, type Question } from "./load";
import Quiz from "./Quiz";
import { newId, offsetOf, paint, pointAt, selectionOffsets } from "./annotate";
import { LEADING, MEASURE, SIZES, THEMES, loadSettings, saveSettings, type Settings } from "./settings";
import { turnPage, type Geometry, type Turn } from "./turn";

type Props = {
  slot: string;
  title: string;
  url: string;
  section: string;
  color: string;
  siteTheme: Theme;
  done: boolean;
  onDone: (slot: string, v: boolean) => void;
  notes: Record<string, Stamped<Note | null>>;
  setNote: (id: string, n: Note | null) => void;
  pos: number | undefined;
  setPos: (slot: string, offset: number) => void;
  /** the last quiz result for this paper */
  quiz: QuizResult | null;
  setQuiz: (slot: string, r: QuizResult) => void;
  /** opened from #quiz/SLOT: go straight to the quiz */
  startQuiz: boolean;
  onClose: () => void;
  /** study-guide chapters: the sprint round picks which half of the bank is the chapter quiz */
  round?: number;
  /** what this is called in the reader's wording */
  noun?: "paper" | "chapter" | "lesson" | "exam";
  /** told when the quiz opens or closes, so the tab can say "Quiz · …" */
  onQuizChange?: (open: boolean) => void;
  /** opened from a "Continue" link: start at the saved spot instead of page 1 */
  resumeFirst?: boolean;
};

type Layout = Geometry & { pages: number; last: number; refsPage: number; heads: { id: string; at: number }[] };
type Pop = { x: number; y: number; below: boolean };
type Lightbox = { img?: { src: string; w: number; h: number; alt: string }; table?: string; caption: string };

const WPM = 230;
const COLORS: NoteColor[] = ["yellow", "green", "blue", "pink"];
const reduce = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const coarse = () => window.matchMedia("(pointer: coarse)").matches;

function caretAt(x: number, y: number): { node: Node; offset: number } | null {
  const d = document as Document & {
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
  };
  if (d.caretPositionFromPoint) {
    const p = d.caretPositionFromPoint(x, y);
    return p ? { node: p.offsetNode, offset: p.offset } : null;
  }
  const r = d.caretRangeFromPoint?.(x, y);
  return r ? { node: r.startContainer, offset: r.startOffset } : null;
}

/** Where a popover sits: above the target, or below it when there is no room (and on touch, below the system menu). */
function popAt(rect: DOMRect, preferBelow = false): Pop {
  const x = Math.min(window.innerWidth - 16, Math.max(16, rect.left + rect.width / 2));
  const below = preferBelow || rect.top < 90;
  return { x, y: below ? rect.bottom + 10 : rect.top - 10, below };
}

/** The article's own markup. Memoised so React never touches it again: highlights are painted into it directly. */
const Body = memo(function Body({ html, bodyRef }: { html: string; bodyRef: React.RefObject<HTMLDivElement | null> }) {
  return <div className="r-body" ref={bodyRef} dangerouslySetInnerHTML={{ __html: html }} />;
});

const Noun_ = (n: string) => n[0].toUpperCase() + n.slice(1);
/** How long the first page waits for Literata before it is laid out in the fallback serif (ms). */
const FONT_WAIT = 800;

export default function Reader(p: Props) {
  const { slot, onClose, setPos, setNote } = p;
  const [settings, setSettings] = useState<Settings>(() => loadSettings(p.siteTheme));
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setSettings((s) => ({ ...s, [k]: v }));
  useEffect(() => saveSettings(settings), [settings]);

  const [article, setArticle] = useState<Article | null>(null);
  const [error, setError] = useState<ArticleError | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    loadArticle(slot).then(
      (a) => live && setArticle(a),
      (e) => live && setError(e instanceof ArticleError ? e : new ArticleError(0)),
    );
    return () => {
      live = false;
    };
  }, [slot, attempt]);
  const retry = () => {
    setError(null);
    setAttempt((n) => n + 1);
  };
  const html = useMemo(() => article?.html.replaceAll(' loading="lazy"', "") ?? "", [article]);

  /* ---------- the quiz: loads with the paper, opens over the pages ---------- */
  const [questions, setQuestions] = useState<Question[] | null>(null);
  useEffect(() => {
    let live = true;
    loadQuiz(slot, p.round).then(
      (q) => live && setQuestions(q),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [slot, p.round]);
  const [quizOpen, setQuizOpen] = useState<false | "first" | "results">(() => (p.startQuiz ? (p.quiz ? "results" : "first") : false));
  const { onQuizChange } = p;
  useEffect(() => {
    onQuizChange?.(!!quizOpen);
  }, [quizOpen, onQuizChange]);
  const quizOpenRef = useRef(quizOpen);
  quizOpenRef.current = quizOpen;
  useEffect(() => {
    // The address follows: #quiz/SLOT while the quiz is open, so a reload or a shared link lands back on it.
    const want = `#${quizOpen ? "quiz" : "read"}/${slot}`;
    if (window.location.hash !== want) history.replaceState(history.state, "", want);
  }, [quizOpen, slot]);

  const rootRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const flowRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);

  const [layout, setLayout] = useState<Layout | null>(null);
  const layoutRef = useRef<Layout | null>(null);
  const [page, setPage] = useState(0);
  const pageRef = useRef(0);
  const [scrollFrac, setScrollFrac] = useState(0);
  const [ready, setReady] = useState(false);
  // Every paper opens on its first page. Where you stopped last time is offered with a button instead.
  const anchor = useRef<number>(p.resumeFirst && p.pos ? p.pos : 0);
  const restored = useRef(false);
  const [resume, setResume] = useState<number | null>(() => (!p.resumeFirst && p.pos && p.pos > 300 ? p.pos : null));
  /** The spot is saved only once the reader has moved, so opening a paper never overwrites where you were. */
  const moved = useRef(false);
  const turning = useRef<Turn | null>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const paged = settings.layout === "pages";

  /* ---------- where the reader is, as a character offset ---------- */

  const currentOffset = useCallback((): number | null => {
    const body = bodyRef.current;
    const stage = stageRef.current;
    if (!body || !stage) return null;
    const sr = stage.getBoundingClientRect();
    const lh = settingsRef.current.size * LEADING[settingsRef.current.leading];
    const br = body.getBoundingClientRect();
    const x = layoutRef.current ? sr.left + 3 : Math.max(br.left, sr.left) + 3;
    for (const dy of [lh * 0.6, lh * 1.6, lh * 3, sr.height * 0.25, sr.height * 0.5]) {
      const c = caretAt(x, sr.top + dy);
      if (c && body.contains(c.node) && c.node.nodeType === 3) return offsetOf(body, c.node, c.offset);
    }
    return null;
  }, []);

  const currentOffsetRef = useRef(currentOffset);
  currentOffsetRef.current = currentOffset;

  /** Moves the text to a page (the first column shown). */
  const show = useCallback((n: number) => {
    const L = layoutRef.current;
    const flow = flowRef.current;
    if (!L || !flow) return;
    const to = Math.max(0, Math.min(L.last, n));
    flow.style.transform = `translateX(${-to * (L.pageW + L.gap)}px)`;
    pageRef.current = to;
    setPage(to);
    // Keep the spot current, so a resize or a settings change right after a turn stays on this page.
    requestAnimationFrame(() => {
      const off = currentOffsetRef.current();
      if (off != null) anchor.current = off;
    });
  }, []);

  const columnOf = useCallback((rect: DOMRect) => {
    const L = layoutRef.current!;
    const fr = flowRef.current!.getBoundingClientRect();
    let col = Math.floor((rect.left + 1 - fr.left) / (L.pageW + L.gap));
    if (L.spread) col -= col % 2;
    return col;
  }, []);

  const goToRect = useCallback(
    (rect: DOMRect | undefined) => {
      if (!rect) return;
      if (layoutRef.current) show(columnOf(rect));
      else {
        const stage = stageRef.current!;
        stage.scrollTop += rect.top - stage.getBoundingClientRect().top - 32;
      }
    },
    [show, columnOf],
  );

  const goToOffset = useCallback(
    (off: number) => {
      const body = bodyRef.current;
      if (!body) return;
      const pt = pointAt(body, off);
      if (!pt) return;
      const r = document.createRange();
      r.setStart(pt.node, pt.offset);
      r.setEnd(pt.node, Math.min(pt.node.data.length, pt.offset + 1));
      goToRect(r.getClientRects()[0] ?? pt.node.parentElement?.getBoundingClientRect());
    },
    [goToRect],
  );

  const goToElement = useCallback((el: Element | null) => goToRect(el?.getClientRects()[0]), [goToRect]);

  /* ---------- layout: pages from CSS columns, figures fitted to a page ---------- */

  const fitFigures = useCallback((colW: number, maxH: number, paging: boolean) => {
    const body = bodyRef.current!;
    const figs = [...body.querySelectorAll<HTMLElement>("figure.fig")];
    for (const f of figs) f.classList.remove("clamped");
    // Read all caption heights in one pass, then write, so the page lays out once per step.
    const caps = figs.map((f) => f.querySelector("figcaption")?.offsetHeight ?? 0);
    // Page mode figure margins are 0.8em + 1em, and the image sits 0.6em above its caption.
    const extra = settingsRef.current.size * 2.4 + 10;
    const room = figs.map((_, i) => maxH - caps[i] - extra);
    figs.forEach((f, i) => paging && room[i] < maxH * 0.45 && f.classList.add("clamped"));
    const caps2 = figs.map((f, i) => (f.classList.contains("clamped") ? (f.querySelector("figcaption")?.offsetHeight ?? 0) + 30 : caps[i]));
    figs.forEach((f, i) => {
      const img = f.querySelector("img");
      if (!img) return;
      const w = Number(img.getAttribute("width")) || 600;
      const h = Number(img.getAttribute("height")) || 400;
      const limit = paging ? maxH - caps2[i] - extra : maxH;
      // Small originals grow a little (never past 1.6x), big ones shrink to the column, tall ones to the page.
      const pref = Math.min(colW, Math.max(w, Math.min(w * 1.6, 460)));
      const dw = Math.max(90, Math.min(pref, (limit * w) / h));
      img.style.width = `${Math.round(dw)}px`;
      img.style.height = `${Math.round((dw * h) / w)}px`;
    });
  }, []);

  const relayout = useCallback(
    (to?: number | null) => {
      const main = mainRef.current;
      const stage = stageRef.current;
      const flow = flowRef.current;
      const body = bodyRef.current;
      if (!main || !stage || !flow || !body) return;
      turning.current?.finish();
      const s = settingsRef.current;
      const target = to ?? anchor.current;
      const fs = s.size;
      const measure = Math.round(MEASURE[s.width] * fs);
      if (s.layout === "pages") {
        const area = main.getBoundingClientRect();
        const phone = area.width < 640;
        const padX = phone ? 22 : 60;
        const padY = phone ? 14 : 28;
        const availW = area.width - 2 * padX;
        const minGap = phone ? 44 : 96;
        const spread = availW >= 2 * Math.min(measure, 26 * fs) + minGap;
        // Two facing pages: each text block sits in its own half of the book, a little nearer the spine
        // than the outer edge, as in a printed book. One page: the text block is centred.
        const half = area.width / 2;
        const pageW = Math.floor(spread ? Math.min(measure, half - padX - minGap / 2) : Math.min(measure, availW));
        const gap = spread ? Math.max(minGap, Math.round((half - pageW) * 0.8)) : minGap;
        const lh = fs * LEADING[s.leading];
        const pageH = Math.max(lh * 8, Math.floor((area.height - 2 * padY) / lh) * lh);
        const width = spread ? 2 * pageW + gap : pageW;
        stage.style.width = `${width}px`;
        stage.style.height = `${pageH}px`;
        stage.style.setProperty("--page-h", `${pageH}px`);
        Object.assign(flow.style, { width: `${width}px`, height: `${pageH}px`, columnWidth: `${pageW}px`, columnGap: `${gap}px`, transform: "" });
        fitFigures(pageW, pageH, true);
        const fr = flow.getBoundingClientRect();
        const step = pageW + gap;
        const colOf = (el: Element | null | undefined) => {
          const r = el?.getClientRects()[0];
          return r ? Math.floor((r.left + 1 - fr.left) / step) : 0;
        };
        const endRects = flow.querySelector(".r-end")?.getClientRects();
        const pages = endRects?.length ? Math.floor((endRects[endRects.length - 1].right - 1 - fr.left) / step) + 1 : 1;
        const last = spread ? Math.max(0, pages - 1 - ((pages - 1) % 2)) : pages - 1;
        const refs = body.querySelector(".refs");
        const heads = [...body.querySelectorAll("h2[id], h3[id], h4[id]")].map((h) => ({ id: h.id, at: colOf(h) }));
        const L: Layout = { pageW, pageH, gap, spread, pages, last, refsPage: refs ? colOf(refs) : pages, heads };
        layoutRef.current = L;
        setLayout(L);
      } else {
        stage.style.width = stage.style.height = "";
        for (const k of ["width", "height", "columnWidth", "columnGap", "transform"] as const) flow.style[k] = "";
        layoutRef.current = null;
        setLayout(null);
        fitFigures(Math.min(measure, body.clientWidth), window.innerHeight * 0.72, false);
        const heads = [...body.querySelectorAll<HTMLElement>("h2[id], h3[id], h4[id]")];
        scrollHeads.current = heads.map((h) => ({ id: h.id, at: h.offsetTop }));
      }
      goToOffset(target);
      if (!s.layout || s.layout === "scroll") onScroll();
      restored.current = true;
      setReady(true);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [fitFigures, goToOffset],
  );
  const scrollHeads = useRef<{ id: string; at: number }[]>([]);

  // Remember the spot, here and on the other devices, a moment after the reader stops moving.
  const saveTimer = useRef(0);
  const remember = useCallback(() => {
    if (!restored.current || !moved.current) return;
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      const off = currentOffset();
      if (off == null) return;
      anchor.current = off;
      setPos(slot, off);
    }, 700);
  }, [currentOffset, setPos, slot]);
  useEffect(() => remember(), [page, remember]);

  // First layout once the article and its typeface are here.
  useEffect(() => {
    if (!article) return;
    let live = true;
    const fs = settingsRef.current.size;
    // The first page waits for the typefaces only briefly. On a slow connection it is laid out in the fallback serif
    // and laid out again, on the same sentence, once Literata arrives, instead of a long skeleton.
    let early = false;
    const fonts = Promise.all([
      document.fonts.load(`${fs}px "Literata Variable"`),
      document.fonts.load(`italic ${fs}px "Literata Variable"`),
      document.fonts.load(`600 ${fs}px "Inter Variable"`),
    ]).catch(() => {});
    const wait = new Promise<"late">((r) => window.setTimeout(() => r("late"), FONT_WAIT));
    void Promise.race([fonts, wait]).then((won) => {
      if (!live) return;
      early = won === "late";
      requestAnimationFrame(() => live && relayout(anchor.current));
    });
    void fonts.then(() => {
      if (!live || !early) return;
      requestAnimationFrame(() => {
        if (!live) return;
        const off = currentOffset();
        if (off != null) anchor.current = off;
        relayout(anchor.current);
      });
    });
    return () => {
      live = false;
    };
  }, [article, relayout, currentOffset]);

  // Type, size or layout changed: lay out again and stay on the same sentence.
  const firstSettings = useRef(true);
  useLayoutEffect(() => {
    if (firstSettings.current) {
      firstSettings.current = false;
      return;
    }
    if (!article) return;
    void document.fonts.load(`${settings.size}px ${settings.font === "serif" ? '"Literata Variable"' : '"Inter Variable"'}`).then(() => relayout(anchor.current));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.size, settings.font, settings.leading, settings.width, settings.layout]);

  useEffect(() => {
    const main = mainRef.current;
    if (!main) return;
    let t = 0;
    let w = main.clientWidth;
    let h = main.clientHeight;
    const ro = new ResizeObserver(() => {
      if (main.clientWidth === w && main.clientHeight === h) return;
      w = main.clientWidth;
      h = main.clientHeight;
      // The text keeps its old layout until relayout, so the spot on screen is still the right one to keep.
      const off = currentOffset();
      if (off != null) anchor.current = off;
      window.clearTimeout(t);
      t = window.setTimeout(() => relayout(anchor.current), 140);
    });
    ro.observe(main);
    return () => {
      ro.disconnect();
      window.clearTimeout(t);
    };
  }, [relayout, currentOffset]);

  // Tab reaches only links and buttons on the page(s) showing; the rest wait until their page turns up.
  useEffect(() => {
    const flow = flowRef.current;
    const stage = stageRef.current;
    if (!flow || !stage) return;
    const all = flow.querySelectorAll<HTMLElement>("a[href], button, [data-r-skip]");
    if (!layout) {
      all.forEach((el) => {
        if (el.dataset.rSkip == null) return;
        el.removeAttribute("tabindex");
        delete el.dataset.rSkip;
      });
      return;
    }
    const sr = stage.getBoundingClientRect();
    all.forEach((el) => {
      const r = el.getClientRects()[0];
      const off = !r || r.right <= sr.left + 1 || r.left >= sr.right - 1;
      if (off && el.dataset.rSkip == null) {
        el.dataset.rSkip = "";
        el.tabIndex = -1;
      } else if (!off && el.dataset.rSkip != null) {
        el.removeAttribute("tabindex");
        delete el.dataset.rSkip;
      }
    });
  }, [page, layout, html]);

  // The offer to resume stays in the footer until the reader moves on their own.
  useEffect(() => {
    if (moved.current) setResume(null);
  }, [page, scrollFrac]);

  /* ---------- turning pages ---------- */

  const turn = useCallback(
    (dir: 1 | -1) => {
      const L = layoutRef.current;
      const flow = flowRef.current;
      const layer = layerRef.current;
      if (!L || !flow || !layer) return;
      turning.current?.finish();
      moved.current = true;
      const from = pageRef.current;
      const to = Math.max(0, Math.min(L.last, from + dir * (L.spread ? 2 : 1)));
      if (to === from) return;
      window.getSelection()?.removeAllRanges();
      if (!settingsRef.current.turn || reduce()) return show(to);
      layer.style.width = `${L.spread ? 2 * L.pageW + L.gap : L.pageW}px`;
      layer.style.height = `${L.pageH}px`;
      turning.current = turnPage(layer, flow, L, from, to, show, () => (turning.current = null));
    },
    [show],
  );

  /* ---------- scroll mode ---------- */

  const scrollRaf = useRef(0);
  const onScroll = useCallback(() => {
    if (layoutRef.current) return;
    cancelAnimationFrame(scrollRaf.current);
    scrollRaf.current = requestAnimationFrame(() => {
      const st = stageRef.current;
      const refs = bodyRef.current?.querySelector<HTMLElement>(".refs");
      if (!st) return;
      const end = refs ? refs.offsetTop - st.clientHeight * 0.6 : st.scrollHeight - st.clientHeight;
      setScrollFrac(Math.max(0, Math.min(1, st.scrollTop / Math.max(1, end))));
      remember();
    });
  }, [remember]);

  /* ---------- highlights ---------- */

  const mine = useMemo(
    () =>
      Object.entries(p.notes)
        .filter(([, x]) => x.v && x.v.slot === slot)
        .map(([id, x]) => [id, x.v!] as [string, Note])
        .sort((a, b) => a[1].s - b[1].s),
    [p.notes, slot],
  );
  const paintKey = useMemo(() => JSON.stringify(mine.map(([id, n]) => [id, n.s, n.e, n.k, n.c, !!n.n])), [mine]);
  useLayoutEffect(() => {
    if (bodyRef.current && article) paint(bodyRef.current, mine);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paintKey, article]);

  // Buttons that open a clamped caption or a big table in full. They carry no text, so offsets stay the same.
  useLayoutEffect(() => {
    const body = bodyRef.current;
    if (!body || !article) return;
    for (const f of body.querySelectorAll("figure.fig")) {
      if (!f.querySelector("figcaption") || f.querySelector(".cap-more")) continue;
      const b = document.createElement("button");
      b.type = "button";
      b.className = "cap-more";
      b.setAttribute("aria-label", "Show the full caption");
      f.append(b);
    }
    for (const f of body.querySelectorAll("figure.tbl")) {
      if (f.querySelector(".tbl-open")) continue;
      const b = document.createElement("button");
      b.type = "button";
      b.className = "tbl-open";
      b.setAttribute("aria-label", "Open the table full size");
      (f.querySelector("figcaption") ?? f).append(b);
    }
  }, [article]);

  const [sel, setSel] = useState<(Pop & { s: number; e: number; q: string }) | null>(null);
  const [active, setActive] = useState<(Pop & { id: string }) | null>(null);
  const [editing, setEditing] = useState(false);
  const [cite, setCite] = useState<(Pop & { html: string }) | null>(null);
  const [lightbox, setLightbox] = useState<Lightbox | null>(null);
  const [panel, setPanel] = useState<"toc" | "notes" | "type" | null>(null);

  useEffect(() => {
    let t = 0;
    const onSel = () => {
      window.clearTimeout(t);
      t = window.setTimeout(() => {
        const body = bodyRef.current;
        if (!body) return;
        const s = selectionOffsets(body);
        if (!s) return setSel(null);
        setActive(null);
        setCite(null);
        setSel({ ...popAt(s.range.getBoundingClientRect(), coarse()), s: s.s, e: s.e, q: s.q });
      }, 140);
    };
    document.addEventListener("selectionchange", onSel);
    return () => {
      document.removeEventListener("selectionchange", onSel);
      window.clearTimeout(t);
    };
  }, []);

  const addNote = (k: Note["k"], c: NoteColor) => {
    if (!sel) return;
    setNote(newId(), { slot, s: sel.s, e: sel.e, q: sel.q, k, c, n: "", at: Date.now() });
    window.getSelection()?.removeAllRanges();
    setSel(null);
  };
  const activeNote = active ? mine.find(([id]) => id === active.id)?.[1] : undefined;
  const changeActive = (patch: Partial<Note>) => active && activeNote && setNote(active.id, { ...activeNote, ...patch });

  const copy = (text: string) => {
    void navigator.clipboard?.writeText(text);
    window.getSelection()?.removeAllRanges();
    setSel(null);
  };

  const flashMark = (id: string) => {
    const marks = bodyRef.current?.querySelectorAll(`mark[data-id="${id}"]`);
    marks?.forEach((m) => {
      m.classList.remove("pulse");
      void (m as HTMLElement).offsetWidth;
      m.classList.add("pulse");
    });
  };

  /* ---------- clicks inside the text ---------- */

  const tap = useRef<{ x: number; y: number; t: number; touch: boolean } | null>(null);
  const onPointerDown = (e: React.PointerEvent) => {
    tap.current = { x: e.clientX, y: e.clientY, t: performance.now(), touch: e.pointerType !== "mouse" };
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const start = tap.current;
    tap.current = null;
    if (!start || !layoutRef.current || !start.touch) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    const quick = performance.now() - start.t < 650;
    const selecting = !window.getSelection()?.isCollapsed;
    if (quick && !selecting && Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.4) turn(dx < 0 ? 1 : -1);
  };

  const onClick = (e: React.MouseEvent) => {
    const t = e.target as HTMLElement;
    const body = bodyRef.current;
    if (!body || t.closest(".r-edge, .r-fail")) return;
    const a = t.closest("a");
    const fig = t.closest("figure");
    if (a?.classList.contains("cite")) {
      e.preventDefault();
      const ids = (a.getAttribute("data-rid") || "").split(/\s+/);
      const refs = ids.map((id) => body.querySelector(`[id="ref-${CSS.escape(id)}"]`)?.innerHTML).filter(Boolean);
      if (refs.length) setCite({ ...popAt(a.getBoundingClientRect()), html: refs.join("<hr>") });
      return;
    }
    if (a?.classList.contains("xref")) {
      e.preventDefault();
      const target = body.querySelector(`[id="${CSS.escape(a.getAttribute("href")!.slice(1))}"]`);
      if (target) openFigure(target as HTMLElement);
      return;
    }
    if (a && a.getAttribute("href")?.startsWith("#")) {
      e.preventDefault();
      moved.current = true;
      goToElement(body.querySelector(`[id="${CSS.escape(a.getAttribute("href")!.slice(1))}"]`));
      return;
    }
    if (a) return;
    if (fig && (t.tagName === "IMG" || t.classList.contains("cap-more") || t.classList.contains("tbl-open"))) return openFigure(fig);
    const mark = t.closest<HTMLElement>("mark[data-id]");
    if (mark && window.getSelection()?.isCollapsed) {
      setSel(null);
      setCite(null);
      setEditing(false);
      setActive({ ...popAt(mark.getBoundingClientRect(), coarse()), id: mark.dataset.id! });
      return;
    }
    setActive(null);
    setCite(null);
    // On a phone, a tap near the edge turns the page, as in a book app.
    if (layoutRef.current && coarse() && window.getSelection()?.isCollapsed) {
      const w = window.innerWidth;
      if (e.clientX > w * 0.8) turn(1);
      else if (e.clientX < w * 0.2) turn(-1);
    }
  };

  const openFigure = (fig: HTMLElement) => {
    const caption = fig.querySelector("figcaption")?.innerHTML ?? "";
    const img = fig.querySelector("img");
    if (img) {
      setLightbox({ img: { src: img.currentSrc || img.src, w: Number(img.getAttribute("width")) || 800, h: Number(img.getAttribute("height")) || 600, alt: img.alt }, caption });
    } else {
      const table = fig.querySelector(".tbl-scroll")?.innerHTML ?? "";
      const foot = fig.querySelector(".tbl-foot")?.outerHTML ?? "";
      setLightbox({ table: table + foot, caption });
    }
  };

  /* ---------- keys ---------- */

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (quizOpenRef.current) return; // the quiz has its own keys
      if ((e.target as HTMLElement)?.closest("input, textarea, select")) return;
      if (e.key === "Escape") {
        e.preventDefault();
        if (lightbox) return setLightbox(null);
        if (sel || active || cite) {
          setSel(null);
          setActive(null);
          setCite(null);
          return;
        }
        if (panel) return setPanel(null);
        return onClose();
      }
      if (!layoutRef.current || e.metaKey || e.ctrlKey || e.altKey || lightbox) return;
      if (e.key === " " && (e.target as HTMLElement)?.closest?.("button, a")) return;
      if (["ArrowRight", "PageDown"].includes(e.key) || (e.key === " " && !e.shiftKey)) {
        e.preventDefault();
        turn(1);
      } else if (["ArrowLeft", "PageUp"].includes(e.key) || (e.key === " " && e.shiftKey)) {
        e.preventDefault();
        turn(-1);
      } else if (e.key === "Home") {
        moved.current = true;
        show(0);
      } else if (e.key === "End") {
        moved.current = true;
        show(layoutRef.current.last);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lightbox, sel, active, cite, panel, onClose, turn, show]);

  useEffect(() => {
    rootRef.current?.focus({ preventScroll: true });
  }, []);

  // Popovers drift away from their text when the page moves.
  useEffect(() => {
    setSel(null);
    setActive(null);
    setCite(null);
  }, [page, settings]);

  /* ---------- figures for the header and bars ---------- */

  const words = article?.words ?? 0;
  const frac = layout ? (layout.refsPage > 0 ? Math.min(1, page / layout.refsPage) : 1) : scrollFrac;
  const wpm = article?.wpm ?? WPM;
  const minLeft = Math.max(0, Math.ceil((words * (1 - frac)) / wpm));
  const currentHead = useMemo(() => {
    const heads = layout ? layout.heads : scrollHeads.current;
    const at = layout ? page + (layout.spread ? 1 : 0) : (stageRef.current?.scrollTop ?? 0) + 80;
    let id = "";
    for (const h of heads) if (h.at <= at) id = h.id;
    return id;
  }, [layout, page, scrollFrac]);

  const openQuiz = useCallback(() => {
    setPanel(null);
    setSel(null);
    setActive(null);
    setCite(null);
    setQuizOpen("first");
  }, []);
  const leaveQuiz = useCallback(
    (section?: string) => {
      setQuizOpen(false);
      rootRef.current?.focus({ preventScroll: true });
      if (section) {
        moved.current = true;
        requestAnimationFrame(() => goToElement(document.getElementById(section)));
      }
    },
    [goToElement],
  );
  const { onDone, setQuiz, done } = p;
  const finishQuiz = useCallback(
    (r: Omit<QuizResult, "best">) => {
      setQuiz(slot, { ...r, best: r.s });
      if (!done) onDone(slot, true); // finishing the quiz means the paper was read
    },
    [setQuiz, onDone, done, slot],
  );
  const noun = p.noun ?? "paper";
  const quizLabel = noun === "exam" ? (p.quiz ? `Retake the final · last ${p.quiz.s}/${p.quiz.n}` : `Start the final · ${questions?.length ?? 0} questions`) : p.quiz ? `Retake the quiz · last ${p.quiz.s}/${p.quiz.n}` : `Take the quiz · ${questions?.length ?? 0} questions`;

  const theme = settings.theme;
  const meta = article?.meta;
  const authors = meta?.authors ?? [];
  const byline = authors.length > 6 ? `${authors.slice(0, 6).join(", ")}, et al.` : authors.join(", ");

  return (
    <div
      ref={rootRef}
      className={`reader r-${theme}${settings.font === "sans" ? " r-sans" : ""}${paged ? " is-paged" : " is-scroll"}${layout?.spread ? " is-spread" : ""}${ready ? " is-ready" : ""}${quizOpen ? " is-quiz" : ""}`}
      tabIndex={-1}
      role="region"
      aria-label="Reader"
      style={
        {
          "--r-size": `${settings.size}px`,
          "--r-leading": LEADING[settings.leading],
          "--r-measure": `${MEASURE[settings.width]}em`,
          "--c": p.color,
        } as React.CSSProperties
      }
    >
      <a
        className="skip"
        href="#"
        onClick={(e) => {
          // Past the toolbar to the text (or the question): focus moves, the page stays where it is.
          e.preventDefault();
          (quizOpen ? rootRef.current?.querySelector<HTMLElement>(".quiz") : stageRef.current)?.focus();
        }}
      >
        {quizOpen ? "Skip to the question" : `Skip to the ${noun === "paper" ? "article" : noun}`}
      </a>
      <div className="r-book">
      <header className="r-bar">
        <button type="button" className="r-btn r-back" onClick={onClose} aria-label="Back to the reading plan">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>
          <span>Plan</span>
        </button>
        <div className="r-title" title={p.title}>
          <i className="r-dot" aria-hidden="true" />
          <span>{p.title}</span>
        </div>
        <div className="r-tools">
          <button type="button" className={`r-btn${panel === "toc" || panel === "notes" ? " on" : ""}`} onClick={() => setPanel(panel === "toc" || panel === "notes" ? null : "toc")} aria-label="Contents and highlights" aria-expanded={panel === "toc" || panel === "notes"}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h10M4 18h13" /></svg>
            {mine.length ? <b className="r-count">{mine.length}</b> : null}
          </button>
          <button type="button" className={`r-btn r-aa${panel === "type" ? " on" : ""}`} onClick={() => setPanel(panel === "type" ? null : "type")} aria-label="Text and page settings" aria-expanded={panel === "type"}>
            <span aria-hidden="true">
              <small>A</small>A
            </span>
          </button>
          {questions?.length ? (
            <button type="button" className={`r-btn r-quiz-btn${quizOpen ? " on" : ""}`} onClick={() => (quizOpen ? leaveQuiz() : openQuiz())} aria-label={quizOpen ? `Back to the ${noun}` : `Quiz on this ${noun}`} aria-pressed={!!quizOpen}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6h11M9 12h11M9 18h11M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2" /></svg>
              <span className="r-btn-label" aria-hidden="true">{quizOpen ? Noun_(noun) : "Quiz"}</span>
            </button>
          ) : null}
          {p.url ? (
            <a className="r-btn" href={p.url} target="_blank" rel="noopener" aria-label="Open on PubMed Central">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 5h5v5M19 5l-8 8M17 14v4a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1h4" /></svg>
            </a>
          ) : null}
        </div>
        <div className="r-progress" aria-hidden="true"><i style={{ transform: `scaleX(${frac})` }} /></div>
      </header>

      <div className="r-main" ref={mainRef} onClick={onClick} onPointerDown={onPointerDown} onPointerUp={onPointerUp}>
        {error ? (
          <LoadFailure error={error} noun={noun} title={p.title} section={p.section} color={p.color} url={p.url} onRetry={retry} onClose={onClose} />
        ) : (
          <>
            {!ready && (
              <div className="r-skeleton" aria-hidden="true">
                <i /><i /><i /><i /><i /><i />
              </div>
            )}
            <div
              className="r-stage"
              ref={stageRef}
              onScroll={onScroll}
              onWheel={() => (moved.current = true)}
              onTouchMove={() => (moved.current = true)}
              onKeyDown={() => (moved.current = true)}
              tabIndex={-1}
              onFocus={(e) => {
                // Tabbing to a link on another page turns to that page (focus on the stage itself, from the skip link, stays put).
                if (!layoutRef.current || e.target === e.currentTarget) return;
                const st = stageRef.current!;
                st.scrollLeft = st.scrollTop = 0;
                moved.current = true;
                goToElement(e.target);
              }}
              aria-busy={!ready}
            >
              <div className="r-flow" ref={flowRef} lang="en">
                {article ? (
                  <>
                    <header className="r-head">
                      <p className="r-kicker">
                        {p.section} · {meta?.journal}
                        {meta?.year ? ` · ${meta.year}` : ""}
                      </p>
                      <h1 dangerouslySetInnerHTML={{ __html: article.title }} />
                      {byline ? <p className="r-byline">{byline}</p> : null}
                      <p className="r-facts">
                        {noun === "exam" ? `${questions?.length ?? 0} questions · tutor mode` : <>About {Math.max(1, Math.round(words / wpm))} min · {meta?.figures ?? 0} figure{meta?.figures === 1 ? "" : "s"}</>}
                        {meta?.doi ? (
                          <>
                            {" · "}
                            <a href={`https://doi.org/${meta.doi}`} target="_blank" rel="noopener">doi</a>
                          </>
                        ) : null}
                      </p>
                    </header>
                    <Body html={html} bodyRef={bodyRef} />
                    <div className="r-end">
                      <p className="r-end-k">{noun === "exam" ? "Ready when you are" : `End of ${noun === "paper" ? "article" : noun}`}</p>
                      {questions?.length ? (
                        <button type="button" className="r-quiz-go" onClick={openQuiz}>
                          {quizLabel}
                          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
                        </button>
                      ) : null}
                      <button type="button" className={`r-done${p.done ? " is-done" : ""}`} onClick={() => p.onDone(slot, !p.done)}>
                        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3.5 8.5 3 3 6-7" /></svg>
                        {noun === "exam" ? (p.done ? "Done" : "Mark as done") : p.done ? "Read" : "Mark as read"}
                      </button>
                      <button type="button" className="r-link" onClick={onClose}>Back to the plan</button>
                    </div>
                  </>
                ) : null}
              </div>
            </div>
            <div className="r-turn" ref={layerRef} aria-hidden="true" />
            {layout ? (
              <>
                <button type="button" className="r-edge prev" onClick={() => turn(-1)} disabled={page <= 0} aria-label="Previous page">
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>
                </button>
                <button type="button" className="r-edge next" onClick={() => turn(1)} disabled={page >= layout.last} aria-label="Next page">
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
                </button>
              </>
            ) : null}
          </>
        )}
      </div>

      <footer className="r-foot">
        {!ready || error ? (
          <span />
        ) : layout ? (
          <span className="r-pageno">
            {/* Touch screens get visible turn buttons here; the page edges and swipes still turn too. */}
            <button type="button" className="r-pg" onClick={() => turn(-1)} disabled={page <= 0} aria-label="Previous page">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>
            </button>
            <span>
              Page {page + 1}
              {layout.spread && page + 2 <= layout.pages ? `–${page + 2}` : ""} of {layout.pages}
            </span>
            <button type="button" className="r-pg" onClick={() => turn(1)} disabled={page >= layout.last} aria-label="Next page">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
            </button>
          </span>
        ) : (
          <span>{Math.round(frac * 100)}%</span>
        )}
        {ready && resume != null && frac < 1 ? (
          <button
            type="button"
            className="r-resume"
            onClick={() => {
              moved.current = true;
              goToOffset(resume);
              setResume(null);
            }}
          >
            Continue<span className="r-resume-long"> where you left off</span>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
          </button>
        ) : frac >= 1 && article && questions?.length ? (
          <button type="button" className="r-foot-done r-foot-quiz" onClick={openQuiz}>
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3.5 8.5 3 3 6-7" /></svg>
            {p.quiz ? `Quiz · ${p.quiz.s}/${p.quiz.n}` : "Take the quiz"}
          </button>
        ) : frac >= 1 && article ? (
          <button type="button" className={`r-foot-done${p.done ? " is-done" : ""}`} onClick={() => p.onDone(slot, !p.done)}>
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3.5 8.5 3 3 6-7" /></svg>
            {p.done ? "Read" : "Mark as read"}
          </button>
        ) : null}
        <span className="r-foot-end">
          <span className="r-left">{!ready || error || noun === "exam" ? "" : frac >= 1 ? "References" : `${minLeft} min left`}</span>
          <button type="button" className="r-foot-back" onClick={onClose}>
            Plan
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </span>
      </footer>

      {quizOpen && questions?.length ? (
        <Quiz questions={questions} result={p.quiz} done={p.done} start={quizOpen === "results" ? "results" : "first"} onFinish={finishQuiz} onRead={leaveQuiz} onPlan={onClose} noun={noun} saveKey={p.round ? `${slot}@${p.round}` : undefined} />
      ) : null}
      {panel ? <div className="r-scrim" onClick={() => setPanel(null)} aria-hidden="true" /> : null}
      <aside className={`r-panel${panel === "toc" || panel === "notes" ? " open" : ""}`} aria-hidden={!(panel === "toc" || panel === "notes")} inert={!(panel === "toc" || panel === "notes")}>
        <div className="r-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={panel === "toc"} onClick={() => setPanel("toc")}>Contents</button>
          <button type="button" role="tab" aria-selected={panel === "notes"} onClick={() => setPanel("notes")}>
            Highlights{mine.length ? ` ${mine.length}` : ""}
          </button>
        </div>
        {panel === "notes" ? (
          mine.length ? (
            <ul className="r-notes">
              {mine.map(([id, n]) => (
                <li key={id}>
                  <button
                    type="button"
                    className={`r-note ${n.k} ${n.c}`}
                    onClick={() => {
                      moved.current = true;
                      goToOffset(n.s);
                      if (coarse()) setPanel(null);
                      window.setTimeout(() => flashMark(id), 60);
                    }}
                  >
                    <span className="q">{n.q}</span>
                    {n.n ? <span className="n">{n.n}</span> : null}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="r-empty">Select any text to highlight or underline it. Highlights sync to your other devices.</p>
          )
        ) : (
          <nav className="r-toc" aria-label="Contents">
            {(meta?.toc ?? []).map((t) => (
              <button
                key={t.id}
                type="button"
                className={`l${t.level}${t.id === currentHead ? " on" : ""}`}
                onClick={() => {
                  moved.current = true;
                  goToElement(bodyRef.current?.querySelector(`[id="${CSS.escape(t.id)}"]`) ?? null);
                  if (coarse()) setPanel(null);
                }}
              >
                {t.title}
              </button>
            ))}
          </nav>
        )}
      </aside>
      {panel === "type" ? <TypePanel settings={settings} set={set} /> : null}
      </div>

      {/* selection toolbar */}
      {sel ? (
        <div className={`r-pop r-tool${sel.below ? " below" : ""}`} style={{ left: sel.x, top: sel.y }} onPointerDown={(e) => e.preventDefault()} role="toolbar" aria-label="Highlight">
          {COLORS.map((c) => (
            <button key={c} type="button" className={`r-sw ${c}`} onClick={() => addNote("hl", c)} aria-label={`Highlight ${c}`} />
          ))}
          <i className="r-sep" />
          <button type="button" className="r-tb" onClick={() => addNote("ul", "blue")} aria-label="Underline">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4v7a5 5 0 0 0 10 0V4M5 20h14" /></svg>
          </button>
          <button type="button" className="r-tb" onClick={() => copy(sel.q)} aria-label="Copy">
            <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" /></svg>
          </button>
        </div>
      ) : null}

      {/* an existing highlight */}
      {active && activeNote ? (
        <div className={`r-pop r-tool${active.below ? " below" : ""}${editing ? " editing" : ""}`} style={{ left: active.x, top: active.y }} role="dialog" aria-label="Highlight">
          <div className="r-tool-row">
            {COLORS.map((c) => (
              <button key={c} type="button" className={`r-sw ${c}${activeNote.k === "hl" && activeNote.c === c ? " on" : ""}`} onClick={() => changeActive({ k: "hl", c })} aria-label={`Make it ${c}`} />
            ))}
            <i className="r-sep" />
            <button type="button" className={`r-tb${activeNote.k === "ul" ? " on" : ""}`} onClick={() => changeActive({ k: activeNote.k === "ul" ? "hl" : "ul" })} aria-label="Underline instead">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4v7a5 5 0 0 0 10 0V4M5 20h14" /></svg>
            </button>
            <button type="button" className={`r-tb${editing || activeNote.n ? " on" : ""}`} onClick={() => setEditing((v) => !v)} aria-label="Note">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4" /></svg>
            </button>
            <button type="button" className="r-tb" onClick={() => copy(activeNote.q)} aria-label="Copy">
              <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" /></svg>
            </button>
            <button
              type="button"
              className="r-tb danger"
              onClick={() => {
                setNote(active.id, null);
                setActive(null);
              }}
              aria-label="Remove"
            >
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12" /></svg>
            </button>
          </div>
          {editing ? <NoteEditor key={active.id} value={activeNote.n} onSave={(n) => (changeActive({ n }), setEditing(false))} /> : activeNote.n ? <p className="r-note-text">{activeNote.n}</p> : null}
        </div>
      ) : null}

      {cite ? (
        <div className={`r-pop r-cite${cite.below ? " below" : ""}`} style={{ left: cite.x, top: cite.y }} role="note">
          <div dangerouslySetInnerHTML={{ __html: cite.html }} />
        </div>
      ) : null}

      {lightbox ? (
        <div className="r-lightbox" role="dialog" aria-modal="true" aria-label="Figure" onClick={() => setLightbox(null)}>
          <div className="r-lb-inner" onClick={(e) => e.stopPropagation()}>
            {lightbox.img ? (
              <img
                src={lightbox.img.src}
                alt={lightbox.img.alt}
                style={{ aspectRatio: `${lightbox.img.w} / ${lightbox.img.h}`, width: `min(100%, calc((100dvh - 230px) * ${(lightbox.img.w / lightbox.img.h).toFixed(4)}), ${Math.round(lightbox.img.w * 1.8)}px)` }}
              />
            ) : (
              <div className="r-lb-table" dangerouslySetInnerHTML={{ __html: lightbox.table ?? "" }} />
            )}
            {lightbox.caption ? <p className="r-lb-cap" dangerouslySetInnerHTML={{ __html: lightbox.caption }} /> : null}
          </div>
          <button type="button" className="r-btn r-lb-close" onClick={() => setLightbox(null)} aria-label="Close">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </div>
      ) : null}
    </div>
  );
}

function NoteEditor({ value, onSave }: { value: string; onSave: (v: string) => void }) {
  const [v, setV] = useState(value);
  return (
    <form
      className="r-note-edit"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(v.trim());
      }}
    >
      <textarea
        autoFocus
        value={v}
        maxLength={4000}
        rows={3}
        placeholder="Add a note"
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) onSave(v.trim());
          if (e.key === "Escape") e.stopPropagation();
        }}
      />
      <button type="submit" className="r-save">Save</button>
    </form>
  );
}

function TypePanel({ settings, set }: { settings: Settings; set: <K extends keyof Settings>(k: K, v: Settings[K]) => void }) {
  const i = SIZES.indexOf(settings.size);
  const idx = i < 0 ? 4 : i;
  const seg = <K extends keyof Settings>(k: K, opts: [Settings[K], string][], label: string) => (
    <div className="r-seg" role="radiogroup" aria-label={label}>
      {opts.map(([v, l]) => (
        <button key={String(v)} type="button" role="radio" aria-checked={settings[k] === v} onClick={() => set(k, v)}>
          {l}
        </button>
      ))}
    </div>
  );
  return (
    <div className="r-pop r-type" role="dialog" aria-label="Text and page settings">
      <div className="r-themes" role="radiogroup" aria-label="Page colour">
        {THEMES.map((t) => (
          <button key={t.id} type="button" role="radio" aria-checked={settings.theme === t.id} onClick={() => set("theme", t.id)} style={{ background: t.bg, color: t.ink }}>
            Aa<span>{t.label}</span>
          </button>
        ))}
      </div>
      <div className="r-size">
        <button type="button" onClick={() => set("size", SIZES[Math.max(0, idx - 1)])} disabled={idx === 0} aria-label="Smaller text">
          <small>A</small>
        </button>
        <span aria-live="polite">{settings.size}px</span>
        <button type="button" onClick={() => set("size", SIZES[Math.min(SIZES.length - 1, idx + 1)])} disabled={idx === SIZES.length - 1} aria-label="Larger text">
          A
        </button>
      </div>
      {seg("font", [["serif", "Serif"], ["sans", "Sans"]], "Typeface")}
      {seg("leading", [["compact", "Tight"], ["normal", "Normal"], ["loose", "Airy"]], "Line spacing")}
      {seg("width", [["narrow", "Narrow"], ["medium", "Medium"], ["wide", "Wide"]], "Line length")}
      {seg("layout", [["pages", "Pages"], ["scroll", "Scroll"]], "Layout")}
      <label className="r-check">
        <input type="checkbox" checked={settings.turn} onChange={(e) => set("turn", e.target.checked)} disabled={settings.layout !== "pages"} />
        Page-turn animation
      </label>
    </div>
  );
}

/* When a paper can't be shown: what happened in plain words, the paper it was, and the one useful next step.
   Try again clears the error, so the reader's own skeleton shows while it asks again.
   Adapted from React Bits Pro App UI `empty-state-4` (load failure with a retry), in the reader's own colours. */
function LoadFailure({ error, noun, title, section, color, url, onRetry, onClose }: { error: ArticleError; noun: string; title: string; section: string; color: string; url: string; onRetry: () => void; onClose: () => void }) {
  const kind = noun !== "paper" ? "missing-guide" : error.unset ? "unset" : error.status === 404 ? "missing" : error.status === 401 ? "locked" : error.status === 0 ? "offline" : "down";
  const copy = {
    "missing-guide": [`This ${noun} isn't here yet`, `The ${noun} didn't come with this version of the site. Reloading the page usually brings it in.`],
    missing: ["This paper isn't in your library yet", "It hasn't been imported, so there's no copy to read here. The original is free on PubMed Central."],
    locked: ["Sync is locked on this device", "Papers come from your library, which needs the passcode. Enter it once on the plan, then open this again."],
    unset: ["The paper library isn't connected here", "This copy of the site has no library behind it, so papers can't open in the reader. The original is free on PubMed Central, and your ticks are saved on this device."],
    offline: ["Couldn't reach the library", "Check your connection, then try again. Nothing is lost: ticks, highlights and notes are saved on this device."],
    down: ["The library didn't answer", "It may be down for a moment. Try again shortly. Nothing is lost: ticks, highlights and notes are saved on this device."],
  }[kind];
  const canRetry = kind === "down" || kind === "offline" || kind === "missing-guide";
  return (
    <div className="r-fail" role="alert">
      <div className="r-fail-card">
        <div className="r-fail-head">
          <svg viewBox="0 0 24 24" aria-hidden="true">{kind === "locked" ? <><rect x="5" y="10.5" width="14" height="10" rx="2.5" /><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" /></> : <><path d="M12 9v4M12 17h.01" /><path d="M10.3 3.9 2.4 17.5A2 2 0 0 0 4.1 20.5h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" /></>}</svg>
          <div>
            <h2 className="r-fail-t">{copy[0]}</h2>
            <p>{copy[1]}</p>
          </div>
        </div>
        <dl className="r-fail-dl">
          <div><dt>{noun === "paper" ? "Paper" : noun[0].toUpperCase() + noun.slice(1)}</dt><dd>{title}</dd></div>
          <div><dt>Section</dt><dd><i style={{ background: color }} aria-hidden="true" />{section}</dd></div>
        </dl>
        <div className="r-fail-row">
          {canRetry ? (
            <button type="button" className="r-fail-btn is-main" onClick={onRetry}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /></svg>
              Try again
            </button>
          ) : null}
          {url && kind !== "locked" ? (
            <a className={`r-fail-btn${canRetry ? "" : " is-main"}`} href={url} target="_blank" rel="noopener">
              Read on PubMed Central
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 5h5v5M19 5l-8 8M17 14v4a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1h4" /></svg>
            </a>
          ) : null}
          <button type="button" className={`r-fail-btn${kind === "locked" ? " is-main" : ""}`} onClick={onClose}>Back to the plan</button>
        </div>
      </div>
    </div>
  );
}

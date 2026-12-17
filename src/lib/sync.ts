import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_ORDER, SLOT_BY_ORIGINAL_DAY, normalizeOrder, type Catchup } from "./plan";

/**
 * Synced state. Every value carries the time it was last changed, so two
 * devices can merge field by field: the newer change wins.
 */
export type Stamped<T> = { v: T; t: number };
/** A highlight or underline in the reader, anchored by character offsets into the article's text. */
export type Note = {
  slot: string;
  /** start and end offsets into the article text */
  s: number;
  e: number;
  /** the quoted text, to re-find the passage if offsets ever drift */
  q: string;
  k: "hl" | "ul";
  c: NoteColor;
  /** optional note typed by the reader */
  n: string;
  /** when it was made */
  at: number;
};
export type NoteColor = "yellow" | "green" | "blue" | "pink";
/** The last finished attempt at a paper's quiz: score s of n, the choice per question (-1 skipped; hot spots 1 hit, 0 miss), and the best score so far. */
export type QuizResult = { s: number; n: number; at: number; a: number[]; best: number };
export type Doc = {
  done: Record<string, Stamped<boolean>>;
  order: Stamped<string[]>;
  /** highlight id to note; null once removed so the removal syncs too */
  notes: Record<string, Stamped<Note | null>>;
  /** slot to the character offset where reading stopped */
  pos: Record<string, Stamped<number>>;
  /** slot to its latest quiz result */
  quiz: Record<string, Stamped<QuizResult | null>>;
  /** the NIS / RISC sprint: its round (bumped by a reset) and the day it started; null until first opened */
  sprint: Stamped<Sprint | null>;
  /** the physics book's sprint, kept apart from the NIS / RISC one */
  psprint: Stamped<Sprint | null>;
  /** the core plan's last catch-up: the unread papers moved to that day onward; null until used */
  catchup: Stamped<Catchup | null>;
};
/** A book's round, the day it started, and its last catch-up if any (a reset drops it). */
export type Sprint = { round: number; start: string; catchup?: Catchup };
export type SyncStatus = "connecting" | "synced" | "syncing" | "local" | "offline" | "locked";

const KEY = "abr-core-state-v2";
const LEGACY_KEY = "abr-core-plan-2027-v1";
/** The sync passcode, remembered on this device after the first unlock. */
const PASS_KEY = "abr-sync-key";
const POLL_MS = 15_000;
const PUSH_DELAY_MS = 500;

const emptyDoc = (): Doc => ({ done: {}, order: { v: DEFAULT_ORDER, t: 0 }, notes: {}, pos: {}, quiz: {}, sprint: { v: null, t: 0 }, psprint: { v: null, t: 0 }, catchup: { v: null, t: 0 } });
const newer = <T,>(a: Stamped<T> | undefined, b: Stamped<T> | undefined, fallback: Stamped<T>) => ((b?.t ?? 0) > (a?.t ?? 0) ? b! : (a ?? fallback));

function mergeMap<T>(a: Record<string, Stamped<T>> = {}, b: Record<string, Stamped<T>> = {}) {
  const out = { ...a };
  for (const [k, entry] of Object.entries(b)) if (entry && (!out[k] || entry.t > out[k].t)) out[k] = entry;
  return out;
}

export function mergeDocs(a: Doc, b: Doc): Doc {
  const order = (b.order?.t ?? 0) > (a.order?.t ?? 0) ? b.order : a.order;
  const sprint = newer(a.sprint, b.sprint, emptyDoc().sprint);
  const psprint = newer(a.psprint, b.psprint, emptyDoc().psprint);
  const catchup = newer(a.catchup, b.catchup, emptyDoc().catchup);
  return { done: mergeMap(a.done, b.done), order, notes: mergeMap(a.notes, b.notes), pos: mergeMap(a.pos, b.pos), quiz: mergeMap(a.quiz, b.quiz), sprint, psprint, catchup };
}

function sameDoc(a: Doc, b: Doc) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function loadLocal(): Doc {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved) {
      const doc = JSON.parse(saved) as Doc;
      return { done: doc.done ?? {}, order: doc.order ?? emptyDoc().order, notes: doc.notes ?? {}, pos: doc.pos ?? {}, quiz: doc.quiz ?? {}, sprint: doc.sprint ?? emptyDoc().sprint, psprint: doc.psprint ?? emptyDoc().psprint, catchup: doc.catchup ?? emptyDoc().catchup };
    }
    // One-time migration from the old single-file page, which keyed ticks by day number.
    const legacy = JSON.parse(localStorage.getItem(LEGACY_KEY) || "{}") as { done?: Record<string, number> };
    const doc = emptyDoc();
    for (const [day, t] of Object.entries(legacy.done ?? {})) {
      const slot = SLOT_BY_ORIGINAL_DAY[day];
      if (slot) doc.done[slot] = { v: true, t: typeof t === "number" ? t : Date.now() };
    }
    return doc;
  } catch {
    return emptyDoc();
  }
}

const passcode = () => {
  try {
    return localStorage.getItem(PASS_KEY) ?? "";
  } catch {
    return "";
  }
};
export const authHeaders = (pass = passcode()) => headers(pass);
const headers = (pass = passcode()) => ({ "Content-Type": "application/json", ...(pass ? { "x-sync-key": pass } : {}) });

function saveLocal(doc: Doc) {
  try {
    localStorage.setItem(KEY, JSON.stringify(doc));
  } catch {
    /* storage full or blocked: the server copy still holds it */
  }
}

export function usePlanState() {
  const [doc, setDoc] = useState<Doc>(loadLocal);
  const [status, setStatus] = useState<SyncStatus>("connecting");
  const statusRef = useRef(status);
  statusRef.current = status;
  const docRef = useRef(doc);
  const dirty = useRef(false);
  const pushTimer = useRef<number>(0);
  const inflight = useRef(false);

  const apply = useCallback((next: Doc) => {
    if (sameDoc(next, docRef.current)) return;
    docRef.current = next;
    saveLocal(next);
    setDoc(next);
  }, []);

  const exchange = useCallback(
    async (method: "GET" | "PUT") => {
      if (inflight.current) return;
      inflight.current = true;
      const sending = method === "PUT";
      if (sending) {
        dirty.current = false;
        setStatus("syncing");
      }
      try {
        const res = await fetch("/api/state", {
          method,
          headers: headers(),
          body: sending ? JSON.stringify(docRef.current) : undefined,
        });
        if (res.status === 401) {
          // Keep changes on this device; they are sent after the passcode is entered.
          dirty.current = false;
          setStatus("locked");
          return;
        }
        if (!res.ok) throw new Error(String(res.status));
        const remote = (await res.json()) as Doc & { configured?: false };
        if (remote.configured === false) {
          dirty.current = false;
          setStatus("local");
          return;
        }
        const merged = mergeDocs(docRef.current, remote);
        apply(merged);
        // If this device has changes the server has not seen (e.g. made while offline), send them.
        if (!sending && !sameDoc(merged, remote)) dirty.current = true;
        setStatus("synced");
      } catch {
        if (sending) dirty.current = true;
        setStatus("offline");
      } finally {
        inflight.current = false;
        if (dirty.current) schedulePush();
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [apply],
  );

  const schedulePush = useCallback(() => {
    window.clearTimeout(pushTimer.current);
    pushTimer.current = window.setTimeout(() => void exchange("PUT"), PUSH_DELAY_MS);
  }, [exchange]);

  const change = useCallback(
    (fn: (d: Doc) => Doc) => {
      apply(fn(docRef.current));
      dirty.current = true;
      schedulePush();
    },
    [apply, schedulePush],
  );

  useEffect(() => {
    void exchange("GET");
    const poll = window.setInterval(() => {
      if (document.visibilityState === "visible" && !dirty.current && statusRef.current !== "locked") void exchange("GET");
    }, POLL_MS);
    const onFocus = () => !dirty.current && statusRef.current !== "locked" && void exchange("GET");
    const onStorage = (e: StorageEvent) => e.key === KEY && apply(loadLocal());
    window.addEventListener("focus", onFocus);
    window.addEventListener("storage", onStorage);
    return () => {
      window.clearInterval(poll);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("storage", onStorage);
    };
  }, [exchange, apply]);

  const done = useMemo(() => {
    const out: Record<string, boolean> = {};
    for (const [slot, e] of Object.entries(doc.done)) if (e.v) out[slot] = true;
    return out;
  }, [doc.done]);
  const order = useMemo(() => normalizeOrder(doc.order.v), [doc.order]);

  const setDone = useCallback(
    (slot: string, value: boolean) =>
      change((d) => ({ ...d, done: { ...d.done, [slot]: { v: value, t: Date.now() } } })),
    [change],
  );
  const setOrder = useCallback(
    (next: string[]) => change((d) => ({ ...d, order: { v: next, t: Date.now() } })),
    [change],
  );

  const setNote = useCallback(
    (id: string, note: Note | null) => change((d) => ({ ...d, notes: { ...d.notes, [id]: { v: note, t: Date.now() } } })),
    [change],
  );
  const setPos = useCallback(
    (slot: string, offset: number) => {
      if (docRef.current.pos[slot]?.v === offset) return;
      change((d) => ({ ...d, pos: { ...d.pos, [slot]: { v: offset, t: Date.now() } } }));
    },
    [change],
  );

  const setQuiz = useCallback(
    (slot: string, result: QuizResult) =>
      change((d) => {
        // A best from a different set of questions (the bank changed size) doesn't carry over.
        const prev = d.quiz[slot]?.v;
        const best = Math.max(result.s, prev && prev.n === result.n ? prev.best : 0);
        return { ...d, quiz: { ...d.quiz, [slot]: { v: { ...result, best }, t: Date.now() } } };
      }),
    [change],
  );

  const setSprint = useCallback((next: Sprint) => change((d) => ({ ...d, sprint: { v: next, t: Date.now() } })), [change]);
  const setPsprint = useCallback((next: Sprint) => change((d) => ({ ...d, psprint: { v: next, t: Date.now() } })), [change]);
  /** One change for every plan caught up at once, so the devices never see half of it. */
  const catchUp = useCallback(
    (next: { core?: Catchup; sprint?: Sprint; psprint?: Sprint }) =>
      change((d) => {
        const t = Date.now();
        return { ...d, ...(next.core ? { catchup: { v: next.core, t } } : {}), ...(next.sprint ? { sprint: { v: next.sprint, t } } : {}), ...(next.psprint ? { psprint: { v: next.psprint, t } } : {}) };
      }),
    [change],
  );

  /** Checks a passcode with the server; on success remembers it on this device and syncs. */
  const unlock = useCallback(
    async (pass: string) => {
      const p = pass.trim();
      if (!p) return false;
      const res = await fetch("/api/state", { headers: headers(p) }).catch(() => null);
      if (!res || res.status === 401) return false;
      try {
        localStorage.setItem(PASS_KEY, p);
      } catch {
        /* private mode: works for this visit only */
      }
      setStatus("connecting");
      await exchange("GET");
      return true;
    },
    [exchange],
  );

  return { done, order, setDone, setOrder, status, unlock, notes: doc.notes, pos: doc.pos, setNote, setPos, quiz: doc.quiz, setQuiz, sprint: doc.sprint?.v ?? null, setSprint, psprint: doc.psprint?.v ?? null, setPsprint, catchup: doc.catchup?.v ?? null, catchUp };
}

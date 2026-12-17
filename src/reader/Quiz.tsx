import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { QuizResult } from "@/lib/sync";
import type { Question } from "./load";

/* The end-of-article quiz, laid out like the book it opens in: on a wide screen the case (stem and image) is the
   left page and the answer choices with their feedback are the right page; on a phone they stack.
   Tutor mode: each answer is checked as you go, with the explanation and a link back to the section it tests. */

type Props = {
  questions: Question[];
  /** the paper is ticked in the plan (finishing the quiz ticks it) */
  done?: boolean;
  result: QuizResult | null;
  /** "results" opens on the score of the last attempt, when there is one */
  start: "first" | "results";
  onFinish: (r: Omit<QuizResult, "best">) => void;
  /** back to the paper, at a section when given */
  onRead: (section?: string) => void;
  onPlan: () => void;
  /** what the quiz is on, for its wording */
  noun?: "paper" | "chapter" | "lesson" | "exam";
  /** keeps unfinished answers on this device under this key, so a long quiz can be left and resumed */
  saveKey?: string;
};

type Pick = number | null;
type Mark = { x: number; y: number } | null;

const LETTERS = "ABCDE";
const KIND: Record<string, string> = {
  "image-dx": "Diagnosis",
  "image-finding": "Finding",
  "image-association": "Association",
  "image-pattern": "Pattern",
  "image-next": "Next step",
  hotspot: "Hot spot",
  concept: "Concept",
  management: "Management",
  physics: "Physics",
  pitfall: "Pitfall",
  scenario: "Scenario",
  regulation: "Regulation",
  numbers: "Numbers",
};
/** Above this many questions the footer shows a progress bar instead of one dot per question. */
const DOTS_MAX = 40;
const SAVE_PREFIX = "abr-quiz-progress:";

type Saved = { picks: Pick[]; checked: boolean[] };
function loadSaved(key: string | undefined, n: number): Saved | null {
  if (!key) return null;
  try {
    const s = JSON.parse(localStorage.getItem(SAVE_PREFIX + key) || "null") as Saved | null;
    return s && s.picks?.length === n && s.checked?.length === n && s.checked.some(Boolean) ? s : null;
  } catch {
    return null;
  }
}
/** A click counts if it lands in the box or within this margin of it (a fraction of the image). */
const SLACK = 0.03;

const hit = (q: Question, m: Mark) => !!m && !!q.spot && m.x >= q.spot[0] - SLACK && m.x <= q.spot[2] + SLACK && m.y >= q.spot[1] - SLACK && m.y <= q.spot[3] + SLACK;

function tier(pct: number) {
  if (pct >= 80) return { cls: "ok", text: "Strong. You've got this paper." };
  if (pct >= 60) return { cls: "mid", text: "Good. Go over the ones you missed." };
  return { cls: "bad", text: "Worth another read. Start with the sections below." };
}

/** The image, sized to fit its page exactly, so a hot spot click maps straight onto the picture. */
function CaseImage({ q, mark, reveal, onMark, onZoom }: { q: Question; mark: Mark; reveal: boolean; onMark: ((m: Mark) => void) | null; onZoom: () => void }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const img = q.img!;
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const fit = () => {
      const { width, height } = el.getBoundingClientRect();
      const s = Math.min(width / img.w, height / img.h, 1.6);
      setSize({ w: Math.floor(img.w * s), h: Math.floor(img.h * s) });
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [img.w, img.h]);
  const spot = q.spot;
  return (
    <div className="q-img" ref={boxRef} style={{ "--ar": `${img.w} / ${img.h}` } as CSSProperties}>
      {size ? (
        <button
          type="button"
          className={`q-img-in${onMark ? " is-target" : ""}`}
          style={{ width: size.w, height: size.h }}
          aria-label={onMark ? `${img.alt}. Click where you see the abnormality.` : `${img.alt}. Enlarge`}
          onClick={(e) => {
            if (!onMark) return onZoom();
            const r = e.currentTarget.getBoundingClientRect();
            onMark({ x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height });
          }}
        >
          <img src={`/api/img?k=${encodeURIComponent(img.k)}`} width={img.w} height={img.h} alt="" draggable={false} />
          {reveal && spot ? (
            <i className="q-spot" style={{ left: `${spot[0] * 100}%`, top: `${spot[1] * 100}%`, width: `${(spot[2] - spot[0]) * 100}%`, height: `${(spot[3] - spot[1]) * 100}%` }} />
          ) : null}
          {mark ? <i className={`q-mark${reveal ? (hit(q, mark) ? " ok" : " bad") : ""}`} style={{ left: `${mark.x * 100}%`, top: `${mark.y * 100}%` }} /> : null}
        </button>
      ) : null}
    </div>
  );
}

export default function Quiz({ questions, result, done, start, onFinish, onRead, onPlan, noun = "paper", saveKey }: Props) {
  const n = questions.length;
  const Noun = noun === "exam" ? "Overview" : noun === "chapter" ? "Chapter" : noun === "lesson" ? "Lesson" : "Paper";
  const back = noun === "exam" ? "Back to the overview" : `Back to the ${noun}`;
  // A finished attempt on record can be reviewed: its choices come back (hot spots only as hit or miss).
  const fromResult = useCallback(() => {
    const a = result && result.n === n ? result.a : null;
    return {
      picks: questions.map((q, i) => (a && q.options ? (a[i] >= 0 ? a[i] : null) : null)),
      marks: questions.map(() => null as Mark),
      hits: questions.map((q, i) => (a && !q.options ? a[i] === 1 : null)),
      checked: questions.map(() => !!a),
    };
  }, [questions, result, n]);
  const [saved] = useState(() => (start === "results" && result && result.n === n ? null : loadSaved(saveKey, n)));
  const [state, setState] = useState(() =>
    start === "results" && result && result.n === n
      ? fromResult()
      : saved
        ? { picks: saved.picks, marks: questions.map(() => null as Mark), hits: questions.map(() => null as boolean | null), checked: saved.checked }
        : { picks: questions.map(() => null as Pick), marks: questions.map(() => null as Mark), hits: questions.map(() => null as boolean | null), checked: questions.map(() => false) },
  );
  const [view, setView] = useState<number | "results">(() => (start === "results" && result && result.n === n ? "results" : saved ? Math.max(0, saved.checked.indexOf(false)) : 0));
  // Unfinished answers stay on this device until the quiz is finished.
  useEffect(() => {
    if (!saveKey || finished.current) return;
    try {
      if (state.checked.some(Boolean)) localStorage.setItem(SAVE_PREFIX + saveKey, JSON.stringify({ picks: state.picks, checked: state.checked }));
    } catch {
      /* storage full: the attempt just isn't resumable */
    }
  }, [saveKey, state.picks, state.checked]);
  const [zoom, setZoom] = useState(false);
  // Finished only if the attempt on record is for this same set of questions; when the bank has changed size (or a
  // book round uses the other half), it starts fresh and must save and tick the paper when done.
  const finished = useRef(start === "results" && !!result && result.n === n);
  const rootRef = useRef<HTMLDivElement>(null);

  const correct = useCallback(
    (i: number) => {
      const q = questions[i];
      if (!state.checked[i]) return null;
      return q.options ? state.picks[i] === q.answer : state.marks[i] ? hit(q, state.marks[i]) : !!state.hits[i];
    },
    [questions, state],
  );
  const answered = state.checked.filter(Boolean).length;
  const score = questions.reduce((s, _, i) => s + (correct(i) ? 1 : 0), 0);

  const i = view === "results" ? -1 : view;
  const q = i >= 0 ? questions[i] : null;
  const isChecked = i >= 0 && state.checked[i];
  const ready = !!q && (q.options ? state.picks[i] != null : !!state.marks[i]);

  const pick = (j: number) => !isChecked && setState((s) => ({ ...s, picks: s.picks.map((v, k) => (k === i ? j : v)) }));
  const mark = (m: Mark) => !isChecked && setState((s) => ({ ...s, marks: s.marks.map((v, k) => (k === i ? m : v)) }));
  const check = () => ready && setState((s) => ({ ...s, checked: s.checked.map((v, k) => (k === i ? true : v)) }));

  const next = useCallback(() => {
    if (i < 0) return;
    const nextOpen = state.checked.findIndex((c, k) => !c && k > i);
    const anyOpen = state.checked.findIndex((c) => !c);
    const to = nextOpen >= 0 ? nextOpen : anyOpen >= 0 ? anyOpen : i + 1 < n && finished.current ? i + 1 : "results";
    setView(to);
  }, [i, n, state.checked]);

  // The attempt is saved the moment the last answer is checked.
  useEffect(() => {
    if (finished.current || answered < n) return;
    finished.current = true;
    if (saveKey) localStorage.removeItem(SAVE_PREFIX + saveKey);
    onFinish({ s: score, n, at: Date.now(), a: questions.map((qq, k) => (qq.options ? (state.picks[k] ?? -1) : correct(k) ? 1 : 0)) });
  }, [answered, n, score, questions, state.picks, correct, onFinish]);

  const retake = () => {
    finished.current = false;
    if (saveKey) localStorage.removeItem(SAVE_PREFIX + saveKey);
    setState({ picks: questions.map(() => null), marks: questions.map(() => null), hits: questions.map(() => null), checked: questions.map(() => false) });
    setView(0);
  };

  // Each new page starts at its top, and keyboard focus moves with it.
  useEffect(() => {
    rootRef.current?.querySelectorAll(".q-page").forEach((p) => (p.scrollTop = 0));
    rootRef.current?.scrollTo?.({ top: 0 });
    rootRef.current?.focus({ preventScroll: true });
  }, [view]);

  // Once an answer is checked, bring the verdict and explanation into view (the Next row is pinned below it).
  const checkedNow = i >= 0 && state.checked[i];
  useEffect(() => {
    if (!checkedNow) return;
    const fb = rootRef.current?.querySelector<HTMLElement>(".q-fb");
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    requestAnimationFrame(() => fb?.scrollIntoView({ block: "nearest", behavior: still ? "auto" : "smooth" }));
  }, [checkedNow, i]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement)?.closest("input, textarea")) return;
      if (e.key === "Escape") {
        e.preventDefault();
        if (zoom) return setZoom(false);
        return onRead();
      }
      if (zoom || !q) return;
      const k = e.key.toUpperCase();
      const j = /^[1-5]$/.test(k) ? Number(k) - 1 : LETTERS.indexOf(k);
      if (q.options && j >= 0 && j < q.options.length && k.length === 1) {
        e.preventDefault();
        pick(j);
      } else if (e.key === "Enter" && !(e.target as HTMLElement)?.closest("button, a")) {
        e.preventDefault();
        if (isChecked) next();
        else check();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const pct = n ? Math.round((score / n) * 100) : 0;
  const t = tier(pct);
  const best = Math.max(result && result.n === n ? result.best : 0, finished.current ? score : 0);
  const ok = i >= 0 ? correct(i) : null;

  /** the sections the missed questions come from, in order, once each */
  const missedRefs = (() => {
    const seen = new Map<string, string>();
    questions.forEach((qq, k) => {
      if (correct(k) === false && qq.ref && !seen.has(qq.ref)) seen.set(qq.ref, qq.refTitle || "This section");
    });
    return [...seen].map(([ref, title]) => ({ ref, title }));
  })();

  const dots = useMemo(
    () =>
      questions.map((_, k) => {
        const c = correct(k);
        return c == null ? "" : c ? "ok" : "bad";
      }),
    [questions, correct],
  );

  const progress =
    n > DOTS_MAX ? (
      <div className="q-bar" role="progressbar" aria-label="Answered" aria-valuemin={0} aria-valuemax={n} aria-valuenow={answered}>
        <i className="ok" style={{ width: `${(score / n) * 100}%` }} />
        <i className="bad" style={{ width: `${((answered - score) / n) * 100}%` }} />
      </div>
    ) : (
      <ol className="q-dots" aria-label={`${answered} of ${n} answered`}>
        {dots.map((d, k) => (
          <li key={k} className={`${d}${k === i ? " now" : ""}`}>
            <button type="button" onClick={() => setView(k)} disabled={!state.checked[k] && k !== i} aria-label={`Question ${k + 1}`} />
          </li>
        ))}
      </ol>
    );
  const tally = answered ? `${score} of ${answered} right` : `${n} questions`;

  return (
    <div className="quiz" ref={rootRef} tabIndex={-1} aria-label="Quiz">
      <div className="q-pages" key={String(view)}>
        {q ? (
          <>
            <section className="q-page q-case" aria-labelledby="q-stem">
              <p className="q-k">
                Question {i + 1} <span>of {n}</span>
                <em>{q.topic ?? KIND[q.kind] ?? ""}</em>
              </p>
              <p className="q-stem" id="q-stem">{q.stem}</p>
              {q.img ? <CaseImage q={q} mark={state.marks[i]} reveal={isChecked} onMark={q.spot && !isChecked ? mark : null} onZoom={() => setZoom(true)} /> : null}
              {/* On the two-page spread the progress sits at the foot of the question page (the footer's copy is hidden). */}
              <div className="q-progress">
                {progress}
                <span>{tally}</span>
              </div>
            </section>
            <section className="q-page q-answer" aria-label="Answer">
              {q.options ? (
                <div role="radiogroup" aria-label="Choices">
                <ol className="q-opts">
                  {q.options.map((o, j) => {
                    const chosen = state.picks[i] === j;
                    const state_ = isChecked ? (j === q.answer ? " is-right" : chosen ? " is-wrong" : " is-dim") : chosen ? " is-picked" : "";
                    return (
                      <li key={j}>
                        <button type="button" role="radio" aria-checked={chosen} className={`q-opt${state_}`} onClick={() => pick(j)} disabled={isChecked}>
                          <b>{LETTERS[j]}</b>
                          <span>{o}</span>
                          {isChecked && (j === q.answer || chosen) ? (
                            <svg viewBox="0 0 16 16" aria-hidden="true">{j === q.answer ? <path d="m3.5 8.5 3 3 6-7" /> : <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" />}</svg>
                          ) : null}
                        </button>
                      </li>
                    );
                  })}
                </ol>
                </div>
              ) : (
                <p className="q-hint">
                  {isChecked
                    ? state.marks[i]
                      ? "The outlined area is the answer; your mark is the dot."
                      : "The outlined area is the answer."
                    : state.marks[i]
                      ? "Marked. Check it, or mark the image again to move it."
                      : "Mark it on the image."}
                </p>
              )}
              {!isChecked ? (
                <button type="button" className="q-go" onClick={check} disabled={!ready}>
                  Check answer
                </button>
              ) : (
                <div className={`q-fb ${ok ? "ok" : "bad"}`} role="status">
                  <p className="q-verdict">
                    {ok ? "Correct" : q.options ? <>Not this time. The answer is {LETTERS[q.answer!]}.</> : "Not this time."}
                  </p>
                  <p className="q-explain">{q.explain}</p>
                  <div className="q-fb-row">
                    {q.ref ? (
                      <button type="button" className="r-link q-ref" onClick={() => onRead(q.ref)}>
                        {noun === "exam" ? "From" : `Read it in the ${noun}`}{q.refTitle ? `: ${q.refTitle}` : ""}
                      </button>
                    ) : <span />}
                    <button type="button" className="q-go" onClick={next}>
                      {answered === n && (i === n - 1 || !finished.current) ? "See your score" : "Next question"}
                      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
                    </button>
                  </div>
                </div>
              )}
            </section>
          </>
        ) : (
          <>
            <section className="q-page q-sum" aria-label="Your score">
              <p className="q-k">Quiz complete</p>
              <div className={`q-score ${t.cls}`}>
                <svg viewBox="0 0 120 120" aria-hidden="true">
                  <circle cx="60" cy="60" r="52" />
                  <circle cx="60" cy="60" r="52" className="arc" style={{ strokeDasharray: `${(pct / 100) * 326.7} 400` }} />
                </svg>
                <p>
                  <b>{score}</b>
                  <span>of {n}</span>
                </p>
              </div>
              <p className="q-pct">
                {pct}% · {t.text}
              </p>
              {best > score ? <p className="q-best">Your best: {best} of {n}</p> : null}
              {done && noun !== "exam" ? (
                <p className="q-marked">
                  <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3.5 8.5 3 3 6-7" /></svg>
                  Marked as read in your plan
                </p>
              ) : null}
              {missedRefs.length && noun !== "exam" ? (
                <div className={`q-reread${t.cls === "bad" ? " is-first" : ""}`}>
                  <p className="q-reread-h">{t.cls === "bad" ? "Re-read first" : `Go back over`}</p>
                  <ul>
                    {missedRefs.slice(0, 5).map((m) => (
                      <li key={m.ref}>
                        <button type="button" className="q-reread-link" onClick={() => onRead(m.ref)}>
                          {m.title}
                          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              <div className="q-actions">
                <button type="button" className={t.cls === "bad" && missedRefs.length ? "r-link" : "q-go"} onClick={retake}>Retake the quiz</button>
                <button type="button" className="r-link" onClick={() => onRead()}>{back}</button>
                <button type="button" className="r-link" onClick={onPlan}>Back to the plan</button>
              </div>
            </section>
            <section className="q-page q-list" aria-label="Review your answers">
              <p className="q-k">Review</p>
              <ol>
                {questions.map((qq, k) => (
                  <li key={k}>
                    <button type="button" className={dots[k]} onClick={() => setView(k)}>
                      <i aria-label={dots[k] === "ok" ? "Correct" : "Missed"}>
                        <svg viewBox="0 0 16 16" aria-hidden="true">{dots[k] === "ok" ? <path d="m3.5 8.5 3 3 6-7" /> : <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" />}</svg>
                      </i>
                      <span>
                        <b>{k + 1}.</b> {qq.stem}
                      </span>
                    </button>
                  </li>
                ))}
              </ol>
            </section>
          </>
        )}
      </div>

      <footer className="q-foot">
        <button type="button" className="r-link" onClick={() => onRead()}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>
          {Noun}
        </button>
        <div className="q-foot-progress">{progress}</div>
        <span className="q-foot-tally">{tally}</span>
      </footer>

      {zoom && q?.img ? (
        <div className="q-zoom" onClick={() => setZoom(false)} role="dialog" aria-label="Enlarged image">
          <img src={`/api/img?k=${encodeURIComponent(q.img.k)}`} alt={q.img.alt} />
        </div>
      ) : null}
    </div>
  );
}

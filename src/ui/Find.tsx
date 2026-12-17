import { memo, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { COLOR, fmtShort, sectionName, type Day } from "@/lib/plan";
import { Roll } from "./bits";

/** One plan to search: its schedule and its ticks. */
export type FindPlan = { id: string; label: string; schedule: Day[]; done: Record<string, boolean> };

type Props = {
  inputRef: React.RefObject<HTMLInputElement | null>;
  /** every plan; results come from all of them, the one on show first when scores tie */
  plans: FindPlan[];
  /** the plan on show: "Up next" lists its days, and its calendar lights the matches */
  current: string;
  todayIdx: number;
  /** Enter or a click: read it */
  onOpen: (slot: string) => void;
  /** Shift+Enter or "In plan": find its row in its plan */
  onShow: (plan: string, d: Day) => void;
};

type Hit = { d: Day; score: number; plan: string };

const MAX = 40;
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Each word typed must start a word somewhere ("ct" finds CT, not "pictorial"). Title matches rank first, then earlier days. */
const wordStart = (t: string) => new RegExp(`(?<![a-z0-9])${escape(t)}`, "i");

function search(schedule: Day[], terms: string[], plan: string): Hit[] {
  const res = terms.map(wordStart);
  const hits: Hit[] = [];
  for (const d of schedule) {
    const a = d.article;
    if (!a) continue;
    const rest = `${a.topic} ${a.why} ${a.journal} ${a.domain} day ${d.day} ${d.dow} ${fmtShort(d.date)}`;
    let score = 0;
    let ok = true;
    for (const r of res) {
      const m = r.exec(a.title);
      if (m) score += m.index === 0 ? 6 : 4;
      else if (r.test(rest)) score += 1;
      else {
        ok = false;
        break;
      }
    }
    if (ok) hits.push({ d, score, plan });
  }
  return hits;
}

/** Wraps each matched term in <mark>. */
function Marked({ text, re }: { text: string; re: RegExp | null }): ReactNode {
  if (!re) return text;
  return text.split(re).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part));
}

export const Find = memo(function Find({ inputRef, plans, current, todayIdx, onOpen, onShow }: Props) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const id = useId();
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  const touch = typeof matchMedia === "function" && matchMedia("(hover: none) and (pointer: coarse)").matches;

  const terms = useMemo(() => q.trim().toLowerCase().split(/\s+/).filter(Boolean), [q]);
  const re = useMemo(() => (terms.length ? new RegExp(`(?<![a-z0-9])(${terms.map(escape).sort((a, b) => b.length - a.length).join("|")})`, "ig") : null), [terms]);
  const here = plans.find((p) => p.id === current) ?? plans[0];
  const planOf = useMemo(() => new Map(plans.map((p) => [p.id, p])), [plans]);
  const hits = useMemo(
    () =>
      terms.length
        ? plans
            .flatMap((p) => search(p.schedule, terms, p.id))
            .sort((x, y) => y.score - x.score || Number(y.plan === current) - Number(x.plan === current) || x.d.day - y.d.day)
        : [],
    [plans, terms, current],
  );
  const upNext = useMemo(
    () => here.schedule.slice(Math.max(0, todayIdx)).filter((d) => d.article && !here.done[d.article.slot]).slice(0, 5).map((d) => ({ d, score: 0, plan: here.id })),
    [here, todayIdx],
  );
  const list = terms.length ? hits.slice(0, MAX) : upNext;
  const showing = open && (terms.length > 0 || list.length > 0);

  useEffect(() => setActive(0), [q]);

  // Light the matches on the calendar and dim the rest (CSS only, the cells do not re-render).
  const calCss = useMemo(() => {
    if (!showing || !terms.length) return "";
    const sel = (n: number) => `html[data-finding] .cal .cell[data-d="${n}"]`;
    const mine = hits.filter((h) => h.plan === current);
    const lit = mine.length ? `${mine.map((h) => sel(h.d.day)).join(",")}{opacity:1}` : "";
    const cur = list[active]?.plan === current ? `${sel(list[active].d.day)}{opacity:1;transform:scale(1.18);z-index:2;box-shadow:0 0 0 2px var(--ink),0 6px 16px rgb(0 0 0/.35)}` : "";
    return lit + cur;
  }, [showing, terms.length, hits, list, active, current]);
  useEffect(() => {
    document.documentElement.toggleAttribute("data-finding", !!calCss);
    return () => document.documentElement.removeAttribute("data-finding");
  }, [calCss]);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const pick = (h: Hit, show = false) => {
    if (show) onShow(h.plan, h.d);
    else onOpen(h.d.article!.slot);
    setQ("");
    setOpen(false);
    inputRef.current?.blur();
  };

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setOpen(true);
      if (!list.length) return;
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((a) => (a + step + list.length) % list.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (list[active]) pick(list[active], e.shiftKey);
    } else if (e.key === "Escape") {
      if (q) setQ("");
      else e.currentTarget.blur();
    }
  };

  const optId = (i: number) => `${id}-o${i}`;

  return (
    <div className={`find${showing ? " is-open" : ""}`}>
      <style>{calCss}</style>
      {/* Folded to a magnifier until clicked (or ⌘K); it slides open sideways and folds back when empty. */}
      <div
        className={`search${q ? " has-q" : ""}`}
        role="search"
        title={open || q ? undefined : touch ? "Search" : `Search (${mac ? "⌘K" : "Ctrl K"})`}
        onMouseDown={(e) => {
          if (e.target === inputRef.current || (e.target as HTMLElement).closest(".clear")) return;
          e.preventDefault();
          inputRef.current?.focus();
        }}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={showing}
          aria-controls={`${id}-list`}
          aria-activedescendant={showing && list[active] ? optId(active) : undefined}
          aria-autocomplete="list"
          aria-label="Find a paper or chapter in any plan, by title, topic, section or day. Enter opens it to read; Shift+Enter shows it in its plan"
          placeholder="Find a paper or chapter"
          autoComplete="off"
          spellCheck={false}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={onKey}
        />
        {q ? (
          <>
            <span className="hits" aria-hidden="true"><Roll value={hits.length} size={12} weight={600} /></span>
            <button type="button" className="clear" aria-label="Clear search" onMouseDown={(e) => e.preventDefault()} onClick={() => { setQ(""); inputRef.current?.focus(); }}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
            </button>
          </>
        ) : (
          <kbd>{mac ? "⌘K" : "Ctrl K"}</kbd>
        )}
      </div>

      {showing && (
        <div className="find-pop" onMouseDown={(e) => e.preventDefault()}>
          <div className="find-head">
            {terms.length ? (hits.length ? `${hits.length} ${hits.length === 1 ? "result" : "results"} across your plans${hits.length > MAX ? `, best ${MAX} shown` : ""}` : "Nothing matches in any plan") : `Up next in ${here.label}`}
          </div>
          {list.length ? (
            <div className="find-list" id={`${id}-list`} role="listbox" aria-label="Papers and chapters" ref={listRef}>
              {list.map((h, i) => {
                const { d } = h;
                const a = d.article!;
                const plan = planOf.get(h.plan)!;
                const read = !!plan.done[a.slot];
                const other = h.plan !== current;
                return (
                  <div
                    key={`${h.plan}:${d.day}`}
                    id={optId(i)}
                    data-i={i}
                    role="option"
                    aria-selected={i === active}
                    className={`find-opt${i === active ? " on" : ""}${read ? " read" : ""}`}
                    style={{ "--c": COLOR[d.section] } as React.CSSProperties}
                    onMouseMove={() => i !== active && setActive(i)}
                    onClick={() => pick(h)}
                  >
                    <span className="find-day"><b>{d.day}</b><small>{fmtShort(d.date)}</small></span>
                    <span className="find-body">
                      <span className="find-title"><Marked text={a.title} re={re} /></span>
                      <span className="find-meta">
                        {other ? <><span className="find-plan"><span className={`mode-dot is-${h.plan}`} />{plan.label}</span> · </> : null}
                        <i /> {sectionName(d.section)} · <Marked text={a.topic} re={re} /> · {a.min} min
                      </span>
                    </span>
                    <span className="find-end" aria-hidden="true">
                      <span
                        className="find-show"
                        title="Show it in its plan (Shift+Enter)"
                        onClick={(e) => {
                          e.stopPropagation();
                          pick(h, true);
                        }}
                      >
                        In plan
                      </span>
                      {read ? <svg className="find-read" viewBox="0 0 16 16"><path d="m3.5 8.5 3 3 6-7" /></svg> : null}
                    </span>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="find-empty">Try a topic like <em>BI-RADS</em> or <em>MRI safety</em>, a journal, a section, or <em>day 40</em>.</p>
          )}
          <div className="find-foot" aria-hidden="true"><span><kbd>↑</kbd><kbd>↓</kbd> move</span><span><kbd>↵</kbd> read</span><span><kbd>⇧</kbd><kbd>↵</kbd> show in plan</span><span><kbd>esc</kbd> {q ? "clear" : "close"}</span></div>
        </div>
      )}
    </div>
  );
});

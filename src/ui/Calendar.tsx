import { FINAL_SLOTS } from "@/lib/book";
import { memo, useLayoutEffect, useRef, useEffect, useId, useState } from "react";
import WarmTooltip, { WarmTooltipGroup } from "@/components/WarmTooltip";
import { COLOR, fmtShort, parseISO, sectionName, type Day } from "@/lib/plan";

type Props = {
  schedule: Day[];
  done: Record<string, boolean>;
  order: string[];
  todayIdx: number;
  todayISO: string;
  justSigned: string | null;
  onPick: (d: Day) => void;
  /** the 14-day NIS / RISC sprint: two weeks of large cells, no months or catch-up days */
  sprint?: boolean;
  /** the Today view's strip: seven large cells named by weekday and section, no legend */
  week?: boolean;
};

const COLS = 26;
/* Reference lines without React renders: the hovered cell's row and column are written to data
   attributes on the wrapper, and these generated rules light the matching cells and month. */
const REF_CSS = [
  ...Array.from({ length: 7 }, (_, r) => `.cal-wrap[data-r="${r}"] .cell[data-r="${r}"]`),
  ...Array.from({ length: COLS }, (_, c) => `.cal-wrap[data-c="${c}"] .cell[data-c="${c}"]`),
].join(",") + "{opacity:1;box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--ink) 28%,transparent)}" +
  Array.from({ length: COLS }, (_, c) => `.strip:has(.cal-wrap[data-c="${c}"]) .months span:nth-child(${c + 1})`).join(",") +
  "{color:var(--ink);font-weight:600}" +
  Array.from({ length: 7 }, (_, r) => `.strip:has(.cal-wrap[data-r="${r}"]) .wk span:nth-child(${r + 1})`).join(",") +
  "{color:var(--ink);font-weight:600}";

export function Calendar({ schedule, done, order, todayIdx, todayISO, justSigned, onPick, sprint = false, week = false }: Props) {
  // One tab stop for the whole calendar (today's cell), then arrow keys: a roving tabindex instead of 182 stops.
  const hintId = useId();
  const [rov, setRov] = useState(() => Math.max(0, Math.min(todayIdx, schedule.length - 1)));
  useEffect(() => setRov(Math.max(0, Math.min(todayIdx, schedule.length - 1))), [todayIdx, schedule.length]);
  // The long calendar runs top to bottom by weekday, a week per column; the sprint and week strips run left to right.
  const across = sprint || week;
  const onKeys = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const cell = (e.target as HTMLElement).closest<HTMLElement>("button[data-i]");
    if (!cell) return;
    const i = Number(cell.dataset.i);
    const step: Record<string, number> = across
      ? { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }
      : { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7 };
    let j: number;
    if (e.key in step) j = i + step[e.key];
    else if (e.key === "Home") j = 0;
    else if (e.key === "End") j = schedule.length - 1;
    else return;
    e.preventDefault();
    if (j < 0 || j >= schedule.length) return;
    setRov(j);
    e.currentTarget.querySelector<HTMLElement>(`button[data-i="${j}"]`)?.focus();
  };
  const onCellFocus = (e: React.FocusEvent<HTMLDivElement>) => {
    const i = (e.target as HTMLElement).dataset.i;
    if (i != null) setRov(Number(i));
  };
  const wrap = useRef<HTMLDivElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  // On a phone the calendar scrolls sideways four weeks at a time: open it on the block that holds today.
  useLayoutEffect(() => {
    const strip = stripRef.current;
    if (!strip || strip.scrollWidth <= strip.clientWidth || todayIdx < 0) return;
    const block = Math.floor(Math.floor(todayIdx / 7) / 4) * 28;
    const first = strip.querySelector<HTMLElement>(".cal")?.children[block] as HTMLElement | undefined;
    if (first) strip.scrollLeft = first.offsetLeft;
  }, [todayIdx]);
  const cols = Math.ceil(schedule.length / 7);
  const months: string[] = [];
  let last = "";
  for (let w = 0; w < cols; w++) {
    const m = parseISO(schedule[w * 7].date).toLocaleDateString(undefined, { month: "short" });
    months.push(m !== last ? m : "");
    last = m;
  }
  const point = (e: React.SyntheticEvent) => {
    const cell = (e.target as HTMLElement).closest<HTMLElement>(".cell");
    const el = wrap.current;
    if (!cell || !el) return;
    el.dataset.r = cell.dataset.r;
    el.dataset.c = cell.dataset.c;
  };
  const clear = () => {
    const el = wrap.current;
    if (!el) return;
    delete el.dataset.r;
    delete el.dataset.c;
  };
  return (
    <div ref={stripRef} className={`strip panel${sprint || week ? " is-sprint" : ""}${week ? " is-week" : ""}`}>
      <style>{REF_CSS}</style>
      <div className="months" hidden={sprint || week} style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }} aria-hidden="true">
        {months.map((m, i) => <span key={i}>{m || " "}</span>)}
      </div>
      {sprint || week ? null : (
        <div className="wk" aria-hidden="true">
          {schedule.slice(0, 7).map((d) => <span key={d.day}>{d.dow.slice(0, 1)}</span>)}
        </div>
      )}
      <div className="cal-wrap" ref={wrap} onPointerOver={point} onFocus={point} onPointerLeave={clear} onBlur={clear}>
        <span className="scan" aria-hidden="true"><span /></span>
        <WarmTooltipGroup delay={350} warmWindow={600}>
          <div className="cal" role="group" aria-label={week ? "This week" : `${schedule.length}-day calendar, one cell per day`} aria-describedby={`${hintId}`} onKeyDown={onKeys} onFocus={onCellFocus}>
            {schedule.map((d, i) => (
              <Cell
                key={d.day}
                d={d}
                i={i}
                isDone={!!d.article && !!done[d.article.slot]}
                isToday={i === todayIdx}
                isPast={d.date < todayISO}
                isJust={!!justSigned && d.article?.slot === justSigned}
                onPick={onPick}
                label={week ? weekLabel(d, sprint) : sprint ? cellLabel(d) : undefined}
                dayName={week}
                tagHidden={week && i > 0 && weekLabel(schedule[i - 1], sprint) === weekLabel(d, sprint)}
                tab={i === rov}
              />
            ))}
          </div>
        </WarmTooltipGroup>
        <span id={hintId} className="sr-only">Use the arrow keys to move between days, Home and End for the first and last. Enter shows the day in the plan.</span>
      </div>
      {week ? null : <div className="key">
        {sprint ? null : <span><i className="sw sw-sun" />Sunday catch-up</span>}
        <span><i className="sw sw-today" />Today</span>
        <span><i className="sw sw-missed" />Missed</span>
      </div>}
    </div>
  );
}

/** Black or white, whichever reads better on a section colour: a done cell's day number passes 4.5:1 on every section. */
const ON = new Map<string, string>();
function onColour(hex: string) {
  let on = ON.get(hex);
  if (!on) {
    const [r, g, b] = [1, 3, 5].map((i) => {
      const v = parseInt(hex.slice(i, i + 2), 16) / 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    const L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    on = (L + 0.05) / 0.05 > 1.05 / (L + 0.05) ? "#000" : "#fff";
    ON.set(hex, on);
  }
  return on;
}

type CellProps = { d: Day; i: number; isDone: boolean; isToday: boolean; isPast: boolean; isJust: boolean; onPick: (d: Day) => void; label?: string; dayName?: boolean; tagHidden?: boolean; tab: boolean };

/** The week strip's cell label; a run of days in one section shows it on the first day only. */
const weekLabel = (d: Day, sprint: boolean) => (d.sunday ? "Catch-up" : sprint ? cellLabel(d) : sectionName(d.section));

/** "NIS 4", "RISC 2", "Ch 12", "Final" under the date in the sprint's large cells. */
const cellLabel = (d: Day) => (d.article && FINAL_SLOTS.has(d.article.slot) ? "Final" : d.article ? d.article.topic.replace(/ chapter /, " ").replace(/^Lesson /, "L") : "");

/** Memoised: a tick or hover elsewhere does not re-render this cell. */
const Cell = memo(function Cell({ d, i, isDone, isToday, isPast, isJust, onPick, label: tag, dayName, tagHidden, tab }: CellProps) {
  const date = parseISO(d.date);
  const r = i % 7;
  const c = Math.floor(i / 7);
  // The name starts with what the cell shows ("Wed 9 Breast", "9 NIS 1"), then the full date.
  const missed = isPast && !isDone && !!d.article;
  const what = `${d.sunday ? "catch-up" : sectionName(d.section)}${isDone ? ", done" : missed ? ", missed" : ""}`;
  const label = dayName
    ? `${d.dow} ${date.getDate()} ${tag ?? ""}: day ${d.day}, ${fmtShort(d.date)}${isDone ? ", done" : missed ? ", missed" : ""}. Shows it in the plan`
    : tag
      ? `${date.getDate()} ${tag}: day ${d.day}, ${d.dow} ${fmtShort(d.date)}, ${what}`
      : `Day ${d.day}, ${d.dow} ${fmtShort(d.date)}: ${what}`;
  const cls = ["cell", d.sunday && "sun", isDone && "done", isToday && "today", isPast && "past", missed && "missed", date.getDate() === 1 && "first", isJust && "just"].filter(Boolean).join(" ");
  const tip = d.article ? (
    <span className="tip">
      <span className="tip-meta" style={{ "--c": COLOR[d.section] } as React.CSSProperties}>
        <i /> {sectionName(d.section)} · {d.dow} {fmtShort(d.date)} · {d.article.min} min{isDone ? " · read" : missed ? " · missed" : ""}
      </span>
      <span className="tip-title">{d.article.title}</span>
      {FINAL_SLOTS.has(d.article.slot) ? <span className="tip-go">The other half of every chapter&apos;s questions, mixed together</span> : null}
      {dayName ? <span className="tip-go">Click to see it in the plan</span> : null}
    </span>
  ) : (
    <span className="tip"><span className="tip-meta">{d.dow} {fmtShort(d.date)}</span><span className="tip-title">Catch-up and Q-bank</span><span className="tip-go">No new reading: catch up, or do question-bank practice</span></span>
  );
  return (
    <WarmTooltip content={tip} side="top" surfaceColor="var(--tip-bg)" inkColor="var(--tip-ink)" size="sm" radius={10} className="cell-slot">
      <button
        type="button"
        className={cls}
        data-r={r}
        data-d={d.day}
        data-i={i}
        data-c={c}
        tabIndex={tab ? 0 : -1}
        style={{ "--c": d.sunday ? undefined : COLOR[d.section], "--on": d.sunday ? undefined : onColour(COLOR[d.section]), "--col": c, "--row": r } as React.CSSProperties}
        aria-label={label}
        onClick={() => onPick(d)}
      >
        <span className="dnum">{dayName ? <><span className="dow">{d.dow}</span> {date.getDate()}</> : date.getDate()}</span>
        {tag ? <>{" "}<span className={`clab${tagHidden ? " is-cont" : ""}`}>{tag}</span></> : null}
      </button>
    </WarmTooltip>
  );
});

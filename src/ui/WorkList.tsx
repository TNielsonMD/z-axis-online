import { FINAL_SLOTS } from "@/lib/book";
import { memo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { COLOR, fmtShort, localISO, sectionName, type Day } from "@/lib/plan";
import { FillButton, Tick } from "./bits";

type Props = {
  schedule: Day[];
  done: Record<string, boolean>;
  /** slot to its latest quiz score */
  quiz: Record<string, { s: number; n: number }>;
  setDone: (slot: string, v: boolean) => void;
  domain: string | null;
  hideDone: boolean;
  collapsed: Set<string>;
  toggleSection: (n: string) => void;
  todayIdx: number;
  flash: number | null;
  justSigned: string | null;
  clearFilters: () => void;
};

const EASE = [0.23, 1, 0.32, 1] as const;

/** A soft light that follows the pointer across whichever row it is over (CSS variables only, no React render). */
let lastRow: HTMLElement | null = null;
function spotlight(e: React.PointerEvent<HTMLDivElement>) {
  const row = (e.target as HTMLElement).closest<HTMLElement>(".row");
  if (!row) return;
  lastRow = row;
  const r = row.getBoundingClientRect();
  row.style.setProperty("--mx", `${e.clientX - r.left}px`);
  row.style.setProperty("--my", `${e.clientY - r.top}px`);
}

/** Section title split into letters that rise in one after another (pure CSS). */
const Letters = memo(function Letters({ text }: { text: string }) {
  return (
    <h3 aria-label={text}>
      {[...text].map((ch, i) => (
        <span key={i} aria-hidden="true" className="ltr" style={{ "--i": i } as React.CSSProperties}>
          {ch === " " ? " " : ch}
        </span>
      ))}
    </h3>
  );
});

export function WorkList({ schedule, done, quiz, setDone, domain, hideDone, collapsed, toggleSection, todayIdx, flash, justSigned, clearFilters }: Props) {
  const filtering = hideDone;
  const groups: { name: string; days: Day[] }[] = [];
  for (const d of schedule) {
    const g = groups[groups.length - 1];
    if (g && g.name === d.section) g.days.push(d);
    else groups.push({ name: d.section, days: [d] });
  }
  const visible = groups
    .filter((g) => !domain || g.name === domain)
    .map((g) => ({
      ...g,
      shown: g.days.filter((d) => {
        if (d.sunday) return !filtering;
        if (hideDone && done[d.article!.slot]) return false;
        return true;
      }),
    }))
    .filter((g) => g.shown.length);

  if (!visible.length)
    return (
      <div className="empty panel">
        <p>Nothing matches.</p>
        <FillButton onClick={clearFilters}>Clear filters</FillButton>
      </div>
    );

  return (
    <div className="list" onPointerMove={spotlight} onPointerLeave={() => lastRow?.style.removeProperty("--mx")}>
      {visible.map((g) => {
        const arts = g.days.filter((d) => d.article);
        const read = arts.filter((d) => done[d.article!.slot]).length;
        const open = filtering || !collapsed.has(g.name);
        const mins = arts.reduce((a, d) => a + d.article!.min, 0);
        const complete = read === arts.length;
        return (
          <section key={g.name} className={`sec-card${open ? " open" : ""}${complete ? " complete" : ""}`} style={{ "--c": COLOR[g.name] } as React.CSSProperties}>
            <button type="button" className="sec-toggle" aria-expanded={open} onClick={() => toggleSection(g.name)} disabled={filtering}>
              <svg className="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
              <Letters text={sectionName(g.name)} />
              <span className="meta-r">
                {read}/{arts.length} read · {Math.round(mins)} min · {fmtShort(arts[0].date)} to {fmtShort(arts[arts.length - 1].date)}
              </span>
              <span className="mini"><i style={{ transform: `scaleX(${read / arts.length})` }} /></span>
            </button>
            <AnimatePresence initial={false}>
              {open ? (
                <motion.div
                  key="rows"
                  className="rows"
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ height: { duration: 0.4, ease: EASE }, opacity: { duration: 0.2 } }}
                >
                  {g.shown.map((d) => {
                    const slot = d.article?.slot;
                    return (
                      <Row
                        key={d.day}
                        d={d}
                        isDone={!!slot && !!done[slot]}
                        score={slot ? quiz[slot]?.s : undefined}
                        of={slot ? quiz[slot]?.n : undefined}
                        setDone={setDone}
                        today={d.day - 1 === todayIdx}
                        flash={flash === d.day}
                        just={!!slot && slot === justSigned}
                      />
                    );
                  })}
                </motion.div>
              ) : null}
            </AnimatePresence>
          </section>
        );
      })}
    </div>
  );
}

/** Memoised: ticking one article re-renders that row only. */
/** A title with its trailing arrow. The last word and the arrow sit in one no-wrap span, so the arrow
    never ends up alone on a line (a word joiner alone doesn't hold before an inline SVG in Chrome). */
export function TitleArrow({ title }: { title: string }) {
  const i = title.lastIndexOf(" ");
  return (
    <span className="ttl-text">
      {title.slice(0, i + 1)}
      <span className="ttl-last">
        {title.slice(i + 1)}
        <svg className="out go" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 6h8M7 3l3 3-3 3" /></svg>
      </span>
    </span>
  );
}

export const Row = memo(function Row({ d, isDone, score, of, setDone, today, flash, just }: { d: Day; isDone: boolean; score?: number; of?: number; setDone: (s: string, v: boolean) => void; today: boolean; flash: boolean; just: boolean }) {
  const extra = [today && "today", flash && "flash", just && "signed"].filter(Boolean).join(" ");
  if (!d.article)
    return (
      <div id={`d${d.day}`} className={`row sun ${extra}`}>
        <div className="when"><div className="dn">Day {d.day}</div> <div className="dt">{d.dow} {fmtShort(d.date)}</div></div>
        <div className="ttl">
          Sunday: catch-up / Q-bank
          <div className="why">No new reading. Catch up on anything late, or do question-bank practice.</div>
        </div>
      </div>
    );
  return <ArticleRow d={d} isDone={isDone} score={score} of={of} setDone={setDone} extra={extra} />;
});

/** A day with a paper or chapter. On a phone the "why" and the full journal line wait behind "Details". */
function ArticleRow({ d, isDone, score, of, setDone, extra }: { d: Day; isDone: boolean; score?: number; of?: number; setDone: (s: string, v: boolean) => void; extra: string }) {
  const [open, setOpen] = useState(false);
  const a = d.article!;
  const late = !isDone && d.date < localISO();
  const whyId = `why-${d.day}-${a.slot}`;
  return (
    <div id={`d${d.day}`} className={`row ${isDone ? "is-done" : ""}${late ? " is-late" : ""}${open ? " is-open" : ""} ${extra}`}>
      <div className="when"><div className="dn">Day {d.day}</div> <div className="dt">{d.dow} {fmtShort(d.date)}</div>{late ? <> <span className="late-chip">Late</span></> : null}</div>
      <div className="ttl">
        <a href={`#read/${a.slot}`} data-read={a.slot}>
          <TitleArrow title={a.title} />
        </a>
        <div className="meta-line">
          <div className="meta">
            {a.meta ? (
              <b>{a.meta}</b>
            ) : (
              <>
                <b>{a.journal}</b> {a.year} · {a.pages} pp · {a.figs} figs · {a.topic} ·{" "}
                <a className="pmc" href={a.url} target="_blank" rel="noopener">PMC<span className="sr-only">: {a.title}, full text on PubMed Central</span></a>
              </>
            )}
          </div>
          <button type="button" className="row-more" aria-expanded={open} aria-controls={whyId} onClick={() => setOpen((o) => !o)}>
            {open ? "Less" : "Details"}
            <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5 6 7.5l3-3" /></svg>
          </button>
        </div>
        <div className="why" id={whyId}>{a.why}</div>
      </div>
      {score != null && of ? (
        // Once the quiz is taken its score takes the reading time's place, and opens the results.
        <a className={`mins score ${score / of >= 0.8 ? "ok" : score / of >= 0.6 ? "mid" : "bad"}`} href={`#quiz/${a.slot}`} data-read={a.slot} data-quiz="" aria-label={`Quiz: ${score} of ${of} right. Review it`}>
          <b>{score}/{of}</b>
          <small>quiz · {Math.round((score / of) * 100)}%</small>
        </a>
      ) : (
        <div className="mins">{a.min} {FINAL_SLOTS.has(a.slot) ? "Qs" : "min"}{FINAL_SLOTS.has(a.slot) ? <small>final</small> : null}</div>
      )}
      <Tick slot={a.slot} checked={isDone} color={COLOR[a.domain]} label={`Day ${d.day} done${late ? " (late)" : ""}`} onChange={setDone} />
    </div>
  );
}

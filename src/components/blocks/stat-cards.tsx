"use client";

/* Key figures as metric cards. Adapted from React Bits Pro App UI `card-6` (Sorbet style): the same
   group of soft inset tiles, each with an icon and label, a large tabular figure, a sub-line and a bar.
   Restyled to the plan's own tokens (`--glass`, `--panel`, `--ink`, `--mute`, the section colours)
   instead of the block's neutral scale. On the day's first load the figures count up from zero and the bars fill
   (lib/intro.ts); otherwise they appear settled and only roll when a tick changes them. A count only ever rises
   to its value, so no figure passes through a number it isn't. Clicking the group plays the count again.
   Styles: `.stats` in index.css. */

import { useEffect, useState, type ReactNode } from "react";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import Counter from "@/components/Counter";
import { introNow } from "@/lib/intro";

/** One stretch of a card's bar: its share of the width, how much of it is filled (0 to 1) and its colour. */
export type StatSegment = { w: number; fill: number; color: string; label?: string };

export type Stat = {
  id: string;
  label: string;
  icon: IconSvgElement;
  value: number;
  decimals?: number;
  /** after the figure, smaller: " / 156", " h" */
  suffix?: string;
  sub: ReactNode;
  /** the whole sentence a screen reader hears for this card */
  spoken: string;
  tone?: "alert" | "warn" | "ok";
  bar: StatSegment[];
  /** a few words for the one-line summary that stands in for the cards on a phone's Plan view, e.g. "1 behind" */
  short?: string;
};

/** A figure that starts at zero and counts up to its value when `intro` is set, after `delay` ms; afterwards it follows
    the value, rolling up or down with each change. */
function StatValue({ value, decimals, intro, delay }: { value: number; decimals: number; intro: boolean; delay: number }) {
  const [shown, setShown] = useState(() => (intro ? 0 : value));
  const [since] = useState(() => performance.now());
  useEffect(() => {
    // During the intro the first value lands after the card's stagger; later changes land at once.
    const wait = intro && performance.now() - since < delay + 100 ? delay : 0;
    const t = window.setTimeout(() => setShown(value), wait);
    return () => window.clearTimeout(t);
  }, [value, intro, delay, since]);
  return <Counter value={shown} decimals={decimals} fontSize="inherit" fontWeight="inherit" textColor="inherit" gap={0} padding={0} tabular intro={false} duration={1.2} stagger={0.04} />;
}

export function StatCards({ stats, label, className = "" }: { stats: Stat[]; label: string; className?: string }) {
  const [run, setRun] = useState(0);
  const [intro, setIntro] = useState(introNow);
  return (
    <section
      className={`stats panel ${intro ? "is-intro " : ""}${className}`}
      aria-label={label}
      onClick={() => {
        setIntro(true);
        setRun((r) => r + 1);
      }}
      title="Click to replay"
    >
      <p className="stats-line">
        {/* each fact keeps together; a line never starts or ends on a stray "·" (the leading dot of a wrapped line is clipped) */}
        <span className="sl-clip"><span>{stats.map((s) => s.short).filter(Boolean).map((t) => <span key={t}>{t}</span>)}</span></span>
      </p>
      <div className="stats-grid" key={run}>
        {stats.map((s, i) => (
          <div key={s.id} className={`stat${s.tone ? ` is-${s.tone}` : ""}`} style={{ "--i": i } as React.CSSProperties}>
            <p className="sr-only">{s.spoken}</p>
            <p className="stat-label" aria-hidden="true">
              <HugeiconsIcon icon={s.icon} size={16} strokeWidth={2} aria-hidden="true" />
              <span>{s.label}</span>
            </p>
            <p className="stat-value" aria-hidden="true">
              <StatValue value={s.value} decimals={s.decimals ?? 0} intro={intro} delay={250 + i * 70} />
              {s.suffix ? <span className="stat-suffix">{s.suffix}</span> : null}
            </p>
            <p className="stat-sub" aria-hidden="true">{s.sub}</p>
            <div className="stat-bar" aria-hidden="true">
              {s.bar.map((seg, j) => (
                <span key={j} className="stat-seg" style={{ flexGrow: seg.w }} title={seg.label}>
                  <span className="stat-fill" style={{ "--f": seg.fill, background: seg.color } as React.CSSProperties} />
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

"use client";

/* A segmented control: a recessed track of pill buttons, the selected one raised, its fill sliding between options on
   a spring (motion `layoutId`, like the sidebar's active highlight). Adapted from React Bits Pro App UI `navbar-8`
   (tab bar with an animated pill, Sorbet style) and restyled to the site's tokens. Used for the plan tabs and the
   Today | Plan switch. Styles: `.seg*` in index.css. */

import { useId, type ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";

export type SegItem<T extends string> = {
  id: T;
  label: ReactNode;
  /** small trailing badge, e.g. "Due" or "6 late" */
  count?: ReactNode;
  /** colours the badge: "late", "due" or "done" */
  countTone?: string;
  /** a leading mark, e.g. the plan's colour dot */
  mark?: ReactNode;
  /** the full accessible name when the label is short */
  title?: string;
};

export function Segmented<T extends string>({ items, value, onChange, label, size = "md", className = "" }: { items: SegItem<T>[]; value: T; onChange: (v: T) => void; label: string; size?: "sm" | "md"; className?: string }) {
  const id = useId();
  const reduce = useReducedMotion();
  return (
    <div className={`seg seg-${size} ${className}`} role="group" aria-label={label}>
      {items.map((it) => {
        const on = it.id === value;
        return (
          <button key={it.id} type="button" className={`seg-btn${on ? " on" : ""}`} aria-pressed={on} title={it.title} onClick={() => !on && onChange(it.id)}>
            {on ? <motion.span layoutId={`seg-${id}`} className="seg-fill" transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 520, damping: 38 }} /> : null}
            {it.mark}
            <span className="seg-label">{it.label}</span>
            {it.count != null ? <span className={`seg-count${it.countTone ? ` is-${it.countTone}` : ""}`}>{it.count}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

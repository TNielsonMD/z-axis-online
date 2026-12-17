import { motion, Reorder, useDragControls } from "motion/react";
import { ALL_ARTICLES, ARTICLES_BY_DOMAIN, COLOR, DEFAULT_ORDER, fmtShort, type Article, type Day, sectionName } from "@/lib/plan";
import { Roll } from "./bits";

type Props = {
  order: string[];
  setOrder: (o: string[]) => void;
  done: Record<string, boolean>;
  schedule: Day[];
  active: string | null;
  setActive: (d: string | null) => void;
  /** the NIS / RISC sprint: its own sections, in a fixed order */
  byDomain?: Record<string, Article[]>;
  fixed?: boolean;
};

export function Sections({ order, setOrder, done, schedule, active, setActive, byDomain = ARTICLES_BY_DOMAIN, fixed = false }: Props) {
  const all = byDomain === ARTICLES_BY_DOMAIN ? ALL_ARTICLES : order.flatMap((n) => byDomain[n] ?? []);
  const total = all.length;
  const read = all.filter((a) => done[a.slot]).length;
  const changed = !fixed && order.join() !== DEFAULT_ORDER.join();
  const move = (i: number, by: number) => {
    const j = i + by;
    if (j < 0 || j >= order.length) return;
    const next = [...order];
    [next[i], next[j]] = [next[j], next[i]];
    setOrder(next);
  };
  return (
    <div className="panel sections">
      <div className="sec-head">
        <h2>Sections</h2>
        {fixed ? null : <span className="hint">Drag to reorder<span className="sr-only">, or press Alt and an arrow key on a section</span></span>}
      </div>
      <button type="button" className="dom all" aria-pressed={active === null} onClick={() => setActive(null)} style={{ "--c": "var(--ink)" } as React.CSSProperties}>
        {active === null ? <motion.span layoutId="dom-active" className="dom-active" transition={{ type: "spring", stiffness: 500, damping: 40 }} /> : null}
        <span />
        <span>All sections</span>
        <span className="n"><span className="n-pair"><Roll value={read} />/{total}</span></span>
        <span className="bar"><i style={{ transform: `scaleX(${read / total})` }} /></span>
      </button>
      <Reorder.Group axis="y" values={order} onReorder={setOrder} className={`doms${fixed ? " no-drag" : ""}`}>
        {order.map((name, i) => {
          const arts = byDomain[name] ?? [];
          const x = arts.filter((a) => done[a.slot]).length;
          const days = schedule.filter((d) => d.article?.domain === name);
          return (
            <Item
              key={name}
              name={name}
              index={i}
              count={order.length}
              read={x}
              total={arts.length}
              range={days.length ? `${fmtShort(days[0].date)} to ${fmtShort(days[days.length - 1].date)}` : ""}
              active={active === name}
              onPick={() => setActive(active === name ? null : name)}
              move={move}
            />
          );
        })}
      </Reorder.Group>
      {changed ? (
        <motion.button
          type="button"
          className="reset"
          onClick={() => setOrder(DEFAULT_ORDER)}
          initial={{ opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /></svg>
          Back to blueprint order
        </motion.button>
      ) : null}
    </div>
  );
}

type ItemProps = {
  name: string;
  index: number;
  count: number;
  read: number;
  total: number;
  range: string;
  active: boolean;
  onPick: () => void;
  move: (i: number, by: number) => void;
};

function Item({ name, index, count, read, total, range, active, onPick, move }: ItemProps) {
  const controls = useDragControls();
  const complete = total > 0 && read === total;
  return (
    <Reorder.Item
      value={name}
      dragListener={false}
      dragControls={controls}
      className={`dom-item${complete ? " complete" : ""}`}
      style={{ "--c": COLOR[name] } as React.CSSProperties}
      whileDrag={{ scale: 1.03, boxShadow: "0 18px 40px rgb(0 0 0 / .22)", zIndex: 5 }}
      transition={{ type: "spring", stiffness: 600, damping: 40 }}
    >
      <span className="grip" onPointerDown={(e) => controls.start(e)} aria-hidden="true" title="Drag to reorder">
        <svg viewBox="0 0 10 16"><circle cx="3" cy="3" r="1.3" /><circle cx="7" cy="3" r="1.3" /><circle cx="3" cy="8" r="1.3" /><circle cx="7" cy="8" r="1.3" /><circle cx="3" cy="13" r="1.3" /><circle cx="7" cy="13" r="1.3" /></svg>
      </span>
      <button
        type="button"
        className="dom"
        aria-pressed={active}
        onClick={onPick}
        aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
        aria-description="Alt and the up or down arrow moves this section"
        onKeyDown={(e) => {
          if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
          e.preventDefault();
          const el = e.currentTarget;
          move(index, e.key === "ArrowUp" ? -1 : 1);
          requestAnimationFrame(() => el.focus());
        }}
      >
        {active ? <motion.span layoutId="dom-active" className="dom-active" transition={{ type: "spring", stiffness: 500, damping: 40 }} /> : null}
        <i className="sw" />
        <span className="dom-name">
          {sectionName(name)}
          <small>{range}</small>
        </span>
        <span className="n">{complete ? <span className="crown" aria-label="complete">✓</span> : null}{read}/{total}</span>
        <span className="bar"><i style={{ transform: `scaleX(${total ? read / total : 0})` }} /></span>
      </button>
      <span className="nudge">
        <button type="button" tabIndex={-1} aria-label={`Move ${name} up`} disabled={index === 0} onClick={() => move(index, -1)}>
          <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 7.5 6 4.5l3 3" /></svg>
        </button>
        <button type="button" tabIndex={-1} aria-label={`Move ${name} down`} disabled={index === count - 1} onClick={() => move(index, 1)}>
          <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5 6 7.5l3-3" /></svg>
        </button>
      </span>
    </Reorder.Item>
  );
}

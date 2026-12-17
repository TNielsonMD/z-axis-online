import { memo, useRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import SpringCheck from "@/components/SpringCheck";
import SquishSwitch from "@/components/SquishSwitch";
import StatusMark, { type StatusMarkStatus } from "@/components/StatusMark";
import Counter from "@/components/Counter";
import { sparkAt } from "@/lib/spark";
import type { SyncStatus } from "@/lib/sync";
import type { Theme } from "@/lib/theme";

/** Tick: a springy check plus a spark burst in the section colour (drawn on one shared canvas). */
export const Tick = memo(function Tick({ slot, checked, color, label, onChange }: { slot: string; checked: boolean; color: string; label: string; onChange: (slot: string, v: boolean) => void }) {
  const ref = useRef<HTMLSpanElement>(null);
  return (
    <span className="tick" ref={ref} style={{ "--c": color } as React.CSSProperties}>
      <SpringCheck
        label={null}
        checked={checked}
        onChange={(v) => {
          if (v && ref.current) sparkAt(ref.current, [color, "#ff5a4c", "#ffffff"]);
          onChange(slot, v);
        }}
        ariaLabel={label}
        color="var(--ink)"
        fillColor={color}
        checkColor="#ffffff"
        boxSize={24}
        boxRadius={7}
        bounce={0.5}
        strike="none"
      />
    </span>
  );
});

/** Button whose fill floods in from the side the pointer entered. */
export function FillButton({ children, variant = "ghost", className = "", ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "ghost" | "solid"; children: ReactNode }) {
  const ref = useRef<HTMLButtonElement>(null);
  const aim = (e: React.PointerEvent) => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty("--fx", `${e.clientX - r.left}px`);
    el.style.setProperty("--fy", `${e.clientY - r.top}px`);
  };
  return (
    <button ref={ref} type="button" className={`btn ${variant} ${className}`} onPointerEnter={aim} onPointerLeave={aim} {...rest}>
      <span className="btn-fill" aria-hidden="true" />
      <span className="btn-label">{children}</span>
    </button>
  );
}

/** Day / Night switch: floating bottom right on wider screens, in the header bar on phones (`inBar`). */
export function ThemeSwitch({ theme, setTheme, inBar = false }: { theme: Theme; setTheme: (t: Theme, origin?: { x: number; y: number }) => void; inBar?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const go = (t: Theme) => {
    const r = ref.current?.getBoundingClientRect();
    setTheme(t, r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : undefined);
  };
  return (
    <div className={`theme-pill${inBar ? " in-bar" : " floating"}`} ref={ref} role={inBar ? undefined : "region"} aria-label={inBar ? undefined : "Day or night"}>
      <button type="button" className="ico sun" aria-label="Day" aria-pressed={theme === "light"} onClick={() => go("light")}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>
      </button>
      <SquishSwitch
        checked={theme === "dark"}
        onChange={(dark) => go(dark ? "dark" : "light")}
        ariaLabel="Night mode"
        width={46}
        height={26}
        trackColor="color-mix(in srgb, var(--ink) 16%, transparent)"
        trackOnColor="#4a4f86"
        thumbColor="#ffffff"
        thumbOnColor="#eef1f3"
        stretch={1.4}
      />
      <button type="button" className="ico moon" aria-label="Night" aria-pressed={theme === "dark"} onClick={() => go("dark")}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" /></svg>
      </button>
    </div>
  );
}

const MARK: Record<SyncStatus, StatusMarkStatus> = { connecting: "running", syncing: "running", synced: "done", local: "pending", offline: "failed", locked: "pending" };
const SYNC_TEXT: Record<SyncStatus, string> = {
  connecting: "Connecting",
  syncing: "Saving",
  synced: "Synced across your devices",
  local: import.meta.env.DEV ? "Saved on this device only. Add DATABASE_URL to .env.local to sync." : "Saved on this device only.",
  offline: "Offline. Changes sync when the connection is back.",
  locked: "Locked. Ticks stay on this device until you unlock.",
};
export function SyncNote({ status, onUnlock }: { status: SyncStatus; onUnlock?: () => void }) {
  return (
    <div className="sync" role="status" aria-live="polite">
      <StatusMark status={MARK[status]} size={16} strokeWidth={2} color="var(--mute)" doneColor="#2f9e5b" errorColor="var(--red)" />
      <span>
        {SYNC_TEXT[status]}
        {status === "locked" && onUnlock ? <> <button type="button" className="sync-unlock" onClick={onUnlock}>Enter passcode</button></> : null}
      </span>
    </div>
  );
}

export function Roll({ value, size = 13, weight = 500 }: { value: number; size?: number; weight?: number }) {
  return <Counter value={value} fontSize={size} fontWeight={weight} textColor="inherit" gap={0} padding={0} tabular intro={false} duration={0.6} />;
}

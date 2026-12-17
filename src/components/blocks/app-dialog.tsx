"use client";

/* The app's one dialog. Adapted from React Bits Pro App UI `app-dialog-1` (Sorbet style): a soft tray holding a raised
   card (icon, title, description, body) with the buttons on the tray beneath, a close button, focus kept inside while
   open and handed back to whatever opened it, Escape and the backdrop to close. Restyled to the site's tokens and its
   own buttons (`FillButton`); it pops in on the site's spring. Styles: `.dlg-*` in index.css. */

import { useEffect, useId, useRef, type FormEvent, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import { Cancel01Icon } from "@hugeicons/core-free-icons";

const FOCUSABLE = 'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

type Props = {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  icon?: IconSvgElement;
  /** "danger" tints the icon red, for actions that clear something */
  tone?: "default" | "danger";
  /** the buttons, laid on the tray under the card */
  footer: ReactNode;
  /** given: the dialog is a form and Enter submits it */
  onSubmit?: (e: FormEvent) => void;
  /** focused on open; otherwise the first button or field */
  initialFocus?: RefObject<HTMLElement | null>;
  /** change it to replay the shake, e.g. after a wrong passcode */
  shake?: number;
  children?: ReactNode;
};

export function AppDialog({ open, onClose, title, description, icon, tone = "default", footer, onSubmit, initialFocus, shake = 0, children }: Props) {
  const id = useId();
  const panel = useRef<HTMLElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    const root = document.documentElement;
    const overflow = root.style.overflow;
    root.style.overflow = "hidden";
    const focusables = () => [...(panel.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])].filter((el) => !el.closest(".dlg-x"));
    // Wait a frame so the panel is in the DOM.
    const raf = requestAnimationFrame(() => (initialFocus?.current ?? focusables()[0] ?? panel.current)?.focus({ preventScroll: true }));
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close.current();
        return;
      }
      if (e.key !== "Tab" || !panel.current) return;
      const all = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
      if (!all.length) return;
      const first = all[0];
      const last = all[all.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("keydown", onKey);
      root.style.overflow = overflow;
      opener?.focus?.({ preventScroll: true });
    };
  }, [open, initialFocus]);

  // A wrong answer shakes the card in place: its fields keep their value and focus.
  useEffect(() => {
    if (!shake || reduce) return;
    card.current?.animate([{ transform: "none" }, { transform: "translateX(-7px)" }, { transform: "translateX(7px)" }, { transform: "translateX(-7px)" }, { transform: "translateX(7px)" }, { transform: "none" }], { duration: 400, easing: "cubic-bezier(0.23, 1, 0.32, 1)" });
  }, [shake, reduce]);

  const Panel = onSubmit ? motion.form : motion.div;
  const fast = { duration: reduce ? 0 : 0.12 };

  return createPortal(
    <AnimatePresence>
      {open && (
        <>
          <motion.div key="scrim" className="dlg-scrim" aria-hidden="true" onClick={onClose} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: fast }} transition={{ duration: reduce ? 0 : 0.2 }} />
          <div key="wrap" className="dlg-wrap">
            <Panel
              ref={panel as never}
              className={`dlg${tone === "danger" ? " is-danger" : ""}`}
              role="dialog"
              aria-modal="true"
              aria-labelledby={`${id}-t`}
              aria-describedby={description ? `${id}-d` : undefined}
              tabIndex={-1}
              onSubmit={onSubmit}
              noValidate={onSubmit ? true : undefined}
              initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: 6 }}
              animate={{ opacity: 1, scale: 1, y: 0, transition: reduce ? { duration: 0 } : { type: "spring", stiffness: 520, damping: 30 } }}
              exit={{ opacity: 0, scale: reduce ? 1 : 0.98, transition: fast }}
            >
              <div className="dlg-card" ref={card}>
                {icon ? (
                  <span className="dlg-ico" aria-hidden="true">
                    <HugeiconsIcon icon={icon} size={22} strokeWidth={2} />
                  </span>
                ) : null}
                <h2 id={`${id}-t`}>{title}</h2>
                {description ? <p id={`${id}-d`} className="dlg-desc">{description}</p> : null}
                {children}
                <button type="button" className="dlg-x" aria-label="Close" onClick={onClose}>
                  <HugeiconsIcon icon={Cancel01Icon} size={18} strokeWidth={2} aria-hidden="true" />
                </button>
              </div>
              <div className="dlg-foot">{footer}</div>
            </Panel>
          </div>
        </>
      )}
    </AnimatePresence>,
    document.body,
  );
}

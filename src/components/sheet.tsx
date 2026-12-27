"use client";

import { useEffect, useId, useRef } from "react";
import type { ReactNode } from "react";
import { Icon } from "./icons";

/**
 * An edit panel over the page: slides up from the bottom on phones, sits in the centre on larger screens.
 * Built on the native <dialog>, so it traps focus, closes on Escape and gives focus back to the button that opened it.
 * The page keeps `open` in its own state. Nothing on the page behind it moves.
 */
export function Sheet({ open, title, subtitle, onClose, children }: { open: boolean; title: string; subtitle?: ReactNode; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const pressedOutside = useRef(false);
  const titleId = useId();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        if (e.target !== ref.current) return; // Escape in a confirmation opened from this panel closes only that
        e.preventDefault();
        onClose();
      }}
      // Only a press that starts and ends on the backdrop closes it, so selecting text and letting go outside does not.
      onPointerDown={(e) => { pressedOutside.current = e.target === ref.current; }}
      onClick={(e) => { if (e.target === ref.current && pressedOutside.current) onClose(); }}
      className="sheet mx-auto mb-0 mt-auto max-h-[90dvh] w-full max-w-none overflow-y-auto overscroll-contain rounded-t-2xl border border-zinc-200 bg-white p-0 text-zinc-900 shadow-card backdrop:bg-zinc-950/40 sm:my-auto sm:max-w-md sm:rounded-2xl"
    >
      {open ? (
        <div className="p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:p-6">
          <div className="mb-5 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 id={titleId} className="break-words font-display text-xl font-medium text-zinc-900">{title}</h2>
              {subtitle ? <div className="mt-1 text-sm text-zinc-600">{subtitle}</div> : null}
            </div>
            <button type="button" onClick={onClose} aria-label="Close" className="-mr-2 -mt-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900">
              <Icon name="close" />
            </button>
          </div>
          {children}
        </div>
      ) : null}
    </dialog>
  );
}

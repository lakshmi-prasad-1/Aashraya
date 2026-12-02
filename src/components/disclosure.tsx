"use client";

import { useState } from "react";
import type { ReactNode } from "react";

/**
 * A panel that opens and closes on click and keeps its own state, so a page refresh after saving a form inside it
 * (which re-renders the server page) never collapses it and hides the "saved" message.
 */
export function Disclosure({ title, hint, defaultOpen = false, children }: { title: string; hint?: string; defaultOpen?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="rounded-xl border border-zinc-200 bg-white shadow-card">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-center justify-between gap-3 px-5 py-3.5 text-left">
        <span className="text-base font-semibold">{title}</span>
        <span className="text-sm font-medium text-blue-700">{open ? "Hide" : hint ?? "Show"}</span>
      </button>
      {open ? <div className="border-t border-zinc-100 p-5">{children}</div> : null}
    </section>
  );
}

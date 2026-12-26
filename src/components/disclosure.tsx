"use client";

import { useId, useState } from "react";
import type { ReactNode } from "react";

/**
 * A panel that opens and closes on click and keeps its own state, so a page refresh after saving a form inside it
 * (which re-renders the server page) never collapses it and hides the "saved" message.
 */
export function Disclosure({ title, hint, defaultOpen = false, children }: { title: string; hint?: string; defaultOpen?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  const contentId = useId();
  return (
    <section className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-card">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls={contentId} className="flex min-h-14 w-full items-center justify-between gap-3 px-5 py-4 text-left transition-colors hover:bg-zinc-50 sm:px-6">
        <span className="font-display text-lg font-medium text-zinc-900">{title}</span>
        <span className="flex items-center gap-2 text-sm font-semibold text-blue-700">
          {open ? "Hide" : hint ?? "Show"}
          <span aria-hidden="true" className={`text-lg transition-transform duration-200 ${open ? "rotate-45" : ""}`}>+</span>
        </span>
      </button>
      <div id={contentId} hidden={!open} className="border-t border-zinc-100 p-5 sm:p-6">{open ? children : null}</div>
    </section>
  );
}

/** A light "Show / Hide" toggle for a row inside a list (no card around it). Keeps its state when the page refreshes after saving. */
export function InlineDisclosure({ label, children, defaultOpen = false }: { label: string; children: ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const contentId = useId();
  return (
    <div>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls={contentId}
        className="inline-flex min-h-10 items-center gap-1.5 rounded-lg px-2 text-sm font-semibold text-blue-700 hover:bg-blue-50">
        {open ? "Hide" : label}
      </button>
      <div id={contentId} hidden={!open} className="mt-2 rounded-lg bg-zinc-50 p-4">{open ? children : null}</div>
    </div>
  );
}

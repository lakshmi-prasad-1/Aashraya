"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { Icon, type IconName } from "./icons";

/** Something waiting for the person, with how many. */
export type AttentionItem = { href: string; label: string; icon: IconName; count: number; detail?: string; tone?: "warn" | "bad" };

function countLabel(n: number) {
  return n > 99 ? "99+" : String(n);
}

/**
 * A notification button fixed to the bottom right of every page, for every role. It opens a short list of what is
 * waiting (notifications, enquiries, room change requests, complaints, overdue rent) with a count for each.
 * The badge on the button counts how many kinds of things are waiting, so it reads the same for everyone.
 */
export function AttentionButton({ items, onNavigate }: { items: AttentionItem[]; onNavigate?: (href: string) => void }) {
  const pathname = usePathname();
  // The page the panel was opened on. It counts as open only while you are still on that page, so tapping a link
  // (which changes the page) closes it without any extra code.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpenOn(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpenOn(null);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const waiting = items.length;
  const summary = waiting === 0 ? "Notifications, nothing waiting" : `Notifications, ${waiting} ${waiting === 1 ? "thing" : "things"} waiting`;

  return (
    <div ref={rootRef} className="fixed right-4 z-30 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] lg:bottom-6 lg:right-6 print:hidden">
      {open ? (
        <div id={panelId} role="dialog" aria-label="Needs attention"
          className="absolute bottom-full right-0 mb-3 w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-card">
          <h2 className="border-b border-zinc-100 px-4 py-3 font-sans text-sm font-semibold text-zinc-900">Needs attention</h2>
          {waiting === 0 ? (
            <p className="flex items-center gap-2.5 px-4 py-4 text-sm text-zinc-600">
              <Icon name="checkCircle" className="h-5 w-5 shrink-0 text-emerald-700" />Nothing is waiting.
            </p>
          ) : (
            <ul className="max-h-[60vh] divide-y divide-zinc-100 overflow-y-auto">
              {items.map((a) => (
                <li key={a.href + a.label}>
                  <Link href={a.href} onClick={() => onNavigate?.(a.href)}
                    className="flex min-h-14 items-center gap-3 px-4 py-2.5 transition-colors hover:bg-zinc-50">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-zinc-100 text-zinc-600"><Icon name={a.icon} className="h-[18px] w-[18px]" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium leading-snug text-zinc-900">{a.label}</span>
                      {a.detail ? <span className="mt-0.5 block text-xs leading-snug text-zinc-600">{a.detail}</span> : null}
                    </span>
                    <span aria-label={`${a.count} ${a.label}`}
                      className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${a.tone === "bad" ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-900"}`}>
                      {countLabel(a.count)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}

      <button ref={buttonRef} type="button" onClick={() => setOpenOn(open ? null : pathname)}
        aria-label={summary} aria-expanded={open} aria-controls={open ? panelId : undefined} aria-haspopup="dialog"
        className="relative flex h-12 w-12 items-center justify-center rounded-xl bg-blue-700 text-white shadow-card transition-colors hover:bg-blue-800">
        <Icon name="bell" className="h-5 w-5" />
        {waiting > 0 ? (
          <span aria-hidden="true" className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#d2a35e] px-1 text-xs font-semibold leading-none text-[#1d2c24] ring-2 ring-zinc-50">
            {waiting}
          </span>
        ) : null}
      </button>
    </div>
  );
}

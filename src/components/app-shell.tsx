"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import type { ReactNode } from "react";
import { Icon, type IconName } from "./icons";

export type NavItem = { href: string; label: string; icon: IconName; group: string; exact?: boolean; badge?: number };

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join("") || "?";
}

export function AppShell({
  orgName, userName, roleLabel, items, signOut, banner, children,
}: {
  orgName: string; userName: string; roleLabel?: string; items: NavItem[];
  signOut: () => Promise<void>; banner?: ReactNode; children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const groups = [...new Set(items.map((i) => i.group))];
  const isActive = (i: NavItem) => (i.exact ? pathname === i.href : pathname === i.href || pathname.startsWith(`${i.href}/`));
  const close = () => setOpen(false);

  return (
    <div className="min-h-screen lg:pl-64 print:pl-0">
      {/* Phone top bar */}
      <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-zinc-200 bg-white/90 px-4 py-3 backdrop-blur lg:hidden print:hidden">
        <button type="button" onClick={() => setOpen(true)} aria-label="Open menu" aria-expanded={open} aria-controls="app-nav"
          className="-ml-1 rounded-lg p-1.5 text-zinc-700 hover:bg-zinc-100">
          <Icon name="menu" className="h-6 w-6" />
        </button>
        <span className="truncate font-semibold text-zinc-900">{orgName}</span>
      </header>

      {open ? <button type="button" aria-label="Close menu" onClick={close} className="fixed inset-0 z-40 bg-slate-900/50 lg:hidden" /> : null}

      <aside id="app-nav"
        className={`fixed inset-y-0 left-0 z-50 flex w-64 flex-col bg-zinc-900 text-zinc-300 transition-transform duration-200 print:hidden
          ${open ? "translate-x-0" : "max-lg:invisible max-lg:-translate-x-full"} lg:translate-x-0`}>
        <div className="flex items-center justify-between gap-2 px-5 pb-4 pt-5">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-500 text-white"><Icon name="building" className="h-5 w-5" /></span>
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold text-white">{orgName}</div>
              <div className="text-xs text-zinc-400">PG Manager</div>
            </div>
          </div>
          <button type="button" onClick={close} aria-label="Close menu" className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 lg:hidden">
            <Icon name="close" className="h-5 w-5" />
          </button>
        </div>

        <nav aria-label="Main" className="flex-1 overflow-y-auto px-3 pb-4">
          {groups.map((g) => (
            <div key={g} className="mt-4 first:mt-1">
              <div className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">{g}</div>
              <ul className="space-y-0.5">
                {items.filter((i) => i.group === g).map((i) => {
                  const active = isActive(i);
                  return (
                    <li key={i.href}>
                      <Link href={i.href} onClick={close} aria-current={active ? "page" : undefined}
                        className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${active ? "bg-blue-600 text-white" : "text-zinc-300 hover:bg-zinc-800 hover:text-white"}`}>
                        <Icon name={i.icon} className="h-[18px] w-[18px]" />{i.label}
                        {i.badge ? <span className="ml-auto rounded-full bg-red-500 px-1.5 py-0.5 text-[11px] font-semibold leading-none text-white" aria-label={`${i.badge} unread`}>{i.badge > 99 ? "99+" : i.badge}</span> : null}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        <div className="border-t border-zinc-800 p-3">
          <div className="flex items-center gap-3 rounded-lg px-2 py-2">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-zinc-700 text-xs font-semibold text-white">{initials(userName)}</span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium text-white">{userName}</div>
              {roleLabel ? <div className="truncate text-xs text-zinc-400">{roleLabel}</div> : null}
            </div>
          </div>
          <form action={signOut}>
            <button className="mt-1 flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm text-zinc-400 hover:bg-zinc-800 hover:text-white">
              <Icon name="logout" className="h-[18px] w-[18px]" />Sign out
            </button>
          </form>
        </div>
      </aside>

      {banner}
      <main className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8 print:max-w-none print:p-0">{children}</main>
    </div>
  );
}

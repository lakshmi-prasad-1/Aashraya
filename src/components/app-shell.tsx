"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Icon, type IconName } from "./icons";

export type NavItem = { href: string; label: string; icon: IconName; group: string; exact?: boolean; badge?: number };

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join("") || "?";
}

export function AppShell({
  orgName, userName, roleLabel, items, signOut, banner, searchAction, children,
}: {
  orgName: string; userName: string; roleLabel?: string; items: NavItem[];
  signOut: () => Promise<void>; banner?: ReactNode; searchAction?: string; children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const groups = [...new Set(items.map((i) => i.group))];
  const isActive = (i: NavItem) => (i.exact ? pathname === i.href : pathname === i.href || pathname.startsWith(`${i.href}/`));
  const close = () => setOpen(false);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open]);

  return (
    <div className="min-h-screen lg:pl-[17rem] print:pl-0">
      {/* Phone top bar */}
      <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-zinc-200/80 bg-zinc-50/90 px-4 py-3 backdrop-blur-xl lg:hidden print:hidden">
        <button type="button" onClick={() => setOpen(true)} aria-label="Open menu" aria-expanded={open} aria-controls="app-nav"
          className="-ml-1 flex h-10 w-10 items-center justify-center rounded-xl text-zinc-700 transition-colors hover:bg-zinc-100">
          <Icon name="menu" className="h-6 w-6" />
        </button>
        <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-700 text-white"><Icon name="building" className="h-4 w-4" /></span>
        <span className="truncate font-semibold text-zinc-900">{orgName}</span>
        {searchAction ? <a href={searchAction} aria-label="Search" className="ml-auto rounded-lg p-2 text-zinc-600 hover:bg-zinc-100"><Icon name="search" className="h-5 w-5" /></a> : null}
      </header>

      {open ? <button type="button" aria-label="Close menu" onClick={close} className="fixed inset-0 z-40 bg-slate-950/45 backdrop-blur-[2px] lg:hidden" /> : null}

      <aside id="app-nav"
        className={`fixed inset-y-0 left-0 z-50 flex w-[17rem] flex-col bg-zinc-900 text-zinc-300 shadow-2xl shadow-zinc-950/20 transition-transform duration-300 ease-out print:hidden
          ${open ? "translate-x-0" : "max-lg:invisible max-lg:-translate-x-full"} lg:translate-x-0`}>
        <div className="flex items-center justify-between gap-2 border-b border-white/10 px-5 pb-5 pt-6">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-blue-100 text-blue-800 shadow-inner"><Icon name="building" className="h-5 w-5" /></span>
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold text-white">{orgName}</div>
              <div className="mt-0.5 text-[0.65rem] font-semibold uppercase tracking-[0.16em] text-[#b7c3b4]">PG Manager</div>
            </div>
          </div>
          <button type="button" onClick={close} aria-label="Close menu" className="flex h-9 w-9 items-center justify-center rounded-xl text-[#c2cbbf] transition-colors hover:bg-white/10 lg:hidden">
            <Icon name="close" className="h-5 w-5" />
          </button>
        </div>

        {searchAction ? (
          <form action={searchAction} role="search" className="relative px-3 pb-1 pt-1">
            <Icon name="search" className="pointer-events-none absolute left-6 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
            <input name="q" type="search" aria-label="Search everything" placeholder="Search…" autoComplete="off"
              className="w-full rounded-lg border border-zinc-700 bg-zinc-800 py-2 pl-9 pr-3 text-sm text-white placeholder:text-zinc-500 focus:border-blue-400" />
          </form>
        ) : null}
        <nav aria-label="Main" className="flex-1 overflow-y-auto px-3 pb-4 pt-2">
          {groups.map((g) => (
            <div key={g} className="mt-6 first:mt-2">
              <div className="px-3 pb-2 text-[0.64rem] font-bold uppercase tracking-[0.18em] text-[#aebba9]">{g}</div>
              <ul className="space-y-1">
                {items.filter((i) => i.group === g).map((i) => {
                  const active = isActive(i);
                  return (
                    <li key={i.href}>
                      <Link href={i.href} onClick={close} aria-current={active ? "page" : undefined}
                        className={`group flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-all duration-200 ${active ? "bg-[#e3ecdc] text-[#21382b] shadow-sm" : "text-[#e1e6dc] hover:bg-white/10 hover:text-white"}`}>
                        <Icon name={i.icon} className={`h-[18px] w-[18px] transition-colors ${active ? "text-[#41694d]" : "text-[#b8c4b5] group-hover:text-white"}`} />{i.label}
                        {i.badge ? <span className={`ml-auto rounded-full px-2 py-1 text-[10px] font-bold leading-none ${active ? "bg-[#41694d] text-white" : "bg-[#d2a35e] text-[#1d2c24]"}`} aria-label={`${i.badge} unread`}>{i.badge > 99 ? "99+" : i.badge}</span> : null}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        <div className="border-t border-white/10 p-4">
          <div className="flex items-center gap-3 rounded-xl px-2 py-2">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#405a48] text-xs font-semibold text-white ring-1 ring-white/10">{initials(userName)}</span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium text-white">{userName}</div>
              {roleLabel ? <div className="truncate text-xs text-[#b8c4b5]">{roleLabel}</div> : null}
            </div>
          </div>
          <form action={signOut}>
            <button className="mt-1 flex min-h-10 w-full items-center gap-3 rounded-xl px-3 text-sm font-medium text-[#c6d0c3] transition-colors hover:bg-white/10 hover:text-white">
              <Icon name="logout" className="h-[18px] w-[18px]" />Sign out
            </button>
          </form>
        </div>
      </aside>

      {banner}
      <a href="#main-content" className="sr-only z-[100] rounded-xl bg-white px-4 py-3 font-semibold text-zinc-900 shadow-pop focus:not-sr-only focus:fixed focus:left-4 focus:top-4">Skip to content</a>
      <main id="main-content" className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-10 lg:py-10 print:max-w-none print:p-0">{children}</main>
    </div>
  );
}

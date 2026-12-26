"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Icon, type IconName } from "./icons";

export type NavItem = { href: string; label: string; icon: IconName; group: string; exact?: boolean; badge?: number };
/** One of the 3 to 5 shortcuts shown in the bottom bar on phones. */
export type BottomNavItem = { href: string; label: string; icon: IconName; exact?: boolean; badge?: number };

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join("") || "?";
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function countLabel(n: number) {
  return n > 99 ? "99+" : String(n);
}

export function AppShell({
  orgName, userName, roleLabel, items, signOut, banner, searchAction, bottomNav, children,
}: {
  orgName: string; userName: string; roleLabel?: string; items: NavItem[];
  signOut: () => Promise<void>; banner?: ReactNode; searchAction?: string;
  /** Shortcuts for a fixed bar at the bottom of the screen on phones. Not shown when omitted. */
  bottomNav?: BottomNavItem[];
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const drawerRef = useRef<HTMLElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const groups = [...new Set(items.map((i) => i.group))];
  const isActive = (i: { href: string; exact?: boolean }) => (i.exact ? pathname === i.href : pathname === i.href || pathname.startsWith(`${i.href}/`));
  const close = () => setOpen(false);
  const hasBottomNav = Boolean(bottomNav && bottomNav.length > 0);

  // While the drawer is open: lock page scroll, close on Escape, keep Tab inside the drawer, and give focus back after.
  useEffect(() => {
    if (!open) return;
    const drawer = drawerRef.current;
    const menuButton = menuButtonRef.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    drawer?.querySelector<HTMLElement>(FOCUSABLE)?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        return;
      }
      if (event.key !== "Tab" || !drawer) return;
      const focusable = Array.from(drawer.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const current = document.activeElement;
      if (event.shiftKey && (current === first || !drawer.contains(current))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (current === last || !drawer.contains(current))) {
        event.preventDefault();
        first.focus();
      }
    };
    // If the window grows to desktop width, the drawer is a permanent sidebar again.
    const desktop = window.matchMedia("(min-width: 1024px)");
    const handleResize = (event: MediaQueryListEvent) => {
      if (event.matches) setOpen(false);
    };
    document.addEventListener("keydown", handleKeyDown);
    desktop.addEventListener("change", handleResize);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      desktop.removeEventListener("change", handleResize);
      document.body.style.overflow = previousOverflow;
      menuButton?.focus();
    };
  }, [open]);

  return (
    <div className="min-h-screen lg:pl-[17rem] print:pl-0">
      {/* Phone top bar */}
      <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-zinc-200 bg-zinc-50 px-4 py-3 lg:hidden print:hidden">
        <button ref={menuButtonRef} type="button" onClick={() => setOpen(true)} aria-label="Open menu" aria-expanded={open} aria-controls="app-nav"
          className="-ml-1 flex h-10 w-10 items-center justify-center rounded-lg text-zinc-700 transition-colors hover:bg-zinc-100">
          <Icon name="menu" className="h-6 w-6" />
        </button>
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-700 text-white"><Icon name="building" className="h-4 w-4" /></span>
        <span className="truncate font-semibold text-zinc-900">{orgName}</span>
        {searchAction ? <a href={searchAction} aria-label="Search" className="ml-auto flex h-10 w-10 items-center justify-center rounded-lg text-zinc-600 hover:bg-zinc-100"><Icon name="search" className="h-5 w-5" /></a> : null}
      </header>

      {open ? <button type="button" aria-label="Close menu" tabIndex={-1} onClick={close} className="fixed inset-0 z-40 bg-zinc-950/40 lg:hidden" /> : null}

      <aside id="app-nav" ref={drawerRef}
        role={open ? "dialog" : undefined} aria-modal={open ? true : undefined} aria-label={open ? "Menu" : undefined}
        className={`fixed inset-y-0 left-0 z-50 flex w-[17rem] flex-col bg-zinc-900 text-zinc-300 transition-transform duration-200 ease-out print:hidden
          ${open ? "translate-x-0" : "max-lg:invisible max-lg:-translate-x-full"} lg:translate-x-0`}>
        <div className="flex items-center justify-between gap-2 border-b border-white/10 px-5 pb-5 pt-6">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-100 text-blue-800"><Icon name="building" className="h-5 w-5" /></span>
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold text-white">{orgName}</div>
              <div className="mt-0.5 text-xs text-[#b7c3b4]">Aashraya</div>
            </div>
          </div>
          <button type="button" onClick={close} aria-label="Close menu" className="flex h-10 w-10 items-center justify-center rounded-lg text-[#c2cbbf] transition-colors hover:bg-white/10 lg:hidden">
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
              <div className="px-3 pb-2 text-xs font-semibold uppercase tracking-wider text-[#aebba9]">{g}</div>
              <ul className="space-y-1">
                {items.filter((i) => i.group === g).map((i) => {
                  const active = isActive(i);
                  return (
                    <li key={i.href}>
                      <Link href={i.href} onClick={close} aria-current={active ? "page" : undefined}
                        className={`group flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors ${active ? "bg-[#e3ecdc] text-[#21382b]" : "text-[#e1e6dc] hover:bg-white/10 hover:text-white"}`}>
                        <Icon name={i.icon} className={`h-[18px] w-[18px] transition-colors ${active ? "text-[#41694d]" : "text-[#b8c4b5] group-hover:text-white"}`} />{i.label}
                        {i.badge ? <span className={`ml-auto rounded-full px-2 py-0.5 text-xs font-semibold ${active ? "bg-[#41694d] text-white" : "bg-[#d2a35e] text-[#1d2c24]"}`} aria-label={`${i.badge} pending`}>{countLabel(i.badge)}</span> : null}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        <div className="border-t border-white/10 p-4">
          <div className="flex items-center gap-3 rounded-lg px-2 py-2">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#405a48] text-xs font-semibold text-white">{initials(userName)}</span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium text-white">{userName}</div>
              {roleLabel ? <div className="truncate text-xs text-[#b8c4b5]">{roleLabel}</div> : null}
            </div>
          </div>
          <form action={signOut}>
            <button className="mt-1 flex min-h-10 w-full items-center gap-3 rounded-lg px-3 text-sm font-medium text-[#c6d0c3] transition-colors hover:bg-white/10 hover:text-white">
              <Icon name="logout" className="h-[18px] w-[18px]" />Sign out
            </button>
          </form>
        </div>
      </aside>

      {banner}
      <a href="#main-content" className="sr-only z-[100] rounded-lg border border-zinc-200 bg-white px-4 py-3 font-semibold text-zinc-900 focus:not-sr-only focus:fixed focus:left-4 focus:top-4">Skip to content</a>
      <main id="main-content" className={`mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-10 lg:py-10 print:max-w-none print:p-0 ${hasBottomNav ? "pb-24 lg:pb-10" : ""}`}>{children}</main>

      {hasBottomNav ? (
        <nav aria-label="Quick links" className="fixed inset-x-0 bottom-0 z-30 border-t border-zinc-200 bg-white pb-[env(safe-area-inset-bottom)] lg:hidden print:hidden">
          <ul className="mx-auto flex max-w-xl">
            {bottomNav!.map((i) => {
              const active = isActive(i);
              return (
                <li key={i.href} className="min-w-0 flex-1">
                  <Link href={i.href} aria-current={active ? "page" : undefined}
                    className={`relative flex min-h-14 flex-col items-center justify-center gap-0.5 px-1 text-xs font-medium ${active ? "text-blue-700" : "text-zinc-600 hover:text-zinc-900"}`}>
                    <span className="relative">
                      <Icon name={i.icon} className="h-5 w-5" />
                      {i.badge ? <span className="absolute -right-3 -top-2 rounded-full bg-[#d2a35e] px-1.5 text-xs font-semibold leading-5 text-[#1d2c24]" aria-label={`${i.badge} pending`}>{countLabel(i.badge)}</span> : null}
                    </span>
                    <span className="max-w-full truncate">{i.label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      ) : null}
    </div>
  );
}

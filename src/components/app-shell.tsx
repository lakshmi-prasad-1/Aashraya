"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { MouseEvent, ReactNode } from "react";
import { Icon, type IconName } from "./icons";
import { AttentionButton, type AttentionItem } from "./attention-button";
import { LogoMark } from "./logo-mark";

export type { AttentionItem };

export type NavItem = { href: string; label: string; icon: IconName; group: string; exact?: boolean };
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
  orgName, logoSrc, userName, roleLabel, items, attention, signOut, banner, searchAction, bottomNav, children,
}: {
  orgName: string;
  /** The organization's own logo (or the building's, for residents). The Aashraya crest is shown when there is none. */
  logoSrc?: string | null;
  userName: string; roleLabel?: string; items: NavItem[];
  /** What is waiting for the person, shown from the notification button fixed at the bottom right. Items with a zero count are left out by the caller. */
  attention?: AttentionItem[];
  signOut: () => Promise<void>; banner?: ReactNode; searchAction?: string;
  /** Shortcuts for a fixed bar at the bottom of the screen on phones. Not shown when omitted. */
  bottomNav?: BottomNavItem[];
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  // The tapped destination, remembered until the page actually changes. It lets the menu show where you are going at the
  // moment of the tap instead of after the next page has been fetched. Ignored once the path is no longer the one tapped from.
  const [tapped, setTapped] = useState<{ href: string; from: string } | null>(null);
  const pathname = usePathname();
  const drawerRef = useRef<HTMLElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const groups = [...new Set(items.map((i) => i.group))];
  const pendingHref = tapped && tapped.from === pathname ? tapped.href : null;
  const here = pendingHref ?? pathname;
  const isActive = (i: { href: string; exact?: boolean }) => (i.exact ? here === i.href : here === i.href || here.startsWith(`${i.href}/`));
  const close = () => setOpen(false);
  const hasBottomNav = Boolean(bottomNav && bottomNav.length > 0);
  const bottomActive = bottomNav ? bottomNav.findIndex(isActive) : -1;

  /** Remember the tap, unless the person is opening the link in a new tab or it is the page they are already on. */
  const onTap = (href: string) => (event: MouseEvent) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (href !== pathname) setTapped({ href, from: pathname });
  };

  // If a page never arrives (network trouble), stop showing the new place as selected after a while.
  useEffect(() => {
    if (!pendingHref) return;
    const timer = setTimeout(() => setTapped(null), 12000);
    return () => clearTimeout(timer);
  }, [pendingHref]);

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
      {/* A thin line across the top while the next page is on its way. */}
      {pendingHref ? <div aria-hidden="true" className="nav-progress fixed inset-x-0 top-0 z-[60] h-0.5 print:hidden" /> : null}

      {/* Phone top bar */}
      <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-zinc-200 bg-zinc-50 px-4 py-3 lg:hidden print:hidden">
        <button ref={menuButtonRef} type="button" onClick={() => setOpen(true)} aria-label="Open menu" aria-expanded={open} aria-controls="app-nav"
          className="-ml-1 flex h-10 w-10 items-center justify-center rounded-lg text-zinc-700 transition-colors hover:bg-zinc-100">
          <Icon name="menu" className="h-6 w-6" />
        </button>
        <LogoMark src={logoSrc} className="h-8 w-8" />
        <span className="truncate font-semibold text-zinc-900">{orgName}</span>
        {searchAction ? <a href={searchAction} aria-label="Search" className="ml-auto flex h-10 w-10 items-center justify-center rounded-lg text-zinc-600 hover:bg-zinc-100"><Icon name="search" className="h-5 w-5" /></a> : null}
      </header>

      {open ? <button type="button" aria-label="Close menu" tabIndex={-1} onClick={close} className="fixed inset-0 z-40 bg-zinc-950/40 lg:hidden" /> : null}

      <aside id="app-nav" ref={drawerRef}
        role={open ? "dialog" : undefined} aria-modal={open ? true : undefined} aria-label={open ? "Menu" : undefined}
        className={`fixed inset-y-0 left-0 z-50 flex w-[17rem] flex-col bg-zinc-900 text-zinc-300 transition-transform duration-200 ease-out print:hidden
          ${open ? "translate-x-0" : "max-lg:invisible max-lg:-translate-x-full"} lg:translate-x-0`}>
        <div className="flex items-center justify-between gap-2 px-4 pb-4 pt-5">
          <div className="flex min-w-0 items-center gap-3">
            <LogoMark src={logoSrc} className="h-11 w-11" />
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
          <form action={searchAction} role="search" className="relative px-3 pb-2">
            <Icon name="search" className="pointer-events-none absolute left-6 top-[1.3rem] h-4 w-4 -translate-y-1/2 text-zinc-500" />
            <input name="q" type="search" aria-label="Search everything" placeholder="Search…" autoComplete="off"
              className="w-full rounded-lg border border-zinc-700 bg-zinc-800 py-2 pl-9 pr-3 text-sm text-white placeholder:text-zinc-500 focus:border-blue-400" />
          </form>
        ) : null}

        <div className="flex-1 overflow-y-auto px-3 pb-4">
          <nav aria-label="Main" className="pt-1">
            {groups.map((g) => (
              <div key={g} className="mt-5 first:mt-3">
                <div className="px-3 pb-1.5 text-xs font-semibold uppercase tracking-wider text-[#aebba9]">{g}</div>
                <ul className="space-y-0.5">
                  {items.filter((i) => i.group === g).map((i) => {
                    const active = isActive(i);
                    return (
                      <li key={i.href}>
                        <Link href={i.href} onClick={(e) => { onTap(i.href)(e); close(); }} aria-current={active ? "page" : undefined}
                          className={`group relative flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors
                            ${active ? "bg-white/[0.12] font-semibold text-white" : "text-[#e1e6dc] hover:bg-white/10 hover:text-white"}`}>
                          {active ? <span aria-hidden="true" className="absolute inset-y-2.5 left-0 w-[3px] rounded-sm bg-[#9fd08a]" /> : null}
                          <Icon name={i.icon} className={`h-[18px] w-[18px] transition-colors ${active ? "text-[#9fd08a]" : "text-[#b8c4b5] group-hover:text-white"}`} />{i.label}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </nav>
        </div>

        <div className="border-t border-white/10 p-3">
          <div className="flex items-center gap-3 rounded-lg px-2 py-1.5">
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
      {attention ? <AttentionButton items={attention} onNavigate={(href) => { if (href !== pathname) setTapped({ href, from: pathname }); }} /> : null}
      <a href="#main-content" className="sr-only z-[100] rounded-lg border border-zinc-200 bg-white px-4 py-3 font-semibold text-zinc-900 focus:not-sr-only focus:fixed focus:left-4 focus:top-4">Skip to content</a>
      <main id="main-content" className={`mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-10 lg:py-10 print:max-w-none print:p-0 ${attention ? "pb-24" : hasBottomNav ? "pb-24 lg:pb-10" : ""}`}>{children}</main>

      {hasBottomNav ? (
        <nav aria-label="Quick links" className="fixed inset-x-0 bottom-0 z-30 border-t border-zinc-200 bg-white pb-[env(safe-area-inset-bottom)] lg:hidden print:hidden">
          <ul className="relative mx-auto flex max-w-xl">
            {/* The lit bar over the selected tab. It slides to the next tab as soon as one is tapped. */}
            <li aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-0 transition-[transform,opacity] duration-300 ease-out motion-reduce:transition-none"
              style={{ width: `${100 / bottomNav!.length}%`, transform: `translateX(${Math.max(bottomActive, 0) * 100}%)`, opacity: bottomActive < 0 ? 0 : 1 }}>
              <span className="absolute inset-x-0 top-0 mx-auto block h-[3px] w-10 rounded-b-sm bg-[#34563f]" />
            </li>
            {bottomNav!.map((i, index) => {
              const active = index === bottomActive;
              return (
                <li key={i.href} className="min-w-0 flex-1">
                  <Link href={i.href} onClick={onTap(i.href)} aria-current={active ? "page" : undefined}
                    className={`relative flex min-h-14 flex-col items-center justify-center gap-0.5 px-1 pt-1 text-xs transition-colors ${active ? "font-semibold text-[#294435]" : "font-medium text-zinc-600 hover:text-zinc-900"}`}>
                    <span className={`relative flex h-7 w-12 items-center justify-center rounded-lg transition-colors duration-200 ${active ? "bg-[#e1eadb]" : ""}`}>
                      <Icon name={i.icon} className="h-5 w-5" />
                      {i.badge ? <span className="absolute -right-1 -top-1 rounded-full bg-[#d2a35e] px-1.5 text-xs font-semibold leading-5 text-[#1d2c24]" aria-label={`${i.badge} pending`}>{countLabel(i.badge)}</span> : null}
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

import Link from "next/link";
import type { ReactNode } from "react";
import { Icon, type IconName } from "./icons";

/** Elevated surface used for panels and grouped content. */
export function Card({ children, className = "", padded = true }: { children: ReactNode; className?: string; padded?: boolean }) {
  return <section className={`rounded-2xl border border-zinc-200/90 bg-white shadow-card ${padded ? "p-5 sm:p-6" : ""} ${className}`}>{children}</section>;
}

/** Page title row: title, optional subtitle and actions (buttons) aligned right. */
export function PageHeader({ title, subtitle, actions, back }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; back?: { href: string; label: string } }) {
  return (
    <div className="mb-7 border-b border-zinc-200/80 pb-5 sm:mb-8 sm:pb-6">
      {back ? (
        <Link href={back.href} className="mb-3 inline-flex min-h-9 items-center gap-1.5 text-sm font-medium text-zinc-500 transition-colors hover:text-blue-700">
          <Icon name="arrowLeft" className="h-4 w-4" />{back.label}
        </Link>
      ) : null}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-[2rem] font-medium leading-tight tracking-[-0.035em] text-zinc-900 sm:text-[2.4rem]">{title}</h1>
          {subtitle ? <p className="mt-2 max-w-2xl text-sm leading-6 text-zinc-500 sm:text-[0.95rem]">{subtitle}</p> : null}
        </div>
        {actions ? <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:justify-end">{actions}</div> : null}
      </div>
    </div>
  );
}

export function SectionTitle({ children, hint }: { children: ReactNode; hint?: ReactNode }) {
  return (
    <div className="mb-3 mt-8 first:mt-0">
      <h2 className="font-display text-xl font-medium tracking-tight text-zinc-900">{children}</h2>
      {hint ? <p className="mt-1 text-sm leading-6 text-zinc-500">{hint}</p> : null}
    </div>
  );
}

const tones = {
  neutral: "bg-zinc-100 text-zinc-700 ring-zinc-200",
  brand: "bg-blue-50 text-blue-700 ring-blue-200",
  good: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  warn: "bg-amber-50 text-amber-800 ring-amber-200",
  bad: "bg-red-50 text-red-700 ring-red-200",
} as const;
export type Tone = keyof typeof tones;

export function Badge({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${tones[tone]}`}>{children}</span>;
}

const statTone = { default: "text-zinc-900", good: "text-emerald-700", bad: "text-red-700" } as const;

export function StatCard({ label, value, note, icon, tone = "default" }: { label: string; value: ReactNode; note?: ReactNode; icon?: IconName; tone?: keyof typeof statTone }) {
  return (
    <div className="rounded-2xl border border-zinc-200/90 bg-white p-4 shadow-card transition-shadow hover:shadow-pop sm:p-5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[0.68rem] font-semibold uppercase tracking-[0.14em] text-zinc-500">{label}</span>
        {icon ? <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-700 ring-1 ring-blue-100"><Icon name={icon} className="h-[18px] w-[18px]" /></span> : null}
      </div>
      <div className={`mt-3 break-words font-display text-[1.7rem] font-medium leading-tight tracking-tight sm:text-[2rem] ${statTone[tone]}`}>{value}</div>
      {note ? <p className="mt-2 text-xs leading-relaxed text-zinc-500">{note}</p> : null}
    </div>
  );
}

export function EmptyState({ icon = "info", title, children, action }: { icon?: IconName; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center rounded-2xl border border-dashed border-zinc-300 bg-white/80 px-6 py-14 text-center shadow-card">
      <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-50 text-blue-700 ring-1 ring-blue-100"><Icon name={icon} className="h-6 w-6" /></span>
      <h3 className="mt-5 font-display text-xl font-medium text-zinc-900">{title}</h3>
      {children ? <p className="mt-2 max-w-sm text-sm leading-6 text-zinc-500">{children}</p> : null}
      {action ? <div className="mt-6">{action}</div> : null}
    </div>
  );
}

const btn = {
  primary: "bg-blue-700 text-white shadow-sm shadow-blue-900/10 hover:bg-blue-800",
  secondary: "border border-zinc-300 bg-white text-zinc-800 shadow-sm hover:border-zinc-400 hover:bg-zinc-50",
  ghost: "text-blue-700 hover:bg-blue-50",
} as const;

export function ButtonLink({ href, children, variant = "primary", icon }: { href: string; children: ReactNode; variant?: keyof typeof btn; icon?: IconName }) {
  return (
    <Link href={href} className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-all duration-200 hover:-translate-y-px ${btn[variant]}`}>
      {icon ? <Icon name={icon} className="h-4 w-4" /> : null}{children}
    </Link>
  );
}

/** Table wrapper: horizontal scroll on narrow screens, rounded border, quiet header. */
export function TableCard({ children }: { children: ReactNode }) {
  return <div className="overflow-x-auto rounded-2xl border border-zinc-200/90 bg-white shadow-card">{children}</div>;
}

export function Pagination({
  currentPage,
  totalPages,
  totalItems,
  pageSize,
  hrefForPage,
  label = "items",
}: {
  currentPage: number;
  totalPages: number;
  totalItems: number;
  pageSize: number;
  hrefForPage: (page: number) => string;
  label?: string;
}) {
  if (totalPages <= 1) return null;

  const firstItem = (currentPage - 1) * pageSize + 1;
  const lastItem = Math.min(currentPage * pageSize, totalItems);
  const visiblePages: (number | "ellipsis")[] = [];
  if (totalPages <= 7) {
    visiblePages.push(...Array.from({ length: totalPages }, (_, index) => index + 1));
  } else {
    visiblePages.push(1);
    if (currentPage > 3) visiblePages.push("ellipsis");
    for (let page = Math.max(2, currentPage - 1); page <= Math.min(totalPages - 1, currentPage + 1); page++) {
      visiblePages.push(page);
    }
    if (currentPage < totalPages - 2) visiblePages.push("ellipsis");
    visiblePages.push(totalPages);
  }

  const linkClass = "inline-flex min-h-10 min-w-10 items-center justify-center rounded-xl border border-zinc-300 bg-white px-3 text-sm font-semibold text-zinc-700 shadow-sm transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-800";
  const currentClass = "inline-flex min-h-10 min-w-10 items-center justify-center rounded-xl border border-blue-700 bg-blue-700 px-3 text-sm font-semibold text-white shadow-sm";

  return (
    <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-sm text-zinc-500" role="status">
        Showing <span className="font-semibold text-zinc-700">{firstItem}–{lastItem}</span> of{" "}
        <span className="font-semibold text-zinc-700">{totalItems}</span> {label}
      </p>
      <nav aria-label={`${label} pages`} className="flex items-center justify-between gap-2 sm:justify-end">
        {currentPage > 1 ? (
          <Link href={hrefForPage(currentPage - 1)} prefetch={false} aria-label="Previous page" className={linkClass}>
            Previous
          </Link>
        ) : <span aria-disabled="true" className="inline-flex min-h-10 items-center rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm font-medium text-zinc-400">Previous</span>}
        <span className="text-sm font-medium text-zinc-500 sm:hidden">{currentPage} / {totalPages}</span>
        <ol className="hidden items-center gap-1 sm:flex">
          {visiblePages.map((page, index) => (
            <li key={`${page}-${index}`}>
              {page === "ellipsis" ? (
                <span aria-hidden="true" className="inline-flex h-10 min-w-7 items-center justify-center text-zinc-400">…</span>
              ) : page === currentPage ? (
                <span aria-current="page" className={currentClass}>{page}</span>
              ) : (
                <Link href={hrefForPage(page)} prefetch={false} aria-label={`Page ${page}`} className={linkClass}>{page}</Link>
              )}
            </li>
          ))}
        </ol>
        {currentPage < totalPages ? (
          <Link href={hrefForPage(currentPage + 1)} prefetch={false} aria-label="Next page" className={linkClass}>
            Next
          </Link>
        ) : <span aria-disabled="true" className="inline-flex min-h-10 items-center rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm font-medium text-zinc-400">Next</span>}
      </nav>
    </div>
  );
}

export const th = "bg-zinc-50/80 px-4 py-3 text-left text-[0.68rem] font-semibold uppercase tracking-[0.12em] text-zinc-500";
export const td = "px-4 py-3";

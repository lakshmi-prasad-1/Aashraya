import Link from "next/link";
import { isValidElement } from "react";
import type { ReactNode } from "react";
import { Icon, type IconName } from "./icons";
import { WheelPager } from "./wheel-pager";
import { PAGE_PLACEHOLDER } from "@/lib/pagination";

/** Surface used for panels and grouped content. Cards and tables use rounded-xl; controls use rounded-lg. */
export function Card({ children, className = "", padded = true }: { children: ReactNode; className?: string; padded?: boolean }) {
  return <section className={`rounded-xl border border-zinc-200 bg-white shadow-card ${padded ? "p-5 sm:p-6" : ""} ${className}`}>{children}</section>;
}

/** Page title row: title, optional subtitle and actions (buttons) aligned right. */
export function PageHeader({ title, subtitle, actions, back }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; back?: { href: string; label: string } }) {
  return (
    <div className="mb-6 border-b border-zinc-200 pb-5 sm:mb-8 sm:pb-6">
      {back ? (
        <Link href={back.href} className="mb-3 inline-flex min-h-10 items-center gap-1.5 text-sm font-medium text-zinc-600 transition-colors hover:text-blue-700">
          <Icon name="arrowLeft" className="h-4 w-4" />{back.label}
        </Link>
      ) : null}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-3xl font-medium leading-tight tracking-tight text-zinc-900 sm:text-4xl">{title}</h1>
          {subtitle ? <p className="mt-2 max-w-2xl text-sm leading-6 text-zinc-600 sm:text-base">{subtitle}</p> : null}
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
      {hint ? <p className="mt-1 text-sm leading-6 text-zinc-600">{hint}</p> : null}
    </div>
  );
}

/**
 * Status rule: one quiet status component. A coloured dot and medium-weight text, no background, no ring, no pill.
 * Green means done or paid only, so "brand" reads as neutral-dark. Import the tone maps from "@/lib/status".
 */
const tones = {
  neutral: { dot: "bg-zinc-400", text: "text-zinc-700" },
  brand: { dot: "bg-zinc-700", text: "text-zinc-900" },
  good: { dot: "bg-emerald-600", text: "text-emerald-800" },
  warn: { dot: "bg-amber-500", text: "text-amber-800" },
  bad: { dot: "bg-red-600", text: "text-red-700" },
} as const;
export type Tone = keyof typeof tones;

export function Badge({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  const t = tones[tone];
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap text-sm font-medium ${t.text}`}>
      <span aria-hidden="true" className={`h-1.5 w-1.5 shrink-0 rounded-full ${t.dot}`} />
      {children}
    </span>
  );
}

const chipTones = {
  neutral: "bg-zinc-100 text-zinc-700",
  brand: "bg-zinc-800 text-white",
  good: "bg-emerald-100 text-emerald-900",
  warn: "bg-amber-100 text-amber-900",
  bad: "bg-red-100 text-red-800",
} as const;

/** A filled pill. Only for the rare case that needs one, such as a count of new notifications. Use Badge for status. */
export function Chip({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold ${chipTones[tone]}`}>{children}</span>;
}

const statTone = { default: "text-zinc-900", good: "text-emerald-700", bad: "text-red-700" } as const;

export function StatCard({ label, value, note, icon, tone = "default" }: { label: string; value: ReactNode; note?: ReactNode; icon?: IconName; tone?: keyof typeof statTone }) {
  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-4 shadow-card sm:p-5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium text-zinc-600">{label}</span>
        {icon ? <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-zinc-100 text-zinc-600"><Icon name={icon} className="h-[18px] w-[18px]" /></span> : null}
      </div>
      <div className={`mt-3 break-words font-display text-2xl font-medium leading-tight tracking-tight sm:text-3xl ${statTone[tone]}`}>{value}</div>
      {note ? <p className="mt-2 text-xs leading-relaxed text-zinc-600">{note}</p> : null}
    </div>
  );
}

/**
 * Nothing to show yet. `action` is either any node (as before) or `{ label, href }`, which renders a secondary link button.
 */
export function EmptyState({ icon = "info", title, children, action }: { icon?: IconName; title: string; children?: ReactNode; action?: ReactNode | { label: string; href: string } }) {
  const link = action && typeof action === "object" && !isValidElement(action) && "href" in action && "label" in action ? (action as { label: string; href: string }) : null;
  return (
    <div className="flex flex-col items-center rounded-xl border border-dashed border-zinc-300 bg-white px-6 py-12 text-center">
      <Icon name={icon} className="h-10 w-10 text-zinc-400" strokeWidth={1.5} />
      <h3 className="mt-4 font-display text-xl font-medium text-zinc-900">{title}</h3>
      {children ? <p className="mt-2 max-w-sm text-sm leading-6 text-zinc-600">{children}</p> : null}
      {link ? <div className="mt-5"><ButtonLink href={link.href} variant="secondary">{link.label}</ButtonLink></div> : action ? <div className="mt-5">{action as ReactNode}</div> : null}
    </div>
  );
}

const btn = {
  primary: "bg-blue-700 text-white hover:bg-blue-800",
  secondary: "border border-zinc-300 bg-white text-zinc-800 hover:border-zinc-400 hover:bg-zinc-50",
  ghost: "text-blue-700 hover:bg-blue-50",
  danger: "border border-red-200 bg-white text-red-700 hover:bg-red-50",
} as const;

export function ButtonLink({ href, children, variant = "primary", icon }: { href: string; children: ReactNode; variant?: keyof typeof btn; icon?: IconName }) {
  return (
    <Link href={href} className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold transition-colors ${btn[variant]}`}>
      {icon ? <Icon name={icon} className="h-4 w-4" /> : null}{children}
    </Link>
  );
}

/** Table wrapper: horizontal scroll on narrow screens, rounded border, quiet header. */
export function TableCard({ children }: { children: ReactNode }) {
  return <div className="overflow-x-auto rounded-xl border border-zinc-200 bg-white shadow-card">{children}</div>;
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

  return (
    <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-sm text-zinc-600" role="status">
        Showing <span className="font-semibold text-zinc-700">{firstItem}–{lastItem}</span> of{" "}
        <span className="font-semibold text-zinc-700">{totalItems}</span> {label}
      </p>
      <WheelPager
        currentPage={currentPage}
        totalPages={totalPages}
        firstHref={hrefForPage(1)}
        template={hrefForPage(PAGE_PLACEHOLDER)}
        label={label}
      />
    </div>
  );
}

/** Table header cells: sentence case, never uppercase. */
export const th = "bg-zinc-50 px-4 py-3 text-left text-sm font-medium text-zinc-600";
export const td = "px-4 py-3";

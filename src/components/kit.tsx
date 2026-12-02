import Link from "next/link";
import type { ReactNode } from "react";
import { Icon, type IconName } from "./icons";

/** White surface used for every panel. */
export function Card({ children, className = "", padded = true }: { children: ReactNode; className?: string; padded?: boolean }) {
  return <section className={`rounded-xl border border-zinc-200 bg-white shadow-card ${padded ? "p-4 sm:p-5" : ""} ${className}`}>{children}</section>;
}

/** Page title row: title, optional subtitle and actions (buttons) aligned right. */
export function PageHeader({ title, subtitle, actions, back }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; back?: { href: string; label: string } }) {
  return (
    <div className="mb-6">
      {back ? (
        <Link href={back.href} className="mb-2 inline-flex items-center gap-1 text-sm text-zinc-500 hover:text-blue-700">
          <Icon name="arrowLeft" className="h-4 w-4" />{back.label}
        </Link>
      ) : null}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 sm:text-[1.7rem]">{title}</h1>
          {subtitle ? <p className="mt-1 text-sm text-zinc-500">{subtitle}</p> : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
    </div>
  );
}

export function SectionTitle({ children, hint }: { children: ReactNode; hint?: ReactNode }) {
  return (
    <div className="mb-3 mt-8 first:mt-0">
      <h2 className="text-base font-semibold text-zinc-900">{children}</h2>
      {hint ? <p className="mt-0.5 text-sm text-zinc-500">{hint}</p> : null}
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
    <div className="rounded-xl border border-zinc-200 bg-white p-4 shadow-card">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium uppercase tracking-wide text-zinc-500">{label}</span>
        {icon ? <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-blue-600"><Icon name={icon} className="h-4 w-4" /></span> : null}
      </div>
      <div className={`mt-2 text-2xl font-semibold tracking-tight ${statTone[tone]}`}>{value}</div>
      {note ? <p className="mt-1 text-xs leading-snug text-zinc-500">{note}</p> : null}
    </div>
  );
}

export function EmptyState({ icon = "info", title, children, action }: { icon?: IconName; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center rounded-xl border border-dashed border-zinc-300 bg-white px-6 py-12 text-center">
      <span className="flex h-12 w-12 items-center justify-center rounded-full bg-blue-50 text-blue-600"><Icon name={icon} className="h-6 w-6" /></span>
      <h3 className="mt-4 text-base font-semibold text-zinc-900">{title}</h3>
      {children ? <p className="mt-1 max-w-sm text-sm text-zinc-500">{children}</p> : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

const btn = {
  primary: "bg-blue-600 text-white shadow-sm hover:bg-blue-700",
  secondary: "border border-zinc-300 bg-white text-zinc-800 shadow-sm hover:bg-zinc-50",
  ghost: "text-blue-700 hover:bg-blue-50",
} as const;

export function ButtonLink({ href, children, variant = "primary", icon }: { href: string; children: ReactNode; variant?: keyof typeof btn; icon?: IconName }) {
  return (
    <Link href={href} className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors ${btn[variant]}`}>
      {icon ? <Icon name={icon} className="h-4 w-4" /> : null}{children}
    </Link>
  );
}

/** Table wrapper: horizontal scroll on narrow screens, rounded border, quiet header. */
export function TableCard({ children }: { children: ReactNode }) {
  return <div className="overflow-x-auto rounded-xl border border-zinc-200 bg-white shadow-card">{children}</div>;
}
export const th = "px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-zinc-500";
export const td = "px-4 py-3";

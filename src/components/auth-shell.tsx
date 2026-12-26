import type { ReactNode } from "react";
import { Icon, type IconName } from "./icons";

const BENEFITS: { icon: IconName; title: string; text: string }[] = [
  { icon: "rupee", title: "Rent and receipts", text: "Record payments, see who is overdue, and give a PDF receipt in seconds." },
  { icon: "bed", title: "Rooms and beds", text: "Every building, floor, room and bed, with who is staying where." },
  { icon: "shield", title: "Safe by design", text: "Each person sees only their own buildings. Every change is logged." },
];

const BARS = [38, 52, 44, 61, 55, 70, 64, 78, 72, 86, 80, 94];

function Logo({ className = "h-11 w-11", iconClass = "h-6 w-6" }: { className?: string; iconClass?: string }) {
  return (
    <span className={`flex items-center justify-center rounded-xl bg-[#e6ebd9] text-[#294433] ${className}`}>
      <Icon name="building" className={iconClass} />
    </span>
  );
}

/** A decorative, clearly-labelled sample of the dashboard. Not real data. */
function DashboardPreview() {
  return (
    <div aria-hidden="true" className="relative w-full max-w-lg select-none">
      <div className="rounded-2xl border border-white/15 bg-white/[0.07] p-5 shadow-2xl shadow-black/20 backdrop-blur-sm">
        <div className="mb-4 flex items-center justify-between text-xs text-white/60">
          <span className="font-medium text-white/80">This month</span>
          <span className="rounded-full border border-white/15 px-2 py-0.5">Sample view</span>
        </div>
        <div className="grid grid-cols-3 gap-3">
          {[
            { label: "Collected", value: "₹4,82,500", tone: "text-[#bfe3a8]" },
            { label: "Occupancy", value: "92%", tone: "text-white" },
            { label: "Overdue", value: "7 people", tone: "text-[#f5c98a]" },
          ].map((s) => (
            <div key={s.label} className="rounded-xl bg-black/20 px-3 py-3">
              <div className="text-[11px] text-white/55">{s.label}</div>
              <div className={`mt-1 text-base font-semibold leading-tight ${s.tone}`}>{s.value}</div>
            </div>
          ))}
        </div>
        <div className="mt-4 flex h-24 items-end gap-1.5 rounded-xl bg-black/20 px-3 pb-3 pt-4">
          {BARS.map((h, i) => (
            <span
              key={i}
              style={{ height: `${h}%` }}
              className={`flex-1 rounded-t ${i === BARS.length - 1 ? "bg-[#9fd08a]" : "bg-white/25"}`}
            />
          ))}
        </div>
      </div>

      <div className="absolute -bottom-5 -right-3 flex items-center gap-3 rounded-xl bg-white px-4 py-3 text-[#1d2c24] shadow-xl sm:-right-6">
        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#e1eadb] text-[#34563f]">
          <Icon name="check" className="h-5 w-5" />
        </span>
        <span className="leading-tight">
          <span className="block text-sm font-semibold">Payment recorded</span>
          <span className="block text-xs text-[#5d594f]">₹6,000 · Room 204 · Receipt ready</span>
        </span>
      </div>
    </div>
  );
}

/** Frame for sign-in style pages: a brand panel on the left (desktop only), the form on the right. */
export function AuthShell({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children: ReactNode }) {
  return (
    <div className="grid min-h-screen bg-zinc-50 lg:grid-cols-[1.1fr_0.9fr]">
      <aside className="auth-panel relative hidden overflow-hidden text-white lg:flex lg:flex-col lg:justify-between lg:p-12 xl:p-16">
        <div className="flex items-center gap-3">
          <Logo />
          <span className="text-xl font-semibold tracking-tight">Aashraya</span>
        </div>

        <div className="auth-rise max-w-xl py-10">
          <h2 className="font-display text-4xl font-medium leading-tight xl:text-5xl">
            Run your PG from one screen, not a notebook.
          </h2>
          <ul className="mt-9 space-y-5">
            {BENEFITS.map((b) => (
              <li key={b.title} className="flex gap-4">
                <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white/10 text-[#cfe3c3]">
                  <Icon name={b.icon} className="h-5 w-5" />
                </span>
                <span>
                  <span className="block font-semibold">{b.title}</span>
                  <span className="mt-0.5 block text-sm leading-6 text-white/65">{b.text}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="auth-rise auth-rise-delay pb-6">
          <DashboardPreview />
        </div>
      </aside>

      <main className="relative flex flex-col items-center justify-center px-5 py-10 sm:px-10">
        <div className="w-full max-w-md">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <Logo className="h-10 w-10 !bg-[#1d382b] !text-[#e6ebd9]" iconClass="h-5 w-5" />
            <span className="text-lg font-semibold tracking-tight">Aashraya</span>
          </div>

          <div className="auth-rise rounded-2xl border border-zinc-200 bg-white p-6 shadow-[0_10px_40px_-12px_rgb(29_56_43_/_0.18)] sm:p-9">
            <h1 className="font-display text-3xl font-medium tracking-tight text-zinc-900">{title}</h1>
            {subtitle ? <p className="mb-8 mt-2 text-sm leading-6 text-zinc-600">{subtitle}</p> : <div className="mb-8" />}
            {children}
          </div>

          <p className="mt-6 text-center text-xs leading-5 text-zinc-500">
            <Icon name="lock" className="mr-1.5 inline h-3.5 w-3.5 align-[-2px]" />
            Private sign-in. Your account is locked for 15 minutes after 5 wrong passwords.
          </p>
        </div>
      </main>
    </div>
  );
}

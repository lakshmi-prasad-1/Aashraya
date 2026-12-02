import type { ReactNode } from "react";
import { Icon } from "./icons";

const points = [
  "Rooms, beds and residents, always in sync",
  "Fees, receipts and dues that never go out of balance",
  "Staff salaries, expenses and clear monthly reports",
];

/** Split-screen frame for sign-in style pages: brand story on the left (desktop), the form on the right. */
export function AuthShell({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children: ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <aside className="relative hidden overflow-hidden bg-gradient-to-br from-blue-700 via-blue-600 to-blue-900 p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="absolute -right-24 -top-24 h-96 w-96 rounded-full bg-white/10 blur-3xl" aria-hidden="true" />
        <div className="absolute -bottom-32 -left-16 h-96 w-96 rounded-full bg-blue-400/20 blur-3xl" aria-hidden="true" />
        <div className="relative flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/15 ring-1 ring-white/25"><Icon name="building" className="h-6 w-6" /></span>
          <span className="text-lg font-semibold tracking-tight">PG Manager</span>
        </div>
        <div className="relative max-w-md">
          <h2 className="text-4xl font-semibold leading-tight tracking-tight">Run your PG like a well-oiled machine.</h2>
          <ul className="mt-8 space-y-4">
            {points.map((p) => (
              <li key={p} className="flex items-start gap-3 text-blue-50">
                <Icon name="checkCircle" className="mt-0.5 h-5 w-5 shrink-0 text-blue-200" />{p}
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-sm text-blue-200">Made for hostel and PG owners in India.</p>
      </aside>

      <main className="flex items-center justify-center bg-white px-5 py-10 sm:px-10">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-2.5 lg:hidden">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600 text-white"><Icon name="building" className="h-5 w-5" /></span>
            <span className="text-lg font-semibold tracking-tight">PG Manager</span>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">{title}</h1>
          {subtitle ? <p className="mb-7 mt-1.5 text-sm text-zinc-500">{subtitle}</p> : <div className="mb-7" />}
          {children}
        </div>
      </main>
    </div>
  );
}

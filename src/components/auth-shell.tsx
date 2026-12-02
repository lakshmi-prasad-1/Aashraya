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
    <div className="grid min-h-screen bg-zinc-50 lg:grid-cols-[1.08fr_0.92fr]">
      <aside className="relative hidden overflow-hidden bg-[#1d382b] p-12 text-white lg:flex lg:flex-col lg:justify-between xl:p-16">
        <div className="absolute -right-40 -top-36 h-[34rem] w-[34rem] rounded-full border border-white/10" aria-hidden="true" />
        <div className="absolute -right-20 -top-16 h-[24rem] w-[24rem] rounded-full border border-white/10" aria-hidden="true" />
        <div className="absolute -bottom-44 -left-36 h-[34rem] w-[34rem] rounded-full bg-[#9caf7b]/10 blur-3xl" aria-hidden="true" />
        <div className="relative flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#e6ebd9] text-[#294433] shadow-lg shadow-black/10"><Icon name="building" className="h-6 w-6" /></span>
          <span className="text-lg font-semibold tracking-tight">PG Manager</span>
        </div>
        <div className="relative max-w-xl">
          <p className="mb-5 text-xs font-semibold uppercase tracking-[0.22em] text-[#c0cbaa]">The property desk</p>
          <h2 className="font-display text-5xl font-medium leading-[1.08] tracking-[-0.035em] xl:text-6xl">A calmer way to run your hostel.</h2>
          <p className="mt-5 max-w-md text-base leading-7 text-[#d3dccd]">The everyday details, handled beautifully — from the first check-in to the last receipt.</p>
          <ul className="mt-9 space-y-4">
            {points.map((p) => (
              <li key={p} className="flex items-start gap-3 text-blue-50">
                <Icon name="checkCircle" className="mt-0.5 h-5 w-5 shrink-0 text-[#c4d2a7]" />{p}
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-sm text-[#c0cbaa]">Made for hostel and PG owners in India.</p>
      </aside>

      <main className="relative flex items-center justify-center overflow-hidden bg-[#fbfaf6] px-5 py-10 sm:px-10">
        <div className="absolute -right-32 -top-32 h-80 w-80 rounded-full bg-[#e8eddc] blur-3xl lg:hidden" aria-hidden="true" />
        <div className="relative w-full max-w-[26rem]">
          <div className="mb-8 flex items-center gap-2.5 lg:hidden">
            <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-blue-700 text-white"><Icon name="building" className="h-5 w-5" /></span>
            <span className="text-lg font-semibold tracking-tight">PG Manager</span>
          </div>
          <div className="rounded-[1.75rem] border border-zinc-200/80 bg-white/90 p-6 shadow-[0_24px_70px_-38px_rgba(29,44,36,0.28)] backdrop-blur sm:p-9">
            <p className="mb-3 text-[0.68rem] font-bold uppercase tracking-[0.2em] text-blue-700">Your workspace</p>
            <h1 className="font-display text-3xl font-medium tracking-tight text-zinc-900 sm:text-4xl">{title}</h1>
            {subtitle ? <p className="mb-8 mt-2 text-sm leading-6 text-zinc-500">{subtitle}</p> : <div className="mb-8" />}
            {children}
          </div>
          <p className="mt-6 text-center text-xs text-zinc-500">A considered space for the business behind your hospitality.</p>
        </div>
      </main>
    </div>
  );
}

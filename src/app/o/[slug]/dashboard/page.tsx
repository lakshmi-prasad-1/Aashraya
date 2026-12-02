import Link from "next/link";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { formatMoney, monthBounds, parseMonth, todayIn } from "@/lib/format";

type Summary = {
  fees_visible: boolean;
  salaries_included: boolean;
  beds: { total: number; occupied: number; vacant: number; unavailable: number };
  active_residents: number;
  billed: number;
  collected: number;
  overdue: { total: number; d0_30: number; d31_60: number; d61_plus: number; residents: number };
  upcoming: number;
  outstanding: number;
  spending: { expenses: number; salaries: number; advances: number; total: number };
  net_cash: number;
  deposits_held: number;
  series: { month: string; collected: number; spent: number }[];
};

function Card({ label, value, note, tone }: { label: string; value: string; note?: string; tone?: "good" | "bad" }) {
  const color = tone === "good" ? "text-emerald-700" : tone === "bad" ? "text-red-700" : "text-zinc-900";
  return (
    <div className="rounded-lg border border-zinc-200 bg-white p-4">
      <div className="text-xs uppercase tracking-wide text-zinc-500">{label}</div>
      <div className={`mt-1 text-xl font-semibold ${color}`}>{value}</div>
      {note ? <p className="mt-1 text-xs text-zinc-500">{note}</p> : null}
    </div>
  );
}

function monthLabel(ym: string) {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-IN", { month: "short", year: "2-digit", timeZone: "UTC" });
}

export default async function DashboardPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ month?: string; building?: string }>;
}) {
  const { slug } = await params;
  const sp = await searchParams;
  const { org, can } = await getOrgContext(slug);
  if (!(await can("reports.view"))) redirect(`/o/${slug}`);

  const today = todayIn(org.timezone);
  const month = parseMonth(sp.month, today.slice(0, 7));
  const { start, end } = monthBounds(month);

  const supabase = await createClient();
  const { data: buildings } = await supabase
    .from("buildings").select("id, name").eq("organization_id", org.id).is("archived_at", null).order("name");
  const requested = z.string().uuid().safeParse(sp.building);
  const building = requested.success && buildings?.some((b) => b.id === requested.data) ? requested.data : null;
  const buildingName = buildings?.find((b) => b.id === building)?.name;

  const { data, error } = await supabase.rpc("dashboard_summary", {
    p_org: org.id, p_building: building as string, p_from: start, p_to: end, p_today: today,
  });
  if (error || !data) {
    return <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">Could not load the dashboard. Please refresh.</p>;
  }
  const s = data as unknown as Summary;
  const money = (n: number) => formatMoney(n, org.currency);
  const occupancy = s.beds.occupied + s.beds.vacant > 0 ? Math.round((s.beds.occupied / (s.beds.occupied + s.beds.vacant)) * 100) : 0;
  const maxBar = Math.max(1, ...s.series.flatMap((x) => [Number(x.collected), Number(x.spent)]));
  const scope = buildingName ?? "all buildings";

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Dashboard</h1>
          <p className="text-sm text-zinc-500">{monthLabel(month)} · {scope}</p>
        </div>
        <form className="flex flex-wrap items-center gap-2 text-sm">
          <input name="month" type="month" defaultValue={month} aria-label="Month" className="rounded-md border border-zinc-300 bg-white px-2.5 py-1.5" />
          <select name="building" defaultValue={building ?? ""} aria-label="Building" className="rounded-md border border-zinc-300 bg-white px-2.5 py-1.5">
            <option value="">All buildings</option>
            {(buildings ?? []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
          <button className="rounded-md border border-zinc-300 bg-white px-3 py-1.5 hover:bg-zinc-50">Show</button>
        </form>
      </div>

      <h2 className="mt-6 text-sm font-semibold text-zinc-700">Beds today</h2>
      <div className="mt-2 grid grid-cols-2 gap-3 md:grid-cols-5">
        <Card label="Occupancy" value={`${occupancy}%`} note={`${s.beds.occupied} of ${s.beds.occupied + s.beds.vacant} usable beds`} />
        <Card label="Occupied" value={String(s.beds.occupied)} />
        <Card label="Vacant" value={String(s.beds.vacant)} />
        <Card label="Not available" value={String(s.beds.unavailable)} note="Maintenance or blocked" />
        <Card label="Active residents" value={String(s.active_residents)} />
      </div>

      {s.fees_visible ? (
        <>
          <h2 className="mt-6 text-sm font-semibold text-zinc-700">Money in {monthLabel(month)}</h2>
          <div className="mt-2 grid grid-cols-2 gap-3 md:grid-cols-4">
            <Card label="Billed" value={money(s.billed)} note="Dues falling in this month, after discounts, waivers and penalties" />
            <Card label="Collected" value={money(s.collected)} note="Payments received this month. Deposits are not included." />
            <Card label="Spent" value={money(s.spending.total)} note={`Expenses ${money(s.spending.expenses)}${s.salaries_included ? ` · Salaries ${money(s.spending.salaries)} · Advances ${money(s.spending.advances)}` : ""}`} />
            <Card label="Net cash" value={money(s.net_cash)} tone={s.net_cash >= 0 ? "good" : "bad"} note="Collected minus spent. Billed is shown separately because not everything billed is paid yet." />
          </div>
          {building ? (
            <p className="mt-2 text-xs text-zinc-500">Staff salaries and advances belong to the whole organization, so they are left out when one building is selected.</p>
          ) : null}

          <h2 className="mt-6 text-sm font-semibold text-zinc-700">Unpaid dues (as of today)</h2>
          <div className="mt-2 grid grid-cols-2 gap-3 md:grid-cols-4">
            <Card label="Total outstanding" value={money(s.outstanding)} note={`${money(s.overdue.total)} overdue · ${money(s.upcoming)} not yet due`} tone={s.overdue.total > 0 ? "bad" : undefined} />
            <Card label="Overdue 1–30 days" value={money(s.overdue.d0_30)} />
            <Card label="Overdue 31–60 days" value={money(s.overdue.d31_60)} />
            <Card label="Overdue 61+ days" value={money(s.overdue.d61_plus)} note={`${s.overdue.residents} resident(s) have overdue dues`} />
          </div>
          <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-4">
            <Card label="Deposits held" value={money(s.deposits_held)} note="Refundable. Never counted as income." />
          </div>
        </>
      ) : (
        <p className="mt-6 rounded-md bg-zinc-100 px-3 py-2 text-sm text-zinc-600">Fee figures are hidden because your role cannot view fees.</p>
      )}

      <h2 className="mt-6 text-sm font-semibold text-zinc-700">Last six months</h2>
      <section aria-label="Collected and spent by month" className="mt-2 rounded-lg border border-zinc-200 bg-white p-4">
        <div className="flex items-end gap-2 sm:gap-4" style={{ height: 160 }}>
          {s.series.map((m) => (
            <div key={m.month} className="flex h-full flex-1 items-end justify-center gap-1">
              <div className="w-1/2 max-w-6 rounded-t bg-emerald-600" style={{ height: `${(Number(m.collected) / maxBar) * 100}%` }} title={`Collected ${money(Number(m.collected))}`} />
              <div className="w-1/2 max-w-6 rounded-t bg-amber-500" style={{ height: `${(Number(m.spent) / maxBar) * 100}%` }} title={`Spent ${money(Number(m.spent))}`} />
            </div>
          ))}
        </div>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-zinc-500">
              <tr>
                <th className="py-1 pr-3 font-normal">Month</th>
                <th className="py-1 pr-3 font-normal"><span className="mr-1 inline-block h-2 w-2 rounded-sm bg-emerald-600" />Collected</th>
                <th className="py-1 font-normal"><span className="mr-1 inline-block h-2 w-2 rounded-sm bg-amber-500" />Spent</th>
              </tr>
            </thead>
            <tbody>
              {s.series.map((m) => (
                <tr key={m.month} className="border-t border-zinc-100">
                  <td className="py-1 pr-3">{monthLabel(m.month)}</td>
                  <td className="py-1 pr-3">{s.fees_visible ? money(Number(m.collected)) : "—"}</td>
                  <td className="py-1">{money(Number(m.spent))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <p className="mt-6 text-sm text-zinc-600">
        Need the detail behind a number? <Link href={`/o/${slug}/reports`} className="text-blue-700 underline">Open reports</Link> and download it as a spreadsheet.
      </p>
    </>
  );
}

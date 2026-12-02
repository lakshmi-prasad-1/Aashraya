import Link from "next/link";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { formatMoney, monthBounds, parseMonth, todayIn } from "@/lib/format";
import { Card, PageHeader, SectionTitle, StatCard } from "@/components/kit";
import { MoneyChart } from "@/components/money-chart";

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

function monthLabel(ym: string) {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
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
    return <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">Could not load the dashboard. Please refresh.</p>;
  }
  const s = data as unknown as Summary;
  const money = (n: number) => formatMoney(n, org.currency);
  const occupancy = s.beds.occupied + s.beds.vacant > 0 ? Math.round((s.beds.occupied / (s.beds.occupied + s.beds.vacant)) * 100) : 0;
  const scope = buildingName ?? "all buildings";

  const monthName = monthLabel(month);
  const overdue = s.overdue;
  const ageTotal = overdue.d0_30 + overdue.d31_60 + overdue.d61_plus;
  const seg = (n: number) => (ageTotal > 0 ? (n / ageTotal) * 100 : 0);

  return (
    <>
      <PageHeader
        title="Dashboard"
        subtitle={`${monthName} · ${scope}`}
        actions={
          <form className="flex flex-wrap items-center gap-2 text-sm">
            <input name="month" type="month" defaultValue={month} aria-label="Month" className="border px-2.5 py-2 shadow-sm" />
            <select name="building" defaultValue={building ?? ""} aria-label="Building" className="border px-2.5 py-2 shadow-sm">
              <option value="">All buildings</option>
              {(buildings ?? []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
            <button className="rounded-lg bg-blue-600 px-3.5 py-2 font-medium text-white shadow-sm hover:bg-blue-700">Show</button>
          </form>
        }
      />

      {s.fees_visible ? (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard icon="rupee" label="Collected" value={money(s.collected)} note="Payments received this month. Deposits are not included." />
            <StatCard icon="receipt" label="Billed" value={money(s.billed)} note="Dues falling in this month, after discounts, waivers and penalties" />
            <StatCard icon="briefcase" label="Spent" value={money(s.spending.total)} note={`Expenses ${money(s.spending.expenses)}${s.salaries_included ? ` · Salaries ${money(s.spending.salaries)} · Advances ${money(s.spending.advances)}` : ""}`} />
            <StatCard icon="chart" label="Net cash" value={money(s.net_cash)} tone={s.net_cash >= 0 ? "good" : "bad"} note="Collected minus spent. Billed is separate because not everything billed is paid yet." />
          </div>
          {building ? (
            <p className="mt-2 text-xs text-zinc-500">Staff salaries and advances belong to the whole organization, so they are left out when one building is selected.</p>
          ) : null}
        </>
      ) : (
        <p className="rounded-lg bg-zinc-100 px-3 py-2 text-sm text-zinc-600">Fee figures are hidden because your role cannot view fees.</p>
      )}

      <div className="mt-6 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <h2 className="mb-3 text-base font-semibold">Last six months</h2>
          <section aria-label="Collected and spent by month">
            <MoneyChart data={s.series.map((m) => ({ month: m.month, collected: Number(m.collected), spent: Number(m.spent) }))} showCollected={s.fees_visible} format={money} />
          </section>
        </Card>

        {s.fees_visible ? (
          <Card>
            <h2 className="text-base font-semibold">Unpaid dues</h2>
            <p className="text-xs text-zinc-500">As of today</p>
            <div className={`mt-3 text-2xl font-semibold tracking-tight ${overdue.total > 0 ? "text-red-700" : "text-zinc-900"}`}>{money(s.outstanding)}</div>
            <p className="text-xs text-zinc-500">{money(overdue.total)} overdue · {money(s.upcoming)} not yet due</p>

            <div className="mt-4 flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-zinc-100" role="img" aria-label="Overdue amounts by age">
              {ageTotal > 0 ? (
                <>
                  <div className="bg-amber-400" style={{ width: `${seg(overdue.d0_30)}%` }} />
                  <div className="bg-orange-500" style={{ width: `${seg(overdue.d31_60)}%` }} />
                  <div className="bg-red-600" style={{ width: `${seg(overdue.d61_plus)}%` }} />
                </>
              ) : null}
            </div>
            <dl className="mt-3 space-y-1.5 text-sm">
              {[["bg-amber-400", "Overdue 1–30 days", overdue.d0_30], ["bg-orange-500", "Overdue 31–60 days", overdue.d31_60], ["bg-red-600", "Overdue 61+ days", overdue.d61_plus]].map(([c, l, v]) => (
                <div key={String(l)} className="flex items-center justify-between gap-2">
                  <dt className="flex items-center gap-2 text-zinc-600"><span className={`h-2.5 w-2.5 rounded-sm ${c}`} />{l}</dt>
                  <dd className="font-medium">{money(Number(v))}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-3 border-t border-zinc-100 pt-3 text-xs text-zinc-500">{overdue.residents} resident(s) have overdue dues · Deposits held {money(s.deposits_held)} (refundable, never income)</p>
          </Card>
        ) : null}
      </div>

      <SectionTitle hint="Where every bed stands right now.">Beds today</SectionTitle>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <div className="col-span-2 rounded-xl border border-zinc-200 bg-white p-4 shadow-card lg:col-span-1">
          <div className="text-xs font-medium uppercase tracking-wide text-zinc-500">Occupancy</div>
          <div className="mt-2 text-2xl font-semibold tracking-tight">{occupancy}%</div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-zinc-100" role="img" aria-label={`${occupancy}% occupied`}><div className="h-full rounded-full bg-blue-500" style={{ width: `${occupancy}%` }} /></div>
          <p className="mt-1.5 text-xs text-zinc-500">{s.beds.occupied} of {s.beds.occupied + s.beds.vacant} usable beds</p>
        </div>
        <StatCard icon="bed" label="Occupied" value={String(s.beds.occupied)} />
        <StatCard icon="bed" label="Vacant" value={String(s.beds.vacant)} />
        <StatCard icon="tool" label="Not available" value={String(s.beds.unavailable)} note="Maintenance or blocked" />
        <StatCard icon="users" label="Active residents" value={String(s.active_residents)} />
      </div>

      <p className="mt-8 text-sm text-zinc-600">
        Need the detail behind a number? <Link href={`/o/${slug}/reports`} className="font-medium text-blue-700 hover:underline">Open reports</Link> and download it as a spreadsheet.
      </p>
    </>
  );
}

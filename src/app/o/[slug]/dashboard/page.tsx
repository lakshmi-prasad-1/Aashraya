import Link from "next/link";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { calcDelta, calcRate, CHART_PALETTE } from "@/lib/charts";
import { formatDate, formatMoney, monthBounds, parseMonth, todayIn } from "@/lib/format";
import { Badge, ButtonLink, Card, PageHeader, SectionTitle, StatCard } from "@/components/kit";
import { DonutChart } from "@/components/charts/donut-chart";
import { RevenueTrendChart, type TrendPoint } from "@/components/charts/revenue-trend-chart";
import { BarBreakdown } from "@/components/charts/bar-breakdown";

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

type Analytics = {
  fees_visible: boolean;
  staff_visible: boolean;
  complaints_visible: boolean;
  requests_visible: boolean;
  prev_period: { billed: number; collected: number; spent: number; net_cash: number };
  monthly_trend: TrendPoint[];
  payment_methods: { method: string; amount: number; count: number }[];
  spending_breakdown: { category: string; source: string; amount: number; count: number }[];
  resident_types: { name: string; includes_stay: boolean; includes_food: boolean; count: number }[];
  resident_activity: {
    joined: number;
    left_count: number;
    upcoming_7d_dues: number;
    upcoming_7d_count: number;
    pending_bed_requests: number;
  };
  buildings: {
    id: string;
    name: string;
    code: string | null;
    total_beds: number;
    occupied_beds: number;
    vacant_beds: number;
    unavailable_beds: number;
    active_residents: number;
    billed: number;
    collected: number;
    expenses: number;
    overdue: number;
    overdue_residents: number;
    open_complaints: number;
  }[];
  top_overdue_residents: {
    id: string;
    full_name: string;
    code: string | null;
    building_id: string;
    building_name: string;
    overdue_amount: number;
    due_count: number;
    oldest_due_date: string;
    days_overdue: number;
  }[];
  complaints: {
    total: number;
    open: number;
    assigned: number;
    in_progress: number;
    resolved: number;
    closed: number;
    urgent_open: number;
    created_in_period: number;
    cost_in_period: number;
    by_category: { category: string; count: number }[];
    recent_open: {
      id: string;
      complaint_no: string;
      title: string;
      category: string;
      priority: string;
      status: string;
      building_name: string;
      created_at: string;
    }[];
  } | null;
};

const METHOD_LABEL: Record<string, string> = {
  upi: "UPI",
  cash: "Cash",
  bank_transfer: "Bank transfer",
  card: "Card",
  cheque: "Cheque",
  other: "Other",
};

const PRIORITY_TONE: Record<string, "bad" | "warn" | "brand" | "neutral"> = {
  urgent: "bad",
  high: "warn",
  normal: "brand",
  low: "neutral",
};

const STATUS_LABEL: Record<string, string> = {
  open: "Open",
  assigned: "Assigned",
  in_progress: "In progress",
  resolved: "Resolved",
  closed: "Closed",
};

function monthLabel(ym: string) {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
}

function prevMonthShort(ym: string) {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m - 2, 1)).toLocaleDateString("en-IN", { month: "short", timeZone: "UTC" });
}

function titleCase(s: string) {
  return s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function DeltaPill({
  current,
  previous,
  vsLabel,
  invertGood = false,
}: {
  current: number;
  previous: number;
  vsLabel: string;
  invertGood?: boolean;
}) {
  const d = calcDelta(current, previous);
  if (d.direction === "flat" || d.pct === null) {
    return <span className="text-zinc-500">vs {vsLabel}</span>;
  }
  const isPositive = d.direction === "up";
  const isGood = invertGood ? !isPositive : isPositive;
  const arrow = isPositive ? "↑" : "↓";
  return (
    <span className={`font-medium ${isGood ? "text-emerald-700" : "text-red-700"}`}>
      {arrow} {Math.abs(Math.round(d.pct))}% vs {vsLabel}
    </span>
  );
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
  const currentMonth = today.slice(0, 7);
  const month = parseMonth(sp.month, currentMonth);
  const { start, end } = monthBounds(month);

  const supabase = await createClient();
  const { data: buildings } = await supabase
    .from("buildings")
    .select("id, name")
    .eq("organization_id", org.id)
    .is("archived_at", null)
    .order("name");
  const requested = z.string().uuid().safeParse(sp.building);
  const building = requested.success && buildings?.some((b) => b.id === requested.data) ? requested.data : null;
  const buildingName = buildings?.find((b) => b.id === building)?.name;

  const [summaryRes, analyticsRes] = await Promise.all([
    supabase.rpc("dashboard_summary", {
      p_org: org.id,
      p_building: building as string,
      p_from: start,
      p_to: end,
      p_today: today,
    }),
    supabase.rpc("dashboard_analytics", {
      p_org: org.id,
      p_building: building as string,
      p_from: start,
      p_to: end,
      p_today: today,
    }),
  ]);

  if (summaryRes.error || !summaryRes.data) {
    return <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">Could not load the dashboard. Please refresh.</p>;
  }

  const s = summaryRes.data as unknown as Summary;
  const a = (analyticsRes.data as unknown as Analytics | null) ?? null;

  const money = (n: number) => formatMoney(n, org.currency);
  const usableBeds = s.beds.occupied + s.beds.vacant;
  const occupancy = calcRate(s.beds.occupied, usableBeds);
  const collectionRate = calcRate(s.collected, s.billed);
  const operatingMargin = s.collected > 0 ? Math.round((s.net_cash / s.collected) * 100) : 0;
  const avgPerOccupiedBed = s.beds.occupied > 0 ? s.billed / s.beds.occupied : 0;

  const scope = buildingName ?? "all buildings";
  const monthName = monthLabel(month);
  const prevLabel = prevMonthShort(month);
  const overdue = s.overdue;

  const duesDonutItems = [
    { key: "d0_30", label: "Overdue 1–30 days", value: Number(overdue.d0_30), color: "#d49a3a" },
    { key: "d31_60", label: "Overdue 31–60 days", value: Number(overdue.d31_60), color: "#bd744b" },
    { key: "d61_plus", label: "Overdue 61+ days", value: Number(overdue.d61_plus), color: "#9c4a3b" },
    { key: "upcoming", label: "Not yet due", value: Number(s.upcoming), color: "#5b6e7a" },
  ];

  const paymentMethodItems = (a?.payment_methods ?? []).map((pm, idx) => ({
    key: pm.method,
    label: METHOD_LABEL[pm.method] ?? titleCase(pm.method),
    value: Number(pm.amount),
    meta: `${pm.count} ${pm.count === 1 ? "payment" : "payments"}`,
    color: CHART_PALETTE[idx % CHART_PALETTE.length],
  }));

  const spendingItems = (a?.spending_breakdown ?? []).map((sb, idx) => ({
    key: `${sb.source}:${sb.category}`,
    label: sb.category,
    value: Number(sb.amount),
    meta: `${sb.count} ${sb.count === 1 ? "entry" : "entries"}`,
    color: sb.source === "salary" ? "#2f5d62" : sb.source === "staff_advance" ? "#8a7968" : CHART_PALETTE[idx % CHART_PALETTE.length],
  }));

  const bedStatusItems = [
    { key: "occupied", label: "Occupied", value: s.beds.occupied, color: "#41694d" },
    { key: "vacant", label: "Vacant", value: s.beds.vacant, color: "#d49a3a" },
    { key: "unavailable", label: "Maintenance / blocked", value: s.beds.unavailable, color: "#8a7968" },
  ];

  const residentTypeItems = (a?.resident_types ?? []).map((rt, idx) => ({
    key: rt.name,
    label: rt.name,
    value: rt.count,
    meta: [rt.includes_stay ? "Stay" : null, rt.includes_food ? "Food" : null].filter(Boolean).join(" + "),
    color: CHART_PALETTE[idx % CHART_PALETTE.length],
  }));

  const trendSeries: TrendPoint[] =
    a?.monthly_trend && a.monthly_trend.length > 0
      ? a.monthly_trend.map((m) => ({
          month: m.month,
          billed: Number(m.billed),
          collected: Number(m.collected),
          spent: Number(m.spent),
          net: Number(m.net),
        }))
      : s.series.map((m) => ({
          month: m.month,
          billed: 0,
          collected: Number(m.collected),
          spent: Number(m.spent),
          net: Number(m.collected) - Number(m.spent),
        }));

  const complaints = a?.complaints ?? null;
  const complaintStatusItems = complaints
    ? [
        { key: "open", label: "Open", value: complaints.open, color: "#9c4a3b" },
        { key: "assigned", label: "Assigned", value: complaints.assigned, color: "#d49a3a" },
        { key: "in_progress", label: "In progress", value: complaints.in_progress, color: "#2f5d62" },
        { key: "resolved", label: "Resolved", value: complaints.resolved, color: "#41694d" },
        { key: "closed", label: "Closed", value: complaints.closed, color: "#8a7968" },
      ]
    : [];

  return (
    <>
      <PageHeader
        title="Dashboard"
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <span>
              {monthName} · {scope}
            </span>
            {building ? (
              <Link
                href={`/o/${slug}/dashboard?month=${month}`}
                className="inline-flex items-center rounded-full bg-zinc-100 px-2.5 py-0.5 text-xs font-medium text-zinc-700 hover:bg-zinc-200"
              >
                Clear building filter ×
              </Link>
            ) : null}
          </span>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <form className="flex flex-wrap items-center gap-2 text-sm">
              <input name="month" type="month" defaultValue={month} aria-label="Month" className="border px-2.5 py-2 shadow-sm" />
              <select name="building" defaultValue={building ?? ""} aria-label="Building" className="border px-2.5 py-2 shadow-sm">
                <option value="">All buildings</option>
                {(buildings ?? []).map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
              <button className="min-h-11 rounded-xl bg-blue-600 px-4 py-2 font-semibold text-white shadow-sm hover:bg-blue-700">
                Show
              </button>
            </form>
            {month !== currentMonth ? (
              <ButtonLink href={`/o/${slug}/dashboard${building ? `?building=${building}` : ""}`} variant="secondary">
                This month
              </ButtonLink>
            ) : null}
            <ButtonLink href={`/o/${slug}/reports`} variant="secondary" icon="chart">
              Reports
            </ButtonLink>
          </div>
        }
      />

      {s.fees_visible ? (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              icon="rupee"
              label="Collected"
              value={money(s.collected)}
              tone="good"
              note={
                <span className="flex flex-wrap items-center justify-between gap-1">
                  <span>{s.billed > 0 ? `${collectionRate}% of billed` : "Deposits excluded"}</span>
                  {a ? <DeltaPill current={s.collected} previous={Number(a.prev_period.collected)} vsLabel={prevLabel} /> : null}
                </span>
              }
            />
            <StatCard
              icon="receipt"
              label="Billed"
              value={money(s.billed)}
              note={
                <span className="flex flex-wrap items-center justify-between gap-1">
                  <span>{s.beds.occupied > 0 ? `${money(avgPerOccupiedBed)} / occupied bed` : "Dues due this month"}</span>
                  {a ? <DeltaPill current={s.billed} previous={Number(a.prev_period.billed)} vsLabel={prevLabel} /> : null}
                </span>
              }
            />
            <StatCard
              icon="briefcase"
              label="Spent"
              value={money(s.spending.total)}
              note={
                <span className="space-y-1 block">
                  <span className="flex flex-wrap items-center justify-between gap-1">
                    <span>
                      Exp {money(s.spending.expenses)}
                      {s.salaries_included ? ` · Sal ${money(s.spending.salaries)}` : ""}
                    </span>
                    {a ? <DeltaPill current={s.spending.total} previous={Number(a.prev_period.spent)} vsLabel={prevLabel} invertGood /> : null}
                  </span>
                </span>
              }
            />
            <StatCard
              icon="chart"
              label="Net cash"
              value={money(s.net_cash)}
              tone={s.net_cash >= 0 ? "good" : "bad"}
              note={
                <span className="flex flex-wrap items-center justify-between gap-1">
                  <span>{s.collected > 0 ? `${operatingMargin}% cash margin` : "Collected minus spent"}</span>
                  {a ? <DeltaPill current={s.net_cash} previous={Number(a.prev_period.net_cash)} vsLabel={prevLabel} /> : null}
                </span>
              }
            />
          </div>
          {building ? (
            <p className="mt-2 text-xs text-zinc-500">
              Staff salaries and advances belong to the whole organization, so they are excluded when viewing a single building.
            </p>
          ) : null}
        </>
      ) : (
        <div className="space-y-3">
          <p className="rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-3 text-sm text-zinc-600">
            Fee figures are hidden because your role cannot view fees.
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <StatCard
              icon="briefcase"
              label="Spent"
              value={money(s.spending.total)}
              note={`Expenses ${money(s.spending.expenses)}${s.salaries_included ? ` · Salaries ${money(s.spending.salaries)}` : ""}`}
            />
            <StatCard icon="bed" label="Occupancy" value={`${occupancy}%`} note={`${s.beds.occupied} of ${usableBeds} usable beds`} />
            <StatCard icon="users" label="Active residents" value={String(s.active_residents)} note={scope} />
          </div>
        </div>
      )}

      {/* Revenue trend + Unpaid dues donut */}
      <div className="mt-6 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 className="text-lg font-semibold text-zinc-900">Last six months</h2>
              <p className="text-xs text-zinc-500">
                {s.fees_visible ? "Monthly billed dues, cash collected, spending, and net cash flow" : "Monthly spending trend"}
              </p>
            </div>
          </div>
          <section aria-label="Collected and spent by month" className="mt-3">
            <RevenueTrendChart data={trendSeries} showFees={s.fees_visible} currency={org.currency} />
          </section>
        </Card>

        {s.fees_visible ? (
          <Card>
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-lg font-semibold text-zinc-900">Unpaid dues</h2>
                <p className="text-xs text-zinc-500">Receivables snapshot as of today</p>
              </div>
              {overdue.residents > 0 ? <Badge tone="bad">{overdue.residents} overdue</Badge> : <Badge tone="good">All clear</Badge>}
            </div>

            <div className="mt-3 flex flex-wrap items-baseline justify-between gap-2 border-b border-zinc-100 pb-3">
              <div>
                <div className={`font-display text-2xl font-semibold tracking-tight ${overdue.total > 0 ? "text-red-700" : "text-zinc-900"}`}>
                  {money(s.outstanding)}
                </div>
                <p className="text-xs text-zinc-500">
                  {money(overdue.total)} overdue · {money(s.upcoming)} upcoming
                </p>
              </div>
              <div className="text-right">
                <div className="text-xs font-medium text-zinc-500">Deposits held</div>
                <div className="text-sm font-semibold text-zinc-800">{money(s.deposits_held)}</div>
              </div>
            </div>

            <div className="mt-4">
              <DonutChart
                items={duesDonutItems}
                valueKind="money"
                currency={org.currency}
                centerLabel="Unpaid"
                emptyText="No unpaid dues right now"
              />
            </div>

            {a && a.resident_activity.upcoming_7d_dues > 0 ? (
              <p className="mt-4 rounded-xl bg-amber-50/70 px-3 py-2 text-xs text-amber-900">
                <strong>{money(a.resident_activity.upcoming_7d_dues)}</strong> due in the next 7 days across{" "}
                {a.resident_activity.upcoming_7d_count} {a.resident_activity.upcoming_7d_count === 1 ? "resident" : "residents"}.
              </p>
            ) : null}
          </Card>
        ) : null}
      </div>

      {/* Revenue & Spending Pie/Donut Breakdown */}
      <SectionTitle hint={`Cash inflow channels and cost drivers for ${monthName}.`}>Revenue &amp; spending mix</SectionTitle>
      <div className="grid gap-4 lg:grid-cols-2">
        {s.fees_visible ? (
          <Card>
            <div className="mb-4 flex items-start justify-between gap-2">
              <div>
                <h3 className="font-display text-lg font-medium text-zinc-900">Collections by payment method</h3>
                <p className="text-xs text-zinc-500">Useful for UPI, bank, and cash reconciliation</p>
              </div>
              <Link href={`/o/${slug}/fees`} className="text-xs font-semibold text-blue-700 hover:underline">
                Open fees →
              </Link>
            </div>
            <DonutChart
              items={paymentMethodItems}
              valueKind="money"
              currency={org.currency}
              centerLabel="Collected"
              emptyText="No payments recorded this month"
            />
          </Card>
        ) : null}

        <Card className={s.fees_visible ? "" : "lg:col-span-2"}>
          <div className="mb-4 flex items-start justify-between gap-2">
            <div>
              <h3 className="font-display text-lg font-medium text-zinc-900">Spending breakdown</h3>
              <p className="text-xs text-zinc-500">
                Expenses by category{s.salaries_included ? ", staff salaries, and advances" : ""}
              </p>
            </div>
            <Link href={`/o/${slug}/expenses`} className="text-xs font-semibold text-blue-700 hover:underline">
              Open expenses →
            </Link>
          </div>
          <DonutChart
            items={spendingItems}
            valueKind="money"
            currency={org.currency}
            centerLabel="Spent"
            emptyText="No spending recorded this month"
          />
        </Card>
      </div>

      {/* Occupancy, Beds & Resident Mix */}
      <SectionTitle hint="Live bed availability, resident plans, and monthly movement.">Beds today &amp; residents</SectionTitle>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <div className="mb-4 flex items-start justify-between gap-2">
            <div>
              <h3 className="font-display text-lg font-medium text-zinc-900">Bed occupancy</h3>
              <p className="text-xs text-zinc-500">
                {s.beds.occupied} of {usableBeds} usable beds occupied
              </p>
            </div>
            <Badge tone={occupancy >= 80 ? "good" : occupancy >= 50 ? "brand" : "warn"}>{occupancy}%</Badge>
          </div>
          <DonutChart
            items={bedStatusItems}
            valueKind="count"
            centerLabel="Total beds"
            emptyText="No beds configured yet"
          />
        </Card>

        <Card>
          <div className="mb-4 flex items-start justify-between gap-2">
            <div>
              <h3 className="font-display text-lg font-medium text-zinc-900">Residents by plan</h3>
              <p className="text-xs text-zinc-500">{s.active_residents} active residents right now</p>
            </div>
            <Link href={`/o/${slug}/residents`} className="text-xs font-semibold text-blue-700 hover:underline">
              Directory →
            </Link>
          </div>
          <DonutChart
            items={residentTypeItems}
            valueKind="count"
            centerLabel="Residents"
            variant="pie"
            emptyText="No active residents yet"
          />
        </Card>

        <Card>
          <h3 className="font-display text-lg font-medium text-zinc-900">Monthly pulse</h3>
          <p className="text-xs text-zinc-500">Resident movement and open requests</p>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <div className="rounded-xl border border-zinc-200/80 bg-zinc-50/70 p-3">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">Move-ins</div>
              <div className="mt-1 font-display text-2xl font-medium text-emerald-700">{a?.resident_activity.joined ?? 0}</div>
              <div className="mt-0.5 text-xs text-zinc-500">Joined in {monthName.split(" ")[0]}</div>
            </div>
            <div className="rounded-xl border border-zinc-200/80 bg-zinc-50/70 p-3">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">Move-outs</div>
              <div className="mt-1 font-display text-2xl font-medium text-zinc-900">{a?.resident_activity.left_count ?? 0}</div>
              <div className="mt-0.5 text-xs text-zinc-500">Checked out</div>
            </div>
            <div className="rounded-xl border border-zinc-200/80 bg-zinc-50/70 p-3">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">Vacant beds</div>
              <div className="mt-1 font-display text-2xl font-medium text-amber-800">{s.beds.vacant}</div>
              <div className="mt-0.5 text-xs text-zinc-500">{s.beds.unavailable} unavailable</div>
            </div>
            {a?.requests_visible ? (
              <Link
                href={`/o/${slug}/requests`}
                className="rounded-xl border border-zinc-200/80 bg-zinc-50/70 p-3 transition-colors hover:border-blue-300 hover:bg-blue-50/40"
              >
                <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">Room requests</div>
                <div className="mt-1 font-display text-2xl font-medium text-blue-700">
                  {a.resident_activity.pending_bed_requests}
                </div>
                <div className="mt-0.5 text-xs text-blue-700">Pending review →</div>
              </Link>
            ) : (
              <div className="rounded-xl border border-zinc-200/80 bg-zinc-50/70 p-3">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">Active residents</div>
                <div className="mt-1 font-display text-2xl font-medium text-zinc-900">{s.active_residents}</div>
                <div className="mt-0.5 text-xs text-zinc-500">Current headcount</div>
              </div>
            )}
          </div>
        </Card>
      </div>

      {/* Building-by-building comparison */}
      {a && a.buildings.length > 0 ? (
        <>
          <SectionTitle hint="Compare occupancy, collections, expenses, and arrears across properties. Click a building to filter.">
            Building performance
          </SectionTitle>
          <Card padded={false}>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-zinc-200 bg-zinc-50/80 text-xs uppercase tracking-wider text-zinc-500">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Building</th>
                    <th className="px-4 py-3 font-semibold">Occupancy</th>
                    <th className="px-4 py-3 font-semibold">Residents</th>
                    {s.fees_visible ? <th className="px-4 py-3 font-semibold">Billed</th> : null}
                    {s.fees_visible ? <th className="px-4 py-3 font-semibold">Collected</th> : null}
                    <th className="px-4 py-3 font-semibold">Expenses</th>
                    {s.fees_visible ? <th className="px-4 py-3 font-semibold">Overdue</th> : null}
                    {a.complaints_visible ? <th className="px-4 py-3 font-semibold">Open issues</th> : null}
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {a.buildings.map((b) => {
                    const usable = b.occupied_beds + b.vacant_beds;
                    const occPct = calcRate(b.occupied_beds, usable);
                    const collPct = calcRate(Number(b.collected), Number(b.billed));
                    return (
                      <tr key={b.id} className="hover:bg-zinc-50/70">
                        <td className="px-4 py-3 font-medium">
                          <Link
                            href={`/o/${slug}/dashboard?month=${month}&building=${b.id}`}
                            className="text-blue-700 hover:underline"
                          >
                            {b.name}
                          </Link>
                          {b.code ? <span className="ml-2 text-xs text-zinc-400">{b.code}</span> : null}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2.5">
                            <div className="h-2 w-20 overflow-hidden rounded-full bg-zinc-100">
                              <div className="h-full rounded-full bg-blue-600" style={{ width: `${occPct}%` }} />
                            </div>
                            <span className="tabular-nums text-xs font-medium text-zinc-700">
                              {occPct}% ({b.occupied_beds}/{usable})
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-3 tabular-nums text-zinc-700">{b.active_residents}</td>
                        {s.fees_visible ? <td className="px-4 py-3 tabular-nums text-zinc-700">{money(Number(b.billed))}</td> : null}
                        {s.fees_visible ? (
                          <td className="px-4 py-3 tabular-nums">
                            <span className="font-semibold text-emerald-700">{money(Number(b.collected))}</span>
                            {Number(b.billed) > 0 ? <span className="ml-1.5 text-xs text-zinc-500">({collPct}%)</span> : null}
                          </td>
                        ) : null}
                        <td className="px-4 py-3 tabular-nums text-zinc-700">{money(Number(b.expenses))}</td>
                        {s.fees_visible ? (
                          <td className="px-4 py-3 tabular-nums">
                            {Number(b.overdue) > 0 ? (
                              <span className="font-medium text-red-700">
                                {money(Number(b.overdue))}
                                <span className="ml-1 text-xs font-normal text-zinc-500">({b.overdue_residents})</span>
                              </span>
                            ) : (
                              <span className="text-xs text-zinc-400">None</span>
                            )}
                          </td>
                        ) : null}
                        {a.complaints_visible ? (
                          <td className="px-4 py-3">
                            {b.open_complaints > 0 ? (
                              <Badge tone="warn">{b.open_complaints} open</Badge>
                            ) : (
                              <span className="text-xs text-zinc-400">0</span>
                            )}
                          </td>
                        ) : null}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      ) : null}

      {/* Actionable Attention Panels: Top Overdue Residents + Complaints */}
      {(s.fees_visible || complaints) ? (
        <>
          <SectionTitle hint="Items that need direct follow-up from the team.">Attention needed</SectionTitle>
          <div className="grid gap-4 lg:grid-cols-2">
            {s.fees_visible ? (
              <Card>
                <div className="mb-4 flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-display text-lg font-medium text-zinc-900">Top overdue residents</h3>
                    <p className="text-xs text-zinc-500">Click a resident to view dues or record a payment</p>
                  </div>
                  <Link href={`/o/${slug}/fees`} className="text-xs font-semibold text-blue-700 hover:underline">
                    All fees →
                  </Link>
                </div>

                {a && a.top_overdue_residents.length > 0 ? (
                  <ul className="divide-y divide-zinc-100">
                    {a.top_overdue_residents.map((r) => (
                      <li key={r.id} className="py-2.5 first:pt-0 last:pb-0">
                        <Link
                          href={`/o/${slug}/residents/${r.id}`}
                          className="flex items-center justify-between gap-3 rounded-lg px-2 py-1.5 -mx-2 transition-colors hover:bg-zinc-50"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="truncate font-medium text-zinc-900">{r.full_name}</span>
                              {r.code ? <span className="text-xs text-zinc-400">{r.code}</span> : null}
                            </div>
                            <div className="mt-0.5 text-xs text-zinc-500">
                              {r.building_name} · {r.due_count} {r.due_count === 1 ? "due" : "dues"} · oldest {formatDate(r.oldest_due_date)}
                            </div>
                          </div>
                          <div className="shrink-0 text-right">
                            <div className="font-semibold tabular-nums text-red-700">{money(Number(r.overdue_amount))}</div>
                            <Badge tone={r.days_overdue > 60 ? "bad" : r.days_overdue > 30 ? "warn" : "neutral"}>
                              {r.days_overdue}d overdue
                            </Badge>
                          </div>
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="rounded-xl bg-emerald-50/70 px-4 py-6 text-center text-sm text-emerald-800">
                    No overdue resident balances right now.
                  </p>
                )}
              </Card>
            ) : null}

            {complaints ? (
              <Card className={s.fees_visible ? "" : "lg:col-span-2"}>
                <div className="mb-4 flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-display text-lg font-medium text-zinc-900">Complaints &amp; maintenance</h3>
                    <p className="text-xs text-zinc-500">
                      {complaints.created_in_period} logged in {monthName}
                      {complaints.cost_in_period > 0 ? ` · ${money(Number(complaints.cost_in_period))} repair cost` : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {complaints.urgent_open > 0 ? <Badge tone="bad">{complaints.urgent_open} high/urgent</Badge> : null}
                    <Link href={`/o/${slug}/complaints`} className="text-xs font-semibold text-blue-700 hover:underline">
                      All issues →
                    </Link>
                  </div>
                </div>

                <DonutChart
                  items={complaintStatusItems}
                  valueKind="count"
                  centerLabel="All issues"
                  emptyText="No complaints logged yet"
                />

                {complaints.by_category.length > 0 ? (
                  <div className="mt-5 border-t border-zinc-100 pt-4">
                    <div className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-zinc-500">
                      Active issues by category
                    </div>
                    <BarBreakdown
                      items={complaints.by_category.map((c, idx) => ({
                        key: c.category,
                        label: titleCase(c.category),
                        value: c.count,
                        valueLabel: String(c.count),
                        color: CHART_PALETTE[idx % CHART_PALETTE.length],
                      }))}
                    />
                  </div>
                ) : null}

                {complaints.recent_open.length > 0 ? (
                  <div className="mt-5 border-t border-zinc-100 pt-4">
                    <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-zinc-500">Active queue</div>
                    <ul className="divide-y divide-zinc-100">
                      {complaints.recent_open.map((c) => (
                        <li key={c.id} className="py-2 first:pt-0 last:pb-0">
                          <Link
                            href={`/o/${slug}/complaints/${c.id}`}
                            className="flex items-center justify-between gap-3 rounded-lg px-2 py-1 -mx-2 transition-colors hover:bg-zinc-50"
                          >
                            <div className="min-w-0">
                              <div className="truncate text-sm font-medium text-zinc-800">
                                <span className="mr-1.5 text-xs text-zinc-400">{c.complaint_no}</span>
                                {c.title}
                              </div>
                              <div className="text-xs text-zinc-500">
                                {c.building_name} · {titleCase(c.category)} · {STATUS_LABEL[c.status] ?? c.status}
                              </div>
                            </div>
                            <Badge tone={PRIORITY_TONE[c.priority] ?? "neutral"}>{titleCase(c.priority)}</Badge>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </Card>
            ) : null}
          </div>
        </>
      ) : null}

      <p className="mt-8 text-sm text-zinc-600">
        Need the row-level detail behind a number?{" "}
        <Link href={`/o/${slug}/reports`} className="font-medium text-blue-700 hover:underline">
          Open reports
        </Link>{" "}
        and download it as a spreadsheet.
      </p>
    </>
  );
}

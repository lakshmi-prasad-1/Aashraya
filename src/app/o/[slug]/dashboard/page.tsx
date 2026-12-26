import Link from "next/link";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { calcDelta, calcRate, CHART_PALETTE } from "@/lib/charts";
import { formatDate, formatMoney, formatMonth, monthBounds, parseMonth, todayIn } from "@/lib/format";
import { COMPLAINT_STATUS_LABEL, PRIORITY_TONE } from "@/lib/status";
import { reminderMessage, whatsappLink } from "@/lib/whatsapp";
import { Badge, ButtonLink, Card, PageHeader, StatCard, th, td } from "@/components/kit";
import { Disclosure } from "@/components/disclosure";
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

export const metadata = { title: "Dashboard" };

const METHOD_LABEL: Record<string, string> = {
  upi: "UPI",
  cash: "Cash",
  bank_transfer: "Bank transfer",
  card: "Card",
  cheque: "Cheque",
  other: "Other",
};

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
    return <span className="text-zinc-600">vs {vsLabel}</span>;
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

/** A heading inside a card, with an optional link on the right. */
function CardTitle({ title, hint, link }: { title: string; hint?: string; link?: { href: string; label: string } }) {
  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-x-3">
      <div className="min-w-0">
        <h2 className="font-display text-xl font-medium tracking-tight text-zinc-900">{title}</h2>
        {hint ? <p className="mt-1 text-sm text-zinc-600">{hint}</p> : null}
      </div>
      {link ? (
        <Link href={link.href} className="inline-flex min-h-10 items-center text-sm font-semibold text-blue-700 hover:underline">
          {link.label}
        </Link>
      ) : null}
    </div>
  );
}

/** One bar split into parts, with a legend underneath. Replaces the donut charts. */
function StackedBar({ items, label }: { items: { key: string; label: string; value: number; color: string }[]; label: string }) {
  const total = items.reduce((sum, i) => sum + i.value, 0);
  if (total <= 0) return <p className="text-sm text-zinc-600">Nothing to show yet.</p>;
  return (
    <div>
      <div role="img" aria-label={`${label}: ${items.map((i) => `${i.label} ${i.value}`).join(", ")}`} className="flex h-3 overflow-hidden rounded-full bg-zinc-100">
        {items.filter((i) => i.value > 0).map((i) => (
          <div key={i.key} style={{ width: `${(i.value / total) * 100}%`, backgroundColor: i.color }} />
        ))}
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-zinc-700">
        {items.map((i) => (
          <li key={i.key} className="flex items-center gap-1.5">
            <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: i.color }} />
            {i.label} <span className="font-medium tabular-nums text-zinc-900">{i.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Label on the left, value on the right, small note under the label. */
function DetailRows({ rows, empty }: { rows: { key: string; label: string; value: string; note?: string }[]; empty: string }) {
  if (rows.length === 0) return <p className="text-sm text-zinc-600">{empty}</p>;
  return (
    <ul className="divide-y divide-zinc-100">
      {rows.map((r) => (
        <li key={r.key} className="flex items-baseline justify-between gap-3 py-2 text-sm first:pt-0 last:pb-0">
          <span className="min-w-0 text-zinc-800">
            {r.label}
            {r.note ? <span className="block text-xs text-zinc-600">{r.note}</span> : null}
          </span>
          <span className="shrink-0 font-medium tabular-nums text-zinc-900">{r.value}</span>
        </li>
      ))}
    </ul>
  );
}

const filterControl = "min-h-12 border bg-white px-3.5 py-3 text-base sm:text-sm";
const rowButton = "inline-flex min-h-10 items-center justify-center rounded-lg border px-3 text-sm font-semibold";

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
  const [canReports, canRecord] = await Promise.all([can("reports.view"), can("payments.record")]);
  if (!canReports) redirect(`/o/${slug}`);

  const today = todayIn(org.timezone);
  const currentMonth = today.slice(0, 7);
  const month = parseMonth(sp.month, currentMonth);
  const { start, end } = monthBounds(month);

  const supabase = await createClient();
  const loadBuildings = () =>
    supabase.from("buildings").select("id, name").eq("organization_id", org.id).is("archived_at", null).order("name");
  // The functions check building access themselves. A building id is passed only once it is in this organization's list.
  const loadSummary = (buildingId: string | null) =>
    supabase.rpc("dashboard_summary", { p_org: org.id, p_building: buildingId as string, p_from: start, p_to: end, p_today: today });
  const loadAnalytics = (buildingId: string | null) =>
    supabase.rpc("dashboard_analytics", { p_org: org.id, p_building: buildingId as string, p_from: start, p_to: end, p_today: today });

  const requested = z.string().uuid().safeParse(sp.building);
  let building: string | null = null;
  let buildings: { id: string; name: string }[] | null;
  let summaryRes: Awaited<ReturnType<typeof loadSummary>>;
  let analyticsRes: Awaited<ReturnType<typeof loadAnalytics>>;
  if (requested.success) {
    // A building was asked for: confirm it is one of ours first, then load.
    const { data } = await loadBuildings();
    buildings = data;
    building = buildings?.some((b) => b.id === requested.data) ? requested.data : null;
    [summaryRes, analyticsRes] = await Promise.all([loadSummary(building), loadAnalytics(building)]);
  } else {
    const [buildingsRes, summary, analytics] = await Promise.all([loadBuildings(), loadSummary(null), loadAnalytics(null)]);
    buildings = buildingsRes.data;
    summaryRes = summary;
    analyticsRes = analytics;
  }
  const buildingName = buildings?.find((b) => b.id === building)?.name;

  if (summaryRes.error || !summaryRes.data) {
    if (summaryRes.error) console.error("dashboard_summary failed", summaryRes.error);
    return (
      <>
        <PageHeader title="Dashboard" />
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800">
          We could not load the dashboard. Please refresh the page. If it keeps happening, try again in a few minutes.
        </p>
      </>
    );
  }
  if (analyticsRes.error) console.error("dashboard_analytics failed", analyticsRes.error);

  const s = summaryRes.data as unknown as Summary;
  const a = (analyticsRes.data as unknown as Analytics | null) ?? null;

  // Phone numbers for the WhatsApp buttons are not in the analytics result, so read them for the few residents listed.
  const overdueList = s.fees_visible && a ? a.top_overdue_residents : [];
  const phoneRes = overdueList.length > 0
    ? await supabase.from("residents").select("id, phone").in("id", overdueList.map((r) => r.id))
    : { data: [] as { id: string; phone: string | null }[] };
  const phoneOf = new Map((phoneRes.data ?? []).map((r) => [r.id, r.phone]));

  const money = (n: number) => formatMoney(n, org.currency);
  const usableBeds = s.beds.occupied + s.beds.vacant;
  const occupancy = calcRate(s.beds.occupied, usableBeds);
  const collectionRate = calcRate(s.collected, s.billed);

  const scope = buildingName ?? "All buildings";
  const monthName = formatMonth(month);
  const prevLabel = prevMonthShort(month);
  const overdue = s.overdue;

  const paymentMethodRows = (a?.payment_methods ?? []).map((pm) => ({
    key: pm.method,
    label: METHOD_LABEL[pm.method] ?? titleCase(pm.method),
    value: money(Number(pm.amount)),
    note: `${pm.count} ${pm.count === 1 ? "payment" : "payments"}`,
  }));

  const spendingRows = (a?.spending_breakdown ?? []).map((sb) => ({
    key: `${sb.source}:${sb.category}`,
    label: sb.category,
    value: money(Number(sb.amount)),
    note: `${sb.count} ${sb.count === 1 ? "entry" : "entries"}`,
  }));

  const bedItems = [
    { key: "occupied", label: "Occupied", value: s.beds.occupied, color: "#41694d" },
    { key: "vacant", label: "Vacant", value: s.beds.vacant, color: "#d49a3a" },
    { key: "unavailable", label: "Maintenance or blocked", value: s.beds.unavailable, color: "#8a7968" },
  ];

  const residentTypeRows = (a?.resident_types ?? []).map((rt) => ({
    key: rt.name,
    label: rt.name,
    value: String(rt.count),
    note: [rt.includes_stay ? "Bed" : null, rt.includes_food ? "Food" : null].filter(Boolean).join(" + "),
  }));

  const agingRows = [
    { key: "d0_30", label: "Overdue 1 to 30 days", value: money(Number(overdue.d0_30)) },
    { key: "d31_60", label: "Overdue 31 to 60 days", value: money(Number(overdue.d31_60)) },
    { key: "d61_plus", label: "Overdue over 60 days", value: money(Number(overdue.d61_plus)) },
    { key: "upcoming", label: "Not yet due", value: money(Number(s.upcoming)) },
  ];

  // The six-month series from the summary is a fallback for when the analytics call fails.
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
  const dashHref = (extra: string) => `/o/${slug}/dashboard?month=${month}${extra}`;

  return (
    <>
      <PageHeader
        title="Dashboard"
        subtitle={
          <span className="flex flex-wrap items-center gap-x-3">
            <span>{monthName} · {scope}</span>
            {building ? (
              <Link href={dashHref("")} className="inline-flex min-h-10 items-center text-sm font-semibold text-blue-700 hover:underline">
                Show all buildings
              </Link>
            ) : null}
          </span>
        }
        actions={
          <>
            {canRecord ? <ButtonLink href={`/o/${slug}/residents`}>Record payment</ButtonLink> : null}
            <ButtonLink href={`/o/${slug}/reports`} variant="secondary" icon="chart">
              Reports
            </ButtonLink>
          </>
        }
      />

      <form className="mb-6 flex flex-wrap items-end gap-3 text-sm">
        <label className="block">
          <span className="mb-1 block font-medium text-zinc-700">Month</span>
          <input name="month" type="month" defaultValue={month} className={filterControl} />
        </label>
        <label className="block">
          <span className="mb-1 block font-medium text-zinc-700">Building</span>
          <select name="building" defaultValue={building ?? ""} className={filterControl}>
            <option value="">All buildings</option>
            {(buildings ?? []).map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
        <button className="inline-flex min-h-12 items-center justify-center rounded-lg border border-zinc-300 bg-white px-5 text-sm font-semibold text-zinc-800 hover:border-zinc-400 hover:bg-zinc-50">
          Show
        </button>
        {month !== currentMonth ? (
          <Link href={`/o/${slug}/dashboard${building ? `?building=${building}` : ""}`} className="inline-flex min-h-12 items-center text-sm font-semibold text-blue-700 hover:underline">
            This month
          </Link>
        ) : null}
      </form>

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
                  <span>{s.billed > 0 ? `${collectionRate}% of rent due` : "Deposits excluded"}</span>
                  {a ? <DeltaPill current={s.collected} previous={Number(a.prev_period.collected)} vsLabel={prevLabel} /> : null}
                </span>
              }
            />
            <StatCard
              icon="receipt"
              label="Rent due this month"
              value={money(s.billed)}
              note={
                <span className="flex flex-wrap items-center justify-between gap-1">
                  <span>Dues falling in {monthName}</span>
                  {a ? <DeltaPill current={s.billed} previous={Number(a.prev_period.billed)} vsLabel={prevLabel} /> : null}
                </span>
              }
            />
            <StatCard
              icon="briefcase"
              label="Spent"
              value={money(s.spending.total)}
              note={
                <span className="flex flex-wrap items-center justify-between gap-1">
                  <span>
                    Expenses {money(s.spending.expenses)}
                    {s.salaries_included ? ` · Salaries ${money(s.spending.salaries)}` : ""}
                  </span>
                  {a ? <DeltaPill current={s.spending.total} previous={Number(a.prev_period.spent)} vsLabel={prevLabel} invertGood /> : null}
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
                  <span>Collected minus spent</span>
                  {a ? <DeltaPill current={s.net_cash} previous={Number(a.prev_period.net_cash)} vsLabel={prevLabel} /> : null}
                </span>
              }
            />
          </div>
          {building ? (
            <p className="mt-2 text-sm text-zinc-600">
              Staff salaries and advances belong to the whole organization, so they are left out when you view one building.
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

      {/* Unpaid rent and who to follow up with */}
      {s.fees_visible ? (
        <Card className="mt-6">
          <CardTitle title="Unpaid" hint="Unpaid rent as on today" link={{ href: `/o/${slug}/fees`, label: "All fees" }} />
          <div className="flex flex-wrap items-end justify-between gap-3 border-b border-zinc-100 pb-4">
            <div>
              <div className={`font-display text-3xl font-medium tracking-tight ${overdue.total > 0 ? "text-red-700" : "text-zinc-900"}`}>
                {money(s.outstanding)}
              </div>
              <p className="mt-1 text-sm text-zinc-600">
                {money(overdue.total)} overdue · {money(s.upcoming)} not yet due
              </p>
              {a && a.resident_activity.upcoming_7d_dues > 0 ? (
                <p className="mt-1 text-sm text-amber-800">
                  {money(a.resident_activity.upcoming_7d_dues)} falls due in the next 7 days from {a.resident_activity.upcoming_7d_count}{" "}
                  {a.resident_activity.upcoming_7d_count === 1 ? "resident" : "residents"}.
                </p>
              ) : null}
            </div>
            <div className="text-right">
              <div className="text-sm font-medium text-zinc-600">Deposits held</div>
              <div className="text-base font-semibold text-zinc-900">{money(s.deposits_held)}</div>
            </div>
          </div>

          <h3 className="mt-5 font-display text-lg font-medium text-zinc-900">Who to follow up with</h3>
          <p className="mb-3 text-sm text-zinc-600">Tap a name to see dues or record a payment</p>
          {overdueList.length > 0 ? (
            <ul className="divide-y divide-zinc-100">
              {overdueList.map((r) => {
                const link = whatsappLink(
                  phoneOf.get(r.id),
                  reminderMessage({
                    residentName: r.full_name,
                    orgName: org.name,
                    buildingName: r.building_name,
                    amountText: money(Number(r.overdue_amount)),
                    oldestDueText: formatDate(r.oldest_due_date),
                  }),
                );
                return (
                  <li key={r.id} className="py-3 first:pt-0 last:pb-0">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <Link href={`/o/${slug}/residents/${r.id}`} className="inline-flex min-h-10 max-w-full items-center gap-2 font-medium text-blue-700 hover:underline">
                          <span className="truncate">{r.full_name}</span>
                          {r.code ? <span className="shrink-0 text-sm font-normal text-zinc-500">{r.code}</span> : null}
                        </Link>
                        <p className="text-sm text-zinc-600">
                          {r.building_name} · {r.due_count} {r.due_count === 1 ? "due" : "dues"} · oldest {formatDate(r.oldest_due_date)}
                        </p>
                      </div>
                      <div className="shrink-0 pt-2 text-right">
                        <div className="font-semibold tabular-nums text-red-700">{money(Number(r.overdue_amount))}</div>
                        <div className={`text-sm ${r.days_overdue > 60 ? "font-medium text-red-700" : r.days_overdue > 30 ? "text-amber-800" : "text-zinc-600"}`}>
                          {r.days_overdue} {r.days_overdue === 1 ? "day" : "days"}
                        </div>
                      </div>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      {canRecord ? (
                        <Link href={`/o/${slug}/residents/${r.id}#payments`} className={`${rowButton} border-blue-700 bg-blue-700 text-white hover:bg-blue-800`}>
                          Record payment
                        </Link>
                      ) : null}
                      {link ? (
                        <a href={link} target="_blank" rel="noreferrer" aria-label={`Remind ${r.full_name} on WhatsApp`} className={`${rowButton} border-zinc-300 bg-white text-zinc-800 hover:border-zinc-400 hover:bg-zinc-50`}>
                          Remind on WhatsApp
                        </a>
                      ) : (
                        <span className="px-1 text-sm text-zinc-500">No phone</span>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="rounded-lg bg-zinc-50 px-4 py-6 text-center text-sm text-zinc-700">No overdue rent.</p>
          )}
        </Card>
      ) : null}

      {/* Beds and open complaints */}
      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardTitle title="Beds" hint={`${s.beds.occupied} of ${usableBeds} usable beds occupied (${occupancy}%)`} link={{ href: `/o/${slug}/residents`, label: "Residents" }} />
          {s.beds.total > 0 ? <StackedBar items={bedItems} label="Beds" /> : <p className="text-sm text-zinc-600">No beds added yet.</p>}
          <h3 className="mt-5 font-display text-lg font-medium text-zinc-900">This month</h3>
          <p className="mb-3 text-sm text-zinc-600">Move-ins, move-outs and beds</p>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
            <div>
              <dt className="text-zinc-600">Joined</dt>
              <dd className="font-display text-2xl font-medium text-zinc-900">{a?.resident_activity.joined ?? 0}</dd>
            </div>
            <div>
              <dt className="text-zinc-600">Left</dt>
              <dd className="font-display text-2xl font-medium text-zinc-900">{a?.resident_activity.left_count ?? 0}</dd>
            </div>
            <div>
              <dt className="text-zinc-600">Vacant beds</dt>
              <dd className="font-display text-2xl font-medium text-zinc-900">{s.beds.vacant}</dd>
            </div>
            <div>
              <dt className="text-zinc-600">{a?.requests_visible ? "Room change requests" : "Active residents"}</dt>
              <dd className="font-display text-2xl font-medium text-zinc-900">
                {a?.requests_visible ? (
                  <Link href={`/o/${slug}/requests`} className="inline-flex min-h-10 items-center text-blue-700 hover:underline">
                    {a.resident_activity.pending_bed_requests}
                    <span className="ml-2 font-sans text-sm font-semibold">Review</span>
                  </Link>
                ) : (
                  s.active_residents
                )}
              </dd>
            </div>
          </dl>
        </Card>

        {complaints ? (
          <Card>
            <CardTitle
              title="Open complaints"
              hint={`${complaints.created_in_period} raised in ${monthName}${complaints.cost_in_period > 0 ? ` · ${money(Number(complaints.cost_in_period))} repair cost` : ""}`}
              link={{ href: `/o/${slug}/complaints`, label: "All complaints" }}
            />
            <p className="text-sm text-zinc-700">
              <span className="font-display text-2xl font-medium text-zinc-900">{complaints.open + complaints.assigned + complaints.in_progress}</span>{" "}
              open
              {complaints.urgent_open > 0 ? <span className="font-medium text-red-700"> · {complaints.urgent_open} high or urgent</span> : null}
            </p>
            <p className="mt-1 text-sm text-zinc-600">
              Open {complaints.open} · Assigned {complaints.assigned} · In progress {complaints.in_progress} · Resolved {complaints.resolved}
            </p>
            {complaints.recent_open.length > 0 ? (
              <ul className="mt-3 divide-y divide-zinc-100 border-t border-zinc-100">
                {complaints.recent_open.map((c) => (
                  <li key={c.id}>
                    <Link href={`/o/${slug}/complaints/${c.id}`} className="-mx-2 flex min-h-12 items-center justify-between gap-3 rounded-lg px-2 py-2 hover:bg-zinc-50">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium text-zinc-900">
                          <span className="mr-1.5 font-normal text-zinc-500">{c.complaint_no}</span>
                          {c.title}
                        </div>
                        <div className="text-sm text-zinc-600">
                          {c.building_name} · {titleCase(c.category)} · {COMPLAINT_STATUS_LABEL[c.status] ?? c.status}
                        </div>
                      </div>
                      {c.priority === "urgent" || c.priority === "high" ? <Badge tone={PRIORITY_TONE[c.priority] ?? "neutral"}>{titleCase(c.priority)}</Badge> : null}
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-sm text-zinc-600">No open complaints.</p>
            )}
          </Card>
        ) : null}
      </div>

      {/* Trend */}
      <Card className="mt-6">
        <CardTitle
          title="Last 6 months"
          hint={s.fees_visible ? "Rent due, collected, spent and net cash by month" : "Spending by month"}
        />
        <section aria-label="Collected and spent by month">
          <RevenueTrendChart data={trendSeries} showFees={s.fees_visible} currency={org.currency} />
        </section>
      </Card>

      {/* Secondary breakdowns, kept but out of the way */}
      <div className="mt-6">
        <Disclosure title="More detail" hint="Show">
          <div className="space-y-8">
            {s.fees_visible ? (
              <div className="grid gap-8 lg:grid-cols-2">
                <div>
                  <CardTitle title="Unpaid by age" hint="Unpaid rent as on today" />
                  <DetailRows rows={agingRows} empty="No unpaid rent." />
                </div>
                <div>
                  <CardTitle title="How rent was paid" hint={`Payments received in ${monthName}`} link={{ href: `/o/${slug}/fees`, label: "Open fees" }} />
                  <DetailRows rows={paymentMethodRows} empty="No payments recorded this month." />
                </div>
              </div>
            ) : null}

            <div className="grid gap-8 lg:grid-cols-2">
              <div>
                <CardTitle title="Where money went" hint="Expenses, salaries and advances" link={{ href: `/o/${slug}/expenses`, label: "Open expenses" }} />
                <DetailRows rows={spendingRows} empty="No spending recorded this month." />
              </div>
              <div>
                <CardTitle title="Residents by plan" hint={`${s.active_residents} living in now`} link={{ href: `/o/${slug}/residents`, label: "Residents" }} />
                <DetailRows rows={residentTypeRows} empty="No active residents yet." />
              </div>
            </div>

            {complaints && complaints.by_category.length > 0 ? (
              <div>
                <CardTitle title="Open complaints by type" />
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

            {a && a.buildings.length > 0 ? (
              <div>
                <CardTitle title="Buildings compared" hint="Tap a building to see only that building." />
                {/* Phones: one card per building. */}
                <ul className="space-y-3 sm:hidden">
                  {a.buildings.map((b) => {
                    const usable = b.occupied_beds + b.vacant_beds;
                    return (
                      <li key={b.id} className="rounded-xl border border-zinc-200 p-4">
                        <Link href={dashHref(`&building=${b.id}`)} className="inline-flex min-h-10 items-center font-medium text-blue-700 hover:underline">
                          {b.name}
                          {b.code ? <span className="ml-2 font-normal text-zinc-500">{b.code}</span> : null}
                        </Link>
                        <p className="text-sm text-zinc-600">
                          {b.occupied_beds} of {usable} beds · {b.active_residents} residents
                        </p>
                        <dl className="mt-2 space-y-1 text-sm">
                          {s.fees_visible ? (
                            <>
                              <div className="flex justify-between gap-3"><dt className="text-zinc-600">Rent due</dt><dd className="tabular-nums">{money(Number(b.billed))}</dd></div>
                              <div className="flex justify-between gap-3"><dt className="text-zinc-600">Collected</dt><dd className="tabular-nums font-medium text-emerald-700">{money(Number(b.collected))}</dd></div>
                            </>
                          ) : null}
                          <div className="flex justify-between gap-3"><dt className="text-zinc-600">Expenses</dt><dd className="tabular-nums">{money(Number(b.expenses))}</dd></div>
                          {s.fees_visible ? (
                            <div className="flex justify-between gap-3">
                              <dt className="text-zinc-600">Overdue</dt>
                              <dd className={`tabular-nums ${Number(b.overdue) > 0 ? "font-medium text-red-700" : "text-zinc-600"}`}>
                                {Number(b.overdue) > 0 ? `${money(Number(b.overdue))} (${b.overdue_residents})` : "None"}
                              </dd>
                            </div>
                          ) : null}
                          {a.complaints_visible ? (
                            <div className="flex justify-between gap-3"><dt className="text-zinc-600">Open complaints</dt><dd className="tabular-nums">{b.open_complaints}</dd></div>
                          ) : null}
                        </dl>
                      </li>
                    );
                  })}
                </ul>
                <div className="hidden overflow-x-auto rounded-xl border border-zinc-200 sm:block">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-zinc-200">
                      <tr>
                        <th className={th}>Building</th>
                        <th className={th}>Beds filled</th>
                        <th className={th}>Residents</th>
                        {s.fees_visible ? <th className={th}>Rent due</th> : null}
                        {s.fees_visible ? <th className={th}>Collected</th> : null}
                        <th className={th}>Expenses</th>
                        {s.fees_visible ? <th className={th}>Overdue</th> : null}
                        {a.complaints_visible ? <th className={th}>Open complaints</th> : null}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100">
                      {a.buildings.map((b) => {
                        const usable = b.occupied_beds + b.vacant_beds;
                        const occPct = calcRate(b.occupied_beds, usable);
                        const collPct = calcRate(Number(b.collected), Number(b.billed));
                        return (
                          <tr key={b.id}>
                            <td className={`${td} font-medium`}>
                              <Link href={dashHref(`&building=${b.id}`)} className="inline-flex min-h-10 items-center text-blue-700 hover:underline">
                                {b.name}
                              </Link>
                              {b.code ? <span className="ml-2 font-normal text-zinc-500">{b.code}</span> : null}
                            </td>
                            <td className={`${td} tabular-nums`}>{occPct}% ({b.occupied_beds}/{usable})</td>
                            <td className={`${td} tabular-nums`}>{b.active_residents}</td>
                            {s.fees_visible ? <td className={`${td} tabular-nums`}>{money(Number(b.billed))}</td> : null}
                            {s.fees_visible ? (
                              <td className={`${td} tabular-nums`}>
                                <span className="font-medium text-emerald-700">{money(Number(b.collected))}</span>
                                {Number(b.billed) > 0 ? <span className="ml-1.5 text-zinc-600">({collPct}%)</span> : null}
                              </td>
                            ) : null}
                            <td className={`${td} tabular-nums`}>{money(Number(b.expenses))}</td>
                            {s.fees_visible ? (
                              <td className={`${td} tabular-nums`}>
                                {Number(b.overdue) > 0 ? (
                                  <span className="font-medium text-red-700">
                                    {money(Number(b.overdue))}
                                    <span className="ml-1 font-normal text-zinc-600">({b.overdue_residents})</span>
                                  </span>
                                ) : (
                                  <span className="text-zinc-600">None</span>
                                )}
                              </td>
                            ) : null}
                            {a.complaints_visible ? <td className={`${td} tabular-nums`}>{b.open_complaints}</td> : null}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}
          </div>
        </Disclosure>
      </div>

      <p className="mt-8 text-sm text-zinc-600">
        Need the full list? Open{" "}
        <Link href={`/o/${slug}/reports`} className="font-medium text-blue-700 hover:underline">
          Reports
        </Link>{" "}
        and download it for Excel.
      </p>
    </>
  );
}

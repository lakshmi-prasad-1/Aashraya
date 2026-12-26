import Link from "next/link";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { formatDate, formatMoney, todayIn } from "@/lib/format";
import { ActionForm, Field, Select, SmallButton, SubmitButton } from "@/components/ui";
import { ButtonLink, Card, EmptyState, PageHeader, SectionTitle, StatCard, th, td } from "@/components/kit";
import { CycleFields } from "@/features/billing/billing-fields";
import { describeCycle } from "@/features/billing/cycle";
import { archiveFeePlan, createFeePlan } from "@/features/fees/actions";
import { redirect } from "next/navigation";
import { reminderMessage, whatsappLink } from "@/lib/whatsapp";

export const metadata = { title: "Fees" };

const SERVICE_LABEL: Record<string, string> = { stay: "Bed", food: "Food", other: "Other" };

type Sort = "amount" | "oldest";

export default async function FeesPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ sort?: string }> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const sort: Sort = sp.sort === "oldest" ? "oldest" : "amount";
  const { org, can } = await getOrgContext(slug);
  if (!(await can("fees.view"))) redirect(`/o/${slug}`);
  const [canManage, canRecord] = await Promise.all([can("fees.manage"), can("payments.record")]);
  const supabase = await createClient();
  const today = todayIn(org.timezone);
  const monthStart = `${today.slice(0, 7)}-01`;
  const cur = org.currency;

  // Totals are computed in the database: the API returns at most 1000 rows, so adding up rows here was wrong for a bigger PG.
  const [overviewRes, plansRes, buildingsRes] = await Promise.all([
    supabase.rpc("fees_overview", { p_org: org.id, p_today: today, p_month_start: monthStart }),
    supabase.from("fee_plans").select("id, name, amount, cycle_mode, cycle_unit, cycle_every, service, building_id").eq("organization_id", org.id).is("archived_at", null).order("name"),
    supabase.from("buildings").select("id, name").eq("organization_id", org.id).is("archived_at", null).order("name"),
  ]);
  if (overviewRes.error || !overviewRes.data) {
    if (overviewRes.error) console.error("fees_overview failed", overviewRes.error);
    return <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800">Could not load the fee overview. Please refresh.</p>;
  }
  type Top = { resident_id: string; name: string; code: string | null; phone: string | null; building_id: string; building: string; oldest: string; overdue: number; owed: number };
  const ov = overviewRes.data as unknown as {
    outstanding: number; overdue: number; upcoming: number; d0_30: number; d31_60: number; d61_plus: number;
    overdue_residents: number; collected_month: number; credit_held: number; top: Top[];
  };

  const totalOutstanding = Number(ov.outstanding);
  const overdueTotal = Number(ov.overdue);
  const collected = Number(ov.collected_month);
  const credit = Number(ov.credit_held);
  const buckets = { "1-30 days": Number(ov.d0_30), "31-60 days": Number(ov.d31_60), "60+ days": Number(ov.d61_plus) };
  const resident = new Map(ov.top.map((r) => [r.resident_id, { full_name: r.name, code: r.code, building_id: r.building_id, phone: r.phone }]));
  const ranked: [string, { owed: number; overdue: number; oldest: string }][] = ov.top.map((r) => [r.resident_id, { owed: Number(r.owed), overdue: Number(r.overdue), oldest: r.oldest }]);
  // The database already returns the 50 largest overdue balances; this only changes the order they are shown in.
  if (sort === "oldest") ranked.sort((a, b) => (a[1].oldest < b[1].oldest ? -1 : a[1].oldest > b[1].oldest ? 1 : b[1].overdue - a[1].overdue));
  else ranked.sort((a, b) => b[1].overdue - a[1].overdue);
  const buildingName = new Map((buildingsRes.data ?? []).map((b) => [b.id, b.name]));

  const sortLink = (value: Sort, label: string) => (
    <Link
      href={value === "amount" ? `/o/${slug}/fees` : `/o/${slug}/fees?sort=${value}`}
      aria-current={sort === value ? "true" : undefined}
      className={`inline-flex min-h-10 items-center rounded-lg border px-3 text-sm font-semibold ${sort === value ? "border-blue-700 bg-blue-700 text-white" : "border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-50"}`}
    >
      {label}
    </Link>
  );

  const rows = ranked.map(([id, v]) => {
    const r = resident.get(id);
    const bName = r ? buildingName.get(r.building_id) : undefined;
    const link = r ? whatsappLink(r.phone, reminderMessage({ residentName: r.full_name, orgName: org.name, buildingName: bName, amountText: formatMoney(v.overdue, cur), oldestDueText: formatDate(v.oldest) })) : null;
    return { id, v, r, bName, link };
  });

  const actionClass = "inline-flex min-h-10 items-center justify-center rounded-lg border px-3 text-sm font-semibold";
  const actions = (row: (typeof rows)[number]) => (
    <div className="flex flex-wrap items-center gap-2 print:hidden">
      {canRecord ? (
        <Link href={`/o/${slug}/residents/${row.id}#payments`} className={`${actionClass} border-blue-700 bg-blue-700 text-white hover:bg-blue-800`}>Record payment</Link>
      ) : null}
      {row.link ? (
        <a href={row.link} target="_blank" rel="noreferrer" className={`${actionClass} border-zinc-300 bg-white text-zinc-800 hover:border-zinc-400 hover:bg-zinc-50`} aria-label={`Remind ${row.r?.full_name ?? "resident"} on WhatsApp`}>Remind on WhatsApp</a>
      ) : (
        <span className="px-1 text-sm text-zinc-500">No phone</span>
      )}
    </div>
  );

  return (
    <>
      <PageHeader title="Fees" subtitle="Rent due, overdue, and fee plans" actions={<ButtonLink href={`/o/${slug}/billing`} variant="secondary">Billing rules</ButtonLink>} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard icon="rupee" label="Collected this month" value={formatMoney(collected, cur)} tone="good" />
        <StatCard icon="receipt" label="Total outstanding" value={formatMoney(totalOutstanding, cur)} note={`Includes ${formatMoney(Number(ov.upcoming), cur)} not yet due`} />
        <StatCard icon="alert" label="Overdue" value={formatMoney(overdueTotal, cur)} tone={overdueTotal > 0 ? "bad" : "default"} note={`${ov.overdue_residents} resident${ov.overdue_residents === 1 ? "" : "s"}`} />
        <StatCard icon="wallet" label="Paid in advance" value={formatMoney(credit, cur)} />
      </div>
      <p className="mt-2 text-sm text-zinc-600">Deposits are tracked separately and are never counted as fee income.</p>

      <SectionTitle>Overdue by age</SectionTitle>
      <div className="grid gap-3 sm:grid-cols-3">
        {Object.entries(buckets).map(([k, v], i) => (
          <div key={k} className="rounded-xl border border-zinc-200 bg-white px-4 py-3.5 shadow-card">
            <div className="flex items-center gap-2 text-sm font-medium text-zinc-600"><span aria-hidden="true" className={`h-2.5 w-2.5 rounded-sm ${["bg-amber-400", "bg-orange-500", "bg-red-600"][i]}`} />{k}</div>
            <div className="mt-1 font-display text-xl font-medium">{formatMoney(v, cur)}</div>
          </div>
        ))}
      </div>

      <div className="mb-3 mt-8 flex flex-wrap items-end justify-between gap-3 first:mt-0">
        <div>
          <h2 className="font-display text-xl font-medium tracking-tight text-zinc-900">Who to follow up with</h2>
          <p className="mt-1 text-sm text-zinc-600">The 50 residents with the most overdue.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 print:hidden" role="group" aria-label="Sort by">
          {sortLink("amount", "Highest amount")}
          {sortLink("oldest", "Oldest due")}
        </div>
      </div>
      {rows.length === 0 ? (
        <EmptyState icon="checkCircle" title="No overdue rent.">Residents who fall behind will be listed here.</EmptyState>
      ) : (
        <>
          <ul className="space-y-3 sm:hidden">
            {rows.map((row) => (
              <li key={row.id} className="rounded-xl border border-zinc-200 bg-white p-4 shadow-card">
                <div className="flex items-start justify-between gap-3">
                  <Link className="inline-flex min-h-10 min-w-0 items-center font-medium text-blue-700 hover:underline" href={`/o/${slug}/residents/${row.id}`}>{row.r?.full_name ?? "Resident"}</Link>
                  <span className="shrink-0 pt-2 font-semibold tabular-nums text-red-700">{formatMoney(row.v.overdue, cur)}</span>
                </div>
                <p className="text-sm text-zinc-600">{[row.bName, `Oldest due ${formatDate(row.v.oldest)}`, `Owes ${formatMoney(row.v.owed, cur)} in all`].filter(Boolean).join(" · ")}</p>
                <div className="mt-3">{actions(row)}</div>
              </li>
            ))}
          </ul>
          <div className="hidden overflow-x-auto rounded-xl border border-zinc-200 bg-white shadow-card sm:block">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-zinc-200">
                <tr>
                  <th className={th}>Resident</th><th className={th}>Building</th><th className={th}>Oldest due</th>
                  <th className={`${th} text-right`}>Overdue</th><th className={`${th} text-right`}>Total owed</th>
                  <th className={`${th} print:hidden`}><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td className={td}><Link className="font-medium text-blue-700 hover:underline" href={`/o/${slug}/residents/${row.id}`}>{row.r?.full_name ?? "Resident"}</Link> {row.r?.code ? <span className="text-zinc-500">{row.r.code}</span> : null}</td>
                    <td className={td}>{row.bName ?? ""}</td>
                    <td className={td}>{formatDate(row.v.oldest)}</td>
                    <td className={`${td} text-right font-medium tabular-nums text-red-700`}>{formatMoney(row.v.overdue, cur)}</td>
                    <td className={`${td} text-right tabular-nums`}>{formatMoney(row.v.owed, cur)}</td>
                    <td className={`${td} print:hidden`}>{actions(row)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <SectionTitle hint="Templates you assign to residents. Changing a plan later never changes fees already assigned.">Fee plans</SectionTitle>
      <Card>
        <ul className="divide-y divide-zinc-100">
          {(plansRes.data ?? []).length === 0 ? <li className="py-2 text-sm text-zinc-600">No plans yet. You can also assign one-off custom fees directly on a resident.</li> : null}
          {(plansRes.data ?? []).map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3">
              <span className="min-w-40 font-medium">{p.name}</span>
              <span className="text-sm">{formatMoney(p.amount, cur)} {p.cycle_mode === "rule" ? "billed as the billing rule says" : describeCycle(p.cycle_unit, p.cycle_every)}</span>
              <span className="text-sm text-zinc-600">{SERVICE_LABEL[p.service] ?? p.service} · {p.building_id ? buildingName.get(p.building_id) : "all buildings"}</span>
              {canManage ? (
                <ActionForm action={archiveFeePlan} hidden={{ slug, id: p.id }} className="ml-auto">
                  <SmallButton danger dialog confirm={`Remove plan "${p.name}"? Fees already assigned are not changed.`} dialogTitle="Remove plan" dialogConfirmLabel="Remove">Remove</SmallButton>
                </ActionForm>
              ) : null}
            </li>
          ))}
        </ul>
        {canManage ? (
          <ActionForm action={createFeePlan} hidden={{ slug }} className="mt-3 space-y-3 border-t border-zinc-100 pt-4">
            <p className="text-sm font-medium text-zinc-800">New fee plan</p>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="Plan name" name="name" required placeholder="e.g. Yearly hostel fee" />
              <Field label="Amount" name="amount" inputMode="decimal" required />
              <CycleFields allowRule ruleSummary="set on the Billing rules page" defaultCycle="rule" />
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Select label="For" name="service" defaultValue="stay"><option value="stay">Bed</option><option value="food">Food</option><option value="other">Other</option></Select>
              <Select label="Available in" name="buildingId" defaultValue="">
                <option value="">All buildings</option>
                {(buildingsRes.data ?? []).map((b) => <option key={b.id} value={b.id}>{b.name} only</option>)}
              </Select>
            </div>
            <SubmitButton>Add plan</SubmitButton>
          </ActionForm>
        ) : null}
      </Card>
    </>
  );
}

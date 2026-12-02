import Link from "next/link";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { formatDate, formatMoney, todayIn } from "@/lib/format";
import { ActionForm, Field, Select, SmallButton, SubmitButton } from "@/components/ui";
import { PageHeader, StatCard } from "@/components/kit";
import { archiveFeePlan, createFeePlan } from "@/features/fees/actions";
import { redirect } from "next/navigation";
import { reminderMessage, whatsappLink } from "@/lib/whatsapp";

export default async function FeesPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { org, can } = await getOrgContext(slug);
  if (!(await can("fees.view"))) redirect(`/o/${slug}`);
  const canManage = await can("fees.manage");
  const supabase = await createClient();
  const today = todayIn(org.timezone);
  const monthStart = `${today.slice(0, 7)}-01`;
  const cur = org.currency;

  // Totals are computed in the database: the API returns at most 1000 rows, so adding up rows here was wrong for a bigger PG.
  const [overviewRes, plansRes, buildingsRes] = await Promise.all([
    supabase.rpc("fees_overview", { p_org: org.id, p_today: today, p_month_start: monthStart }),
    supabase.from("fee_plans").select("id, name, amount, period_months, service, building_id").eq("organization_id", org.id).is("archived_at", null).order("name"),
    supabase.from("buildings").select("id, name").eq("organization_id", org.id).is("archived_at", null).order("name"),
  ]);
  if (overviewRes.error || !overviewRes.data) {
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
  const buildingName = new Map((buildingsRes.data ?? []).map((b) => [b.id, b.name]));

  return (
    <>
      <PageHeader title="Fees" subtitle="What is owed, who to follow up with, and the fee plans you can assign." />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard icon="rupee" label="Collected this month" value={formatMoney(collected, cur)} tone="good" />
        <StatCard icon="receipt" label="Total outstanding" value={formatMoney(totalOutstanding, cur)} note={`Includes ${formatMoney(Number(ov.upcoming), cur)} not yet due`} />
        <StatCard icon="alert" label="Overdue" value={formatMoney(overdueTotal, cur)} tone={overdueTotal > 0 ? "bad" : "default"} note={`${ov.overdue_residents} resident${ov.overdue_residents === 1 ? "" : "s"}`} />
        <StatCard icon="wallet" label="Advance credit held" value={formatMoney(credit, cur)} />
      </div>
      <p className="mt-2 text-xs text-zinc-500">Deposits are tracked separately and are never counted as fee income.</p>

      <section className="mt-7 rounded-2xl border border-zinc-200/90 bg-white p-5 shadow-card sm:p-6">
        <h2 className="text-base font-semibold">Overdue by age</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          {Object.entries(buckets).map(([k, v], i) => (
            <div key={k} className="rounded-xl border border-zinc-200/70 bg-zinc-50 px-4 py-3.5">
              <div className="flex items-center gap-2 text-xs text-zinc-500"><span className={`h-2.5 w-2.5 rounded-sm ${["bg-amber-400", "bg-orange-500", "bg-red-600"][i]}`} />{k}</div>
              <div className="mt-1 text-lg font-semibold">{formatMoney(v, cur)}</div>
            </div>
          ))}
        </div>
      </section>

      <section className="mt-6 rounded-2xl border border-zinc-200/90 bg-white p-5 shadow-card sm:p-6">
        <h2 className="text-base font-semibold">Who to follow up with</h2>
        <p className="mb-2 text-xs text-zinc-500">The 50 residents with the most overdue.</p>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-200 text-xs uppercase text-zinc-500">
              <tr><th className="py-1">Resident</th><th>Building</th><th>Oldest due</th><th className="text-right">Overdue</th><th className="text-right">Total owed</th><th className="print:hidden"><span className="sr-only">Remind</span></th></tr>
            </thead>
            <tbody>
              {ranked.length === 0 ? <tr><td colSpan={6} className="py-4 text-center text-zinc-400">Nothing is overdue. 🎉</td></tr> : null}
              {ranked.map(([id, v]) => {
                const r = resident.get(id);
                return (
                  <tr key={id} className="border-t border-zinc-100">
                    <td className="py-1.5"><Link className="text-blue-700 hover:underline" href={`/o/${slug}/residents/${id}`}>{r?.full_name ?? "Resident"}</Link> <span className="text-xs text-zinc-400">{r?.code}</span></td>
                    <td>{r ? buildingName.get(r.building_id) : ""}</td>
                    <td>{formatDate(v.oldest)}</td>
                    <td className="text-right font-medium text-red-700">{formatMoney(v.overdue, cur)}</td>
                    <td className="text-right">{formatMoney(v.owed, cur)}</td>
                    <td className="pl-3 text-right print:hidden">
                      {(() => {
                        const link = r ? whatsappLink(r.phone, reminderMessage({ residentName: r.full_name, orgName: org.name, buildingName: buildingName.get(r.building_id), amountText: formatMoney(v.overdue, cur), oldestDueText: formatDate(v.oldest) })) : null;
                        return link
                          ? <a href={link} target="_blank" rel="noreferrer" className="text-xs text-green-700 underline" aria-label={`Remind ${r?.full_name} on WhatsApp`}>WhatsApp</a>
                          : <span className="text-xs text-zinc-400" title="No valid phone number">no phone</span>;
                      })()}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="mt-6 rounded-2xl border border-zinc-200/90 bg-white p-5 shadow-card sm:p-6">
        <h2 className="text-base font-semibold">Fee plans</h2>
        <p className="mb-2 text-sm text-zinc-600">Templates you assign to residents. Changing a plan later never changes fees already assigned.</p>
        <ul className="divide-y divide-zinc-100">
          {(plansRes.data ?? []).length === 0 ? <li className="py-2 text-sm text-zinc-400">No plans yet. You can also assign one-off custom fees directly on a resident.</li> : null}
          {(plansRes.data ?? []).map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-3 py-2">
              <span className="min-w-48 font-medium">{p.name}</span>
              <span className="text-sm">{formatMoney(p.amount, cur)}{p.period_months ? ` every ${p.period_months} month${p.period_months > 1 ? "s" : ""}` : " one-time"}</span>
              <span className="text-xs text-zinc-500">{p.service} · {p.building_id ? buildingName.get(p.building_id) : "all buildings"}</span>
              {canManage ? (
                <ActionForm action={archiveFeePlan} hidden={{ slug, id: p.id }} className="ml-auto">
                  <SmallButton danger confirm={`Remove plan "${p.name}"? Fees already assigned are not changed.`}>Remove</SmallButton>
                </ActionForm>
              ) : null}
            </li>
          ))}
        </ul>
        {canManage ? (
          <ActionForm action={createFeePlan} hidden={{ slug }} className="mt-3 space-y-3 border-t border-zinc-100 pt-3">
            <div className="grid gap-3 sm:grid-cols-4">
              <Field label="Plan name" name="name" required placeholder="e.g. Yearly hostel fee" />
              <Field label={`Amount (${cur})`} name="amount" inputMode="decimal" required />
              <Select label="Repeats" name="period" defaultValue="12">
                <option value="once">One time</option><option value="1">Every month</option><option value="3">Every 3 months</option>
                <option value="6">Every 6 months (semester)</option><option value="12">Every year</option><option value="custom">Every N months…</option>
              </Select>
              <Field label="If custom: months" name="customMonths" type="number" min={1} max={60} />
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Select label="For" name="service" defaultValue="stay"><option value="stay">Accommodation</option><option value="food">Food</option><option value="other">Other</option></Select>
              <Select label="Available in" name="buildingId" defaultValue="">
                <option value="">All buildings</option>
                {(buildingsRes.data ?? []).map((b) => <option key={b.id} value={b.id}>{b.name} only</option>)}
              </Select>
            </div>
            <SubmitButton>Create plan</SubmitButton>
          </ActionForm>
        ) : null}
      </section>
    </>
  );
}

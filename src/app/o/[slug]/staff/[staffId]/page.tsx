import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { ActionForm, Field, Select, SmallButton, SubmitButton } from "@/components/ui";
import { formatDate, formatMoney, todayIn } from "@/lib/format";
import { addPayRate, paySalary, recordStaffAdvance, reverseSalary, updateStaffProfile } from "@/features/staff/actions";

const METHOD_LABEL: Record<string, string> = {
  cash: "Cash", upi: "UPI", bank_transfer: "Bank transfer", card: "Card", cheque: "Cheque", other: "Other",
};

export default async function StaffDetailPage({ params }: { params: Promise<{ slug: string; staffId: string }> }) {
  const { slug, staffId } = await params;
  if (!z.string().uuid().safeParse(staffId).success) notFound();

  const { org, can } = await getOrgContext(slug);
  if (!(await can("staff.view"))) redirect(`/o/${slug}`);
  const canManage = await can("staff.manage");
  const today = todayIn(org.timezone);

  const supabase = await createClient();
  const [staffRes, summaryRes, buildingsRes, assignedRes, ratesRes, salariesRes, advancesRes] = await Promise.all([
    supabase.from("staff").select("*").eq("id", staffId).eq("organization_id", org.id).is("archived_at", null).maybeSingle(),
    supabase.from("staff_summary").select("current_salary, advance_balance").eq("staff_id", staffId).maybeSingle(),
    supabase.from("buildings").select("id, name").eq("organization_id", org.id).is("archived_at", null).order("name"),
    supabase.from("staff_buildings").select("building_id").eq("staff_id", staffId),
    supabase.from("staff_pay_rates").select("*").eq("staff_id", staffId).order("effective_from", { ascending: false }),
    supabase.from("salary_payments").select("*").eq("staff_id", staffId).order("salary_month", { ascending: false }).order("created_at", { ascending: false }),
    supabase.from("staff_advances").select("*").eq("staff_id", staffId).order("txn_date", { ascending: false }).order("created_at", { ascending: false }),
  ]);

  const member = staffRes.data;
  if (!member) notFound();

  const currentSalary = Number(summaryRes.data?.current_salary ?? 0);
  const advanceBalance = Number(summaryRes.data?.advance_balance ?? 0);
  const buildings = buildingsRes.data ?? [];
  const assignedIds = new Set((assignedRes.data ?? []).map((b) => b.building_id));
  const rates = ratesRes.data ?? [];
  const salaries = salariesRes.data ?? [];
  const reversedSalaryIds = new Set(salaries.filter((s) => s.reversed_at).map((s) => s.id));
  const advances = advancesRes.data ?? [];
  const hidden = { slug, staffId };

  return (
    <>
      <Link href={`/o/${slug}/staff`} className="text-sm text-blue-700 hover:underline">← All staff</Link>

      <div className="mt-2 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {member.full_name}
            {member.status === "left" ? <span className="ml-2 rounded bg-zinc-200 px-2 py-0.5 text-sm font-normal">Left</span> : null}
          </h1>
          <p className="text-sm text-zinc-600">
            {member.job_title}
            {member.phone ? ` · ${member.phone}` : ""}
            {` · Joined ${formatDate(member.joining_date)}`}
            {member.leaving_date ? ` · Left ${formatDate(member.leaving_date)}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap gap-6 text-right">
          <div>
            <div className="text-xs uppercase text-zinc-500">Current monthly salary</div>
            <div className="text-xl font-semibold">{formatMoney(currentSalary, org.currency)}</div>
          </div>
          <div>
            <div className="text-xs uppercase text-zinc-500">Advance balance</div>
            <div className="text-xl font-semibold">{formatMoney(advanceBalance, org.currency)}</div>
          </div>
        </div>
      </div>

      {/* ---------------- Salary payments ---------------- */}
      <section className="mt-6 rounded-xl border border-zinc-200 bg-white shadow-card p-4">
        <h2 className="text-base font-semibold">Salary payments</h2>
        {canManage ? (
          <ActionForm action={paySalary} hidden={hidden} className="mt-3 space-y-3 rounded border border-zinc-200 p-3">
            <p className="text-sm font-medium">Pay salary for a month</p>
            <div className="grid gap-3 sm:grid-cols-4">
              <Field label="Month" name="month" type="month" defaultValue={today.slice(0, 7)} required />
              <Field label={`Gross (${org.currency})`} name="gross" inputMode="decimal" defaultValue={String(currentSalary)} required />
              <Field label="Deductions" name="deductions" inputMode="decimal" defaultValue="0" />
              <Field label="Advance recovery" name="advanceRecovered" inputMode="decimal" defaultValue="0" hint={`Max ${formatMoney(advanceBalance, org.currency)}`} />
            </div>
            <div className="grid gap-3 sm:grid-cols-4">
              <Select label="Method" name="method" defaultValue="bank_transfer">
                {Object.entries(METHOD_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </Select>
              <Field label="Paid on" name="paidOn" type="date" defaultValue={today} required />
              <Field label="Reference" name="reference" />
              <Field label="Note (optional)" name="note" />
            </div>
            <SubmitButton pendingText="Recording…">Record salary</SubmitButton>
          </ActionForm>
        ) : null}

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-200 text-xs uppercase text-zinc-500">
              <tr>
                <th className="py-1">Month</th>
                <th>Paid on</th>
                <th>Method</th>
                <th className="text-right">Gross</th>
                <th className="text-right">Deductions</th>
                <th className="text-right">Adv. rec.</th>
                <th className="text-right">Net paid</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {salaries.length === 0 ? <tr><td colSpan={8} className="py-4 text-center text-zinc-400">No salary payments yet.</td></tr> : null}
              {salaries.map((p) => (
                <tr key={p.id} className="border-t border-zinc-100 align-top">
                  <td className="py-1.5">
                    {p.salary_month.slice(0, 7)}
                    {p.reversed_at ? <span className="ml-2 rounded bg-red-50 px-1.5 py-0.5 text-xs text-red-700">Reversed: {p.reverse_reason}</span> : null}
                  </td>
                  <td>{formatDate(p.paid_on)}</td>
                  <td>{METHOD_LABEL[p.method]}{p.reference ? <span className="text-xs text-zinc-500"> · {p.reference}</span> : null}</td>
                  <td className="text-right">{formatMoney(p.gross_amount, org.currency)}</td>
                  <td className="text-right">{formatMoney(p.deductions, org.currency)}</td>
                  <td className="text-right">{formatMoney(p.advance_recovered, org.currency)}</td>
                  <td className={`text-right font-medium ${p.reversed_at ? "text-zinc-400 line-through" : ""}`}>
                    {formatMoney(p.net_amount, org.currency)}
                  </td>
                  <td className="pl-3 text-right">
                    {canManage && !p.reversed_at ? (
                      <details className="text-xs">
                        <summary className="cursor-pointer text-zinc-500">Reverse</summary>
                        <ActionForm action={reverseSalary} hidden={{ slug, salaryId: p.id }} className="mt-1 flex items-end gap-1">
                          <input name="reason" placeholder="Reason (required)" aria-label="Reason" className="w-40 rounded border border-zinc-300 px-2 py-1" />
                          <SmallButton danger confirm="Reverse this salary payment? Totals and any advance recovery will be undone.">Reverse</SmallButton>
                        </ActionForm>
                      </details>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* ---------------- Advances & Pay rates ---------------- */}
      <div className="mt-6 grid gap-6 md:grid-cols-2">
        <section className="rounded-xl border border-zinc-200 bg-white shadow-card p-4">
          <h2 className="text-base font-semibold">Advances</h2>
          <p className="mt-1 text-sm text-zinc-600">Current balance: <b>{formatMoney(advanceBalance, org.currency)}</b></p>
          {advances.length > 0 ? (
            <ul className="mt-3 divide-y divide-zinc-100 text-sm">
              {advances.map((a) => {
                const ignored = Boolean(a.salary_payment_id && reversedSalaryIds.has(a.salary_payment_id));
                return (
                  <li key={a.id} className={`py-1.5 ${ignored ? "text-zinc-400 line-through" : ""}`}>
                    {formatDate(a.txn_date)} · {a.kind === "given" ? "Advance given" : a.kind === "recovery" ? "Recovered" : "Adjustment"} {formatMoney(a.amount, org.currency)}
                    {a.note ? <span className="text-xs text-zinc-500"> · {a.note}</span> : null}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-zinc-400">No advance transactions.</p>
          )}
          {canManage ? (
            <ActionForm action={recordStaffAdvance} hidden={hidden} className="mt-3 space-y-2 border-t border-zinc-100 pt-3">
              <div className="grid gap-2 sm:grid-cols-2">
                <Select label="Entry" name="kind" defaultValue="given">
                  <option value="given">Give advance</option>
                  <option value="recovery">Direct repayment</option>
                  <option value="adjustment">Write-off / adjustment</option>
                </Select>
                <Field label="Amount" name="amount" inputMode="decimal" required />
              </div>
              <div className="grid gap-2 sm:grid-cols-3">
                <Select label="Method" name="method" defaultValue="cash">
                  {Object.entries(METHOD_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </Select>
                <Field label="Date" name="date" type="date" defaultValue={today} required />
                <Field label="Note" name="note" />
              </div>
              <SubmitButton pendingText="Saving…">Save advance entry</SubmitButton>
            </ActionForm>
          ) : null}
        </section>

        <section className="rounded-xl border border-zinc-200 bg-white shadow-card p-4">
          <h2 className="text-base font-semibold">Pay rate history</h2>
          <p className="mt-1 text-xs text-zinc-500">Adding a raise never rewrites past salary payments.</p>
          <ul className="mt-3 divide-y divide-zinc-100 text-sm">
            {rates.map((r) => (
              <li key={r.id} className="flex items-center justify-between py-1.5">
                <span>
                  <b>{formatMoney(r.monthly_salary, org.currency)}</b> / mo
                  {r.note ? <span className="ml-2 text-xs text-zinc-500">{r.note}</span> : null}
                </span>
                <span className="text-xs text-zinc-500">from {formatDate(r.effective_from)}</span>
              </li>
            ))}
          </ul>
          {canManage ? (
            <ActionForm action={addPayRate} hidden={hidden} className="mt-3 space-y-2 border-t border-zinc-100 pt-3">
              <div className="grid gap-2 sm:grid-cols-2">
                <Field label="New monthly salary" name="monthlySalary" inputMode="decimal" required />
                <Field label="Effective from" name="effectiveFrom" type="date" defaultValue={today} required />
              </div>
              <Field label="Note (optional)" name="note" placeholder="e.g. Annual increment" />
              <SubmitButton pendingText="Saving…">Add pay rate</SubmitButton>
            </ActionForm>
          ) : null}
        </section>
      </div>

      {/* ---------------- Edit profile ---------------- */}
      {canManage ? (
        <section className="mt-6 rounded-xl border border-zinc-200 bg-white shadow-card p-4">
          <details>
            <summary className="cursor-pointer font-medium">Edit staff profile &amp; buildings</summary>
            <ActionForm action={updateStaffProfile} hidden={hidden} className="mt-3 space-y-3">
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Full name" name="fullName" defaultValue={member.full_name} required />
                <Field label="Job title" name="jobTitle" defaultValue={member.job_title} required />
                <Field label="Phone" name="phone" defaultValue={member.phone ?? ""} inputMode="tel" />
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Joining date" name="joiningDate" type="date" defaultValue={member.joining_date} required />
                <Select label="Status" name="status" defaultValue={member.status}>
                  <option value="active">Active</option>
                  <option value="left">Left</option>
                </Select>
                <Field label="Leaving date (if left)" name="leavingDate" type="date" defaultValue={member.leaving_date ?? ""} />
              </div>
              {buildings.length > 0 ? (
                <div>
                  <p className="mb-1 text-sm font-medium text-zinc-700">Buildings (leave unticked for all buildings)</p>
                  <div className="flex flex-wrap gap-x-4 gap-y-1">
                    {buildings.map((b) => (
                      <label key={b.id} className="flex items-center gap-1.5 text-sm">
                        <input type="checkbox" name="buildingIds" value={b.id} defaultChecked={assignedIds.has(b.id)} />
                        {b.name}
                      </label>
                    ))}
                  </div>
                </div>
              ) : null}
              <Field label="Notes" name="notes" defaultValue={member.notes ?? ""} />
              <SubmitButton pendingText="Saving…">Save profile</SubmitButton>
            </ActionForm>
          </details>
        </section>
      ) : null}
    </>
  );
}

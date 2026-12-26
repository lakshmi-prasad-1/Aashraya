import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { ActionForm, Field, PhoneField, Select, SmallButton, SubmitButton } from "@/components/ui";
import { Card, EmptyState, PageHeader, SectionTitle, StatCard, TableCard, th, td } from "@/components/kit";
import { formatDate, formatMoney, formatMonth, todayIn } from "@/lib/format";
import { addPayRate, paySalary, recordStaffAdvance, reverseSalary, updateStaffProfile } from "@/features/staff/actions";

export const metadata = { title: "Staff member" };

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
    supabase
      .from("staff")
      .select("id, full_name, job_title, phone, status, joining_date, leaving_date, notes")
      .eq("id", staffId).eq("organization_id", org.id).is("archived_at", null).maybeSingle(),
    supabase.from("staff_summary").select("current_salary, advance_balance").eq("staff_id", staffId).maybeSingle(),
    supabase.from("buildings").select("id, name").eq("organization_id", org.id).is("archived_at", null).order("name"),
    supabase.from("staff_buildings").select("building_id").eq("staff_id", staffId),
    supabase.from("staff_pay_rates").select("id, monthly_salary, note, effective_from").eq("staff_id", staffId).order("effective_from", { ascending: false }).limit(50),
    supabase
      .from("salary_payments")
      .select("id, salary_month, paid_on, method, reference, gross_amount, deductions, advance_recovered, net_amount, reversed_at, reverse_reason")
      .eq("staff_id", staffId).order("salary_month", { ascending: false }).order("created_at", { ascending: false }).limit(100),
    supabase
      .from("staff_advances")
      .select("id, txn_date, kind, amount, note, salary_payment_id")
      .eq("staff_id", staffId).order("txn_date", { ascending: false }).order("created_at", { ascending: false }).limit(100),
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
      <PageHeader
        title={member.full_name}
        back={{ href: `/o/${slug}/staff`, label: "All staff" }}
        subtitle={
          <>
            {member.job_title}
            {member.phone ? <> · <a href={`tel:${member.phone}`} className="text-blue-700 hover:underline">{member.phone}</a></> : null}
            {` · Joined ${formatDate(member.joining_date)}`}
            {member.status === "left" ? ` · Left${member.leaving_date ? ` ${formatDate(member.leaving_date)}` : ""}` : ""}
          </>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2">
        <StatCard icon="rupee" label="Monthly salary" value={formatMoney(currentSalary, org.currency)} />
        <StatCard icon="wallet" label="Advance balance" value={formatMoney(advanceBalance, org.currency)} />
      </div>

      {/* ---------------- Salary payments ---------------- */}
      <SectionTitle>Salary payments</SectionTitle>
      {canManage ? (
        <Card className="mb-4">
          <ActionForm action={paySalary} hidden={hidden} className="space-y-3">
            <p className="text-sm font-medium text-zinc-800">Pay salary for a month</p>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="Month" name="month" type="month" defaultValue={today.slice(0, 7)} required />
              <Field label="Salary" name="gross" inputMode="decimal" defaultValue={String(currentSalary)} required />
              <Field label="Deductions" name="deductions" inputMode="decimal" defaultValue="0" />
              <Field label="Advance recovery" name="advanceRecovered" inputMode="decimal" defaultValue="0" hint={`Up to ${formatMoney(advanceBalance, org.currency)}`} />
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Select label="Paid by" name="method" defaultValue="bank_transfer">
                {Object.entries(METHOD_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </Select>
              <Field label="Paid on" name="paidOn" type="date" defaultValue={today} required />
              <Field label="Reference" name="reference" optional />
              <Field label="Note" name="note" optional />
            </div>
            <SubmitButton pendingText="Saving…">Record salary</SubmitButton>
          </ActionForm>
        </Card>
      ) : null}

      {salaries.length === 0 ? (
        <EmptyState icon="wallet" title="No salary payments yet" />
      ) : (
        <TableCard>
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-200">
              <tr>
                <th className={th}>Month</th>
                <th className={`${th} hidden sm:table-cell`}>Paid on</th>
                <th className={`${th} hidden md:table-cell`}>Paid by</th>
                <th className={`${th} hidden text-right lg:table-cell`}>Salary</th>
                <th className={`${th} hidden text-right lg:table-cell`}>Deductions</th>
                <th className={`${th} hidden text-right lg:table-cell`}>Advance recovered</th>
                <th className={`${th} text-right`}>Net paid</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {salaries.map((p) => (
                <tr key={p.id} className="align-top">
                  <td className={td}>
                    <div className="font-medium text-zinc-900">{formatMonth(p.salary_month)}</div>
                    {p.reversed_at ? (
                      <div className="text-sm text-zinc-600">
                        Reversed
                        {p.reverse_reason ? <span className="block">{p.reverse_reason}</span> : null}
                      </div>
                    ) : null}
                    {/* Phones show the hidden columns here. */}
                    <div className="text-sm text-zinc-600 lg:hidden">
                      <span className="sm:hidden">{formatDate(p.paid_on)} · </span>
                      <span className="md:hidden">{METHOD_LABEL[p.method] ?? p.method}</span>
                      {p.reference ? <span> · {p.reference}</span> : null}
                      <span className="block">
                        Salary {formatMoney(p.gross_amount, org.currency)} · Deductions {formatMoney(p.deductions, org.currency)} · Advance recovered {formatMoney(p.advance_recovered, org.currency)}
                      </span>
                    </div>
                    {canManage && !p.reversed_at ? (
                      <details className="text-sm">
                        <summary className="inline-flex min-h-10 cursor-pointer items-center font-medium text-zinc-700">Reverse</summary>
                        <ActionForm action={reverseSalary} hidden={{ slug, salaryId: p.id }} className="flex flex-wrap items-end gap-2 pb-2">
                          <input name="reason" placeholder="Reason" aria-label="Reason for reversing" className="min-h-10 w-full max-w-64 border px-3 text-base sm:text-sm" />
                          <SmallButton danger dialog confirm="Reverse this salary payment? Totals and any advance recovery will be undone." dialogTitle="Reverse salary payment" dialogConfirmLabel="Reverse payment">Reverse</SmallButton>
                        </ActionForm>
                      </details>
                    ) : null}
                  </td>
                  <td className={`${td} hidden whitespace-nowrap sm:table-cell`}>{formatDate(p.paid_on)}</td>
                  <td className={`${td} hidden md:table-cell`}>
                    {METHOD_LABEL[p.method] ?? p.method}
                    {p.reference ? <span className="block text-sm text-zinc-600">{p.reference}</span> : null}
                  </td>
                  <td className={`${td} hidden text-right tabular-nums lg:table-cell`}>{formatMoney(p.gross_amount, org.currency)}</td>
                  <td className={`${td} hidden text-right tabular-nums lg:table-cell`}>{formatMoney(p.deductions, org.currency)}</td>
                  <td className={`${td} hidden text-right tabular-nums lg:table-cell`}>{formatMoney(p.advance_recovered, org.currency)}</td>
                  <td className={`${td} whitespace-nowrap text-right font-medium tabular-nums ${p.reversed_at ? "text-zinc-500 line-through" : ""}`}>
                    {formatMoney(p.net_amount, org.currency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableCard>
      )}

      {/* ---------------- Advances & Pay rates ---------------- */}
      <div className="mt-8 grid gap-6 md:grid-cols-2">
        <section>
          <SectionTitle hint={`Balance ${formatMoney(advanceBalance, org.currency)}`}>Advances</SectionTitle>
          <Card>
            {advances.length > 0 ? (
              <ul className="divide-y divide-zinc-100 text-sm">
                {advances.map((a) => {
                  const ignored = Boolean(a.salary_payment_id && reversedSalaryIds.has(a.salary_payment_id));
                  return (
                    <li key={a.id} className={`py-2 first:pt-0 ${ignored ? "text-zinc-500 line-through" : ""}`}>
                      {formatDate(a.txn_date)} · {a.kind === "given" ? "Advance given" : a.kind === "recovery" ? "Recovered" : "Adjustment"} {formatMoney(a.amount, org.currency)}
                      {a.note ? <span className="text-zinc-600"> · {a.note}</span> : null}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-sm text-zinc-600">No advances yet.</p>
            )}
            {canManage ? (
              <ActionForm action={recordStaffAdvance} hidden={hidden} className="mt-4 space-y-3 border-t border-zinc-100 pt-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <Select label="Entry" name="kind" defaultValue="given">
                    <option value="given">Give advance</option>
                    <option value="recovery">Direct repayment</option>
                    <option value="adjustment">Write-off or adjustment</option>
                  </Select>
                  <Field label="Amount" name="amount" inputMode="decimal" required />
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <Select label="Paid by" name="method" defaultValue="cash">
                    {Object.entries(METHOD_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </Select>
                  <Field label="Date" name="date" type="date" defaultValue={today} required />
                  <Field label="Note" name="note" optional />
                </div>
                <SubmitButton pendingText="Saving…">Record advance</SubmitButton>
              </ActionForm>
            ) : null}
          </Card>
        </section>

        <section>
          <SectionTitle hint="A raise never changes past salary payments.">Pay rate history</SectionTitle>
          <Card>
            <ul className="divide-y divide-zinc-100 text-sm">
              {rates.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-x-3 py-2 first:pt-0">
                  <span>
                    <b>{formatMoney(r.monthly_salary, org.currency)}</b> a month
                    {r.note ? <span className="ml-2 text-zinc-600">{r.note}</span> : null}
                  </span>
                  <span className="text-zinc-600">from {formatDate(r.effective_from)}</span>
                </li>
              ))}
            </ul>
            {canManage ? (
              <ActionForm action={addPayRate} hidden={hidden} className="mt-4 space-y-3 border-t border-zinc-100 pt-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="New monthly salary" name="monthlySalary" inputMode="decimal" required />
                  <Field label="Effective from" name="effectiveFrom" type="date" defaultValue={today} required />
                </div>
                <Field label="Note" name="note" optional placeholder="e.g. Annual increment" />
                <SubmitButton pendingText="Saving…">Add pay rate</SubmitButton>
              </ActionForm>
            ) : null}
          </Card>
        </section>
      </div>

      {/* ---------------- Edit profile ---------------- */}
      {canManage ? (
        <div className="mt-8">
          <Card>
            <details>
              <summary className="flex min-h-10 cursor-pointer items-center font-medium text-zinc-900">Edit staff profile and buildings</summary>
              <ActionForm action={updateStaffProfile} hidden={hidden} className="mt-3 space-y-3">
                <div className="grid gap-3 sm:grid-cols-3">
                  <Field label="Full name" name="fullName" defaultValue={member.full_name} required />
                  <Field label="Job title" name="jobTitle" defaultValue={member.job_title} required />
                  <PhoneField label="Phone" name="phone" defaultValue={member.phone ?? ""} optional />
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <Field label="Joining date" name="joiningDate" type="date" defaultValue={member.joining_date} required />
                  <Select label="Status" name="status" defaultValue={member.status}>
                    <option value="active">Active</option>
                    <option value="left">Left</option>
                  </Select>
                  <Field label="Leaving date" name="leavingDate" type="date" defaultValue={member.leaving_date ?? ""} optional />
                </div>
                {buildings.length > 0 ? (
                  <fieldset>
                    <legend className="mb-1 text-sm font-medium text-zinc-700">Buildings (leave unticked for all buildings)</legend>
                    <div className="flex flex-wrap gap-x-2 gap-y-1">
                      {buildings.map((b) => (
                        <label key={b.id} className="flex min-h-10 items-center gap-2 pr-3 text-sm">
                          <input type="checkbox" name="buildingIds" value={b.id} defaultChecked={assignedIds.has(b.id)} className="h-5 w-5" />
                          {b.name}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                ) : null}
                <Field label="Notes" name="notes" defaultValue={member.notes ?? ""} optional />
                <SubmitButton pendingText="Saving…">Save profile</SubmitButton>
              </ActionForm>
            </details>
          </Card>
        </div>
      ) : null}
    </>
  );
}

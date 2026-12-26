import Link from "next/link";
import { redirect } from "next/navigation";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { ActionForm, Field, PhoneField, Select, SubmitButton } from "@/components/ui";
import { Badge, Card, EmptyState, PageHeader, SectionTitle, TableCard, th, td } from "@/components/kit";
import { formatMoney, formatMonth, parseMonth, todayIn } from "@/lib/format";
import { createStaff } from "@/features/staff/actions";
import { BulkPayrollForm } from "./bulk-payroll-form";

export const metadata = { title: "Staff" };

export default async function StaffPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ status?: string; month?: string }>;
}) {
  const { slug } = await params;
  const sp = await searchParams;
  const { org, can } = await getOrgContext(slug);
  if (!(await can("staff.view"))) redirect(`/o/${slug}`);

  const canManage = await can("staff.manage");
  const today = todayIn(org.timezone);
  const month = parseMonth(sp.month, today.slice(0, 7));
  const monthStart = `${month}-01`;
  const statusFilter = sp.status === "left" || sp.status === "all" ? sp.status : "active";

  const supabase = await createClient();
  const [staffRes, buildingsRes, staffBuildingsRes, monthSalariesRes, membersRes] = await Promise.all([
    supabase.from("staff_summary").select("staff_id, full_name, job_title, phone, status, current_salary, advance_balance").eq("organization_id", org.id).order("full_name"),
    supabase.from("buildings").select("id, name").eq("organization_id", org.id).is("archived_at", null).order("name"),
    supabase.from("staff_buildings").select("staff_id, building_id").eq("organization_id", org.id),
    supabase
      .from("salary_payments")
      .select("id, staff_id, net_amount")
      .eq("organization_id", org.id)
      .eq("salary_month", monthStart)
      .is("reversed_at", null),
    canManage
      ? supabase.from("org_members").select("profile_id, profiles(id, full_name, login_id)").eq("organization_id", org.id).eq("status", "active")
      : Promise.resolve({ data: [] }),
  ]);
  if (staffRes.error) console.error("staff list failed", staffRes.error);

  const allStaff = staffRes.data ?? [];
  const buildings = buildingsRes.data ?? [];
  const buildingName = new Map(buildings.map((b) => [b.id, b.name]));
  const staffBuildingMap = new Map<string, string[]>();
  for (const sb of staffBuildingsRes.data ?? []) {
    const list = staffBuildingMap.get(sb.staff_id) ?? [];
    const name = buildingName.get(sb.building_id);
    if (name) list.push(name);
    staffBuildingMap.set(sb.staff_id, list);
  }
  const paidThisMonth = new Map((monthSalariesRes.data ?? []).map((p) => [p.staff_id, Number(p.net_amount)]));

  const shown = allStaff.filter((s) => (statusFilter === "all" ? true : s.status === statusFilter));
  const activeUnpaid = allStaff
    .filter((s) => s.status === "active" && s.staff_id && !paidThisMonth.has(s.staff_id))
    .map((s) => ({
      staffId: s.staff_id!,
      fullName: s.full_name ?? "Staff",
      jobTitle: s.job_title ?? "",
      gross: Number(s.current_salary ?? 0),
      advanceBalance: Number(s.advance_balance ?? 0),
    }));

  const logins = (membersRes.data ?? [])
    .map((m) => (Array.isArray(m.profiles) ? m.profiles[0] : m.profiles))
    .filter((p): p is { id: string; full_name: string; login_id: string } => Boolean(p));

  const tab = (value: string, label: string) => {
    const qs = new URLSearchParams();
    if (value !== "active") qs.set("status", value);
    if (month !== today.slice(0, 7)) qs.set("month", month);
    const href = qs.toString() ? `/o/${slug}/staff?${qs.toString()}` : `/o/${slug}/staff`;
    const on = statusFilter === value;
    return (
      <Link
        href={href}
        aria-current={on ? "true" : undefined}
        className={`inline-flex min-h-10 items-center rounded-lg border px-4 text-sm font-semibold ${on ? "border-blue-700 bg-blue-700 text-white" : "border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-50"}`}
      >
        {label}
      </Link>
    );
  };

  return (
    <>
      <PageHeader
        title="Staff"
        subtitle="Staff, salaries and advances"
        actions={
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Show staff">
            {tab("active", "Active")}
            {tab("left", "Left")}
            {tab("all", "All")}
          </div>
        }
      />

      {canManage ? (
        <Card>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="font-display text-xl font-medium tracking-tight text-zinc-900">Pay this month&apos;s salaries</h2>
              <p className="mt-1 text-sm text-zinc-600">Salaries paid here are added to Expenses.</p>
            </div>
            <form className="flex flex-wrap items-end gap-2 text-sm">
              {statusFilter !== "active" ? <input type="hidden" name="status" value={statusFilter} /> : null}
              <label className="block">
                <span className="mb-1 block font-medium text-zinc-700">Month</span>
                <input name="month" type="month" defaultValue={month} className="min-h-12 border bg-white px-3.5 py-3 text-base sm:text-sm" />
              </label>
              <button className="inline-flex min-h-12 items-center justify-center rounded-lg border border-zinc-300 bg-white px-5 text-sm font-semibold text-zinc-800 hover:border-zinc-400 hover:bg-zinc-50">Show</button>
            </form>
          </div>
          <BulkPayrollForm key={month} slug={slug} orgId={org.id} month={month} today={today} currency={org.currency} candidates={activeUnpaid} />
        </Card>
      ) : null}

      <SectionTitle>{statusFilter === "left" ? "Staff who left" : statusFilter === "all" ? "All staff" : "Active staff"}</SectionTitle>
      {shown.length === 0 ? (
        <EmptyState icon="users" title="No staff members">{statusFilter === "active" ? "Add your first staff member below." : "Nobody matches this filter."}</EmptyState>
      ) : (
        <TableCard>
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-200">
              <tr>
                <th className={th}>Name</th>
                <th className={`${th} hidden sm:table-cell`}>Role</th>
                <th className={`${th} hidden lg:table-cell`}>Buildings</th>
                <th className={`${th} text-right`}>Salary</th>
                <th className={`${th} hidden text-right md:table-cell`}>Advance balance</th>
                <th className={`${th} hidden sm:table-cell`}>{formatMonth(month)}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {shown.map((s) => {
                const sid = s.staff_id!;
                const bNames = staffBuildingMap.get(sid) ?? [];
                const paidAmt = paidThisMonth.get(sid);
                const advance = Number(s.advance_balance ?? 0);
                const monthStatus =
                  paidAmt !== undefined ? <Badge tone="good">Paid {formatMoney(paidAmt, org.currency)}</Badge> : <Badge tone="neutral">Unpaid</Badge>;
                return (
                  <tr key={sid} className="hover:bg-zinc-50">
                    <td className={td}>
                      <Link href={`/o/${slug}/staff/${sid}`} className="inline-flex min-h-10 items-center font-medium text-blue-700 hover:underline">
                        {s.full_name}
                      </Link>
                      {s.phone ? <a href={`tel:${s.phone}`} className="block text-sm text-zinc-600">{s.phone}</a> : null}
                      {/* Phones show the hidden columns here. */}
                      <div className="text-sm text-zinc-600 sm:hidden">
                        {s.job_title}
                        {s.status === "left" ? " · Left" : ""}
                        {advance > 0 ? ` · Advance ${formatMoney(advance, org.currency)}` : ""}
                      </div>
                      <div className="mt-1 sm:hidden">{monthStatus}</div>
                    </td>
                    <td className={`${td} hidden sm:table-cell`}>
                      {s.job_title}
                      {s.status === "left" ? <span className="ml-2 text-sm text-zinc-600">Left</span> : null}
                    </td>
                    <td className={`${td} hidden text-zinc-600 lg:table-cell`}>{bNames.length ? bNames.join(", ") : "All buildings"}</td>
                    <td className={`${td} text-right font-medium tabular-nums`}>{formatMoney(s.current_salary, org.currency)}</td>
                    <td className={`${td} hidden text-right tabular-nums md:table-cell`}>{advance > 0 ? formatMoney(advance, org.currency) : "None"}</td>
                    <td className={`${td} hidden sm:table-cell`}>{monthStatus}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableCard>
      )}

      {canManage ? (
        <>
          <SectionTitle>Add staff member</SectionTitle>
          <Card>
            <ActionForm action={createStaff} hidden={{ slug, orgId: org.id }} className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Full name" name="fullName" required />
                <Field label="Job title" name="jobTitle" required placeholder="e.g. Warden, Cook, Cleaner" />
                <PhoneField label="Phone" name="phone" optional />
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Joining date" name="joiningDate" type="date" defaultValue={today} required />
                <Field label="Monthly salary" name="monthlySalary" inputMode="decimal" required placeholder="e.g. 12000" />
                <Select label="Linked login" name="profileId" defaultValue="" optional>
                  <option value="">No login linked</option>
                  {logins.map((l) => (
                    <option key={l.id} value={l.id}>{l.full_name} ({l.login_id})</option>
                  ))}
                </Select>
              </div>
              {buildings.length > 0 ? (
                <fieldset>
                  <legend className="mb-1 text-sm font-medium text-zinc-700">Buildings they work in (leave unticked for all buildings)</legend>
                  <div className="flex flex-wrap gap-x-2 gap-y-1">
                    {buildings.map((b) => (
                      <label key={b.id} className="flex min-h-10 items-center gap-2 pr-3 text-sm">
                        <input type="checkbox" name="buildingIds" value={b.id} className="h-5 w-5" />
                        {b.name}
                      </label>
                    ))}
                  </div>
                </fieldset>
              ) : null}
              <Field label="Notes" name="notes" optional />
              <SubmitButton pendingText="Saving…">Add staff member</SubmitButton>
            </ActionForm>
          </Card>
        </>
      ) : null}
    </>
  );
}

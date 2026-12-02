import Link from "next/link";
import { redirect } from "next/navigation";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { ActionForm, Field, Select, SubmitButton } from "@/components/ui";
import { formatMoney, todayIn } from "@/lib/format";
import { createStaff } from "@/features/staff/actions";
import { BulkPayrollForm } from "./bulk-payroll-form";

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
  const month = /^\d{4}-\d{2}$/.test(sp.month ?? "") ? sp.month! : today.slice(0, 7);
  const monthStart = `${month}-01`;
  const statusFilter = sp.status === "left" || sp.status === "all" ? sp.status : "active";

  const supabase = await createClient();
  const [staffRes, buildingsRes, staffBuildingsRes, monthSalariesRes, membersRes] = await Promise.all([
    supabase.from("staff_summary").select("*").eq("organization_id", org.id).order("full_name"),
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
    return (
      <Link
        href={href}
        className={`rounded-lg px-3 py-1.5 text-sm ${statusFilter === value ? "bg-blue-600 text-white" : "bg-white text-zinc-700 border border-zinc-300"}`}
      >
        {label}
      </Link>
    );
  };

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Staff &amp; salaries</h1>
          <p className="text-sm text-zinc-500">Manage staff profiles, pay rates, advances, and monthly payroll.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {tab("active", "Active")}
          {tab("left", "Left")}
          {tab("all", "All")}
        </div>
      </div>

      {canManage ? (
        <section className="mt-6 rounded-xl border border-zinc-200 bg-white shadow-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold">Pay this month&apos;s salaries</h2>
              <p className="text-xs text-zinc-500">Salaries paid here count automatically in Expenses without double entry.</p>
            </div>
            <form className="flex items-center gap-2 text-sm">
              {statusFilter !== "active" ? <input type="hidden" name="status" value={statusFilter} /> : null}
              <label className="flex items-center gap-2">
                <span className="text-zinc-600">Month</span>
                <input name="month" type="month" defaultValue={month} className="rounded border border-zinc-300 px-2 py-1" />
              </label>
              <button className="rounded border border-zinc-300 px-2.5 py-1 hover:bg-zinc-50">Go</button>
            </form>
          </div>
          <BulkPayrollForm slug={slug} orgId={org.id} month={month} today={today} currency={org.currency} candidates={activeUnpaid} />
        </section>
      ) : null}

      <section className="mt-6 overflow-x-auto rounded-xl border border-zinc-200 bg-white shadow-card">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-zinc-200 bg-zinc-50 text-xs uppercase text-zinc-500">
            <tr>
              <th className="px-4 py-2">Name</th>
              <th className="px-4 py-2">Role</th>
              <th className="px-4 py-2">Buildings</th>
              <th className="px-4 py-2 text-right">Monthly salary</th>
              <th className="px-4 py-2 text-right">Advance bal.</th>
              <th className="px-4 py-2">{month} status</th>
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 ? (
              <tr><td colSpan={6} className="px-4 py-8 text-center text-zinc-500">No staff members yet.</td></tr>
            ) : null}
            {shown.map((s) => {
              const sid = s.staff_id!;
              const bNames = staffBuildingMap.get(sid) ?? [];
              const paidAmt = paidThisMonth.get(sid);
              return (
                <tr key={sid} className="border-b border-zinc-100 last:border-0 hover:bg-zinc-50">
                  <td className="px-4 py-2">
                    <Link href={`/o/${slug}/staff/${sid}`} className="font-medium text-blue-700 hover:underline">
                      {s.full_name}
                    </Link>
                    {s.phone ? <span className="block text-xs text-zinc-500">{s.phone}</span> : null}
                  </td>
                  <td className="px-4 py-2">
                    {s.job_title}
                    {s.status === "left" ? <span className="ml-2 rounded bg-zinc-100 px-1.5 py-0.5 text-xs text-zinc-600">Left</span> : null}
                  </td>
                  <td className="px-4 py-2 text-zinc-600">{bNames.length ? bNames.join(", ") : "All buildings"}</td>
                  <td className="px-4 py-2 text-right font-medium">{formatMoney(s.current_salary, org.currency)}</td>
                  <td className="px-4 py-2 text-right">{Number(s.advance_balance ?? 0) > 0 ? formatMoney(s.advance_balance, org.currency) : "—"}</td>
                  <td className="px-4 py-2">
                    {paidAmt !== undefined ? (
                      <span className="rounded bg-green-50 px-2 py-0.5 text-xs text-green-800">Paid {formatMoney(paidAmt, org.currency)}</span>
                    ) : (
                      <span className="rounded bg-zinc-100 px-2 py-0.5 text-xs text-zinc-600">Unpaid</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      {canManage ? (
        <section className="mt-8 rounded-xl border border-zinc-200 bg-white shadow-card p-4">
          <h2 className="mb-3 font-medium">Add staff member</h2>
          <ActionForm action={createStaff} hidden={{ slug, orgId: org.id }} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Full name" name="fullName" required />
              <Field label="Job title" name="jobTitle" required placeholder="e.g. Warden, Cook, Cleaner" />
              <Field label="Phone (optional)" name="phone" inputMode="tel" />
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Joining date" name="joiningDate" type="date" defaultValue={today} required />
              <Field label={`Monthly salary (${org.currency})`} name="monthlySalary" inputMode="decimal" required placeholder="e.g. 12000" />
              <Select label="Linked login (optional)" name="profileId" defaultValue="">
                <option value="">No login linked</option>
                {logins.map((l) => (
                  <option key={l.id} value={l.id}>{l.full_name} ({l.login_id})</option>
                ))}
              </Select>
            </div>
            {buildings.length > 0 ? (
              <div>
                <p className="mb-1 text-sm font-medium text-zinc-700">Buildings they work in (leave unticked for all buildings)</p>
                <div className="flex flex-wrap gap-x-4 gap-y-1">
                  {buildings.map((b) => (
                    <label key={b.id} className="flex items-center gap-1.5 text-sm">
                      <input type="checkbox" name="buildingIds" value={b.id} />
                      {b.name}
                    </label>
                  ))}
                </div>
              </div>
            ) : null}
            <Field label="Notes (optional)" name="notes" />
            <SubmitButton pendingText="Saving…">Add staff member</SubmitButton>
          </ActionForm>
        </section>
      ) : null}
    </>
  );
}

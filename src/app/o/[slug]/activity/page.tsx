import Link from "next/link";
import { notFound } from "next/navigation";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { formatDate, formatMoney, formatMonth, formatTimestamp } from "@/lib/format";
import { EmptyState, PageHeader, TableCard, td, th } from "@/components/kit";

export const metadata = { title: "Activity" };

const PAGE = 50;
// Only entries we can describe in plain words are listed. Side effects of another entry (a payment already shows its
// allocations, a fee its generated dues) are left out so the log stays readable.
const GROUPS: Record<string, { label: string; tables: string[] }> = {
  money: { label: "Money", tables: ["payments", "fee_adjustments", "deposit_transactions", "resident_fee_assignments"] },
  people: { label: "Residents", tables: ["residents", "stays"] },
  staff: { label: "Staff and expenses", tables: ["staff", "staff_pay_rates", "salary_payments", "staff_advances", "expenses", "recurring_expenses"] },
  access: { label: "Team and access", tables: ["org_members", "building_access"] },
  files: { label: "Files", tables: ["attachments"] },
};
const ALL_TABLES = Object.values(GROUPS).flatMap((g) => g.tables);

type Row = { id: number; table_name: string; action: string; actor: string | null; old_data: Record<string, unknown> | null; new_data: Record<string, unknown> | null; at: string; row_id: string | null };

export default async function ActivityPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ group?: string; page?: string }> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const { org, can } = await getOrgContext(slug);
  // Only owners can read the audit trail (the database enforces this too).
  if (!(await can("org.manage"))) notFound();
  const supabase = await createClient();

  const group = sp.group && GROUPS[sp.group] ? sp.group : "";
  const page = Math.max(1, Math.min(2000, Number.parseInt(sp.page ?? "1", 10) || 1));
  // One extra row tells us whether an older page exists, so the database never has to count the whole log.
  const { data, error } = await supabase
    .from("audit_logs")
    .select("id, table_name, action, actor, old_data, new_data, at, row_id")
    .eq("organization_id", org.id)
    .in("table_name", group ? GROUPS[group].tables : ALL_TABLES)
    .order("id", { ascending: false })
    .range((page - 1) * PAGE, page * PAGE);
  if (error) console.error("activity page: could not load audit log", error);
  const fetched = (data ?? []) as unknown as Row[];
  const hasOlder = fetched.length > PAGE;
  const rows = fetched.slice(0, PAGE);

  // who did it, and the residents mentioned
  const actorIds = [...new Set(rows.map((r) => r.actor).filter(Boolean))] as string[];
  const residentIds = [...new Set(rows.flatMap((r) => [r.new_data?.resident_id, r.old_data?.resident_id, r.table_name === "residents" ? r.row_id : null]).filter((x): x is string => typeof x === "string"))];
  const [actors, residents] = await Promise.all([
    actorIds.length ? supabase.from("profiles").select("id, full_name").in("id", actorIds) : Promise.resolve({ data: [] as { id: string; full_name: string }[] }),
    residentIds.length ? supabase.from("residents").select("id, full_name").in("id", residentIds) : Promise.resolve({ data: [] as { id: string; full_name: string }[] }),
  ]);
  const who = new Map((actors.data ?? []).map((a) => [a.id, a.full_name]));
  const res = new Map((residents.data ?? []).map((r) => [r.id, r.full_name]));
  const money = (v: unknown) => formatMoney(Number(v ?? 0), org.currency);

  function describe(r: Row): { text: string; tone: "neutral" | "bad"; link?: string } {
    const n = r.new_data ?? {}, o = r.old_data ?? {};
    const person = (n.resident_id ?? o.resident_id) ? res.get(String(n.resident_id ?? o.resident_id)) ?? "a resident" : "";
    switch (r.table_name) {
      case "payments":
        if (r.action === "INSERT") return { text: `Payment ${n.receipt_no} of ${money(n.amount)} recorded from ${person}`, tone: "neutral", link: `/receipts/${r.row_id}` };
        if (n.reversed_at && !o.reversed_at) return { text: `Payment ${n.receipt_no} of ${money(n.amount)} reversed (${n.reverse_reason}) for ${person}`, tone: "bad", link: `/receipts/${r.row_id}` };
        return { text: `Payment ${n.receipt_no} updated`, tone: "neutral" };
      case "fee_adjustments": return { text: `${String(n.kind)[0].toUpperCase()}${String(n.kind).slice(1)} of ${money(n.amount)} on ${person}'s fee (${n.reason})`, tone: "neutral" };
      case "deposit_transactions": return { text: `Deposit ${n.kind}: ${money(n.amount)} for ${person}`, tone: "neutral" };
      case "resident_fee_assignments": return { text: `${r.action === "INSERT" ? "Fee assigned" : "Fee plan changed"}: ${n.label ?? "fee"} for ${person}`, tone: "neutral" };
      case "residents":
        if (r.action === "INSERT") return { text: `Resident added: ${n.full_name} (${n.code})`, tone: "neutral", link: `/residents/${r.row_id}` };
        if (o.status !== n.status) return { text: `${n.full_name} marked as ${n.status === "left" ? "left" : "staying again"}`, tone: "neutral", link: `/residents/${r.row_id}` };
        return { text: `Details changed for ${n.full_name}`, tone: "neutral", link: `/residents/${r.row_id}` };
      case "stays":
        if (r.action === "INSERT") return { text: `Bed assigned to ${person}`, tone: "neutral" };
        return { text: n.end_date && !o.end_date ? `Stay ended for ${person}` : `Stay updated for ${person}`, tone: "neutral" };
      case "org_members": return { text: r.action === "INSERT" ? "Team member added" : `Team member changed (${n.status})`, tone: "neutral" };
      case "building_access": return { text: r.action === "INSERT" ? "Building access granted" : "Building access removed", tone: "neutral" };
      case "staff": return { text: r.action === "INSERT" ? `Staff member added: ${n.full_name} (${n.job_title})` : n.status !== o.status ? `${n.full_name} marked as ${n.status === "left" ? "left" : "active"}` : `Staff details changed: ${n.full_name}`, tone: "neutral", link: `/staff/${r.row_id}` };
      case "staff_pay_rates": return { text: `Monthly pay set to ${money(n.monthly_salary)} from ${formatDate(String(n.effective_from ?? ""))}`, tone: "neutral" };
      case "salary_payments":
        if (r.action === "INSERT") return { text: `Salary paid: ${money(n.net_amount)} for ${formatMonth(String(n.salary_month ?? ""))}`, tone: "neutral" };
        return { text: n.reversed_at && !o.reversed_at ? `Salary reversed: ${money(n.net_amount)} for ${formatMonth(String(n.salary_month ?? ""))} (${n.reverse_reason})` : "Salary record updated", tone: n.reversed_at ? "bad" : "neutral" };
      case "staff_advances": return { text: `Staff advance ${n.kind}: ${money(n.amount)}`, tone: "neutral" };
      case "expenses":
        if (r.action === "INSERT") return { text: `Expense recorded: ${n.title} ${money(n.amount)}`, tone: "neutral" };
        return { text: n.voided_at && !o.voided_at ? `Expense voided: ${n.title} ${money(n.amount)} (${n.void_reason ?? "no reason"})` : `Expense updated: ${n.title}`, tone: n.voided_at ? "bad" : "neutral" };
      case "recurring_expenses": return { text: `Recurring expense ${r.action === "INSERT" ? "set up" : "changed"}: ${n.title}`, tone: "neutral" };
      case "attachments": return { text: `File ${r.action === "INSERT" ? "uploaded" : n.archived_at ? "removed" : "updated"}: ${n.label ?? ""} ${n.file_name ? `(${n.file_name})` : ""}`, tone: "neutral" };
      default: return { text: `${r.table_name} ${r.action.toLowerCase()}`, tone: "neutral" };
    }
  }

  const href = (g: string, p = 1) => {
    const u = new URLSearchParams();
    if (g) u.set("group", g);
    if (p > 1) u.set("page", String(p));
    return `/o/${slug}/activity${u.size ? `?${u}` : ""}`;
  };
  const pageLink = "inline-flex min-h-10 items-center justify-center rounded-lg border border-zinc-300 bg-white px-4 text-sm font-semibold text-zinc-700 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-800";
  const pageOff = "inline-flex min-h-10 items-center justify-center rounded-lg border border-zinc-200 bg-zinc-50 px-4 text-sm font-medium text-zinc-500";

  return (
    <>
      <PageHeader title="Activity" subtitle="Who did what, and when. Cannot be edited." />
      <nav aria-label="Filter activity" className="mb-4 flex flex-wrap gap-2">
        {[["", "Everything"], ...Object.entries(GROUPS).map(([k, v]) => [k, v.label])].map(([k, label]) => (
          <Link key={k} href={href(k)} aria-current={group === k ? "true" : undefined}
            className={`inline-flex min-h-10 items-center rounded-lg border px-3 text-sm font-medium ${group === k ? "border-blue-700 bg-blue-700 text-white" : "border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-50"}`}>{label}</Link>
        ))}
      </nav>
      {error ? (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800">Could not load the activity log. Please refresh.</p>
      ) : rows.length === 0 ? (
        <EmptyState icon="info" title={page > 1 ? "No older activity" : "No activity yet"}>
          {page > 1 ? "You have reached the end of the log." : "Payments, resident changes and access changes will be listed here."}
        </EmptyState>
      ) : (
        <TableCard>
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-200">
              <tr><th className={th}>When</th><th className={`${th} hidden sm:table-cell`}>Who</th><th className={th}>What happened</th></tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {rows.map((r) => {
                const d = describe(r);
                const actor = r.actor ? who.get(r.actor) ?? "Someone" : "System";
                return (
                  <tr key={r.id} className="align-top">
                    <td className={`${td} whitespace-nowrap text-zinc-600`}>{formatTimestamp(r.at, org.timezone, true)}</td>
                    <td className={`${td} hidden text-zinc-700 sm:table-cell`}>{actor}</td>
                    <td className={`${td} ${d.tone === "bad" ? "text-red-700" : "text-zinc-900"}`}>
                      {d.link ? <Link href={`/o/${slug}${d.link}`} className="hover:text-blue-700 hover:underline">{d.text}</Link> : d.text}
                      <span className="mt-0.5 block text-sm text-zinc-600 sm:hidden">{actor}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableCard>
      )}
      {page > 1 || hasOlder ? (
        <nav aria-label="Pages" className="mt-4 flex items-center justify-between gap-3">
          {page > 1 ? <Link href={href(group, page - 1)} prefetch={false} className={pageLink}>Newer</Link> : <span aria-disabled="true" className={pageOff}>Newer</span>}
          <span className="text-sm text-zinc-600">Page {page}</span>
          {hasOlder ? <Link href={href(group, page + 1)} prefetch={false} className={pageLink}>Older</Link> : <span aria-disabled="true" className={pageOff}>Older</span>}
        </nav>
      ) : null}
    </>
  );
}

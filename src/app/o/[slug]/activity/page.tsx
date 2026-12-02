import Link from "next/link";
import { notFound } from "next/navigation";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { formatMoney, formatTimestamp } from "@/lib/format";
import { Badge, EmptyState, PageHeader, TableCard } from "@/components/kit";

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
const groupOf = (table: string) => Object.entries(GROUPS).find(([, g]) => g.tables.includes(table))?.[1].label ?? "Other";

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
  let q = supabase.from("audit_logs").select("*", { count: "exact" }).eq("organization_id", org.id).order("id", { ascending: false }).range((page - 1) * PAGE, page * PAGE - 1);
  q = q.in("table_name", group ? GROUPS[group].tables : ALL_TABLES);
  const { data, count, error } = await q;
  const rows = (data ?? []) as unknown as Row[];
  const pages = Math.max(1, Math.ceil((count ?? 0) / PAGE));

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

  function describe(r: Row): { text: string; tone: "neutral" | "good" | "warn" | "bad" | "brand"; link?: string } {
    const n = r.new_data ?? {}, o = r.old_data ?? {};
    const person = (n.resident_id ?? o.resident_id) ? res.get(String(n.resident_id ?? o.resident_id)) ?? "a resident" : "";
    switch (r.table_name) {
      case "payments":
        if (r.action === "INSERT") return { text: `Payment ${n.receipt_no} of ${money(n.amount)} recorded from ${person}`, tone: "good", link: `/receipts/${r.row_id}` };
        if (n.reversed_at && !o.reversed_at) return { text: `Payment ${n.receipt_no} of ${money(n.amount)} REVERSED (${n.reverse_reason}) for ${person}`, tone: "bad", link: `/receipts/${r.row_id}` };
        return { text: `Payment ${n.receipt_no} updated`, tone: "neutral" };
      case "fee_adjustments": return { text: `${String(n.kind)[0].toUpperCase()}${String(n.kind).slice(1)} of ${money(n.amount)} on ${person}'s fee (${n.reason})`, tone: n.kind === "penalty" ? "warn" : "brand" };
      case "deposit_transactions": return { text: `Deposit ${n.kind}: ${money(n.amount)} for ${person}`, tone: "neutral" };
      case "resident_fee_assignments": return { text: `${r.action === "INSERT" ? "Fee assigned" : "Fee plan changed"}: ${n.label ?? "fee"} for ${person}`, tone: "neutral" };
      case "residents":
        if (r.action === "INSERT") return { text: `Resident added: ${n.full_name} (${n.code})`, tone: "good", link: `/residents/${r.row_id}` };
        if (o.status !== n.status) return { text: `${n.full_name} marked as ${n.status === "left" ? "left" : "staying again"}`, tone: "warn", link: `/residents/${r.row_id}` };
        return { text: `Details changed for ${n.full_name}`, tone: "neutral", link: `/residents/${r.row_id}` };
      case "stays":
        if (r.action === "INSERT") return { text: `Bed assigned to ${person}`, tone: "neutral" };
        return { text: n.end_date && !o.end_date ? `Stay ended for ${person}` : `Stay updated for ${person}`, tone: "neutral" };
      case "org_members": return { text: r.action === "INSERT" ? "Team member added" : `Team member changed (${n.status})`, tone: "brand" };
      case "building_access": return { text: r.action === "INSERT" ? "Building access granted" : "Building access removed", tone: "brand" };
      case "staff": return { text: r.action === "INSERT" ? `Staff member added: ${n.full_name} (${n.job_title})` : n.status !== o.status ? `${n.full_name} marked as ${n.status === "left" ? "left" : "active"}` : `Staff details changed: ${n.full_name}`, tone: "neutral", link: `/staff/${r.row_id}` };
      case "staff_pay_rates": return { text: `Monthly pay set to ${money(n.monthly_salary)} from ${String(n.effective_from ?? "")}`, tone: "neutral" };
      case "salary_payments":
        if (r.action === "INSERT") return { text: `Salary paid: ${money(n.net_amount)} for ${String(n.salary_month ?? "").slice(0, 7)}`, tone: "good" };
        return { text: n.reversed_at && !o.reversed_at ? `Salary REVERSED: ${money(n.net_amount)} for ${String(n.salary_month ?? "").slice(0, 7)} (${n.reverse_reason})` : "Salary record updated", tone: n.reversed_at ? "bad" : "neutral" };
      case "staff_advances": return { text: `Staff advance ${n.kind}: ${money(n.amount)}`, tone: "neutral" };
      case "expenses":
        if (r.action === "INSERT") return { text: `Expense recorded: ${n.title} ${money(n.amount)}`, tone: "neutral" };
        return { text: n.voided_at && !o.voided_at ? `Expense VOIDED: ${n.title} ${money(n.amount)} (${n.void_reason ?? "no reason"})` : `Expense updated: ${n.title}`, tone: n.voided_at ? "bad" : "neutral" };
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

  return (
    <>
      <PageHeader title="Activity" subtitle="Who did what, and when. This record is written by the database itself and cannot be edited or hidden." />
      <div className="mb-4 flex flex-wrap gap-1 rounded-xl bg-zinc-100 p-1 sm:w-fit">
        {[["", "Everything"], ...Object.entries(GROUPS).map(([k, v]) => [k, v.label])].map(([k, label]) => (
          <Link key={k} href={href(k)} aria-current={group === k ? "true" : undefined}
            className={`rounded-lg px-3 py-1.5 text-sm font-medium ${group === k ? "bg-white text-blue-700 shadow-sm" : "text-zinc-600 hover:text-zinc-900"}`}>{label}</Link>
        ))}
      </div>
      {error ? (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800">Could not load the activity log.</p>
      ) : rows.length === 0 ? (
        <EmptyState icon="info" title="No activity yet">Payments, resident changes and access changes will be listed here.</EmptyState>
      ) : (
        <TableCard>
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-200 bg-zinc-50 text-xs uppercase tracking-wide text-zinc-500">
              <tr><th className="px-4 py-3 font-semibold">When</th><th className="px-4 py-3 font-semibold">Who</th><th className="px-4 py-3 font-semibold">What happened</th></tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {rows.map((r) => {
                const d = describe(r);
                return (
                  <tr key={r.id}>
                    <td className="whitespace-nowrap px-4 py-3 text-zinc-500">{formatTimestamp(r.at, org.timezone, true)}</td>
                    <td className="px-4 py-3 text-zinc-700">{r.actor ? who.get(r.actor) ?? "Someone" : "System"}</td>
                    <td className="px-4 py-3">
                      <span className="mr-2"><Badge tone={d.tone}>{groupOf(r.table_name)}</Badge></span>
                      {d.link ? <Link href={`/o/${slug}${d.link}`} className="hover:text-blue-700 hover:underline">{d.text}</Link> : d.text}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableCard>
      )}
      {pages > 1 ? (
        <nav aria-label="Pages" className="mt-4 flex items-center justify-between text-sm">
          <span className="text-zinc-500">Page {page} of {pages}</span>
          <span className="flex gap-2">
            {page > 1 ? <Link href={href(group, page - 1)} className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 font-medium shadow-sm hover:bg-zinc-50">← Newer</Link> : null}
            {page < pages ? <Link href={href(group, page + 1)} className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 font-medium shadow-sm hover:bg-zinc-50">Older →</Link> : null}
          </span>
        </nav>
      ) : null}
    </>
  );
}

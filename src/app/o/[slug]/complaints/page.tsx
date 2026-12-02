import Link from "next/link";
import { redirect } from "next/navigation";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { formatTimestamp } from "@/lib/format";
import { Badge, Card, EmptyState, PageHeader, TableCard } from "@/components/kit";
import { CATEGORIES, PRIORITY_TONE, STATUS_LABEL, STATUS_TONE } from "@/features/complaints/constants";
import { NewComplaintForm } from "./new-form";
import { Disclosure } from "@/components/disclosure";

const LIMIT = 200;

export default async function ComplaintsPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ status?: string; building?: string }> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const { org, can } = await getOrgContext(slug);
  if (!(await can("complaints.manage"))) redirect(`/o/${slug}`);
  const supabase = await createClient();

  const view = sp.status === "done" ? "done" : sp.status === "all" ? "all" : "active";
  const buildingFilter = /^[0-9a-f-]{36}$/.test(sp.building ?? "") ? sp.building! : "";

  let q = supabase.from("complaints")
    .select("id, complaint_no, title, category, priority, status, created_at, building_id, resident_id, assigned_staff_id, raised_via")
    .eq("organization_id", org.id).order("created_at", { ascending: false }).limit(LIMIT);
  if (view === "active") q = q.in("status", ["open", "assigned", "in_progress"]);
  if (view === "done") q = q.in("status", ["resolved", "closed"]);
  if (buildingFilter) q = q.eq("building_id", buildingFilter);

  const [complaintsRes, buildingsRes, residentsRes, staffRes, openCount] = await Promise.all([
    q,
    supabase.from("buildings").select("id, name").eq("organization_id", org.id).is("archived_at", null).order("name"),
    supabase.from("residents").select("id, full_name, code, building_id").eq("organization_id", org.id).eq("status", "active").order("full_name").limit(1000),
    supabase.from("staff").select("id, full_name").eq("organization_id", org.id),
    supabase.from("complaints").select("id", { count: "exact", head: true }).eq("organization_id", org.id).in("status", ["open", "assigned", "in_progress"]),
  ]);
  const complaints = complaintsRes.data ?? [];
  const buildings = buildingsRes.data ?? [];
  const bName = new Map(buildings.map((b) => [b.id, b.name]));
  const rName = new Map((residentsRes.data ?? []).map((r) => [r.id, r.full_name]));
  const sName = new Map((staffRes.data ?? []).map((s) => [s.id, s.full_name]));
  const cat = new Map<string, string>(CATEGORIES.map(([v, l]) => [v, l]));

  const tab = (value: string, label: string) => {
    const p = new URLSearchParams();
    if (value !== "active") p.set("status", value);
    if (buildingFilter) p.set("building", buildingFilter);
    return (
      <Link key={value} href={`/o/${slug}/complaints${p.size ? `?${p}` : ""}`} aria-current={view === value ? "true" : undefined}
        className={`inline-flex min-h-10 items-center rounded-lg px-3 py-2 text-sm font-semibold transition-colors ${view === value ? "bg-white text-blue-800 shadow-sm ring-1 ring-zinc-200/80" : "text-zinc-600 hover:text-zinc-900"}`}>{label}</Link>
    );
  };

  return (
    <>
      <PageHeader title="Complaints" subtitle={`${openCount.count ?? 0} still open. Track every maintenance issue from the first report to the fix.`} />

      <div className="mb-6">
        <Disclosure title="Raise a complaint" hint="+ New" defaultOpen={complaints.length === 0}>
          {buildings.length === 0 ? <p className="text-sm text-zinc-500">Create a building first.</p> : (
            <NewComplaintForm slug={slug} buildings={buildings} residents={residentsRes.data ?? []} />
          )}
        </Disclosure>
      </div>

      <form className="mb-4 flex flex-wrap items-center gap-2">
        {view !== "active" ? <input type="hidden" name="status" value={view} /> : null}
        <select name="building" defaultValue={buildingFilter} aria-label="Filter complaints by building" className="border bg-white px-2.5 py-2.5 text-base shadow-sm sm:text-sm">
          <option value="">All buildings</option>
          {buildings.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
        <button className="min-h-11 rounded-xl border border-zinc-300 bg-white px-4 py-2.5 text-sm font-semibold shadow-sm hover:border-zinc-400 hover:bg-zinc-50">Filter</button>
        <div className="flex gap-1 rounded-xl bg-zinc-100 p-1 sm:ml-auto" role="group" aria-label="Complaint status">{tab("active", "Open")}{tab("done", "Resolved")}{tab("all", "All")}</div>
      </form>

      {complaints.length === 0 ? (
        <EmptyState icon="tool" title={view === "active" ? "No open complaints" : "Nothing here"}>
          {view === "active" ? "Great news, everything is sorted. New complaints from you or your residents will show up here." : "Try another tab."}
        </EmptyState>
      ) : (
        <TableCard>
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-200 bg-zinc-50 text-xs uppercase tracking-wide text-zinc-500">
              <tr><th scope="col" className="px-4 py-3 font-semibold">Complaint</th><th scope="col" className="hidden px-4 py-3 font-semibold md:table-cell">Where / who</th><th scope="col" className="px-4 py-3 font-semibold">Status</th><th scope="col" className="hidden px-4 py-3 font-semibold sm:table-cell">Assigned</th><th scope="col" className="hidden px-4 py-3 font-semibold sm:table-cell">Raised</th></tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {complaints.map((c) => (
                <tr key={c.id} className="transition-colors hover:bg-zinc-50">
                  <td className="px-4 py-3">
                    <Link href={`/o/${slug}/complaints/${c.id}`} className="font-medium text-zinc-900 hover:text-blue-700 hover:underline">{c.title}</Link>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-zinc-500">
                      {c.complaint_no} · {cat.get(c.category) ?? c.category}
                      {c.priority === "high" || c.priority === "urgent" ? <Badge tone={PRIORITY_TONE[c.priority]}>{c.priority === "urgent" ? "Urgent" : "High"}</Badge> : null}
                      {c.raised_via === "resident" ? <Badge tone="brand">By resident</Badge> : null}
                    </div>
                  </td>
                  <td className="hidden px-4 py-3 text-zinc-600 md:table-cell">{bName.get(c.building_id)}{c.resident_id ? <div className="text-xs text-zinc-500">{rName.get(c.resident_id)}</div> : <div className="text-xs text-zinc-400">Common area</div>}</td>
                  <td className="px-4 py-3"><Badge tone={STATUS_TONE[c.status]}>{STATUS_LABEL[c.status]}</Badge></td>
                  <td className="hidden px-4 py-3 text-zinc-600 sm:table-cell">{c.assigned_staff_id ? sName.get(c.assigned_staff_id) : <span className="text-zinc-400">–</span>}</td>
                  <td className="hidden px-4 py-3 text-zinc-600 sm:table-cell">{formatTimestamp(c.created_at, org.timezone)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableCard>
      )}
      <Card className="mt-4 border-zinc-100 bg-zinc-50 shadow-none"><p className="text-xs text-zinc-500">Complaints are never deleted. Every status change, assignment, note and cost is kept in a timeline that cannot be edited.</p></Card>
    </>
  );
}

import Link from "next/link";
import { redirect } from "next/navigation";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { formatTimestamp } from "@/lib/format";
import { parsePageNumber } from "@/lib/pagination";
import { COMPLAINT_STATUS_LABEL, COMPLAINT_STATUS_TONE } from "@/lib/status";
import { Badge, EmptyState, PageHeader, Pagination, TableCard, th } from "@/components/kit";
import { CATEGORIES } from "@/features/complaints/constants";
import { NewComplaintForm } from "./new-form";
import { Disclosure } from "@/components/disclosure";

export const metadata = { title: "Complaints" };

const PAGE_SIZE = 25;
/** The "raised by" dropdown shows at most this many residents. */
const RESIDENT_CAP = 300;

type Named = { full_name: string; code?: string | null };
/** An embedded row can come back as an object or a one-item array depending on the relationship; normalise it. */
function one<T>(value: T | T[] | null | undefined): T | null {
  return Array.isArray(value) ? (value[0] ?? null) : (value ?? null);
}

export default async function ComplaintsPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ status?: string; building?: string; page?: string }> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const { org, can } = await getOrgContext(slug);
  if (!(await can("complaints.manage"))) redirect(`/o/${slug}`);
  const supabase = await createClient();

  const view = sp.status === "done" ? "done" : sp.status === "all" ? "all" : "active";
  const buildingFilter = /^[0-9a-f-]{36}$/.test(sp.building ?? "") ? sp.building! : "";
  const page = parsePageNumber(sp.page);

  const href = (over: { status?: string; page?: number } = {}) => {
    const p = new URLSearchParams();
    const nextStatus = over.status ?? view;
    if (nextStatus !== "active") p.set("status", nextStatus);
    if (buildingFilter) p.set("building", buildingFilter);
    if ((over.page ?? 1) > 1) p.set("page", String(over.page));
    return `/o/${slug}/complaints${p.size ? `?${p}` : ""}`;
  };

  const listPage = (pageNumber: number) => {
    let q = supabase.from("complaints")
      .select("id, complaint_no, title, category, priority, status, created_at, building_id, resident_id, assigned_staff_id, raised_via, residents(full_name, code), staff(full_name)", { count: "exact" })
      .eq("organization_id", org.id).order("created_at", { ascending: false })
      .range((pageNumber - 1) * PAGE_SIZE, pageNumber * PAGE_SIZE - 1);
    if (view === "active") q = q.in("status", ["open", "assigned", "in_progress"]);
    if (view === "done") q = q.in("status", ["resolved", "closed"]);
    if (buildingFilter) q = q.eq("building_id", buildingFilter);
    return q;
  };

  const [complaintsRes, buildingsRes, residentsRes, openCount] = await Promise.all([
    listPage(page),
    supabase.from("buildings").select("id, name").eq("organization_id", org.id).is("archived_at", null).order("name"),
    supabase.from("residents").select("id, full_name, code, building_id").eq("organization_id", org.id).eq("status", "active").order("full_name").limit(RESIDENT_CAP),
    supabase.from("complaints").select("id", { count: "exact", head: true }).eq("organization_id", org.id).in("status", ["open", "assigned", "in_progress"]),
  ]);
  if (complaintsRes.error) {
    console.error("complaints list failed", complaintsRes.error);
    return <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800">Could not load complaints. Please refresh.</p>;
  }
  const complaints = complaintsRes.data ?? [];
  const total = complaintsRes.count ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (page > 1 && complaints.length === 0) redirect(href({ page: Math.min(page, pages) }));

  const buildings = buildingsRes.data ?? [];
  const residents = residentsRes.data ?? [];
  const bName = new Map(buildings.map((b) => [b.id, b.name]));
  const cat = new Map<string, string>(CATEGORIES.map(([v, l]) => [v, l]));

  const tab = (value: string, label: string) => (
    <Link key={value} href={href({ status: value })} aria-current={view === value ? "true" : undefined}
      className={`inline-flex min-h-10 items-center rounded-lg px-3 py-2 text-sm font-semibold transition-colors ${view === value ? "bg-white text-blue-800 shadow-sm" : "text-zinc-600 hover:text-zinc-900"}`}>{label}</Link>
  );

  return (
    <>
      <PageHeader title="Complaints" subtitle={`${openCount.count ?? 0} open`} />

      <div className="mb-6">
        <Disclosure title="Raise a complaint" hint="Add" defaultOpen={complaints.length === 0 && view === "active" && !buildingFilter}>
          {buildings.length === 0 ? <p className="text-sm text-zinc-600">Add a building first.</p> : (
            <NewComplaintForm slug={slug} buildings={buildings} residents={residents} residentsCapped={residents.length >= RESIDENT_CAP} />
          )}
        </Disclosure>
      </div>

      <form className="mb-4 flex flex-wrap items-center gap-2">
        {view !== "active" ? <input type="hidden" name="status" value={view} /> : null}
        <select name="building" defaultValue={buildingFilter} aria-label="Building" className="min-h-11 border bg-white px-2.5 py-2.5 text-base sm:text-sm">
          <option value="">All buildings</option>
          {buildings.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
        <button type="submit" className="min-h-11 rounded-lg border border-zinc-300 bg-white px-4 py-2.5 text-sm font-semibold hover:border-zinc-400 hover:bg-zinc-50">Show</button>
        <div className="flex gap-1 rounded-lg bg-zinc-100 p-1 sm:ml-auto" role="group" aria-label="Complaint status">{tab("active", "Open")}{tab("done", "Resolved")}{tab("all", "All")}</div>
      </form>

      {complaints.length === 0 ? (
        <EmptyState icon="tool" title={view === "active" ? "No open complaints" : "Nothing here"}>
          {view === "active" ? "Complaints raised by you or your residents show here." : "Try another tab."}
        </EmptyState>
      ) : (
        <TableCard>
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-200">
              <tr>
                <th scope="col" className={th}>Complaint</th>
                <th scope="col" className={`${th} hidden md:table-cell`}>Building and resident</th>
                <th scope="col" className={th}>Status</th>
                <th scope="col" className={`${th} hidden sm:table-cell`}>Assigned to</th>
                <th scope="col" className={`${th} hidden sm:table-cell`}>Raised</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {complaints.map((c) => {
                const resident = one<Named>(c.residents as Named | Named[] | null);
                const assignee = one<Named>(c.staff as Named | Named[] | null);
                const urgent = c.priority === "high" || c.priority === "urgent";
                return (
                  <tr key={c.id} className="transition-colors hover:bg-zinc-50">
                    <td className="px-4 py-3">
                      <Link href={`/o/${slug}/complaints/${c.id}`} className="inline-flex min-h-10 items-center font-medium text-zinc-900 hover:text-blue-700 hover:underline sm:min-h-0">{c.title}</Link>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-zinc-600">
                        <span>{c.complaint_no} · {cat.get(c.category) ?? c.category}</span>
                        {urgent ? <span className="font-semibold text-red-700">{c.priority === "urgent" ? "Urgent" : "High"}</span> : null}
                        {c.raised_via === "resident" ? <span className="text-zinc-500">By resident</span> : null}
                      </div>
                      <div className="mt-0.5 text-xs text-zinc-600 sm:hidden">
                        {bName.get(c.building_id)}{resident ? ` · ${resident.full_name}` : " · Common area"}
                        <br />
                        {assignee ? `Assigned to ${assignee.full_name}` : "Not assigned"} · {formatTimestamp(c.created_at, org.timezone)}
                      </div>
                    </td>
                    <td className="hidden px-4 py-3 text-zinc-700 md:table-cell">{bName.get(c.building_id)}<div className="text-xs text-zinc-600">{resident ? resident.full_name : "Common area"}</div></td>
                    <td className="px-4 py-3"><Badge tone={COMPLAINT_STATUS_TONE[c.status] ?? "neutral"}>{COMPLAINT_STATUS_LABEL[c.status] ?? c.status}</Badge></td>
                    <td className="hidden px-4 py-3 text-zinc-700 sm:table-cell">{assignee ? assignee.full_name : <span className="text-zinc-500">Not assigned</span>}</td>
                    <td className="hidden px-4 py-3 text-zinc-700 sm:table-cell">{formatTimestamp(c.created_at, org.timezone)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableCard>
      )}

      <Pagination currentPage={page} totalPages={pages} totalItems={total} pageSize={PAGE_SIZE} hrefForPage={(next) => href({ page: next })} label="complaints" />
    </>
  );
}

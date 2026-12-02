import Link from "next/link";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { formatMoney, todayIn } from "@/lib/format";
import { Badge, ButtonLink, EmptyState, PageHeader, TableCard } from "@/components/kit";
import { Icon } from "@/components/icons";

const PAGE_SIZE = 50;

export default async function ResidentsPage({
  params, searchParams,
}: { params: Promise<{ slug: string }>; searchParams: Promise<{ building?: string; status?: string; q?: string; page?: string }> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const { org, can } = await getOrgContext(slug);
  const [canManage, canSeeFees] = await Promise.all([can("residents.manage"), can("fees.view")]);
  const supabase = await createClient();

  const status = sp.status === "left" ? "left" : sp.status === "all" ? "all" : "active";
  const q = (sp.q ?? "").replace(/\s+/g, " ").trim().slice(0, 100);
  const buildingFilter = /^[0-9a-f-]{36}$/.test(sp.building ?? "") ? sp.building! : "";
  const page = Math.max(1, Math.min(1000, Number.parseInt(sp.page ?? "1", 10) || 1));

  const [searchRes, buildings, types] = await Promise.all([
    supabase.rpc("search_residents", {
      p_org: org.id, p_query: q, p_building: (buildingFilter || null) as string, p_status: status,
      p_limit: PAGE_SIZE, p_offset: (page - 1) * PAGE_SIZE, p_today: todayIn(org.timezone),
    }),
    supabase.from("buildings").select("id, name").eq("organization_id", org.id).is("archived_at", null).order("name"),
    supabase.from("resident_types").select("id, name").eq("organization_id", org.id),
  ]);
  const rows = searchRes.data ?? [];
  const total = Number(rows[0]?.total_count ?? 0);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const buildingName = new Map((buildings.data ?? []).map((b) => [b.id, b.name]));
  const typeName = new Map((types.data ?? []).map((t) => [t.id, t.name]));

  const href = (over: { status?: string; page?: number }) => {
    const p = new URLSearchParams();
    const s = over.status ?? status;
    if (s !== "active") p.set("status", s);
    if (buildingFilter) p.set("building", buildingFilter);
    if (q) p.set("q", q);
    if ((over.page ?? 1) > 1) p.set("page", String(over.page));
    return `/o/${slug}/residents${p.size ? `?${p}` : ""}`;
  };
  const tab = (value: string, label: string) => (
    <Link href={href({ status: value })} aria-current={status === value ? "true" : undefined}
      className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${status === value ? "bg-white text-blue-700 shadow-sm" : "text-zinc-600 hover:text-zinc-900"}`}>{label}</Link>
  );
  const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join("");

  return (
    <>
      <PageHeader
        title="Residents"
        subtitle={`${total} ${status === "all" ? "in total" : status === "left" ? "who have left" : "currently staying"}${q ? ` matching "${q}"` : ""}`}
        actions={canManage ? (
          <>
            <ButtonLink href={`/o/${slug}/residents/import`} variant="secondary" icon="upload">Import from CSV</ButtonLink>
            <ButtonLink href={`/o/${slug}/residents/new`} icon="plus">Add resident</ButtonLink>
          </>
        ) : null}
      />

      <form className="mb-4 flex flex-wrap items-center gap-2">
        {status !== "active" ? <input type="hidden" name="status" value={status} /> : null}
        <div className="relative w-full sm:w-96">
          <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
          <input name="q" defaultValue={q} aria-label="Search residents" placeholder="Search name, phone, room, guardian, code…" className="w-full border bg-white py-2.5 pl-9 pr-3 text-base shadow-sm sm:text-sm" />
        </div>
        <select name="building" defaultValue={buildingFilter} aria-label="Building" className="border bg-white px-2.5 py-2.5 text-base shadow-sm sm:text-sm">
          <option value="">All buildings</option>
          {(buildings.data ?? []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
        <button className="rounded-lg border border-zinc-300 bg-white px-3.5 py-2.5 text-sm font-medium shadow-sm hover:bg-zinc-50">Search</button>
        <div className="ml-auto flex gap-1 rounded-xl bg-zinc-100 p-1">{tab("active", "Current")}{tab("left", "Left")}{tab("all", "All")}</div>
      </form>
      {!q ? <p className="-mt-2 mb-4 text-xs text-zinc-500">Tip: type several things together, like <b>ravi 101</b> (name and room) or the last digits of a phone number.</p> : null}

      {searchRes.error ? (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800">Could not load residents. Please refresh.</p>
      ) : rows.length === 0 ? (
        <EmptyState icon="users" title="No residents found" action={canManage && !q ? <ButtonLink href={`/o/${slug}/residents/new`} icon="plus">Add resident</ButtonLink> : undefined}>
          {q || buildingFilter ? "Nothing matches. Try fewer words, a phone number, or a room number." : "Add your first resident, or import a spreadsheet of them."}
        </EmptyState>
      ) : (
        <TableCard>
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-200 bg-zinc-50 text-xs uppercase tracking-wide text-zinc-500">
              <tr>
                <th className="px-4 py-3 font-semibold">Resident</th>
                <th className="px-4 py-3 font-semibold">Building / bed</th>
                <th className="hidden px-4 py-3 font-semibold md:table-cell">Type</th>
                <th className="hidden px-4 py-3 font-semibold sm:table-cell">Phone</th>
                {canSeeFees ? <th className="px-4 py-3 text-right font-semibold">Overdue</th> : null}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {rows.map((r) => {
                const overdue = Number(r.overdue ?? 0);
                const upcoming = Number(r.upcoming ?? 0);
                return (
                  <tr key={r.id} className="hover:bg-zinc-50">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-50 text-xs font-semibold text-blue-700">{initials(r.full_name)}</span>
                        <div className="min-w-0">
                          <Link href={`/o/${slug}/residents/${r.id}`} className="font-medium text-zinc-900 hover:text-blue-700 hover:underline">{r.full_name}</Link>
                          <div className="flex items-center gap-1.5 text-xs text-zinc-400">{r.code}{r.status === "left" ? <Badge>Left</Badge> : null}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="text-zinc-800">{buildingName.get(r.building_id)}</div>
                      <div className="text-xs text-zinc-500">{r.room_label ? `Room ${r.room_label} · Bed ${r.bed_label}` : r.status === "active" ? "No bed" : ""}</div>
                    </td>
                    <td className="hidden px-4 py-3 text-zinc-600 md:table-cell">{typeName.get(r.resident_type_id)}</td>
                    <td className="hidden px-4 py-3 text-zinc-600 sm:table-cell">{r.phone}</td>
                    {canSeeFees ? (
                      <td className="px-4 py-3 text-right">
                        {overdue > 0 ? <Badge tone="bad">{formatMoney(overdue, org.currency)}</Badge> : <span className="text-zinc-400">–</span>}
                        {upcoming > 0 ? <div className="mt-0.5 text-xs text-zinc-400">{formatMoney(upcoming, org.currency)} upcoming</div> : null}
                      </td>
                    ) : null}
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
            {page > 1 ? <Link href={href({ page: page - 1 })} className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 font-medium shadow-sm hover:bg-zinc-50">← Previous</Link> : null}
            {page < pages ? <Link href={href({ page: page + 1 })} className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 font-medium shadow-sm hover:bg-zinc-50">Next →</Link> : null}
          </span>
        </nav>
      ) : null}
    </>
  );
}

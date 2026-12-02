import Link from "next/link";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { formatMoney } from "@/lib/format";
import { Badge, ButtonLink, EmptyState, PageHeader, TableCard } from "@/components/kit";
import { Icon } from "@/components/icons";

const LIMIT = 200;

export default async function ResidentsPage({
  params, searchParams,
}: { params: Promise<{ slug: string }>; searchParams: Promise<{ building?: string; status?: string; q?: string }> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const { org, can } = await getOrgContext(slug);
  const canManage = await can("residents.manage");
  const canSeeFees = await can("fees.view");
  const supabase = await createClient();

  const status = sp.status === "left" ? "left" : sp.status === "all" ? "all" : "active";
  const q = (sp.q ?? "").replace(/[%,()*\\]/g, " ").trim().slice(0, 50);
  const buildingFilter = /^[0-9a-f-]{36}$/.test(sp.building ?? "") ? sp.building! : "";

  let query = supabase
    .from("residents")
    .select("id, code, full_name, phone, status, building_id, resident_type_id, join_date, left_on")
    .eq("organization_id", org.id)
    .is("archived_at", null)
    .order("full_name")
    .limit(LIMIT + 1);
  if (status !== "all") query = query.eq("status", status);
  if (buildingFilter) query = query.eq("building_id", buildingFilter);
  if (q) query = query.or(`full_name.ilike.%${q}%,phone.ilike.%${q}%,code.ilike.%${q}%`);

  const [residentsRes, buildings, types, beds] = await Promise.all([
    query,
    supabase.from("buildings").select("id, name").eq("organization_id", org.id).is("archived_at", null).order("name"),
    supabase.from("resident_types").select("id, name").eq("organization_id", org.id),
    supabase.from("bed_directory").select("resident_id, floor_label, room_label, bed_label").eq("organization_id", org.id).not("resident_id", "is", null),
  ]);
  const residents = residentsRes.data ?? [];
  const shown = residents.slice(0, LIMIT);

  const balances = canSeeFees && shown.length > 0
    ? (await supabase.from("resident_balances").select("resident_id, outstanding").in("resident_id", shown.map((r) => r.id))).data ?? []
    : [];
  const owes = new Map(balances.map((b) => [b.resident_id, Number(b.outstanding)]));
  const bedOf = new Map((beds.data ?? []).map((b) => [b.resident_id, `Room ${b.room_label} · Bed ${b.bed_label}`]));
  const buildingName = new Map((buildings.data ?? []).map((b) => [b.id, b.name]));
  const typeName = new Map((types.data ?? []).map((t) => [t.id, t.name]));

  const tab = (value: string, label: string) => {
    const params = new URLSearchParams();
    if (value !== "active") params.set("status", value);
    if (buildingFilter) params.set("building", buildingFilter);
    if (q) params.set("q", q);
    return (
      <Link
        href={`/o/${slug}/residents${params.size ? `?${params}` : ""}`}
        aria-current={status === value ? "true" : undefined}
        className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${status === value ? "bg-white text-blue-700 shadow-sm" : "text-zinc-600 hover:text-zinc-900"}`}
      >
        {label}
      </Link>
    );
  };
  const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join("");

  return (
    <>
      <PageHeader
        title="Residents"
        subtitle={`${shown.length}${residents.length > LIMIT ? "+" : ""} ${status === "all" ? "in total" : status === "left" ? "who have left" : "currently staying"}`}
        actions={canManage ? (
          <>
            <ButtonLink href={`/o/${slug}/residents/import`} variant="secondary" icon="upload">Import from CSV</ButtonLink>
            <ButtonLink href={`/o/${slug}/residents/new`} icon="plus">Add resident</ButtonLink>
          </>
        ) : null}
      />

      <form className="mb-4 flex flex-wrap items-center gap-2">
        {status !== "active" ? <input type="hidden" name="status" value={status} /> : null}
        <div className="relative w-full sm:w-72">
          <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
          <input name="q" defaultValue={q} placeholder="Search name, phone or code" className="w-full border bg-white py-2.5 pl-9 pr-3 text-base shadow-sm sm:text-sm" />
        </div>
        <select name="building" defaultValue={buildingFilter} className="border bg-white px-2.5 py-2.5 text-base shadow-sm sm:text-sm">
          <option value="">All buildings</option>
          {(buildings.data ?? []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
        <button className="rounded-lg border border-zinc-300 bg-white px-3.5 py-2.5 text-sm font-medium shadow-sm hover:bg-zinc-50">Search</button>
        <div className="ml-auto flex gap-1 rounded-xl bg-zinc-100 p-1">{tab("active", "Current")}{tab("left", "Left")}{tab("all", "All")}</div>
      </form>

      {shown.length === 0 ? (
        <EmptyState icon="users" title="No residents found" action={canManage ? <ButtonLink href={`/o/${slug}/residents/new`} icon="plus">Add resident</ButtonLink> : undefined}>
          {q || buildingFilter ? "Try a different search or building." : "Add your first resident, or import a spreadsheet of them."}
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
                {canSeeFees ? <th className="px-4 py-3 text-right font-semibold">Owes</th> : null}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {shown.map((r) => {
                const owed = owes.get(r.id) ?? 0;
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
                      <div className="text-xs text-zinc-500">{bedOf.get(r.id) ?? (r.status === "active" ? "No bed" : "")}</div>
                    </td>
                    <td className="hidden px-4 py-3 text-zinc-600 md:table-cell">{typeName.get(r.resident_type_id)}</td>
                    <td className="hidden px-4 py-3 text-zinc-600 sm:table-cell">{r.phone}</td>
                    {canSeeFees ? (
                      <td className="px-4 py-3 text-right">{owed > 0 ? <Badge tone="bad">{formatMoney(owed, org.currency)}</Badge> : <span className="text-zinc-400">–</span>}</td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableCard>
      )}
      {residents.length > LIMIT ? <p className="mt-2 text-sm text-amber-700">Showing the first {LIMIT}. Use search or the building filter to narrow down.</p> : null}
    </>
  );
}

import Link from "next/link";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { formatMoney } from "@/lib/format";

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
        className={`rounded-full px-3 py-1 text-sm ${status === value ? "bg-zinc-900 text-white" : "bg-white text-zinc-700 ring-1 ring-zinc-200 hover:bg-zinc-100"}`}
      >
        {label}
      </Link>
    );
  };

  return (
    <>
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Residents</h1>
        {canManage ? (
          <div className="flex items-center gap-3">
            <Link href={`/o/${slug}/residents/import`} className="text-sm text-blue-700 underline">Import from CSV</Link>
            <Link href={`/o/${slug}/residents/new`} className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700">
              + Add resident
            </Link>
          </div>
        ) : null}
      </div>

      <form className="mt-4 flex flex-wrap items-center gap-2">
        {status !== "active" ? <input type="hidden" name="status" value={status} /> : null}
        <input name="q" defaultValue={q} placeholder="Search name, phone or code" className="w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm sm:w-60" />
        <select name="building" defaultValue={buildingFilter} className="rounded-md border border-zinc-300 bg-white px-2 py-2 text-sm">
          <option value="">All buildings</option>
          {(buildings.data ?? []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
        <button className="rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm hover:bg-zinc-50">Search</button>
        <div className="ml-auto flex gap-2">{tab("active", "Current")}{tab("left", "Left")}{tab("all", "All")}</div>
      </form>

      <div className="mt-4 overflow-x-auto rounded-lg border border-zinc-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-zinc-200 bg-zinc-50 text-xs uppercase text-zinc-500">
            <tr>
              <th className="px-4 py-2">Name</th><th className="px-4 py-2">Building / bed</th>
              <th className="px-4 py-2">Type</th><th className="px-4 py-2">Phone</th>
              {canSeeFees ? <th className="px-4 py-2 text-right">Owes</th> : null}
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 ? (
              <tr><td colSpan={5} className="px-4 py-8 text-center text-zinc-500">No residents found.</td></tr>
            ) : null}
            {shown.map((r) => {
              const owed = owes.get(r.id) ?? 0;
              return (
                <tr key={r.id} className="border-b border-zinc-100 last:border-0 hover:bg-zinc-50">
                  <td className="px-4 py-2">
                    <Link href={`/o/${slug}/residents/${r.id}`} className="font-medium text-blue-700 hover:underline">{r.full_name}</Link>
                    <span className="ml-2 text-xs text-zinc-400">{r.code}</span>
                    {r.status === "left" ? <span className="ml-2 rounded bg-zinc-100 px-1.5 py-0.5 text-xs text-zinc-600">Left</span> : null}
                  </td>
                  <td className="px-4 py-2">
                    {buildingName.get(r.building_id)}
                    <span className="block text-xs text-zinc-500">{bedOf.get(r.id) ?? (r.status === "active" ? "No bed" : "")}</span>
                  </td>
                  <td className="px-4 py-2">{typeName.get(r.resident_type_id)}</td>
                  <td className="px-4 py-2">{r.phone}</td>
                  {canSeeFees ? (
                    <td className={`px-4 py-2 text-right ${owed > 0 ? "font-medium text-red-700" : "text-zinc-500"}`}>{owed > 0 ? formatMoney(owed, org.currency) : "-"}</td>
                  ) : null}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {residents.length > LIMIT ? <p className="mt-2 text-sm text-amber-700">Showing the first {LIMIT}. Use search or the building filter to narrow down.</p> : null}
    </>
  );
}

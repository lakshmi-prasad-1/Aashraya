import Link from "next/link";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";

export default async function BuildingsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { org, can } = await getOrgContext(slug);
  const supabase = await createClient();
  const canManage = await can("buildings.manage");

  const { data: buildings } = await supabase
    .from("buildings")
    .select("id, name, code, address")
    .eq("organization_id", org.id)
    .is("archived_at", null)
    .order("name");

  const { data: stats } = await supabase
    .from("building_stats")
    .select("building_id, floors, rooms, beds, usable_beds")
    .eq("organization_id", org.id);
  const statById = new Map((stats ?? []).map((s) => [s.building_id, s]));

  return (
    <>
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Buildings</h1>
        {canManage ? (
          <Link href={`/o/${slug}/buildings/new`} className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700">
            + Add building
          </Link>
        ) : null}
      </div>

      {buildings && buildings.length > 0 ? (
        <ul className="mt-6 grid gap-4 sm:grid-cols-2">
          {buildings.map((b) => {
            const s = statById.get(b.id);
            return (
              <li key={b.id}>
                <Link href={`/o/${slug}/buildings/${b.id}`} className="block rounded-lg border border-zinc-200 bg-white p-4 hover:border-zinc-400">
                  <div className="font-medium">{b.name} {b.code ? <span className="text-sm text-zinc-500">({b.code})</span> : null}</div>
                  {b.address ? <div className="text-sm text-zinc-500">{b.address}</div> : null}
                  <div className="mt-3 flex gap-5 text-sm text-zinc-700">
                    <span><b>{s?.floors ?? 0}</b> floors</span>
                    <span><b>{s?.rooms ?? 0}</b> rooms</span>
                    <span><b>{s?.beds ?? 0}</b> beds</span>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="mt-6 rounded-lg border border-dashed border-zinc-300 bg-white p-8 text-center">
          <p className="text-zinc-600">No buildings yet{canManage ? "." : " that you have access to."}</p>
          {canManage ? (
            <Link href={`/o/${slug}/buildings/new`} className="mt-3 inline-block text-blue-700 underline">Create your first building</Link>
          ) : null}
        </div>
      )}
    </>
  );
}

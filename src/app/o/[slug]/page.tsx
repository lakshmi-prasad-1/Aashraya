import Link from "next/link";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { Badge, ButtonLink, Card, EmptyState, PageHeader } from "@/components/kit";
import { Icon } from "@/components/icons";

export default async function BuildingsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { org, can } = await getOrgContext(slug);
  const supabase = await createClient();
  const [canManage, canFees] = await Promise.all([can("buildings.manage"), can("fees.view")]);

  const [buildingsRes, statsRes, bedsRes, residentCount, paymentCount] = await Promise.all([
    supabase.from("buildings").select("id, name, code, address").eq("organization_id", org.id).is("archived_at", null).order("name"),
    supabase.from("building_stats").select("building_id, floors, rooms, beds, usable_beds").eq("organization_id", org.id),
    supabase.from("building_occupancy").select("building_id, usable_beds, occupied_beds").eq("organization_id", org.id),
    supabase.from("residents").select("id", { count: "exact", head: true }).eq("organization_id", org.id),
    canFees ? supabase.from("payments").select("id", { count: "exact", head: true }).eq("organization_id", org.id) : Promise.resolve({ count: null }),
  ]);
  const buildings = buildingsRes.data ?? [];
  const statById = new Map((statsRes.data ?? []).map((s) => [s.building_id, s]));
  // Occupancy comes from an aggregate view: the API caps lists at 1000 rows, which cut off larger properties.
  const occ = new Map((bedsRes.data ?? []).map((o) => [o.building_id, { occupied: Number(o.occupied_beds ?? 0), usable: Number(o.usable_beds ?? 0) }]));

  const steps = [
    { done: buildings.length > 0, title: "Add your first building", text: "Set up floors, rooms and beds in a minute.", href: `/o/${slug}/buildings/new`, cta: "Add building", show: canManage },
    { done: (residentCount.count ?? 0) > 0, title: "Add your residents", text: "One by one, or import a whole spreadsheet.", href: `/o/${slug}/residents/import`, cta: "Import residents", show: buildings.length > 0 },
    { done: (paymentCount.count ?? 0) > 0, title: "Record the first payment", text: "Assign a fee to a resident, then record what they paid.", href: `/o/${slug}/fees`, cta: "Open fees", show: canFees && (residentCount.count ?? 0) > 0 },
  ].filter((s) => s.show || s.done);
  const showChecklist = canManage && steps.some((s) => !s.done);

  return (
    <>
      <PageHeader
        title="Buildings"
        subtitle={buildings.length ? `${buildings.length} ${buildings.length === 1 ? "building" : "buildings"} in ${org.name}` : undefined}
        actions={canManage ? <ButtonLink href={`/o/${slug}/buildings/new`} icon="plus">Add building</ButtonLink> : null}
      />

      {showChecklist ? (
        <Card className="mb-6 border-blue-200/80 bg-gradient-to-br from-blue-50 via-white to-white">
          <h2 className="text-base font-semibold text-zinc-900">Get started</h2>
          <p className="mb-4 mt-0.5 text-sm text-zinc-600">Three quick steps and your PG is up and running.</p>
          <ol className="space-y-3">
            {steps.map((s, i) => (
              <li key={s.title} className="flex items-start gap-3">
                <span className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${s.done ? "bg-emerald-500 text-white" : "bg-white text-blue-700 ring-1 ring-blue-300"}`}>
                  {s.done ? <Icon name="check" className="h-3.5 w-3.5" /> : i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <div className={`text-sm font-medium ${s.done ? "text-zinc-400 line-through" : "text-zinc-900"}`}>{s.title}</div>
                  {!s.done ? <div className="text-sm text-zinc-500">{s.text}</div> : null}
                </div>
                {!s.done ?                 <Link href={s.href} className="inline-flex min-h-10 shrink-0 items-center text-sm font-semibold text-blue-700 hover:underline">{s.cta} →</Link> : null}
              </li>
            ))}
          </ol>
        </Card>
      ) : null}

      {buildings.length > 0 ? (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {buildings.map((b) => {
            const s = statById.get(b.id);
            const o = occ.get(b.id) ?? { occupied: 0, usable: 0 };
            const pct = o.usable ? Math.round((o.occupied / o.usable) * 100) : 0;
            return (
              <li key={b.id}>
                <Link href={`/o/${slug}/buildings/${b.id}`} className="group block h-full rounded-2xl border border-zinc-200/90 bg-white p-5 shadow-card transition-all duration-200 hover:-translate-y-0.5 hover:border-blue-300 hover:shadow-pop sm:p-6">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="truncate text-base font-semibold text-zinc-900 group-hover:text-blue-700">{b.name}</div>
                      {b.address ? <div className="mt-0.5 truncate text-sm text-zinc-500">{b.address}</div> : null}
                    </div>
                    {b.code ? <Badge>{b.code}</Badge> : null}
                  </div>
                  <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                    {[["Floors", s?.floors ?? 0], ["Rooms", s?.rooms ?? 0], ["Beds", s?.beds ?? 0]].map(([label, n]) => (
                      <div key={label} className="rounded-xl border border-zinc-200/70 bg-zinc-50 py-2.5">
                        <div className="text-lg font-semibold text-zinc-900">{n}</div>
                        <div className="text-xs text-zinc-500">{label}</div>
                      </div>
                    ))}
                  </div>
                  <div className="mt-4">
                    <div className="flex items-baseline justify-between text-xs text-zinc-500">
                      <span>{o.usable ? `${o.occupied} of ${o.usable} beds occupied` : "No usable beds yet"}</span>
                      <span className="font-medium text-zinc-700">{pct}%</span>
                    </div>
                    <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-zinc-100" role="img" aria-label={`${pct}% occupied`}>
                      <div className="h-full rounded-full bg-blue-500" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <EmptyState
          icon="building"
          title={canManage ? "Create your first building" : "No buildings yet"}
          action={canManage ? <ButtonLink href={`/o/${slug}/buildings/new`} icon="plus">Add building</ButtonLink> : undefined}
        >
          {canManage ? "Tell us how many floors, rooms and beds it has, and we will set everything up." : "You have not been given access to any building yet. Ask your owner."}
        </EmptyState>
      )}
    </>
  );
}

import Link from "next/link";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { ButtonLink, Card, EmptyState, PageHeader } from "@/components/kit";
import { Icon } from "@/components/icons";

export const metadata = { title: "Buildings" };

/** More buildings than this and the per-building "owe" count is skipped, so the page never fires dozens of queries. */
const MAX_OWE_QUERIES = 20;

export default async function BuildingsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { org, can } = await getOrgContext(slug);
  const supabase = await createClient();
  const [canManage, canFees] = await Promise.all([can("buildings.manage"), can("fees.view")]);

  const [buildingsRes, bedsRes, residentCount, paymentCount] = await Promise.all([
    supabase.from("buildings").select("id, name, code, address").eq("organization_id", org.id).is("archived_at", null).order("name"),
    supabase.from("building_occupancy").select("building_id, usable_beds, occupied_beds").eq("organization_id", org.id),
    supabase.from("residents").select("id", { count: "exact", head: true }).eq("organization_id", org.id),
    canFees ? supabase.from("payments").select("id", { count: "exact", head: true }).eq("organization_id", org.id) : Promise.resolve({ count: null }),
  ]);
  if (buildingsRes.error) {
    console.error("buildings home: could not load buildings", buildingsRes.error);
    return <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800">Could not load buildings. Please refresh.</p>;
  }
  const buildings = buildingsRes.data ?? [];
  // Occupancy comes from an aggregate view: the API caps lists at 1000 rows, which cut off larger properties.
  const occ = new Map((bedsRes.data ?? []).map((o) => [o.building_id, { occupied: Number(o.occupied_beds ?? 0), usable: Number(o.usable_beds ?? 0) }]));

  // How many residents owe rent, per building: one cheap head count each, all at once.
  const oweEntries =
    canFees && buildings.length > 0 && buildings.length <= MAX_OWE_QUERIES
      ? await Promise.all(
          buildings.map(async (b) => {
            const { count } = await supabase.from("resident_balances").select("resident_id", { count: "exact", head: true }).eq("organization_id", org.id).eq("building_id", b.id).gt("outstanding", 0);
            return [b.id, count] as const;
          }),
        )
      : [];
  const owe = new Map(oweEntries);

  const steps = [
    { done: buildings.length > 0, title: "Add your first building", text: "Set up floors, rooms and beds.", href: `/o/${slug}/buildings/new`, cta: "Add building", show: canManage },
    { done: (residentCount.count ?? 0) > 0, title: "Add your residents", text: "One by one, or import a spreadsheet.", href: `/o/${slug}/residents/import`, cta: "Import residents", show: buildings.length > 0 },
    { done: (paymentCount.count ?? 0) > 0, title: "Record the first payment", text: "Assign a fee to a resident, then record what they paid.", href: `/o/${slug}/fees`, cta: "Open Fees", show: canFees && (residentCount.count ?? 0) > 0 },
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
        <Card className="mb-6">
          <h2 className="font-display text-xl font-medium text-zinc-900">Set up your PG</h2>
          <p className="mb-4 mt-1 text-sm text-zinc-600">Do these in order.</p>
          <ol className="space-y-3">
            {steps.map((s, i) => (
              <li key={s.title} className="flex items-start gap-3">
                <span className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${s.done ? "bg-emerald-600 text-white" : "border border-zinc-300 bg-white text-zinc-700"}`}>
                  {s.done ? <Icon name="check" className="h-4 w-4" /> : i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <div className={`text-sm font-medium ${s.done ? "text-zinc-500 line-through" : "text-zinc-900"}`}>{s.title}</div>
                  {!s.done ? <div className="text-sm text-zinc-600">{s.text}</div> : null}
                </div>
                {!s.done ? <Link href={s.href} className="inline-flex min-h-10 shrink-0 items-center text-sm font-semibold text-blue-700 hover:underline">{s.cta}</Link> : null}
              </li>
            ))}
          </ol>
        </Card>
      ) : null}

      {buildings.length > 0 ? (
        <ul className="divide-y divide-zinc-100 overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-card">
          {buildings.map((b) => {
            const o = occ.get(b.id) ?? { occupied: 0, usable: 0 };
            const oweCount = owe.get(b.id);
            const line = [
              o.usable ? `${o.occupied} of ${o.usable} beds` : "No beds yet",
              oweCount ? `${oweCount} ${oweCount === 1 ? "resident owes" : "residents owe"}` : null,
            ].filter(Boolean).join(" · ");
            return (
              <li key={b.id}>
                <Link href={`/o/${slug}/buildings/${b.id}`} className="flex min-h-14 items-center justify-between gap-3 px-4 py-3 hover:bg-zinc-50 sm:px-5">
                  <span className="min-w-0">
                    <span className="block truncate text-base font-medium text-zinc-900">
                      {b.name}
                      {b.code ? <span className="ml-2 text-sm font-normal text-zinc-500">{b.code}</span> : null}
                    </span>
                    <span className="block truncate text-sm text-zinc-600">{line}</span>
                    {b.address ? <span className="block truncate text-sm text-zinc-500">{b.address}</span> : null}
                  </span>
                  <Icon name="chevron" className="h-4 w-4 shrink-0 text-zinc-400" />
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <EmptyState
          icon="building"
          title={canManage ? "Add your first building" : "No buildings yet"}
          action={canManage ? { label: "Add building", href: `/o/${slug}/buildings/new` } : undefined}
        >
          {canManage ? "Enter how many floors, rooms and beds it has." : "You have not been given access to any building yet. Ask your owner."}
        </EmptyState>
      )}
    </>
  );
}

import Link from "next/link";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { ButtonLink, Card, EmptyState, PageHeader } from "@/components/kit";
import { Icon } from "@/components/icons";
import { IdentityBanner } from "@/components/identity-banner";
import { Spotlight } from "@/components/spotlight";
import { LogoMark } from "@/components/logo-mark";
import { logoFor } from "@/lib/branding/logo-url";

export const metadata = { title: "Buildings" };

export default async function BuildingsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { org, can, user, role } = await getOrgContext(slug);
  const supabase = await createClient();
  const [canManage, canFees] = await Promise.all([can("buildings.manage"), can("fees.view")]);

  // The two counts below only feed the first-time checklist, which only people who manage buildings see.
  const [buildingsRes, bedsRes, statsRes, residentCount, paymentCount] = await Promise.all([
    supabase.from("buildings").select("id, name, logo_updated_at").eq("organization_id", org.id).is("archived_at", null).order("name"),
    supabase.from("building_occupancy").select("building_id, usable_beds, occupied_beds").eq("organization_id", org.id),
    // floors, rooms and beds of every building in one read (counted in the database, so the 1000-row list limit does not matter)
    supabase.from("building_stats").select("building_id, floors, rooms, beds").eq("organization_id", org.id),
    canManage ? supabase.from("residents").select("id", { count: "exact", head: true }).eq("organization_id", org.id) : Promise.resolve({ count: null }),
    canManage && canFees ? supabase.from("payments").select("id", { count: "exact", head: true }).eq("organization_id", org.id) : Promise.resolve({ count: null }),
  ]);
  if (buildingsRes.error) {
    console.error("buildings home: could not load buildings", buildingsRes.error);
    return <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800">Could not load buildings. Please refresh.</p>;
  }
  const buildings = buildingsRes.data ?? [];
  // Occupancy comes from an aggregate view: the API caps lists at 1000 rows, which cut off larger properties.
  const occ = new Map((bedsRes.data ?? []).map((o) => [o.building_id, { occupied: Number(o.occupied_beds ?? 0), usable: Number(o.usable_beds ?? 0) }]));

  const layout = new Map((statsRes.data ?? []).map((r) => [r.building_id, { floors: Number(r.floors ?? 0), rooms: Number(r.rooms ?? 0), beds: Number(r.beds ?? 0) }]));
  // each building shows its own logo, else the organization's, else a building icon
  const logoOf = (b: { id: string; logo_updated_at: string | null }) => logoFor({ id: org.id, at: org.logo_updated_at }, { id: b.id, at: b.logo_updated_at });

  const steps = [
    { done: buildings.length > 0, title: "Add your first building", text: "Floors, rooms and beds", href: `/o/${slug}/buildings/new`, cta: "Add building", show: canManage },
    { done: (residentCount.count ?? 0) > 0, title: "Add your residents", text: "Add or import", href: `/o/${slug}/residents/import`, cta: "Import residents", show: buildings.length > 0 },
    { done: (paymentCount.count ?? 0) > 0, title: "Record the first payment", text: "Add a fee, then record payment", href: `/o/${slug}/fees`, cta: "Open Fees", show: canFees && (residentCount.count ?? 0) > 0 },
  ].filter((s) => s.show || s.done);
  const showChecklist = canManage && steps.some((s) => !s.done);

  return (
    <>
      <IdentityBanner organization={org.name} person={user.fullName} role={user.isPlatformAdmin ? "Platform admin" : (role ?? "Member")} logoSrc={logoFor({ id: org.id, at: org.logo_updated_at })} />
      <PageHeader
        title="Buildings"
        subtitle={buildings.length ? `${buildings.length} ${buildings.length === 1 ? "building" : "buildings"}` : undefined}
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
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {buildings.map((b) => {
            const count = layout.get(b.id) ?? { floors: 0, rooms: 0, beds: 0 };
            const stats = [["Floors", count.floors], ["Rooms", count.rooms], ["Beds", count.beds], ["Filled", occ.get(b.id)?.occupied ?? 0]] as const;
            return (
              <li key={b.id}>
                <Spotlight className="h-full">
                  {/* the whole card is one link */}
                  <Link href={`/o/${slug}/buildings/${b.id}`} className="flex h-full flex-col gap-4 !rounded-2xl p-5">
                    <span className="flex items-center gap-3">
                      {logoOf(b)
                        ? <LogoMark src={logoOf(b)} className="h-11 w-11" />
                        : <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-100 text-blue-700"><Icon name="building" className="h-5 w-5" /></span>}
                      <span className="min-w-0 flex-1 truncate font-display text-xl font-medium text-zinc-900">{b.name}</span>
                    </span>
                    <span className="grid grid-cols-4 gap-2 text-center">
                      {stats.map(([label, value]) => (
                        <span key={label} className="rounded-lg bg-zinc-100/70 px-1 py-2">
                          <span className="block font-display text-xl font-medium tabular-nums text-zinc-900">{value}</span>
                          <span className="block text-xs text-zinc-600">{label}</span>
                        </span>
                      ))}
                    </span>
                  </Link>
                </Spotlight>
              </li>
            );
          })}
        </ul>
      ) : (
        <EmptyState
          icon="building"
          title={canManage ? "Add your first building" : "No buildings yet"}
          action={canManage ? { label: "Add building", href: `/o/${slug}/buildings/new` } : undefined}
        >{canManage ? undefined : "Ask your owner for access."}</EmptyState>
      )}
    </>
  );
}

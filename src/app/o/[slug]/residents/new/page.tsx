import Link from "next/link";
import { redirect } from "next/navigation";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { todayIn } from "@/lib/format";
import type { FieldDef } from "@/features/residents/custom-fields";
import { NewResidentForm } from "./new-resident-form";

export default async function NewResidentPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { org, can } = await getOrgContext(slug);
  if (!(await can("residents.manage"))) redirect(`/o/${slug}/residents`);
  const supabase = await createClient();

  const [buildings, types, defs, beds] = await Promise.all([
    supabase.from("buildings").select("id, name").eq("organization_id", org.id).is("archived_at", null).order("name"),
    supabase.from("resident_types").select("id, name, includes_stay, includes_food").eq("organization_id", org.id).is("archived_at", null).order("sort_order"),
    supabase.from("custom_field_definitions").select("id, key, label, field_type, options, required").eq("organization_id", org.id).eq("entity", "resident").is("archived_at", null).order("sort_order"),
    supabase.from("bed_directory").select("bed_id, building_id, floor_label, floor_order, room_label, bed_label")
      .eq("organization_id", org.id).eq("bed_status", "active").is("resident_id", null)
      .order("floor_order").order("room_label").order("bed_label"),
  ]);

  return (
    <>
      <Link href={`/o/${slug}/residents`} className="text-sm text-blue-700 hover:underline">← Residents</Link>
      <h1 className="mb-6 mt-2 text-2xl font-semibold tracking-tight">Add a resident</h1>
      {(buildings.data ?? []).length === 0 ? (
        <p className="rounded-lg border border-dashed border-zinc-300 bg-white p-6 text-sm text-zinc-600">
          You need a building first. <Link className="text-blue-700 underline" href={`/o/${slug}/buildings/new`}>Create one</Link>.
        </p>
      ) : (
        <div className="rounded-xl border border-zinc-200 bg-white shadow-card p-4">
          <NewResidentForm
            slug={slug}
            buildings={buildings.data ?? []}
            types={types.data ?? []}
            defs={(defs.data ?? []) as FieldDef[]}
            freeBeds={beds.data ?? []}
            today={todayIn(org.timezone)}
          />
        </div>
      )}
    </>
  );
}

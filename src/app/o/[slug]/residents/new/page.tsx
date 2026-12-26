import { redirect } from "next/navigation";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { todayIn } from "@/lib/format";
import { uuid } from "@/lib/validation";
import type { FieldDef } from "@/features/residents/custom-fields";
import { Card, EmptyState, PageHeader } from "@/components/kit";
import { NewResidentForm } from "./new-resident-form";

export const metadata = { title: "Add resident" };

export default async function NewResidentPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ enquiry?: string }> }) {
  const { slug } = await params;
  const { enquiry } = await searchParams;
  const { org, can } = await getOrgContext(slug);
  if (!(await can("residents.manage"))) redirect(`/o/${slug}/residents`);
  const supabase = await createClient();

  // coming from an enquiry: fill in what we already know
  const enquiryId = uuid.safeParse(enquiry);
  const fromEnquiry = enquiryId.success
    ? (await supabase.from("enquiries").select("id, name, phone, building_id, expected_join_on, status, notes").eq("id", enquiryId.data).eq("organization_id", org.id).maybeSingle()).data
    : null;
  const usable = fromEnquiry && fromEnquiry.status !== "joined" ? fromEnquiry : null;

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
      <PageHeader back={{ href: `/o/${slug}/residents`, label: "Residents" }} title="Add resident"
        subtitle={usable ? `From the enquiry by ${usable.name}. Saving marks the enquiry as joined.` : undefined} />
      {(buildings.data ?? []).length === 0 ? (
        <EmptyState icon="building" title="Add a building first" action={{ label: "Add building", href: `/o/${slug}/buildings/new` }}>Residents are added to a building.</EmptyState>
      ) : (
        <Card className="max-w-3xl">
          <NewResidentForm
            slug={slug}
            buildings={buildings.data ?? []}
            types={types.data ?? []}
            defs={(defs.data ?? []) as FieldDef[]}
            freeBeds={beds.data ?? []}
            today={todayIn(org.timezone)}
            enquiryId={usable?.id}
            initialBuildingId={usable?.building_id ?? undefined}
            defaults={usable ? { fullName: usable.name, phone: usable.phone ?? "", joinDate: usable.expected_join_on ?? undefined, notes: usable.notes ?? "" } : undefined}
          />
        </Card>
      )}
    </>
  );
}

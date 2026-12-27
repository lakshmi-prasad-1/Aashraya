import { redirect } from "next/navigation";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { todayIn } from "@/lib/format";
import { uuid } from "@/lib/validation";
import { bedLabel } from "@/features/bookings/labels";
import { SYSTEM_DEFAULT_RULE, type RuleTerms } from "@/features/billing/cycle";
import type { FieldDef } from "@/features/residents/custom-fields";
import { Card, EmptyState, PageHeader } from "@/components/kit";
import { NewResidentForm } from "./new-resident-form";

export const metadata = { title: "Add resident" };

export default async function NewResidentPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ enquiry?: string; reservation?: string }> }) {
  const { slug } = await params;
  const { enquiry, reservation } = await searchParams;
  const { org, can } = await getOrgContext(slug);
  if (!(await can("residents.manage"))) redirect(`/o/${slug}/residents`);
  const supabase = await createClient();

  // coming from an enquiry: fill in what we already know
  const enquiryId = uuid.safeParse(enquiry);
  const fromEnquiry = enquiryId.success
    ? (await supabase.from("enquiries").select("id, name, phone, building_id, expected_join_on, status, notes").eq("id", enquiryId.data).eq("organization_id", org.id).maybeSingle()).data
    : null;
  const usable = fromEnquiry && fromEnquiry.status !== "joined" ? fromEnquiry : null;

  // a reserved person has arrived: their details, building and bed are already known
  const reservationId = uuid.safeParse(reservation);
  const reserved = reservationId.success
    ? (await supabase.from("bed_reservations").select("id, person_name, phone, building_id, from_date, to_date, token_amount, token_state, beds(label, rooms(label))")
        .eq("id", reservationId.data).eq("organization_id", org.id).eq("status", "active").eq("kind", "new").maybeSingle()).data
    : null;
  if (reservationId.success && !reserved) redirect(`/o/${slug}/reservations`);
  const today = todayIn(org.timezone);
  const [canFees, canPay] = await Promise.all([can("fees.manage"), can("payments.record")]);

  const [buildings, types, defs, beds, held, plans, ruleRows] = await Promise.all([
    supabase.from("buildings").select("id, name").eq("organization_id", org.id).is("archived_at", null).order("name"),
    supabase.from("resident_types").select("id, name, includes_stay, includes_food").eq("organization_id", org.id).is("archived_at", null).order("sort_order"),
    supabase.from("custom_field_definitions").select("id, key, label, field_type, options, required").eq("organization_id", org.id).eq("entity", "resident").is("archived_at", null).order("sort_order"),
    supabase.from("bed_directory").select("bed_id, building_id, floor_label, floor_order, room_label, bed_label")
      .eq("organization_id", org.id).eq("bed_status", "active").is("resident_id", null)
      .order("floor_order").order("room_label").order("bed_label"),
    supabase.from("bed_reservations").select("bed_id").eq("organization_id", org.id).eq("status", "active"),
    canFees ? supabase.from("fee_plans").select("id, name, amount, building_id, cycle_mode, cycle_unit, cycle_every").eq("organization_id", org.id).is("archived_at", null).order("name") : Promise.resolve({ data: null }),
    supabase.from("billing_rules").select("building_id, cycle_unit, cycle_every, period_anchor, first_period, due_basis, due_offset_days, due_day_of_month, due_month_shift, checkout_rule, auto_extend_days, initial_terms").eq("organization_id", org.id),
  ]);
  const ruleFor = (building: string): RuleTerms => (ruleRows.data ?? []).find((r) => r.building_id === building) ?? (ruleRows.data ?? []).find((r) => r.building_id === null) ?? SYSTEM_DEFAULT_RULE;
  const heldBeds = new Set((held.data ?? []).map((h) => h.bed_id));

  return (
    <>
      <PageHeader back={{ href: `/o/${slug}/residents`, label: "Residents" }} title="Add resident"
        subtitle={reserved ? `${reserved.person_name} has arrived. Saving completes the reservation.` : usable ? `From the enquiry by ${usable.name}. Saving marks the enquiry as joined.` : undefined} />
      {(buildings.data ?? []).length === 0 ? (
        <EmptyState icon="building" title="Add a building first" action={{ label: "Add building", href: `/o/${slug}/buildings/new` }} />
      ) : (
        <Card className="max-w-3xl">
          <NewResidentForm
            slug={slug}
            buildings={buildings.data ?? []}
            types={reserved ? (types.data ?? []).filter((t) => t.includes_stay) : types.data ?? []}
            defs={(defs.data ?? []) as FieldDef[]}
            freeBeds={(beds.data ?? []).filter((b) => !heldBeds.has(b.bed_id))}
            currency={org.currency}
            plans={(plans.data ?? []).map((p) => ({ ...p, amount: Number(p.amount) }))}
            rules={Object.fromEntries((buildings.data ?? []).map((b) => [b.id, ruleFor(b.id)]))}
            canFees={canFees}
            canPay={canPay}
            reservation={reserved ? { id: reserved.id, bed: bedLabel(reserved.beds), token: reserved.token_state === "held" ? Number(reserved.token_amount) : 0 } : undefined}
            today={today}
            enquiryId={usable?.id}
            initialBuildingId={reserved?.building_id ?? usable?.building_id ?? undefined}
            defaults={reserved ? { fullName: reserved.person_name, phone: reserved.phone ?? "", joinDate: reserved.from_date < today ? reserved.from_date : today } : usable ? { fullName: usable.name, phone: usable.phone ?? "", joinDate: usable.expected_join_on && usable.expected_join_on < today ? usable.expected_join_on : today, notes: usable.notes ?? "" } : undefined}
          />
        </Card>
      )}
    </>
  );
}

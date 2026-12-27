import { InlineDisclosure } from "@/components/disclosure";
import { createClient } from "@/lib/supabase/server";
import { MoveForm, SwapForm, type MoveFee, type MovePlan } from "./move-forms";

/** "Move" and "Swap beds" on the resident page. */
export async function MoveSection({ slug, orgId, residentId, buildingId, hasBed, needsBed, today, currency, fees, plans, canChangeFees }: {
  slug: string; orgId: string; residentId: string; buildingId: string; hasBed: boolean; needsBed: boolean; today: string; currency: string;
  fees: MoveFee[]; plans: MovePlan[]; canChangeFees: boolean;
}) {
  const supabase = await createClient();
  const [buildings, neighbours] = await Promise.all([
    supabase.from("buildings").select("id, name").eq("organization_id", orgId).is("archived_at", null).order("name"),
    hasBed
      ? supabase.from("bed_directory").select("resident_id, resident_name, room_label, bed_label").eq("building_id", buildingId)
          .not("resident_id", "is", null).neq("resident_id", residentId).order("room_label").order("bed_label")
      : Promise.resolve({ data: [] }),
  ]);
  const places = buildings.data ?? [];
  const people = (neighbours.data ?? []).flatMap((n) => (n.resident_id ? [{ id: n.resident_id, name: n.resident_name ?? "", bed: `Room ${n.room_label} · Bed ${n.bed_label}` }] : []));
  if (!hasBed && places.length < 2) return null;   // nowhere to move to

  return (
    <div className="mt-4 space-y-2">
      <InlineDisclosure label={hasBed ? "Move to another room or building" : "Move to another building"}>
        <MoveForm slug={slug} residentId={residentId} buildingId={buildingId} buildings={places} needsBed={needsBed} today={today} currency={currency}
          fees={fees} plans={plans} canChangeFees={canChangeFees} />
      </InlineDisclosure>
      {hasBed && people.length > 0 ? (
        <InlineDisclosure label="Swap beds"><SwapForm slug={slug} residentId={residentId} people={people} today={today} /></InlineDisclosure>
      ) : null}
    </div>
  );
}

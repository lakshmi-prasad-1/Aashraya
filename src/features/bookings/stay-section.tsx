import { Card, SectionTitle } from "@/components/kit";
import { InlineDisclosure } from "@/components/disclosure";
import { ActionForm, Field, SmallButton } from "@/components/ui";
import { createClient } from "@/lib/supabase/server";
import { formatDate, formatMoney } from "@/lib/format";
import { cancelReservation, declineRenewal, moveNow } from "./actions";
import { bedLabel } from "./labels";
import { RenewForm } from "./renew-form";

/** "Stay period" on the resident page: until when they stay, a planned move, their request to stay longer, and the form to extend. */
export async function StaySection({ slug, resident, today, currency, hasBed, canChangeFees }: {
  slug: string; resident: { id: string; building_id: string; stay_until: string | null }; today: string; currency: string; hasBed: boolean; canChangeFees: boolean;
}) {
  const supabase = await createClient();
  const [moves, renewals, fees] = await Promise.all([
    supabase.from("bed_reservations").select("id, from_date, building_id, beds(label, rooms(label)), buildings(name)").eq("resident_id", resident.id).eq("kind", "move").eq("status", "active").order("from_date"),
    supabase.from("stay_renewals").select("id, source, status, old_until, new_until, same_bed, preferred_bed, new_rent, rent_from, note, manager_note, created_at")
      .eq("resident_id", resident.id).order("created_at", { ascending: false }).limit(10),
    canChangeFees
      ? supabase.from("resident_fee_assignments").select("id, label, amount, auto_extend_days").eq("resident_id", resident.id).eq("status", "active").not("cycle_unit", "is", null).order("created_at")
      : Promise.resolve({ data: null }),
  ]);
  const pending = (renewals.data ?? []).find((r) => r.status === "pending");
  const past = (renewals.data ?? []).filter((r) => r.status === "approved");
  const ended = resident.stay_until !== null && resident.stay_until <= today;
  const hidden = { slug, residentId: resident.id };

  return (
    <div id="stay" className="scroll-mt-20"><Card>
      <SectionTitle>Stay period</SectionTitle>
      <p className={`text-sm ${ended ? "font-semibold text-red-700" : "text-zinc-800"}`}>
        {resident.stay_until === null ? "No end date agreed." : ended ? `The agreed period ended on ${formatDate(resident.stay_until)}. Extend it, or record their leaving date.` : `Agreed until ${formatDate(resident.stay_until)}.`}
      </p>

      {(moves.data ?? []).map((m) => (
        <div key={m.id} className="mt-4 rounded-lg border border-zinc-200 p-4 text-sm">
          <p className="mb-3 font-medium text-zinc-900">Moves to {m.building_id !== resident.building_id ? `${(Array.isArray(m.buildings) ? m.buildings[0] : m.buildings)?.name ?? "another building"} · ` : ""}{bedLabel(m.beds)} on {formatDate(m.from_date)}</p>
          <div className="flex flex-wrap items-start gap-3">
            <ActionForm action={moveNow} hidden={{ ...hidden, reservationId: m.id }}>
              <SmallButton dialog confirm="Move them to the new bed today?" dialogTitle="Move now" dialogConfirmLabel="Move now">Move now</SmallButton>
            </ActionForm>
            <ActionForm action={cancelReservation} hidden={{ ...hidden, reservationId: m.id, reason: "Move cancelled" }}>
              <SmallButton danger dialog confirm="Cancel the planned move? They stay in their current bed." dialogTitle="Cancel move" dialogConfirmLabel="Cancel move">Cancel move</SmallButton>
            </ActionForm>
          </div>
        </div>
      ))}

      {pending ? (
        <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="font-semibold">Asked to stay {pending.new_until ? `until ${formatDate(pending.new_until)}` : "with no end date"}, {pending.same_bed ? "in the same bed" : `in another bed${pending.preferred_bed ? ` (${pending.preferred_bed})` : ""}`}.</p>
          {pending.note ? <p className="mt-1 whitespace-pre-wrap">{pending.note}</p> : null}
          <InlineDisclosure label="Decline">
            <ActionForm action={declineRenewal} hidden={{ slug, renewalId: pending.id }}>
              <Field label="Reply to resident" name="note" optional maxLength={500} />
              <SmallButton danger>Decline request</SmallButton>
            </ActionForm>
          </InlineDisclosure>
        </div>
      ) : null}

      <div className="mt-4">
        <InlineDisclosure key={pending?.id ?? "none"} label={pending ? "Approve and extend" : "Extend stay"} defaultOpen={Boolean(pending)}>
          <RenewForm slug={slug} residentId={resident.id} buildingId={resident.building_id} today={today} currency={currency} stayUntil={resident.stay_until}
            hasBed={hasBed} canChangeFees={canChangeFees}
            rents={(fees.data ?? []).map((f) => ({ id: f.id, label: f.label, amount: Number(f.amount), extendsItself: f.auto_extend_days !== null }))}
            request={pending ? { until: pending.new_until, sameBed: pending.same_bed } : undefined} />
        </InlineDisclosure>
      </div>

      {past.length > 0 ? (
        <ul className="mt-4 space-y-1 border-t border-zinc-100 pt-4 text-sm text-zinc-600">
          {past.map((r) => (
            <li key={r.id}>
              Extended {r.old_until ? `from ${formatDate(r.old_until)} ` : ""}{r.new_until ? `to ${formatDate(r.new_until)}` : "with no end date"}
              {r.same_bed ? "" : ", new bed"}{r.new_rent !== null ? `, rent ${formatMoney(r.new_rent, currency)} from ${formatDate(r.rent_from)}` : ""}
            </li>
          ))}
        </ul>
      ) : null}
    </Card></div>
  );
}

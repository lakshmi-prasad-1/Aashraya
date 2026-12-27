"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { dbError } from "@/lib/db-error";
import { formatDate } from "@/lib/format";
import { PAYMENT_METHODS } from "@/lib/payment-methods";
import { isValidIsoDate, uuid } from "@/lib/validation";
import { parseAmount } from "@/features/fees/parse";
import type { FormState } from "@/app/login/actions";
import { plainPhone } from "./dates";

const text = (v: FormDataEntryValue | null) => String(v ?? "").trim();
const phoneOk = (v: string) => v === "" || /^[0-9+\-\s()]{6,20}$/.test(v);

/** A date field: blank is null, anything else must be a real date. `undefined` means "typed, but not a date". */
function dateOf(v: FormDataEntryValue | null): string | null | undefined {
  const s = text(v);
  if (!s) return null;
  return isValidIsoDate(s) ? s : undefined;
}

function refresh(slug: string) {
  revalidatePath(`/o/${slug}`, "layout");
  revalidatePath("/me", "layout");
}

export type FreeBed = { id: string; name: string; note: string | null };

/** Beds that are free for the whole period. `to` null = no end date. */
export async function findFreeBeds(input: { buildingId: string; from: string; to?: string | null; reservationId?: string; residentId?: string }): Promise<{ beds: FreeBed[]; error?: string }> {
  await requireUser();
  const parsed = z.object({ buildingId: uuid, from: z.string().refine(isValidIsoDate), to: z.string().refine(isValidIsoDate).nullish(), reservationId: uuid.optional(), residentId: uuid.optional() }).safeParse(input);
  if (!parsed.success) return { beds: [] };
  const v = parsed.data;
  if (v.to && v.to <= v.from) return { beds: [], error: "The end date must be after the start date." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("bed_availability", {
    p_building: v.buildingId, p_from: v.from, p_to: v.to ?? undefined, p_ignore_reservation: v.reservationId, p_ignore_resident: v.residentId,
  });
  if (error) return { beds: [], error: dbError(error) };
  return {
    beds: (data ?? []).map((b) => ({
      id: b.bed_id, name: `${b.floor_label} · Room ${b.room_label} · Bed ${b.bed_label}`,
      note: b.busy_until ? `empty from ${formatDate(b.busy_until)}` : null,
    })),
  };
}

function readReservation(formData: FormData) {
  const name = text(formData.get("name"));
  const phone = text(formData.get("phone"));
  const from = dateOf(formData.get("from"));
  const to = dateOf(formData.get("to"));
  const bed = uuid.safeParse(formData.get("bedId"));
  const note = text(formData.get("note"));
  if (!name) return { error: "Enter the person's name" };
  if (!phoneOk(phone)) return { error: "Phone numbers can only have digits, +, - and spaces" };
  if (!from) return { error: "Choose the arrival date" };
  if (to === undefined) return { error: "Enter a valid end date" };
  if (!bed.success) return { error: "Choose a bed" };
  if (note.length > 300) return { error: "Keep the note under 300 characters" };
  return { value: { name, phone: plainPhone(phone), from, to, bed: bed.data, note } };
}

export async function createReservation(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = text(formData.get("slug"));
  const building = uuid.safeParse(formData.get("buildingId"));
  if (!building.success) return { error: "Choose a building" };
  const r = readReservation(formData);
  if (!r.value) return { error: r.error };
  const hold = z.coerce.number().int().min(0).max(30).safeParse(formData.get("holdDays"));
  if (!hold.success) return { error: "Hold the bed for 0 to 30 days after the arrival date" };
  const enquiry = uuid.optional().safeParse(text(formData.get("enquiryId")) || undefined);
  if (!enquiry.success) return { error: "Invalid enquiry" };

  let token = 0;
  let method: string | undefined;
  let tokenOn: string | undefined;
  if (text(formData.get("token"))) {
    const amount = parseAmount(formData.get("token"), true);
    if (!amount.ok) return { error: amount.error };
    const m = z.enum(PAYMENT_METHODS).safeParse(formData.get("tokenMethod"));
    if (!m.success) return { error: "Choose how the token was paid" };
    const on = dateOf(formData.get("tokenOn"));
    if (on === undefined) return { error: "Enter a valid token date" };
    token = amount.value; method = m.data; tokenOn = on ?? undefined;
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("create_reservation", {
    p_building: building.data, p_bed: r.value.bed, p_name: r.value.name, p_phone: r.value.phone, p_from: r.value.from, p_to: r.value.to ?? undefined,
    p_hold_days: hold.data, p_note: r.value.note, p_token: token, p_token_method: method, p_token_on: tokenOn, p_enquiry: enquiry.data,
  });
  if (error) return { error: dbError(error) };
  refresh(slug);
  return { success: `Bed reserved for ${r.value.name} from ${formatDate(r.value.from)}` };
}

export async function changeReservation(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = text(formData.get("slug"));
  const id = uuid.safeParse(formData.get("reservationId"));
  if (!id.success) return { error: "Invalid reservation" };
  const r = readReservation(formData);
  if (!r.value) return { error: r.error };
  const holdUntil = dateOf(formData.get("holdUntil"));
  if (!holdUntil) return { error: "Choose until when the bed is held" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("change_reservation", {
    p_id: id.data, p_bed: r.value.bed, p_name: r.value.name, p_phone: r.value.phone, p_from: r.value.from,
    p_to: r.value.to as string, p_hold_until: holdUntil, p_note: r.value.note,
  });
  if (error) return { error: dbError(error) };
  refresh(slug);
  return { success: "Reservation changed" };
}

/** Cancels a reservation, or a move that was scheduled for a resident. */
export async function cancelReservation(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = text(formData.get("slug"));
  const id = uuid.safeParse(formData.get("reservationId"));
  const reason = text(formData.get("reason"));
  if (!id.success) return { error: "Invalid reservation" };
  if (!reason) return { error: "Say why it is being cancelled" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("cancel_reservation", { p_id: id.data, p_reason: reason, p_token_action: text(formData.get("tokenAction")) || undefined });
  if (error) return { error: dbError(error) };
  refresh(slug);
  return { success: "Cancelled. The bed is free again." };
}

export async function settleToken(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = text(formData.get("slug"));
  const id = uuid.safeParse(formData.get("reservationId"));
  const action = z.enum(["refunded", "forfeited"]).safeParse(formData.get("tokenAction"));
  if (!id.success || !action.success) return { error: "Say whether the token was given back or kept" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("resolve_reservation_token", { p_id: id.data, p_action: action.data });
  if (error) return { error: dbError(error) };
  refresh(slug);
  return { success: "Saved" };
}

export async function moveNow(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = text(formData.get("slug"));
  const id = uuid.safeParse(formData.get("reservationId"));
  if (!id.success) return { error: "Invalid move" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("move_now", { p_id: id.data });
  if (error) return { error: dbError(error) };
  refresh(slug);
  return { success: "Moved to the new bed" };
}

/** Extends (or changes) a resident's stay. Approves their own request too, when they made one. */
export async function renewStay(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = text(formData.get("slug"));
  const resident = uuid.safeParse(formData.get("residentId"));
  if (!resident.success) return { error: "Invalid resident" };
  const openEnded = formData.get("openEnded") === "on";
  const until = dateOf(formData.get("until"));
  if (!openEnded && !until) return { error: "Choose the new end date, or tick \"No end date\"" };

  let bed: string | undefined;
  let moveOn: string | undefined;
  if (formData.get("bedChoice") === "other") {
    const b = uuid.safeParse(formData.get("bedId"));
    const on = dateOf(formData.get("moveOn"));
    if (!on) return { error: "Choose the date they move" };
    if (!b.success) return { error: "Choose the new bed" };
    bed = b.data; moveOn = on;
  }

  let assignment: string | undefined;
  let rent: number | undefined;
  let rentFrom: string | undefined;
  if (text(formData.get("rent"))) {
    const amount = parseAmount(formData.get("rent"), true);
    if (!amount.ok) return { error: amount.error };
    const a = uuid.safeParse(formData.get("assignmentId"));
    if (!a.success) return { error: "Choose which fee gets the new amount" };
    const from = dateOf(formData.get("rentFrom"));
    if (!from) return { error: "Choose when the new rent starts" };
    assignment = a.data; rent = amount.value; rentFrom = from;
  }
  const note = text(formData.get("note"));
  if (note.length > 500) return { error: "Keep the note under 500 characters" };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("renew_stay", {
    p_resident: resident.data, p_until: openEnded ? undefined : (until as string), p_new_bed: bed, p_move_on: moveOn,
    p_assignment: assignment, p_rent: rent, p_rent_from: rentFrom, p_extend_dues: formData.get("extendDues") === "on", p_note: note || undefined,
  });
  if (error) return { error: dbError(error) };
  refresh(slug);
  const r = data as { moved: string | null; move_on: string | null; rent_from: string | null; dues_added: number };
  return {
    success: [
      openEnded ? "Stay continues with no end date." : `Stay extended until ${formatDate(until as string)}.`,
      r.moved === "now" ? "Moved to the new bed." : r.moved === "scheduled" ? `The move is planned for ${formatDate(r.move_on)}.` : "",
      r.rent_from ? `The new rent starts on ${formatDate(r.rent_from)}.` : "",
      r.dues_added > 0 ? `${r.dues_added} more ${r.dues_added === 1 ? "due" : "dues"} added.` : "",
    ].filter(Boolean).join(" "),
  };
}

export async function declineRenewal(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = text(formData.get("slug"));
  const id = uuid.safeParse(formData.get("renewalId"));
  if (!id.success) return { error: "Invalid request" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("decline_renewal", { p_id: id.data, p_note: text(formData.get("note")) || undefined });
  if (error) return { error: dbError(error) };
  refresh(slug);
  return { success: "Request declined" };
}

// ---------------------------------------------------------------------------
// The resident's own side
// ---------------------------------------------------------------------------
export async function requestMyRenewal(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const until = dateOf(formData.get("until"));
  if (until === undefined) return { error: "Enter a valid date" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("request_my_renewal", {
    p_until: until as string, p_same_bed: formData.get("sameBed") !== "no", p_preferred_bed: text(formData.get("preferredBed")), p_note: text(formData.get("note")),
  });
  if (error) return { error: error.code === "42501" ? "Stay requests are turned off by the property." : dbError(error) };
  revalidatePath("/me", "layout");
  return { success: "Your request has been sent to the property team." };
}

export async function withdrawMyRenewal(): Promise<FormState> {
  await requireUser();
  const supabase = await createClient();
  const { error } = await supabase.rpc("withdraw_my_renewal");
  if (error) return { error: dbError(error) };
  revalidatePath("/me", "layout");
  return { success: "Request withdrawn" };
}

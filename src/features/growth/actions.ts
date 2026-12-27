"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { dbError } from "@/lib/db-error";
import { isValidIsoDate, uuid } from "@/lib/validation";
import { parseAmount } from "@/features/fees/parse";
import type { FormState } from "@/app/login/actions";
import { ENQUIRY_SOURCES, ENQUIRY_STATUSES, UTILITY_KINDS } from "./constants";

const text = (v: FormDataEntryValue | null) => String(v ?? "").trim();
/** An optional calendar date: blank is fine, anything else must be a real date. */
function optionalDate(v: FormDataEntryValue | null): { ok: true; value: string | null } | { ok: false } {
  const s = text(v);
  if (!s) return { ok: true, value: null };
  return isValidIsoDate(s) ? { ok: true, value: s } : { ok: false };
}
const oneOf = <T extends readonly string[]>(list: T, v: FormDataEntryValue | null) => (list as readonly string[]).includes(text(v)) ? (text(v) as T[number]) : null;

async function orgIdFor(slug: string) {
  const supabase = await createClient();
  const { data } = await supabase.from("organizations").select("id").eq("slug", slug).maybeSingle();
  return { supabase, orgId: data?.id as string | undefined };
}

// ---------------------------------------------------------------------------
// Notice and exit
// ---------------------------------------------------------------------------
export async function giveNotice(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = text(formData.get("slug"));
  const resident = uuid.safeParse(formData.get("residentId"));
  const leaveOn = optionalDate(formData.get("leaveOn"));
  const note = z.string().trim().max(300, "Keep the note under 300 characters").safeParse(formData.get("note") ?? "");
  if (!resident.success) return { error: "Invalid resident" };
  if (!leaveOn.ok || !leaveOn.value) return { error: "Choose the date the resident will leave" };
  if (!note.success) return { error: note.error.issues[0].message };
  const supabase = await createClient();
  const { error } = await supabase.rpc("give_notice", { p_resident: resident.data, p_leave_on: leaveOn.value, p_note: note.data });
  if (error) return { error: dbError(error) };
  revalidatePath(`/o/${slug}/residents`);
  return { success: "Notice saved. The managers have been told, and you will be reminded before the leaving date." };
}

export async function cancelNotice(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = text(formData.get("slug"));
  const resident = uuid.safeParse(formData.get("residentId"));
  if (!resident.success) return { error: "Invalid resident" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("cancel_notice", { p_resident: resident.data });
  if (error) return { error: dbError(error) };
  revalidatePath(`/o/${slug}/residents`);
  return { success: "Notice cancelled" };
}

// ---------------------------------------------------------------------------
// Enquiries
// ---------------------------------------------------------------------------
export async function createEnquiry(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = text(formData.get("slug"));
  const name = z.string().trim().min(1, "Enter the person's name").max(80, "Name is too long").safeParse(formData.get("name"));
  const phone = z.string().trim().max(20, "Phone is too long").regex(/^[0-9+()\-\s]*$/, "Phone can have digits, spaces, + and - only").safeParse(formData.get("phone") ?? "");
  const building = text(formData.get("buildingId")) ? uuid.safeParse(formData.get("buildingId")) : { success: true as const, data: null };
  const source = oneOf(ENQUIRY_SOURCES.map((s) => s[0]), formData.get("source"));
  const joinOn = optionalDate(formData.get("expectedJoinOn"));
  const followUp = optionalDate(formData.get("followUpOn"));
  const notes = z.string().trim().max(1000, "Keep the notes under 1000 characters").safeParse(formData.get("notes") ?? "");
  const budgetText = text(formData.get("budget"));
  const budget = budgetText ? parseAmount(budgetText, false) : { ok: true as const, value: null };
  if (!name.success) return { error: name.error.issues[0].message };
  if (!phone.success) return { error: phone.error.issues[0].message };
  if (!building.success) return { error: "Choose a valid building" };
  if (!source) return { error: "Choose where the enquiry came from" };
  if (!joinOn.ok || !followUp.ok) return { error: "Enter valid dates" };
  if (!notes.success) return { error: notes.error.issues[0].message };
  if (!budget.ok) return { error: "Budget: " + budget.error };

  const { supabase, orgId } = await orgIdFor(slug);
  if (!orgId) return { error: "Organization not found" };
  const { error } = await supabase.rpc("create_enquiry", {
    p_org: orgId, p_building: building.data as string, p_name: name.data, p_phone: phone.data, p_source: source,
    p_expected_join_on: joinOn.value as string, p_follow_up_on: followUp.value as string, p_budget: budget.value as number, p_notes: notes.data,
  });
  if (error) return { error: dbError(error) };
  revalidatePath(`/o/${slug}/enquiries`);
  return { success: "Enquiry saved" };
}

export async function updateEnquiry(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = text(formData.get("slug"));
  const id = uuid.safeParse(formData.get("enquiryId"));
  const status = oneOf(ENQUIRY_STATUSES.map((s) => s[0]).filter((s) => s !== "joined"), formData.get("status"));
  const visitOn = optionalDate(formData.get("visitOn"));
  const followUp = optionalDate(formData.get("followUpOn"));
  const joinOn = optionalDate(formData.get("expectedJoinOn"));
  const notes = z.string().trim().max(1000, "Keep the notes under 1000 characters").safeParse(formData.get("notes") ?? "");
  const lost = z.string().trim().max(200, "Keep the reason under 200 characters").safeParse(formData.get("lostReason") ?? "");
  const tokenText = text(formData.get("tokenAmount"));
  const token = tokenText ? parseAmount(tokenText, false) : { ok: true as const, value: null };
  if (!id.success || !status) return { error: "Invalid request" };
  if (!visitOn.ok || !followUp.ok || !joinOn.ok) return { error: "Enter valid dates" };
  if (!notes.success) return { error: notes.error.issues[0].message };
  if (!lost.success) return { error: lost.error.issues[0].message };
  if (!token.ok) return { error: "Token amount: " + token.error };

  const supabase = await createClient();
  const { error } = await supabase.rpc("update_enquiry", {
    p_id: id.data, p_status: status, p_visit_on: visitOn.value as string, p_follow_up_on: followUp.value as string,
    p_expected_join_on: joinOn.value as string, p_token_amount: token.value as number, p_notes: notes.data, p_lost_reason: lost.data,
  });
  if (error) return { error: dbError(error) };
  revalidatePath(`/o/${slug}/enquiries`);
  return { success: "Saved" };
}

/** Opens the "add resident" form with this person's details filled in. */
export async function startResidentFromEnquiry(formData: FormData) {
  await requireUser();
  const slug = text(formData.get("slug"));
  const id = uuid.safeParse(formData.get("enquiryId"));
  if (!id.success) redirect(`/o/${slug}/enquiries`);
  redirect(`/o/${slug}/residents/new?enquiry=${id.data}`);
}

// ---------------------------------------------------------------------------
// Utility bills
// ---------------------------------------------------------------------------
export async function splitUtilityBill(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = text(formData.get("slug"));
  const building = uuid.safeParse(formData.get("buildingId"));
  const room = text(formData.get("roomId")) ? uuid.safeParse(formData.get("roomId")) : { success: true as const, data: null };
  const kind = oneOf(UTILITY_KINDS.map((k) => k[0]), formData.get("kind"));
  const label = z.string().trim().min(1, "Give the bill a name").max(80, "Name is too long (80 characters at most)").safeParse(formData.get("label"));
  const total = parseAmount(formData.get("total"), true);
  const start = optionalDate(formData.get("periodStart"));
  const end = optionalDate(formData.get("periodEnd"));
  const due = optionalDate(formData.get("dueOn"));
  const mode = oneOf(["equal", "by_days"] as const, formData.get("mode"));
  const note = z.string().trim().max(300, "Keep the note under 300 characters").safeParse(formData.get("note") ?? "");
  if (!building.success || !room.success) return { error: "Invalid place" };
  if (!kind) return { error: "Choose the kind of bill" };
  if (!label.success) return { error: label.error.issues[0].message };
  if (!total.ok) return { error: total.error };
  if (!start.ok || !start.value || !end.ok || !end.value || !due.ok || !due.value) return { error: "Enter valid dates" };
  if (!mode) return { error: "Choose how to split the bill" };
  if (!note.success) return { error: note.error.issues[0].message };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("split_utility_bill", {
    p_building: building.data, p_room: room.data as string, p_kind: kind, p_label: label.data, p_total: total.value,
    p_start: start.value, p_end: end.value, p_due_on: due.value, p_mode: mode, p_note: note.data,
  });
  if (error?.code === "23505") return { error: "This bill has already been split for that place and period." };
  if (error || !data) return { error: error ? dbError(error) : "Could not split the bill" };
  revalidatePath(`/o/${slug}/utilities`);
  revalidatePath(`/o/${slug}/fees`);
  return { success: "Done. Every resident now has their share as a due." };
}

/** Cancels a bill that was split by mistake: what is still owed for it is waived. Refused while anyone has paid towards it. */
export async function voidUtilityBill(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = text(formData.get("slug"));
  const bill = uuid.safeParse(formData.get("billId"));
  const reason = z.string().trim().min(1, "Say why the bill is being cancelled").max(200, "Keep the reason under 200 characters").safeParse(formData.get("reason") ?? "");
  if (!bill.success) return { error: "Invalid bill" };
  if (!reason.success) return { error: reason.error.issues[0].message };
  const supabase = await createClient();
  const { error } = await supabase.rpc("void_utility_bill", { p_bill: bill.data, p_reason: reason.data });
  if (error) return { error: error.code === "23503" ? "That bill no longer exists. Refresh the page." : dbError(error) };
  revalidatePath(`/o/${slug}/utilities`);
  revalidatePath(`/o/${slug}/fees`);
  return { success: "Bill cancelled. Nothing is left to collect for it." };
}

/** Deletes an enquiry that was entered by mistake. One that became a resident is kept as the record of how they joined. */
export async function deleteEnquiry(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = text(formData.get("slug"));
  const enquiry = uuid.safeParse(formData.get("enquiryId"));
  if (!enquiry.success) return { error: "Invalid enquiry" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("delete_enquiry", { p_enquiry: enquiry.data });
  if (error) return { error: error.code === "23503" ? "That enquiry no longer exists. Refresh the page." : dbError(error) };
  revalidatePath(`/o/${slug}/enquiries`);
  return { success: "Enquiry deleted" };
}

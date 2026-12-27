"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { dbError } from "@/lib/db-error";
import { saveAttachment } from "@/lib/storage/attachments";
import { validateUploadedFile } from "@/lib/storage/validation";
import { PAYMENT_METHODS } from "@/lib/payment-methods";
import { isoDate, uuid } from "@/lib/validation";
import { parseAmount } from "./parse";
import { readAdvanced, readCycle, toOptions } from "@/features/billing/cycle";
import type { FormState } from "@/app/login/actions";

function refresh(slug: string) {
  revalidatePath(`/o/${slug}`, "layout");
}

// ---------------------------------------------------------------------------------------------------------------
export async function createFeePlan(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = String(formData.get("slug"));
  const name = z.string().trim().min(1, "Enter a plan name").max(80).safeParse(formData.get("name"));
  const amount = parseAmount(formData.get("amount"), true);
  const cycle = readCycle((k) => formData.get(k) as string | null, false);
  const service = z.enum(["stay", "food", "other"]).safeParse(formData.get("service"));
  const buildingId = z.string().uuid().nullable().safeParse(formData.get("buildingId") || null);
  if (!name.success) return { error: name.error.issues[0].message };
  if (!amount.ok) return { error: amount.error };
  if (!cycle.ok) return { error: cycle.error };
  if (!service.success || !buildingId.success) return { error: "Check the plan details" };

  const supabase = await createClient();
  const { data: org } = await supabase.from("organizations").select("id").eq("slug", slug).maybeSingle();
  if (!org) return { error: "Organization not found" };

  const { error } = await supabase.from("fee_plans").insert({
    organization_id: org.id, building_id: buildingId.data, name: name.data, service: service.data,
    amount: amount.value, cycle_mode: cycle.cycle,
    cycle_unit: cycle.cycle === "every" ? cycle.unit : null, cycle_every: cycle.cycle === "every" ? cycle.every : null,
  });
  if (error) return { error: dbError(error) };
  refresh(slug);
  return { success: "Fee plan created" };
}

export async function archiveFeePlan(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = String(formData.get("slug"));
  const id = uuid.safeParse(formData.get("id"));
  if (!id.success) return { error: "Invalid plan" };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("fee_plans").update({ archived_at: new Date().toISOString() }).eq("id", id.data).is("archived_at", null).select("id");
  if (error) return { error: dbError(error) };
  if (!data?.length) return { error: "Not found, or you don't have permission." };
  refresh(slug);
  return { success: "Plan removed (fees already assigned are not changed)" };
}

// ---------------------------------------------------------------------------------------------------------------
export async function assignFee(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = String(formData.get("slug"));
  const residentId = uuid.safeParse(formData.get("residentId"));
  const planId = z.string().uuid().nullable().safeParse(formData.get("planId") || null);
  const start = isoDate.safeParse(formData.get("startDate"));
  const termsRaw = String(formData.get("terms") ?? "").trim();
  const terms = termsRaw === "" ? null : z.coerce.number().int().min(1, "Terms must be at least 1").max(60, "At most 60 terms").safeParse(termsRaw);
  if (!residentId.success || !planId.success) return { error: "Invalid request" };
  if (!start.success) return { error: "Enter a valid start date" };
  if (terms && !terms.success) return { error: terms.error.issues[0].message };

  // With a plan, the amount is an optional override; without one it is required.
  const rawAmount = formData.get("amount");
  const hasAmount = typeof rawAmount === "string" && rawAmount.trim() !== "";
  const amount = hasAmount ? parseAmount(rawAmount, true) : null;
  if (amount && !amount.ok) return { error: amount.error };
  if (!planId.data && !amount) return { error: "Enter the amount" };

  // How often it repeats is always chosen here; the deadline, first/last period and extension come from the building's
  // billing rule unless "Change the billing terms" was ticked.
  const get = (k: string) => formData.get(k) as string | null;
  const cycle = readCycle(get, Boolean(planId.data));
  if (!cycle.ok) return { error: cycle.error };
  let advanced = null;
  if (get("customize") === "on") {
    const a = readAdvanced(get);
    if (!a.ok) return { error: a.error };
    advanced = a.value;
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("create_fee_assignment", {
    p_resident: residentId.data,
    p_plan: planId.data as string,
    p_label: String(formData.get("label") ?? ""),
    p_amount: (amount && amount.ok ? amount.value : null) as number,
    p_start: start.data,
    p_terms: (terms && terms.success ? terms.data : null) as number,
    p_options: toOptions(cycle, advanced) as never,
  });
  if (error) return { error: dbError(error) };
  refresh(slug);
  return { success: "Fee added" };
}

/** A fee that was saved with the wrong rhythm ("every month" instead of one total). Payments stay as they are. */
export async function correctFeeCycle(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const id = uuid.safeParse(formData.get("assignmentId"));
  const cycle = readCycle((k) => formData.get(k) as string | null, false);
  if (!id.success) return { error: "Choose a fee" };
  if (!cycle.ok) return { error: cycle.error };
  const every = cycle.cycle === "every" ? cycle : null;
  const supabase = await createClient();
  const { error } = await supabase.rpc("correct_fee_cycle", { p_assignment: id.data, p_unit: (every?.unit ?? null) as string, p_every: (every?.every ?? null) as number });
  if (error) return { error: dbError(error) };
  refresh(String(formData.get("slug")));
  revalidatePath("/me", "layout");
  return { success: "Corrected. Payments stay as they were." };
}

export async function setFeeAuto(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const id = uuid.safeParse(formData.get("assignmentId"));
  if (!id.success) return { error: "Choose a fee" };
  const on = formData.get("on") === "1";
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_fee_auto", { p_assignment: id.data, p_on: on });
  if (error) return { error: dbError(error) };
  refresh(String(formData.get("slug")));
  return { success: on ? "Next bills are added automatically" : "Next bills are no longer added automatically" };
}

export async function renewAssignment(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = String(formData.get("slug"));
  const id = uuid.safeParse(formData.get("assignmentId"));
  const terms = z.coerce.number().int().min(1).max(60).safeParse(formData.get("terms"));
  if (!id.success || !terms.success) return { error: "Choose how many bills to add (1 to 60)" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("renew_assignment", { p_assignment: id.data, p_terms: terms.data });
  if (error) return { error: dbError(error) };
  refresh(slug);
  return { success: `${terms.data} more ${terms.data === 1 ? "bill" : "bills"} added` };
}

// ---------------------------------------------------------------------------------------------------------------
export async function recordPayment(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = String(formData.get("slug"));
  const residentId = uuid.safeParse(formData.get("residentId"));
  const amount = parseAmount(formData.get("amount"), true);
  const method = z.enum(PAYMENT_METHODS).safeParse(formData.get("method"));
  const paidOn = isoDate.safeParse(formData.get("paidOn"));
  const key = uuid.safeParse(formData.get("idempotencyKey"));
  const dueIds = z.array(uuid).safeParse(formData.getAll("dueIds"));
  if (!residentId.success || !key.success || !dueIds.success) return { error: "Invalid request. Refresh the page and try again." };
  if (!amount.ok) return { error: amount.error };
  if (!method.success) return { error: "Choose how it was paid" };
  if (!paidOn.success) return { error: "Enter a valid payment date" };

  const proofCheck = await validateUploadedFile(formData.get("proof"));
  if (proofCheck && !proofCheck.ok) return { error: proofCheck.error };

  const supabase = await createClient();
  const { data: paymentId, error } = await supabase.rpc("record_payment", {
    p_resident: residentId.data,
    p_amount: amount.value,
    p_method: method.data,
    p_reference: String(formData.get("reference") ?? "").slice(0, 100),
    p_paid_on: paidOn.data,
    p_note: String(formData.get("note") ?? "").slice(0, 300),
    p_idempotency: key.data,
    p_due_ids: dueIds.data.length ? dueIds.data : undefined,
  });
  if (error) return { error: dbError(error) };

  if (proofCheck?.ok && paymentId) {
    const { data: payRow } = await supabase
      .from("payments")
      .select("organization_id, building_id")
      .eq("id", paymentId)
      .maybeSingle();
    if (payRow) {
      const saved = await saveAttachment({
        supabase,
        orgId: payRow.organization_id,
        buildingId: payRow.building_id,
        entityType: "payment",
        entityId: paymentId,
        label: "Payment proof",
        file: proofCheck,
      });
      if (!saved.ok) {
        refresh(slug);
        return { success: `Payment recorded (proof upload failed: ${saved.error}).|${paymentId}`, id: paymentId };
      }
    }
  }

  refresh(slug);
  return { success: `Payment recorded.|${paymentId}`, id: paymentId };
}

export async function reversePayment(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = String(formData.get("slug"));
  const id = uuid.safeParse(formData.get("paymentId"));
  const reason = z.string().trim().min(1, "Give a reason").max(300).safeParse(formData.get("reason"));
  if (!id.success) return { error: "Invalid payment" };
  if (!reason.success) return { error: reason.error.issues[0].message };
  const supabase = await createClient();
  const { error } = await supabase.rpc("reverse_payment", { p_payment: id.data, p_reason: reason.data });
  if (error) return { error: dbError(error) };
  refresh(slug);
  return { success: "Payment reversed. The money is no longer counted against the dues." };
}

export async function addAdjustment(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = String(formData.get("slug"));
  const dueId = uuid.safeParse(formData.get("dueId"));
  const kind = z.enum(["discount", "waiver", "penalty"]).safeParse(formData.get("kind"));
  const amount = parseAmount(formData.get("amount"), true);
  const reason = z.string().trim().min(1, "Give a reason").max(300).safeParse(formData.get("reason"));
  if (!dueId.success || !kind.success) return { error: "Invalid request" };
  if (!amount.ok) return { error: amount.error };
  if (!reason.success) return { error: reason.error.issues[0].message };
  const supabase = await createClient();
  const { error } = await supabase.rpc("add_adjustment", { p_due: dueId.data, p_kind: kind.data, p_amount: amount.value, p_reason: reason.data });
  if (error) return { error: dbError(error) };
  refresh(slug);
  return { success: "Adjustment recorded" };
}

export async function recordDeposit(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = String(formData.get("slug"));
  const residentId = uuid.safeParse(formData.get("residentId"));
  const kind = z.enum(["received", "deduction", "refund"]).safeParse(formData.get("kind"));
  const amount = parseAmount(formData.get("amount"), true);
  const method = z.enum(PAYMENT_METHODS).safeParse(formData.get("method"));
  const on = isoDate.safeParse(formData.get("date"));
  if (!residentId.success || !kind.success || !method.success) return { error: "Invalid request" };
  if (!amount.ok) return { error: amount.error };
  if (!on.success) return { error: "Enter a valid date" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("record_deposit", {
    p_resident: residentId.data, p_kind: kind.data, p_amount: amount.value, p_method: method.data,
    p_reference: String(formData.get("reference") ?? "").slice(0, 100), p_date: on.data, p_note: String(formData.get("note") ?? "").slice(0, 300),
  });
  if (error) return { error: dbError(error) };
  refresh(slug);
  return { success: "Deposit entry recorded" };
}

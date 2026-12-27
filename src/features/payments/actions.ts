"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { dbError } from "@/lib/db-error";
import { formatMoney } from "@/lib/format";
import { MIME_EXTENSION, validateUploadedFile } from "@/lib/storage/validation";
import { parseAmount } from "@/features/fees/parse";
import type { FormState } from "@/app/login/actions";
import { getMyPayments, proofRuleSchema, questionsSchema } from "./data";
import { deleteQr, processQr, storeQr } from "./qr";
import { isUpiKind } from "./kinds";
import { readUtr } from "./pay-math";

const uuid = z.string().uuid();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const text = (v: FormDataEntryValue | null) => (typeof v === "string" ? v.trim() : "");

// ---- the resident ----------------------------------------------------------------------------------------------------
export async function submitMyPayment(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const id = uuid.safeParse(formData.get("id"));
  const account = uuid.safeParse(formData.get("accountId"));
  const purpose = z.enum(["month", "pending", "custom"]).safeParse(formData.get("purpose"));
  const amount = parseAmount(formData.get("amount"), true);
  const paidOn = isoDate.safeParse(formData.get("paidOn"));
  if (!id.success) return { error: "Refresh the page and try again" };
  if (!purpose.success) return { error: "Choose what you are paying" };
  if (!amount.ok) return { error: amount.error };
  if (!account.success) return { error: "Choose how you paid" };
  if (!paidOn.success) return { error: "Enter the date you paid" };

  const mine = await getMyPayments();
  if (!mine) return { error: "Payments are turned off for residents. Please contact your manager." };
  // a method that was switched off while they were paying is not in the list any more; the database decides about that one
  const method = mine.methods.find((m) => m.id === account.data);
  const utr = readUtr(formData.get("utr"), method ? isUpiKind(method.kind) : false);
  if (!utr.ok) return { error: utr.error };

  const file = await validateUploadedFile(formData.get("proof"));
  if (file && !file.ok) return { error: file.error };
  // The database checks this and the mandatory questions; asking here first avoids uploading for nothing. The page is refreshed because
  // the manager may have changed what is asked while the form was open. What was typed stays.
  if (method?.proof_rule === "required" && !file) {
    revalidatePath("/me/payments/pay");
    return { error: "Add the screenshot of your payment" };
  }
  const answers: Record<string, string> = {};
  for (const [name, value] of formData) if (name.startsWith("q:") && typeof value === "string") answers[name.slice(2)] = value;

  // The file goes up first and is recorded together with the payment, so a payment never exists without the proof it was sent with.
  const admin = createAdminClient();
  let proof: { id: string; mime: string; size: number; name: string } | undefined;
  let path = "";
  if (file?.ok) {
    proof = { id: crypto.randomUUID(), mime: file.mime, size: file.size, name: file.fileName };
    path = `${mine.org_id}/payment_submission/${id.data}/${proof.id}.${MIME_EXTENSION[file.mime]}`;
    const up = await admin.storage.from("attachments").upload(path, file.bytes, { contentType: file.mime, upsert: false });
    if (up.error) return { error: "The screenshot could not be uploaded, so nothing was sent. Please try again." };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("submit_my_payment", {
    p_id: id.data, p_account: account.data, p_amount: amount.value, p_utr: utr.value, p_paid_on: paidOn.data, p_purpose: purpose.data,
    p_note: text(formData.get("note")).slice(0, 300), p_advance_ok: formData.get("advanceOk") === "on", p_proof: proof, p_answers: answers,
  });
  if (path) {
    // Refused, or the same form had already been sent (then the first file is the one on record): this copy is not needed.
    const { data: kept, error: unsure } = await admin.from("attachments").select("id").eq("id", proof!.id).maybeSingle();
    if (!kept && !unsure) await admin.storage.from("attachments").remove([path]);
  }
  if (error) {
    if (!["23514", "22023", "42501"].includes(error.code ?? "")) console.error("submit_my_payment failed", { user: user.id, code: error.code });
    if (error.code === "23514") revalidatePath("/me/payments/pay");
    return { error: dbError(error) };
  }
  revalidatePath("/me", "layout");
  return { success: "Sent. Your manager will check it." };
}

export async function withdrawMyPayment(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const id = uuid.safeParse(formData.get("id"));
  if (!id.success) return { error: "Invalid request" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("withdraw_my_payment", { p_id: id.data });
  if (error) return { error: dbError(error) };
  revalidatePath("/me", "layout");
  return { success: "Taken back" };
}

// ---- the owner or manager ----------------------------------------------------------------------------------------------
function refreshMoney(slug: string) {
  revalidatePath(`/o/${slug}`, "layout");
  revalidatePath("/me", "layout");
}

export async function approvePayment(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const id = uuid.safeParse(formData.get("id"));
  if (!id.success) return { error: "Invalid request" };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("approve_payment_submission", { p_id: id.data });
  if (error) return { error: dbError(error) };
  refreshMoney(text(formData.get("slug")));
  const r = data as { receipt_no: string; already?: boolean; linked?: boolean; advance?: number };
  if (r.already) return { success: `Already approved. Receipt ${r.receipt_no}.` };
  if (r.linked) return { success: `Approved. It was already on receipt ${r.receipt_no}, so nothing was added twice.` };
  return { success: `Approved. Receipt ${r.receipt_no}.${Number(r.advance) > 0 ? ` ${formatMoney(r.advance, text(formData.get("currency")) || "INR")} kept as advance.` : ""}` };
}

export async function rejectPayment(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const id = uuid.safeParse(formData.get("id"));
  if (!id.success) return { error: "Invalid request" };
  const reason = text(formData.get("reason"));
  if (reason.length < 3) return { error: "Write why it is rejected. The resident sees this." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("reject_payment_submission", { p_id: id.data, p_reason: reason });
  if (error) return { error: dbError(error) };
  refreshMoney(text(formData.get("slug")));
  return { success: "Rejected. The resident can see the reason." };
}

// ---- where residents pay ----------------------------------------------------------------------------------------------
function readJson(value: string): unknown {
  try { return JSON.parse(value); } catch { return null; }
}

export async function savePaymentMethod(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = text(formData.get("slug"));
  const id = uuid.safeParse(formData.get("id"));
  const building = text(formData.get("buildingId"));
  if (!id.success || (building && !uuid.safeParse(building).success)) return { error: "Refresh the page and try again" };
  const proofRule = proofRuleSchema.safeParse(formData.get("proofRule"));
  const questions = questionsSchema.safeParse(readJson(text(formData.get("questions"))));
  if (!proofRule.success || !questions.success) return { error: "Refresh the page and try again" };
  const supabase = await createClient();
  const { data: org } = await supabase.from("organizations").select("id").eq("slug", slug).maybeSingle();
  if (!org) return { error: "Organization not found" };

  const qr = await processQr(formData.get("qr"));
  if (qr && !qr.ok) return { error: qr.error };
  const { data: before } = await supabase.from("payment_accounts").select("qr_version").eq("id", id.data).maybeSingle();
  const version = qr?.ok ? crypto.randomUUID() : undefined;
  if (qr?.ok && !(await storeQr(version!, qr.jpg))) return { error: "The QR picture could not be saved. Please try again." };

  const field = (name: string) => text(formData.get(name));
  const { error } = await supabase.rpc("save_payment_account", {
    p_org: org.id, p_building: (building || null) as string, p_id: id.data,
    p: {
      kind: field("kind"), label: field("label"), holder_name: field("holderName"), upi_id: field("upiId"), phone: field("phone"), bank_name: field("bankName"),
      account_number: field("accountNumber"), ifsc: field("ifsc"), instructions: field("instructions"), qr_version: version ?? "", remove_qr: formData.get("removeQr") === "on",
      proof_rule: proofRule.data, questions: questions.data,
    },
  });
  if (error) {
    if (version) await deleteQr(version);
    return { error: dbError(error) };
  }
  const { data: after } = await supabase.from("payment_accounts").select("qr_version").eq("id", id.data).maybeSingle();
  if (before?.qr_version && after && after.qr_version !== before.qr_version) await deleteQr(before.qr_version);
  refreshMoney(slug);
  return { success: "Saved. Residents see it now." };
}

export async function changePaymentMethod(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const id = uuid.safeParse(formData.get("id"));
  const what = z.enum(["on", "off", "remove", "up", "down"]).safeParse(formData.get("do"));
  if (!id.success || !what.success) return { error: "Invalid request" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("change_payment_account", { p_id: id.data, p_do: what.data });
  if (error) return { error: dbError(error) };
  refreshMoney(text(formData.get("slug")));
  return what.data === "up" || what.data === "down" ? undefined : { success: { on: "Turned on", off: "Turned off. Residents no longer see it.", remove: "Removed" }[what.data] };
}

export async function setSharedMethods(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const building = uuid.safeParse(formData.get("buildingId"));
  if (!building.success) return { error: "Invalid building" };
  const on = formData.get("on") === "1";
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_building_shared_methods", { p_building: building.data, p_on: on });
  if (error) return { error: dbError(error) };
  refreshMoney(text(formData.get("slug")));
  return { success: on ? "The shared ones are shown too" : "Only this building's own ones are shown" };
}

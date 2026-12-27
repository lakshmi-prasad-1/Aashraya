"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { dbError } from "@/lib/db-error";
import { formatDate } from "@/lib/format";
import { isoDate, uuid } from "@/lib/validation";
import { parseAmount } from "@/features/fees/parse";
import type { FormState } from "@/app/login/actions";
import { feeLines, type FeeChange, type MoveResult } from "./move-text";

const text = (v: FormDataEntryValue | null) => String(v ?? "").trim();
const timing = z.enum(["next", "now"]);

function refresh(slug: string) {
  revalidatePath(`/o/${slug}`, "layout");
  revalidatePath("/me", "layout");
}

/** Our own database messages ("not allowed to change fees") are more useful than the general permission text. */
const say = (error: { code?: string; message?: string }) =>
  error.code === "42501" && error.message && error.message !== "Not allowed" ? error.message : dbError(error);

/** Reads what the form says about one fee: fields are named action:<id>, amount:<id>, plan:<id>. */
function readChange(formData: FormData, assignment: string): { value: FeeChange } | { error: string } {
  const action = z.enum(["keep", "amount", "plan", "stop"]).safeParse(formData.get(`action:${assignment}`) ?? "keep");
  if (!action.success) return { error: "Choose what happens to the fee" };
  if (action.data === "amount") {
    const amount = parseAmount(formData.get(`amount:${assignment}`), true);
    if (!amount.ok) return { error: amount.error };
    return { value: { assignment, action: "amount", amount: amount.value } };
  }
  if (action.data === "plan") {
    const plan = uuid.safeParse(formData.get(`plan:${assignment}`));
    if (!plan.success) return { error: "Choose the fee plan" };
    return { value: { assignment, action: "plan", plan: plan.data } };
  }
  return { value: { assignment, action: action.data } };
}

async function runMove(formData: FormData, dry: boolean): Promise<{ result: MoveResult } | { error: string }> {
  await requireUser();
  const resident = uuid.safeParse(formData.get("residentId"));
  const building = uuid.safeParse(formData.get("buildingId"));
  const bed = uuid.optional().safeParse(text(formData.get("bedId")) || undefined);
  const on = isoDate.safeParse(formData.get("date"));
  if (!resident.success) return { error: "Invalid resident" };
  if (!building.success) return { error: "Choose a building" };
  if (!bed.success) return { error: "Choose the new bed" };
  if (!on.success) return { error: "Choose the move date" };
  const changes: FeeChange[] = [];
  for (const id of formData.getAll("fee")) {
    const assignment = uuid.safeParse(id);
    if (!assignment.success) return { error: "Refresh the page and try again" };
    const c = readChange(formData, assignment.data);
    if ("error" in c) return c;
    if (c.value.action !== "keep") changes.push(c.value);
  }
  const when = timing.safeParse(formData.get("timing") ?? "next");
  if (!when.success) return { error: "Choose when the new amount starts" };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("move_resident", {
    p_resident: resident.data, p_building: building.data, p_bed: bed.data, p_on: on.data, p_changes: changes, p_timing: when.data,
    p_note: text(formData.get("note")) || undefined, p_dry: dry,
  });
  if (error) return { error: say(error) };
  return { result: data as unknown as MoveResult };
}

export type Preview = { lines: string[] } | { error: string };

/** Works the move out in the database without saving it. */
export async function previewMove(formData: FormData): Promise<Preview> {
  const r = await runMove(formData, true);
  return "error" in r ? r : { lines: feeLines(r.result, text(formData.get("currency")) || "INR") };
}

export async function moveResident(_prev: FormState, formData: FormData): Promise<FormState> {
  const r = await runMove(formData, false);
  if ("error" in r) return r;
  refresh(text(formData.get("slug")));
  const head = r.result.when === "planned" ? `The move is planned for ${formatDate(r.result.on)}.` : "Moved.";
  return { success: [head, ...feeLines(r.result, text(formData.get("currency")) || "INR")].join(" ") };
}

async function runFeeChange(formData: FormData, dry: boolean): Promise<{ result: MoveResult } | { error: string }> {
  await requireUser();
  const assignment = uuid.safeParse(formData.get("fee"));
  if (!assignment.success) return { error: "Invalid fee" };
  const change = readChange(formData, assignment.data);
  if ("error" in change) return change;
  const on = isoDate.safeParse(formData.get("date"));
  if (!on.success) return { error: "Choose the date" };
  const when = timing.safeParse(formData.get("timing") ?? "next");
  if (!when.success) return { error: "Choose when the new amount starts" };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("change_resident_fee", {
    p_assignment: assignment.data, p_change: change.value, p_on: on.data, p_timing: when.data, p_note: text(formData.get("note")) || undefined, p_dry: dry,
  });
  if (error) return { error: say(error) };
  return { result: data as unknown as MoveResult };
}

export async function previewFeeChange(formData: FormData): Promise<Preview> {
  const r = await runFeeChange(formData, true);
  return "error" in r ? r : { lines: feeLines(r.result, text(formData.get("currency")) || "INR") };
}

export async function changeFee(_prev: FormState, formData: FormData): Promise<FormState> {
  const r = await runFeeChange(formData, false);
  if ("error" in r) return r;
  refresh(text(formData.get("slug")));
  return { success: feeLines(r.result, text(formData.get("currency")) || "INR").join(" ") };
}

export async function swapBeds(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const a = uuid.safeParse(formData.get("residentId"));
  const b = uuid.safeParse(formData.get("otherId"));
  const on = isoDate.safeParse(formData.get("date"));
  if (!a.success || !b.success) return { error: "Choose who they swap with" };
  if (!on.success) return { error: "Choose the date" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("swap_beds", { p_a: a.data, p_b: b.data, p_on: on.data });
  if (error) return { error: say(error) };
  refresh(text(formData.get("slug")));
  return { success: "Beds swapped. Fees stay the same." };
}

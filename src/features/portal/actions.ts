"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { dbError } from "@/lib/db-error";
import { CATEGORIES } from "@/features/complaints/constants";
import { readResidentPortalForm } from "@/features/residents/portal-fields";
import type { FormState } from "@/app/login/actions";

export async function raiseMyComplaint(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const title = z.string().trim().min(1, "Give your complaint a short title").max(120, "Keep the title under 120 characters").safeParse(formData.get("title"));
  const description = z.string().trim().max(2000, "Keep the details under 2000 characters").safeParse(formData.get("description") ?? "");
  const category = z.enum(CATEGORIES.map((c) => c[0]) as [string, ...string[]]).safeParse(formData.get("category"));
  if (!title.success) return { error: title.error.issues[0].message };
  if (!description.success) return { error: description.error.issues[0].message };
  if (!category.success) return { error: "Choose a category" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("resident_raise_complaint", { p_title: title.data, p_description: description.data, p_category: category.data });
  if (error) return { error: dbError(error) };
  revalidatePath("/me");
  return { success: "Your complaint has been sent to the management." };
}

export async function updateMyProfile(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const fields = readResidentPortalForm(formData);
  if (Object.keys(fields).length === 0) return { error: "There are no editable profile fields to save." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("resident_update_my_profile", { p_fields: fields });
  if (error) return { error: dbError(error) };
  revalidatePath("/me");
  return { success: "Your profile has been updated." };
}

export async function requestMyBedChange(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const parsed = z.object({
    preferredRoom: z.string().trim().max(100, "Keep the preference under 100 characters"),
    reason: z.string().trim().min(1, "Tell the property team why you need a change").max(1000, "Keep the reason under 1000 characters"),
  }).safeParse({
    preferredRoom: formData.get("preferredRoom") ?? "",
    reason: formData.get("reason"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const supabase = await createClient();
  const { error } = await supabase.rpc("resident_request_bed_change", {
    p_preferred_room: parsed.data.preferredRoom,
    p_reason: parsed.data.reason,
  });
  if (error) return { error: dbError(error) };
  revalidatePath("/me");
  return { success: "Your room-change request has been sent to the property team." };
}

"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { dbError } from "@/lib/db-error";
import { CATEGORIES } from "@/features/complaints/constants";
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

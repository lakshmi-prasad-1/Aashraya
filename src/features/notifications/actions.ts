"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { dbError } from "@/lib/db-error";
import type { FormState } from "@/app/login/actions";

export async function markNotificationsRead(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = String(formData.get("slug"));
  const one = z.string().uuid().safeParse(formData.get("id"));
  const supabase = await createClient();
  const { error } = await supabase.rpc("mark_notifications_read", { p_ids: one.success ? [one.data] : (undefined as unknown as string[]) });
  if (error) return { error: dbError(error) };
  revalidatePath(`/o/${slug}`, "layout");
  return { success: one.success ? "Marked as read" : "All caught up" };
}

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
  // "mark all" only touches the organization on screen (the unread badge counts one organization)
  const org = one.success ? null : (await supabase.from("organizations").select("id").eq("slug", slug).maybeSingle()).data;
  const { error } = await supabase.rpc("mark_notifications_read", one.success ? { p_ids: [one.data] } : { p_org: org?.id });
  if (error) return { error: dbError(error) };
  revalidatePath(`/o/${slug}`, "layout");
  return { success: one.success ? "Marked as read" : "All caught up" };
}

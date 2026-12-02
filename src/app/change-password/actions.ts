"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentUser } from "@/lib/auth/session";
import { passwordSchema } from "@/lib/auth/login-id";
import type { FormState } from "@/app/login/actions";

export async function changePassword(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const next = passwordSchema.safeParse(formData.get("password"));
  if (!next.success) return { error: next.error.issues[0].message };
  if (next.data !== String(formData.get("confirm") ?? "")) return { error: "The two passwords don't match" };

  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password: next.data });
  if (error) return { error: error.message };

  // profiles has no client-side UPDATE policy on purpose; clear the flag with the server-only client for this verified user.
  const admin = createAdminClient();
  const { error: flagError } = await admin
    .from("profiles")
    .update({ must_change_password: false })
    .eq("id", user.id);
  if (flagError) return { error: "Password changed, but could not finish setup. Please try again." };

  redirect("/");
}

"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentUser } from "@/lib/auth/session";
import { passwordSchema } from "@/lib/auth/login-id";
import { authErrorMessage, isSamePasswordError } from "@/lib/auth/auth-errors";
import type { FormState } from "@/app/login/actions";

/** profiles has no client-side UPDATE policy on purpose; clear the flag with the server-only client for this verified user. One retry. */
async function clearMustChangePassword(userId: string): Promise<boolean> {
  const admin = createAdminClient();
  for (let attempt = 0; attempt < 2; attempt++) {
    const { error } = await admin.from("profiles").update({ must_change_password: false }).eq("id", userId);
    if (!error) return true;
  }
  return false;
}

export async function changePassword(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const next = passwordSchema.safeParse(formData.get("password"));
  if (!next.success) return { error: next.error.issues[0].message };
  if (next.data !== String(formData.get("confirm") ?? "")) return { error: "The two passwords don't match" };

  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password: next.data });
  // "Same password" while the flag is still set means an earlier attempt changed the password but failed to clear the flag.
  const alreadyChanged = !!error && isSamePasswordError(error) && user.mustChangePassword;
  if (error && !alreadyChanged) return { error: authErrorMessage(error, "Could not change the password. Please try again.") };

  if (!(await clearMustChangePassword(user.id))) {
    return { error: "Password changed, but could not finish setup. Please try again." };
  }

  redirect("/");
}

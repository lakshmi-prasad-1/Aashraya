"use server";

import { redirect } from "next/navigation";
import { createClient as createPlainClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentUser } from "@/lib/auth/session";
import { loginIdToEmail, passwordSchema } from "@/lib/auth/login-id";
import { passwordProblem } from "@/lib/auth/password-rules";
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

/**
 * Is this the account's current password? Asked before a voluntary change, so a phone left unlocked is not enough to
 * take over the account. Wrong guesses are counted like wrong sign-ins. The check uses its own throw-away session, so
 * the visitor's cookies are not touched.
 */
async function checkCurrentPassword(userId: string, loginId: string, password: string): Promise<string | null> {
  const guard = createAdminClient();
  const key = `pw|${userId}`;
  const { data: until } = await guard.rpc("login_locked_until", { p_login: key });
  if (until && new Date(until as string).getTime() > Date.now()) return "Too many wrong attempts. Please try again in 15 minutes.";

  const temp = createPlainClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await temp.auth.signInWithPassword({ email: loginIdToEmail(loginId), password });
  if (error) {
    if (error.code !== "invalid_credentials" && error.status !== 400) return authErrorMessage(error, "Could not check your password. Please try again.");
    await guard.rpc("login_record_failure", { p_login: key, p_max: 5, p_minutes: 15 });
    return "Your current password is not right";
  }
  await temp.auth.signOut({ scope: "local" });
  await guard.rpc("login_record_success", { p_login: key });
  return null;
}

export async function changePassword(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const next = passwordSchema.safeParse(formData.get("password"));
  if (!next.success) return { error: next.error.issues[0].message };
  const problem = passwordProblem(next.data, user.loginId);
  if (problem) return { error: problem };
  if (next.data !== String(formData.get("confirm") ?? "")) return { error: "The two passwords don't match" };

  // a first sign-in has just typed the temporary password, so it is only asked for a voluntary change
  if (!user.mustChangePassword) {
    const current = String(formData.get("current") ?? "");
    if (!current) return { error: "Enter your current password" };
    const wrong = await checkCurrentPassword(user.id, user.loginId, current);
    if (wrong) return { error: wrong };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password: next.data });
  // "Same password" while the flag is still set means an earlier attempt changed the password but failed to clear the flag.
  const alreadyChanged = !!error && isSamePasswordError(error) && user.mustChangePassword;
  if (error && !alreadyChanged) return { error: authErrorMessage(error, "Could not change the password. Please try again.") };

  if (!(await clearMustChangePassword(user.id))) {
    return { error: "Password changed, but could not finish setup. Please try again." };
  }

  // anyone else signed in with the old password is signed out; this device stays signed in
  await supabase.auth.signOut({ scope: "others" });

  redirect("/");
}

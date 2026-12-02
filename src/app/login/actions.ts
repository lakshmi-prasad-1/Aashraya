"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loginIdSchema, loginIdToEmail } from "@/lib/auth/login-id";

export type FormState = { error?: string; success?: string } | undefined;

export async function login(_prev: FormState, formData: FormData): Promise<FormState> {
  const loginId = loginIdSchema.safeParse(formData.get("loginId"));
  const password = String(formData.get("password") ?? "");
  // Same message for every failure so the form can't be used to discover which IDs exist.
  const invalid = { error: "Wrong login ID or password" };
  if (!loginId.success || !password) return invalid;

  // Brute-force guard: five wrong passwords for one ID lock it for 15 minutes. Counted for unknown IDs too,
  // so an attacker cannot tell real IDs from made-up ones. If the guard itself is unavailable we still allow sign-in.
  const guard = createAdminClient();
  const key = loginId.data.toLowerCase();
  const locked = await guard.rpc("login_locked_until", { p_login: key });
  if (locked.data) {
    const minutes = Math.max(1, Math.ceil((new Date(locked.data as string).getTime() - Date.now()) / 60000));
    return { error: `Too many wrong attempts. Please try again in ${minutes} minute${minutes === 1 ? "" : "s"}.` };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({
    email: loginIdToEmail(loginId.data),
    password,
  });
  if (error) {
    await guard.rpc("login_record_failure", { p_login: key });
    return invalid;
  }
  await guard.rpc("login_record_success", { p_login: key });

  redirect("/");
}

export async function logout() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}

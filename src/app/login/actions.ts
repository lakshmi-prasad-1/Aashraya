"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { loginIdSchema, loginIdToEmail } from "@/lib/auth/login-id";

export type FormState = { error?: string; success?: string } | undefined;

export async function login(_prev: FormState, formData: FormData): Promise<FormState> {
  const loginId = loginIdSchema.safeParse(formData.get("loginId"));
  const password = String(formData.get("password") ?? "");
  // Same message for every failure so the form can't be used to discover which IDs exist.
  const invalid = { error: "Wrong login ID or password" };
  if (!loginId.success || !password) return invalid;

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({
    email: loginIdToEmail(loginId.data),
    password,
  });
  if (error) return invalid;

  redirect("/");
}

export async function logout() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}

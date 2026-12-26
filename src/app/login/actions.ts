"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loginIdSchema, loginIdToEmail } from "@/lib/auth/login-id";

/** `id` carries the id of whatever was created (e.g. a payment), so callers need not parse it out of `success`. */
export type FormState = { error?: string; success?: string; id?: string } | undefined;

export async function login(_prev: FormState, formData: FormData): Promise<FormState> {
  const loginId = loginIdSchema.safeParse(formData.get("loginId"));
  const password = String(formData.get("password") ?? "");
  // Same message for every failure so the form can't be used to discover which IDs exist.
  const invalid = { error: "Wrong login ID or password" };
  if (!loginId.success || !password) return invalid;

  // Brute-force guard. Three counters, so a stranger cannot lock the real owner out from somewhere else:
  //   login + IP    5 wrong passwords lock that ID for that visitor only
  //   IP            30 wrong passwords from one address lock the address (guessing across many IDs)
  //   login         30 wrong passwords for one ID from anywhere lock the ID (guessing from many addresses)
  // Unknown IDs are counted the same way, so the lock reveals nothing about which IDs exist.
  // If the guard itself is unavailable, sign-in still works.
  const ip = await clientIp();
  const key = loginId.data.toLowerCase();
  const keys = { pair: `${key}|${ip}`, ip: `ip|${ip}`, login: `login|${key}` };
  const guard = createAdminClient();
  const checks = await Promise.all(Object.values(keys).map((k) => guard.rpc("login_locked_until", { p_login: k })));
  const until = checks.map((c) => (c.data ? new Date(c.data as string).getTime() : 0)).reduce((a, b) => Math.max(a, b), 0);
  if (until > Date.now()) {
    const minutes = Math.max(1, Math.ceil((until - Date.now()) / 60000));
    return { error: `Too many wrong attempts. Please try again in ${minutes} minute${minutes === 1 ? "" : "s"}.` };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({
    email: loginIdToEmail(loginId.data),
    password,
  });
  if (error) {
    await Promise.all([
      guard.rpc("login_record_failure", { p_login: keys.pair, p_max: 5, p_minutes: 15 }),
      guard.rpc("login_record_failure", { p_login: keys.ip, p_max: 30, p_minutes: 15 }),
      guard.rpc("login_record_failure", { p_login: keys.login, p_max: 30, p_minutes: 15 }),
    ]);
    return invalid;
  }
  await Promise.all([guard.rpc("login_record_success", { p_login: keys.pair }), guard.rpc("login_record_success", { p_login: keys.login })]);

  redirect("/");
}

/** The visitor's address as seen by the host (first entry of x-forwarded-for), or "local" when there is none. */
async function clientIp(): Promise<string> {
  const h = await headers();
  const raw = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip")?.trim() || "local";
  return raw.replace(/[^0-9a-fA-F:.]/g, "").slice(0, 45) || "local";
}

export async function logout() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}

"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loginIdSchema, loginIdToEmail } from "@/lib/auth/login-id";
import { authErrorMessage } from "@/lib/auth/auth-errors";
import { DISABLED_MESSAGE } from "@/lib/auth/messages";

/** `id` carries the id of whatever was created (e.g. a payment), so callers need not parse it out of `success`. */
export type FormState = { error?: string; success?: string; id?: string } | undefined;

export async function login(_prev: FormState, formData: FormData): Promise<FormState> {
  const loginId = loginIdSchema.safeParse(formData.get("loginId"));
  const password = String(formData.get("password") ?? "");
  // Same message for every wrong ID or password so the form can't be used to discover which IDs exist.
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
  const locked = lockMessage(checks.map((c) => c.data));
  if (locked) return { error: locked };

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({
    email: loginIdToEmail(loginId.data),
    password,
  });
  if (error) {
    // Only a refused password counts towards the lock. A network fault or an outage must not lock anyone out.
    if (error.code !== "invalid_credentials" && error.status !== 400) {
      return { error: authErrorMessage(error, "Sign-in is not available right now. Please try again in a minute.") };
    }
    const recorded = await Promise.all([
      guard.rpc("login_record_failure", { p_login: keys.pair, p_max: 5, p_minutes: 15 }),
      guard.rpc("login_record_failure", { p_login: keys.ip, p_max: 30, p_minutes: 15 }),
      guard.rpc("login_record_failure", { p_login: keys.login, p_max: 30, p_minutes: 15 }),
    ]);
    const nowLocked = lockMessage(recorded.map((r) => r.data));
    return nowLocked ? { error: nowLocked } : invalid;
  }
  await Promise.all([guard.rpc("login_record_success", { p_login: keys.pair }), guard.rpc("login_record_success", { p_login: keys.login })]);

  // The password was right, so it is safe to say the account is switched off, and not to leave a session behind.
  const { data: profile } = await supabase.from("profiles").select("status").eq("id", data.user.id).maybeSingle();
  if (profile && profile.status !== "active") {
    await supabase.auth.signOut({ scope: "local" });
    return { error: DISABLED_MESSAGE };
  }

  redirect("/");
}

/** The "locked" sentence when any of the lock times is still ahead, otherwise null. */
function lockMessage(untilValues: unknown[]): string | null {
  const until = Math.max(0, ...untilValues.map((v) => (typeof v === "string" ? new Date(v).getTime() : 0)));
  if (until <= Date.now()) return null;
  const minutes = Math.max(1, Math.ceil((until - Date.now()) / 60000));
  return `Too many wrong attempts. Please try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`;
}

/** The visitor's address as seen by the host (first entry of x-forwarded-for), or "local" when there is none. */
async function clientIp(): Promise<string> {
  const h = await headers();
  const raw = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip")?.trim() || "local";
  return raw.replace(/[^0-9a-fA-F:.]/g, "").slice(0, 45) || "local";
}

export async function logout() {
  const supabase = await createClient();
  // this device only: signing out on a shared computer must not sign the person out of their own phone
  await supabase.auth.signOut({ scope: "local" });
  redirect("/login?notice=signed-out");
}

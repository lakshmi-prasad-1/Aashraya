import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { authErrorMessage } from "@/lib/auth/auth-errors";
import { loginIdToEmail, loginIdSchema, passwordSchema } from "@/lib/auth/login-id";

type Result<T> = ({ ok: true } & T) | { ok: false; error: string };

export type NewAccount = {
  loginId: string;
  fullName: string;
  password: string;
  phone?: string | null;
  isPlatformAdmin?: boolean;
};

/**
 * Creates a Supabase Auth user + matching profile. Server-only; caller must already have checked permission.
 * If the profile insert fails the auth user is removed again, so no half-created accounts are left behind.
 */
export async function createAccount(input: NewAccount): Promise<Result<{ id: string; loginId: string }>> {
  const loginId = loginIdSchema.safeParse(input.loginId);
  if (!loginId.success) return { ok: false, error: loginId.error.issues[0].message };
  const password = passwordSchema.safeParse(input.password);
  if (!password.success) return { ok: false, error: password.error.issues[0].message };
  const fullName = input.fullName.trim();
  if (!fullName) return { ok: false, error: "Name is required" };

  const admin = createAdminClient();

  const { data: existing } = await admin
    .from("profiles")
    .select("id")
    .ilike("login_id", loginId.data.replace(/[\\_%]/g, (c) => "\\" + c))
    .maybeSingle();
  if (existing) return { ok: false, error: "That login ID is already taken" };

  const { data: created, error: authError } = await admin.auth.admin.createUser({
    email: loginIdToEmail(loginId.data),
    password: password.data,
    email_confirm: true,
  });
  if (authError || !created.user) {
    return { ok: false, error: authErrorMessage(authError, "Could not create the login") };
  }

  const { error: profileError } = await admin.from("profiles").insert({
    id: created.user.id,
    login_id: loginId.data,
    full_name: fullName,
    phone: input.phone?.trim() || null,
    must_change_password: true,
    is_platform_admin: input.isPlatformAdmin ?? false,
  });
  if (profileError) {
    await admin.auth.admin.deleteUser(created.user.id);
    return { ok: false, error: "Could not save the profile" };
  }

  return { ok: true, id: created.user.id, loginId: loginId.data };
}

/** Removes an account created moments ago (used to roll back a failed multi-step setup). */
export async function deleteAccount(userId: string) {
  const admin = createAdminClient();
  await admin.auth.admin.deleteUser(userId); // profile row cascades from auth.users
}

/**
 * Signs the user out everywhere (used after an administrator resets their password).
 * Returns whether it worked; a failure never blocks the reset itself.
 */
export async function revokeSessions(userId: string): Promise<boolean> {
  try {
    const admin = createAdminClient();
    const { error } = await admin.rpc("revoke_user_sessions" as never, { p_user: userId } as never);
    return !error;
  } catch {
    return false;
  }
}

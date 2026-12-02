import { z } from "zod";

/** Login IDs are phone numbers or short usernames: 3-32 chars of a-z, 0-9, dot, underscore, dash. */
export const loginIdSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9._-]{2,31}$/, "Use 3-32 letters, numbers, dot, dash or underscore");

export const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .max(72, "Password is too long");

/** Supabase Auth needs an email; we derive a fake, undeliverable one from the login ID so no email/SMS provider is needed. */
export function loginIdToEmail(loginId: string): string {
  return `${loginId.trim().toLowerCase()}@login.invalid`;
}

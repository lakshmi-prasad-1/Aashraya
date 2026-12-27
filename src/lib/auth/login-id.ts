import { z } from "zod";

/**
 * People type phone numbers the way they are printed: "98765 43210", "+91 98765-43210". Those become the plain
 * 10 digits the account was created with. Anything that is not clearly a formatted phone number is left alone,
 * because a username may contain dots and dashes.
 */
export function normalizeLoginId(raw: string): string {
  const text = raw.trim();
  // only digits and phone punctuation, AND written with a space, "+" or bracket
  if (!/^\+?[\d\s()-]+$/.test(text) || !/[\s+()]/.test(text)) return text;
  let digits = text.replace(/\D/g, "");
  if (text.startsWith("+91") && digits.length === 12) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  return digits.length === 10 ? digits : text;
}

/** Login IDs are phone numbers or short usernames: 3-32 chars of a-z, 0-9, dot, underscore, dash. */
export const loginIdSchema = z
  .string()
  .transform(normalizeLoginId)
  .pipe(z.string()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9._-]{2,31}$/, "Use 3-32 letters, numbers, dot, dash or underscore"));

export const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .max(72, "Password is too long");

/** Supabase Auth needs an email; we derive a fake, undeliverable one from the login ID so no email/SMS provider is needed. */
export function loginIdToEmail(loginId: string): string {
  return `${loginId.trim().toLowerCase()}@login.invalid`;
}

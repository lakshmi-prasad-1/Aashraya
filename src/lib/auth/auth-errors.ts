export const SAME_PASSWORD_MESSAGE = "Your new password must be different from your current one.";

type AuthErrorLike = { code?: string; message?: string; status?: number } | null | undefined;

/** True when Supabase Auth refused because the new password equals the old one. */
export function isSamePasswordError(e: AuthErrorLike): boolean {
  return !!e && (e.code === "same_password" || /different from the old password/i.test(e.message ?? ""));
}

/**
 * Turns a Supabase Auth error into a plain message for people. Known cases keep a helpful text;
 * anything else gets `fallback`, so raw provider messages never reach the screen.
 */
export function authErrorMessage(e: AuthErrorLike, fallback: string): string {
  if (!e) return fallback;
  const msg = e.message ?? "";
  if (isSamePasswordError(e)) return SAME_PASSWORD_MESSAGE;
  if (e.code === "weak_password" || /password (is )?(too )?weak|easy to guess|known to be weak|pwned|should contain at least one character/i.test(msg)) {
    return "That password is too easy to guess. Use a longer password, or mix in letters and numbers.";
  }
  if (e.code === "email_exists" || e.code === "user_already_exists" || /already (been )?registered|already exists/i.test(msg)) {
    return "That login ID is already taken";
  }
  if (e.code === "over_request_rate_limit" || e.status === 429 || /rate limit/i.test(msg)) {
    return "Too many attempts. Please wait a moment and try again.";
  }
  if (e.code === "session_not_found" || e.code === "session_expired" || e.code === "refresh_token_not_found" || /session (missing|not found|expired)/i.test(msg)) {
    return "Your session has expired. Please sign in again.";
  }
  return fallback;
}

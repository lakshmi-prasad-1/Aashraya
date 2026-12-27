/**
 * Rules for a password a person chooses for themselves. Used by the checklist in the browser AND by the server,
 * so the two can never disagree. (Temporary passwords set by an owner only need `passwordSchema`.)
 */
export type PasswordRule = { id: "length" | "letter" | "number" | "loginId"; label: string; ok: boolean };

export function passwordRules(password: string, loginId: string): PasswordRule[] {
  const id = loginId.trim().toLowerCase();
  return [
    { id: "length", label: "8 to 72 characters", ok: password.length >= 8 && new TextEncoder().encode(password).length <= 72 },
    { id: "letter", label: "At least one letter", ok: /\p{L}/u.test(password) },
    { id: "number", label: "At least one number", ok: /\d/.test(password) },
    { id: "loginId", label: "Does not contain your login ID", ok: password.length > 0 && (!id || !password.toLowerCase().includes(id)) },
  ];
}

/** The first rule that is not met, as a sentence for an error message; null when the password is fine. */
export function passwordProblem(password: string, loginId: string): string | null {
  const failed = passwordRules(password, loginId).find((r) => !r.ok);
  return failed ? `Your new password needs: ${failed.label.toLowerCase()}.` : null;
}

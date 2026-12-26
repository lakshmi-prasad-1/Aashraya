export const OWNER_ONLY = "Only an owner can do this.";

/**
 * Owner accounts are protected: assigning the Owner role, or resetting / disabling / re-scoping an owner,
 * needs the caller to be an owner of the organization or a platform admin. Returns the error to show, or null if allowed.
 */
export function ownerRuleError(opts: { touchesOwner: boolean; callerMayManageOwners: boolean }): string | null {
  return opts.touchesOwner && !opts.callerMayManageOwners ? OWNER_ONLY : null;
}

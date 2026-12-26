import { describe, expect, it } from "vitest";
import { OWNER_ONLY, ownerRuleError } from "./owner-rule";

describe("ownerRuleError", () => {
  it("blocks non-owners from touching owners", () => {
    expect(ownerRuleError({ touchesOwner: true, callerMayManageOwners: false })).toBe(OWNER_ONLY);
    expect(OWNER_ONLY).toBe("Only an owner can do this.");
  });
  it("allows owners and platform admins", () => {
    expect(ownerRuleError({ touchesOwner: true, callerMayManageOwners: true })).toBeNull();
  });
  it("does not get in the way of ordinary members", () => {
    expect(ownerRuleError({ touchesOwner: false, callerMayManageOwners: false })).toBeNull();
  });
});

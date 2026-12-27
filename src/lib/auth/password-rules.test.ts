import { describe, expect, it } from "vitest";
import { loginIdSchema, normalizeLoginId } from "./login-id";
import { passwordProblem } from "./password-rules";

describe("normalizeLoginId", () => {
  it("reads a phone number however it is written", () => {
    for (const typed of ["98765 43210", "+91 98765 43210", "+91-98765-43210", "098765 43210", " (98765) 43210 "]) {
      expect(normalizeLoginId(typed)).toBe("9876543210");
    }
  });
  it("leaves usernames and plain IDs alone", () => {
    for (const typed of ["9876543210", "ravi.k", "demo-owner", "12-34", "919876543210"]) expect(normalizeLoginId(typed)).toBe(typed);
  });
  it("is applied by the login ID schema, which still lower-cases", () => {
    expect(loginIdSchema.parse("+91 98765 43210")).toBe("9876543210");
    expect(loginIdSchema.parse(" Demo-Owner ")).toBe("demo-owner");
    expect(loginIdSchema.safeParse("two words").success).toBe(false);
  });
});

describe("passwordProblem", () => {
  it("accepts a reasonable password", () => expect(passwordProblem("My-new-pass-1", "ravi")).toBeNull());
  it.each([
    ["short1a", "8 to 72"],
    ["onlyletters", "number"],
    ["1234567890", "letter"],
    ["xxRavi1234", "login id"],
  ])("refuses %s", (password, reason) => expect(passwordProblem(password, "ravi")?.toLowerCase()).toContain(reason));
});

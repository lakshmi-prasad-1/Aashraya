import { describe, expect, it } from "vitest";
import { authErrorMessage, isSamePasswordError, SAME_PASSWORD_MESSAGE } from "./auth-errors";

describe("authErrorMessage", () => {
  it("keeps helpful known cases", () => {
    expect(authErrorMessage({ code: "weak_password", message: "Password should contain letters" }, "x")).toMatch(/too easy to guess/);
    expect(authErrorMessage({ message: "Password is known to be weak and easy to guess" }, "x")).toMatch(/too easy to guess/);
    expect(authErrorMessage({ code: "same_password", message: "New password should be different from the old password." }, "x")).toBe(SAME_PASSWORD_MESSAGE);
    expect(authErrorMessage({ code: "email_exists", message: "A user with this email address has already been registered" }, "x")).toBe("That login ID is already taken");
    expect(authErrorMessage({ status: 429, message: "whatever" }, "x")).toMatch(/Too many attempts/);
  });
  it("hides anything unknown behind the fallback", () => {
    expect(authErrorMessage({ message: "duplicate key value violates unique constraint \"users_pkey\"" }, "Could not create the login")).toBe("Could not create the login");
    expect(authErrorMessage(null, "fallback")).toBe("fallback");
  });
  it("detects the same-password error", () => {
    expect(isSamePasswordError({ message: "New password should be different from the old password." })).toBe(true);
    expect(isSamePasswordError({ code: "same_password" })).toBe(true);
    expect(isSamePasswordError({ message: "nope" })).toBe(false);
    expect(isSamePasswordError(null)).toBe(false);
  });
});

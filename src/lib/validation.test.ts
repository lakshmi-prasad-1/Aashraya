import { describe, expect, it } from "vitest";
import { isoDate, isValidIsoDate } from "./validation";

describe("isoDate", () => {
  it("accepts real dates, including leap days", () => {
    expect(isoDate.safeParse("2027-02-28").success).toBe(true);
    expect(isoDate.safeParse("2028-02-29").success).toBe(true);
    expect(isoDate.safeParse("2026-12-31").success).toBe(true);
  });
  it("rejects impossible or malformed dates", () => {
    for (const bad of ["2027-02-31", "2027-02-29", "2027-13-01", "2027-00-10", "2027-04-31", "2027-1-1", "27-01-01", "", "abc", "2027-01-01T00:00"]) {
      expect(isoDate.safeParse(bad).success, bad).toBe(false);
    }
  });
  it("uses the standard message", () => {
    const r = isoDate.safeParse("2027-02-31");
    expect(r.success ? "" : r.error.issues[0].message).toBe("Enter a valid date");
    expect(isValidIsoDate("2027-02-31")).toBe(false);
  });
});

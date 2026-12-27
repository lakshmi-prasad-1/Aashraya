import { describe, expect, it } from "vitest";
import { addMonths, plainPhone } from "./dates";

describe("addMonths", () => {
  it("keeps the day when the month has it", () => expect(addMonths("2026-12-27", 1)).toBe("2027-01-27"));
  it("uses the last day of a shorter month", () => {
    expect(addMonths("2027-01-31", 1)).toBe("2027-02-28");
    expect(addMonths("2028-01-31", 1)).toBe("2028-02-29");
  });
  it("crosses years", () => expect(addMonths("2026-12-31", 12)).toBe("2027-12-31"));
});

describe("plainPhone", () => {
  it("ignores spaces, dashes and brackets but keeps +", () => {
    expect(plainPhone("98765 43210")).toBe("9876543210");
    expect(plainPhone("+91 (98765)-43210")).toBe("+919876543210");
  });
});

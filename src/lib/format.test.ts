import { describe, expect, it } from "vitest";
import { monthBounds, parseDay, parseMonth } from "./format";

describe("month and day parsing", () => {
  it("finds month ends, including leap years", () => {
    expect(monthBounds("2027-02")).toEqual({ start: "2027-02-01", end: "2027-02-28" });
    expect(monthBounds("2028-02").end).toBe("2028-02-29");
    expect(monthBounds("2027-12").end).toBe("2027-12-31");
  });
  it("rejects bad months", () => {
    expect(parseMonth("2027-13", "x")).toBe("x");
    expect(parseMonth("2027-1", "x")).toBe("x");
    expect(parseMonth(undefined, "x")).toBe("x");
    expect(parseMonth("2027-06", "x")).toBe("2027-06");
  });
  it("rejects impossible days", () => {
    expect(parseDay("2027-02-30", "x")).toBe("x");
    expect(parseDay("2027-02-28", "x")).toBe("2027-02-28");
    expect(parseDay("nope", "x")).toBe("x");
  });
});

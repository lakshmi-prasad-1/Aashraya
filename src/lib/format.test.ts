import { describe, expect, it } from "vitest";
import { currencySymbol, formatMoney, formatMonth, formatTimestamp, monthBounds, parseDay, parseMonth, timeAgo } from "./format";

describe("timeAgo", () => {
  const now = Date.parse("2027-03-10T12:00:00Z");
  const ago = (ms: number) => new Date(now - ms).toISOString();
  const MIN = 60_000;

  it("says just now for under a minute, and for clock-skewed future times", () => {
    expect(timeAgo(ago(30_000), now)).toBe("just now");
    expect(timeAgo(ago(-5 * MIN), now)).toBe("just now");
  });
  it("counts whole minutes, then whole hours, rounding down", () => {
    expect(timeAgo(ago(MIN), now)).toBe("1 min ago");
    expect(timeAgo(ago(59 * MIN + 59_000), now)).toBe("59 min ago");
    expect(timeAgo(ago(60 * MIN), now)).toBe("1 h ago");
    expect(timeAgo(ago(90 * MIN), now)).toBe("1 h ago");
    expect(timeAgo(ago(1439 * MIN), now)).toBe("23 h ago");
  });
  it("shows the date from one day on", () => {
    expect(timeAgo(ago(1440 * MIN), now)).toMatch(/^\d{2} [A-Za-z]{3}$/);
  });
  it("returns nothing for missing or invalid input", () => {
    expect(timeAgo(null, now)).toBe("");
    expect(timeAgo(undefined, now)).toBe("");
    expect(timeAgo("not a date", now)).toBe("");
  });
});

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

describe("timestamps are shown in the organization's time zone", () => {
  it("20:00 UTC on 2 Dec is already 3 Dec in India", () => {
    expect(formatTimestamp("2026-12-02T20:00:00Z", "Asia/Kolkata")).toMatch(/03 Dec 2026/);
    expect(formatTimestamp("2026-12-02T20:00:00Z", "UTC")).toMatch(/02 Dec 2026/);
  });
  it("handles empty and invalid values", () => {
    expect(formatTimestamp(null)).toBe("");
    expect(formatTimestamp("not a date")).toBe("");
  });
});

describe("formatMonth", () => {
  it("writes a month as Dec 2026", () => {
    expect(formatMonth("2026-12")).toBe("Dec 2026");
    expect(formatMonth("2026-12-01")).toBe("Dec 2026");
    expect(formatMonth("2027-01-31")).toBe("Jan 2027");
    expect(formatMonth("2027-09")).toBe("Sep 2027");
  });
  it("returns anything invalid unchanged", () => {
    expect(formatMonth("2026-13")).toBe("2026-13");
    expect(formatMonth("2026-00")).toBe("2026-00");
    expect(formatMonth("December")).toBe("December");
    expect(formatMonth("")).toBe("");
  });
});

describe("currency", () => {
  it("formats in the organization's currency", () => {
    expect(formatMoney(150000, "INR")).toBe("₹1,50,000");
    expect(formatMoney(150000, "USD")).toBe("$150,000");
    expect(formatMoney(1250.5, "USD")).toBe("$1,250.50");
    expect(formatMoney(5, "NOTACODE")).toBe("NOTACODE 5");
  });
  it("gives a symbol for labels", () => {
    expect(currencySymbol("INR")).toBe("₹");
    expect(currencySymbol("USD")).toBe("$");
  });
});

import { describe, expect, it } from "vitest";
import { cycleLabel, summarizeFees } from "./fee-summary";

const bills = [
  { due_date: "2026-11-05", paid: 9000, outstanding: 0 },
  { due_date: "2026-12-05", paid: 1000, outstanding: 8000 },
  { due_date: "2026-12-27", paid: 0, outstanding: 0.1 },
  { due_date: "2027-01-05", paid: 0, outstanding: 9000.2 },
];

describe("summarizeFees", () => {
  const s = summarizeFees(bills, "2026-12-27");
  it("adds up the whole duration", () => {
    expect([s.total, s.paid, s.left]).toEqual([27000.3, 10000, 17000.3]);
    expect([s.from, s.to]).toEqual(["2026-11-05", "2027-01-05"]);
  });
  it("splits what is left into now (today included) and later", () => expect([s.dueNow, s.later]).toEqual([8000.1, 9000.2]));
  it("totals this month, each month and each year", () => {
    expect(s.thisMonth).toEqual({ total: 9000.1, paid: 1000, left: 8000.1 });
    expect(s.months.map((m) => m.month)).toEqual(["2026-11", "2026-12", "2027-01"]);
    expect(s.years.map((y) => [y.year, y.total])).toEqual([["2026", 18000.1], ["2027", 9000.2]]);
  });
  it("is all zero with no bills", () => expect(summarizeFees([], "2026-12-27")).toMatchObject({ total: 0, left: 0, from: null, months: [] }));
});

describe("fee cycles", () => {
  it("names the cycle", () => {
    expect(cycleLabel({ amount: 1, cycle_unit: "month", cycle_every: 1 })).toBe("every month");
    expect(cycleLabel({ amount: 1, cycle_unit: "week", cycle_every: 2 })).toBe("every 2 weeks");
    expect(cycleLabel({ amount: 1, cycle_unit: null, cycle_every: null })).toBe("one time");
  });
});

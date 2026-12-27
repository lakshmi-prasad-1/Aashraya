import { describe, expect, it } from "vitest";
import { describeCycle, describeDue, describeRule, feeMeaning, ordinal, readAdvanced, readCycle, toOptions, toRuleRow } from "./cycle";

const form = (o: Record<string, string>) => (k: string) => o[k] ?? null;

describe("what a fee means in money", () => {
  const money = (n: number) => `₹${n.toLocaleString("en-IN")}`;
  it("says a total is a total, and shows the year for a repeating fee", () => {
    expect(feeMeaning(80000, null, money)).toBe("₹80,000 in total, charged once.");
    expect(feeMeaning(80000, { unit: "month", every: 1 }, money)).toBe("₹80,000 every month, which is ₹9,60,000 in a year.");
    expect(feeMeaning(20000, { unit: "month", every: 3 }, money)).toBe("₹20,000 every 3 months, which is ₹80,000 in a year.");
    expect(feeMeaning(80000, { unit: "year", every: 1 }, money)).toBe("₹80,000 every year.");
    expect(feeMeaning(7000, { unit: "month", every: 1 }, money, false)).toContain("does not add the next bill");
  });
});

describe("describing a cycle", () => {
  it("reads naturally", () => {
    expect(describeCycle("month", 1)).toBe("every month");
    expect(describeCycle("month", 3)).toBe("every 3 months");
    expect(describeCycle("week", 1)).toBe("every week");
    expect(describeCycle("day", 10)).toBe("every 10 days");
    expect(describeCycle(null, null)).toBe("one time");
  });
  it("makes ordinals", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 31].map(ordinal)).toEqual(["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "23rd", "31st"]);
  });
});

describe("describing a deadline", () => {
  const base = { due_basis: "period_start", due_offset_days: 0, due_day_of_month: null as number | null, due_month_shift: 0 };
  it("handles day-of-month and offsets", () => {
    expect(describeDue({ ...base, due_day_of_month: 5 })).toBe("due on the 5th of the month");
    expect(describeDue({ ...base, due_day_of_month: 5, due_month_shift: 1 })).toBe("due on the 5th of the next month");
    expect(describeDue({ ...base, due_day_of_month: 10, due_month_shift: 2 })).toBe("due on the 10th, 2 months later");
    expect(describeDue(base)).toBe("due on the first day of each period");
    expect(describeDue({ ...base, due_basis: "period_end" })).toBe("due on the last day of each period");
    expect(describeDue({ ...base, due_offset_days: -3 })).toBe("due 3 days before the period starts");
    expect(describeDue({ ...base, due_basis: "period_end", due_offset_days: 1 })).toBe("due 1 day after the period ends");
  });
});

describe("reading the form", () => {
  it("reads a cycle", () => {
    expect(readCycle(form({ cycle: "every", cycleUnit: "week", cycleEvery: "2" }), true)).toEqual({ ok: true, cycle: "every", unit: "week", every: 2 });
    expect(readCycle(form({ cycle: "once" }), true)).toEqual({ ok: true, cycle: "once" });
    expect(readCycle(form({ cycle: "rule" }), true)).toEqual({ ok: true, cycle: "rule" });
    expect(readCycle(form({}), true).ok).toBe(false);   // never guessed
    expect(readCycle(form({ cycle: "rule" }), false).ok).toBe(false);
  });
  it("rejects nonsense", () => {
    expect(readCycle(form({ cycle: "every", cycleUnit: "fortnight", cycleEvery: "1" }), true).ok).toBe(false);
    expect(readCycle(form({ cycle: "every", cycleUnit: "month", cycleEvery: "0" }), true).ok).toBe(false);
    expect(readCycle(form({ cycle: "every", cycleUnit: "month", cycleEvery: "1.5" }), true).ok).toBe(false);
    expect(readCycle(form({ cycle: "every", cycleUnit: "year", cycleEvery: "11" }), true).ok).toBe(false);
  });
  it("reads a day-of-month deadline", () => {
    const r = readAdvanced(form({ anchor: "calendar", firstPeriod: "prorate", dueMode: "day", dueDayOfMonth: "5", dueMonthShift: "1", dueBasis: "period_end", autoExtend: "on", autoExtendDays: "30" }));
    expect(r).toEqual({ ok: true, value: { anchor: "calendar", first_period: "prorate", due_basis: "period_end", due_mode: "day", due_offset_days: 0, due_day_of_month: 5, due_month_shift: 1, checkout_rule: "full_period", auto_extend_days: 30 } });
  });
  it("reads an offset deadline and defaults", () => {
    const r = readAdvanced(form({ dueMode: "offset", dueOffsetDays: "-3" }));
    expect(r.ok && r.value.due_offset_days).toBe(-3);
    expect(r.ok && r.value.anchor).toBe("start_date");
    expect(r.ok && r.value.auto_extend_days).toBe(null);
  });
  it("rejects a bad due day or offset", () => {
    expect(readAdvanced(form({ dueMode: "day", dueDayOfMonth: "32" })).ok).toBe(false);
    expect(readAdvanced(form({ dueMode: "offset", dueOffsetDays: "999" })).ok).toBe(false);
    expect(readAdvanced(form({ anchor: "weekly" })).ok).toBe(false);
  });
});

describe("building the database options", () => {
  it("sends only the cycle when nothing else was customised", () => {
    expect(toOptions({ ok: true, cycle: "once" }, null)).toEqual({ cycle: "once" });
  });
  it("sends everything when customised", () => {
    const adv = readAdvanced(form({ dueMode: "offset", dueOffsetDays: "2" }));
    if (!adv.ok) throw new Error("expected ok");
    const o = toOptions({ ok: true, cycle: "every", unit: "month", every: 1 }, adv.value, 3);
    expect(o).toMatchObject({ cycle: "every", cycle_unit: "month", cycle_every: 1, due_mode: "offset", due_offset_days: 2, auto_extend: "off", terms: 3 });
  });
  it("never saves a calendar anchor on a day or week cycle", () => {
    const adv = readAdvanced(form({ anchor: "calendar" }));
    if (!adv.ok) throw new Error("expected ok");
    expect(toRuleRow({ unit: "day", every: 10 }, adv.value, 1).period_anchor).toBe("start_date");
    expect(toRuleRow({ unit: "month", every: 1 }, adv.value, 1).period_anchor).toBe("calendar");
  });
});

describe("describing a whole rule", () => {
  it("is one readable sentence", () => {
    const text = describeRule({ cycle_unit: "month", cycle_every: 1, period_anchor: "calendar", first_period: "prorate", due_basis: "period_start", due_offset_days: 0, due_day_of_month: 5, due_month_shift: 0, checkout_rule: "prorate", auto_extend_days: 30, initial_terms: 1 });
    expect(text).toBe("Billed every month; periods follow the calendar months; due on the 5th of the month; a part first period is charged by days; the last period is charged by days stayed; new dues are added automatically 30 days ahead.");
  });
});

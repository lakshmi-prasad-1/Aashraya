import { describe, expect, it } from "vitest";
import { parseAmount, parseNonNegAmount, parsePeriod } from "./parse";

describe("parseAmount", () => {
  it("accepts normal amounts, commas and the rupee sign", () => {
    expect(parseAmount("5000", true)).toEqual({ ok: true, value: 5000 });
    expect(parseAmount("₹ 12,500.50", true)).toEqual({ ok: true, value: 12500.5 });
    expect(parseAmount("0.5", true)).toEqual({ ok: true, value: 0.5 });
  });
  it("rejects zero, negatives, 3 decimals, junk and huge values", () => {
    expect(parseAmount("0", true).ok).toBe(false);
    expect(parseAmount("-5", true).ok).toBe(false);
    expect(parseAmount("10.123", true).ok).toBe(false);
    expect(parseAmount("abc", true).ok).toBe(false);
    expect(parseAmount("", true).ok).toBe(false);
    expect(parseAmount(null, true).ok).toBe(false);
    expect(parseAmount("999999999", true).ok).toBe(false);
  });
  it("allows zero when not required positive", () => {
    expect(parseAmount("0", false)).toEqual({ ok: true, value: 0 });
  });
});

describe("parseNonNegAmount (staff money)", () => {
  it("accepts values the old float check rejected", () => {
    for (const [text, value] of [["19.99", 19.99], ["12,345.15", 12345.15], ["0.07", 0.07], ["4.35", 4.35], ["0", 0], ["99999999.99", 99999999.99], [" 1 200 ", 1200]] as const) {
      expect(parseNonNegAmount(text), text).toEqual({ ok: true, value });
    }
  });
  it("rejects exponents, hex, negatives, extra decimals and too-large values", () => {
    for (const bad of ["1e3", "0x10", "-5", "1.234", "abc", "100000000"]) {
      expect(parseNonNegAmount(bad).ok, bad).toBe(false);
    }
    expect(parseAmount("", false).ok).toBe(false);
  });
  it("uses the fallback when blank", () => {
    expect(parseNonNegAmount("", -1)).toEqual({ ok: true, value: -1 });
    expect(parseNonNegAmount(null)).toEqual({ ok: true, value: 0 });
    expect(parseNonNegAmount("   ", 5)).toEqual({ ok: true, value: 5 });
  });
});

describe("parsePeriod", () => {
  it("maps presets", () => {
    expect(parsePeriod("once", null)).toEqual({ ok: true, months: null });
    expect(parsePeriod("12", null)).toEqual({ ok: true, months: 12 });
    expect(parsePeriod("6", null)).toEqual({ ok: true, months: 6 });
  });
  it("supports a custom number of months, validated", () => {
    expect(parsePeriod("custom", "4")).toEqual({ ok: true, months: 4 });
    expect(parsePeriod("custom", "0").ok).toBe(false);
    expect(parsePeriod("custom", "61").ok).toBe(false);
    expect(parsePeriod("custom", "1.5").ok).toBe(false);
    expect(parsePeriod("banana", null).ok).toBe(false);
  });
});

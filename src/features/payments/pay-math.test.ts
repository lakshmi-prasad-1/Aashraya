import { describe, expect, it } from "vitest";
import { coverage, payOptions, readUtr, upiLink } from "./pay-math";

const dues = [
  { label: "Rent Nov", due_date: "2026-11-05", outstanding: 2000.1 },
  { label: "Rent Dec", due_date: "2026-12-05", outstanding: 5000.2 },
  { label: "Food Dec", due_date: "2026-12-31", outstanding: 1000 },
  { label: "Rent Jan", due_date: "2027-01-05", outstanding: 5000 },
];

describe("payment preview", () => {
  it("adds up this month and everything pending without rounding errors", () => {
    expect(payOptions(dues, "2026-12-27", 0)).toEqual({ month: 6000.2, pending: 13000.3, left: 13000.3 });
    expect(payOptions(dues, "2026-12-27", 3000)).toEqual({ month: 6000.2, pending: 13000.3, left: 10000.3 });
    expect(payOptions([], "2026-12-27", 500)).toEqual({ month: 0, pending: 0, left: 0 });
  });
  it("pays the oldest first and says what is only part paid", () => {
    expect(coverage(dues, 3000, 0)).toEqual({ lines: [{ label: "Rent Nov", amount: 2000.1, full: true }, { label: "Rent Dec", amount: 999.9, full: false }], advance: 0 });
  });
  it("starts after what payments still being checked will cover", () => {
    expect(coverage(dues, 1000, 7000.3)).toEqual({ lines: [{ label: "Food Dec", amount: 1000, full: true }], advance: 0 });
    expect(coverage(dues, 500, 2500.1).lines).toEqual([{ label: "Rent Dec", amount: 500, full: false }]);
  });
  it("keeps the rest as advance", () => {
    expect(coverage(dues, 13100.3, 0).advance).toBe(100);
    expect(coverage([], 700, 0)).toEqual({ lines: [], advance: 700 });
    expect(coverage(dues.slice(0, 1), 100, 5000)).toEqual({ lines: [], advance: 100 });
  });
});

describe("UTR", () => {
  it("accepts 12 digits however they are typed", () => {
    expect(readUtr("4123 4567-8901", true)).toEqual({ ok: true, value: "412345678901" });
  });
  it("refuses anything else for UPI", () => {
    for (const bad of ["", "41234567890", "4123456789012", "41234567890a", "000000000000", "HDFCN52026122712"]) expect(readUtr(bad, true).ok).toBe(false);
  });
  it("accepts bank numbers for a bank transfer only", () => {
    expect(readUtr("hdfcn52026122712", false)).toEqual({ ok: true, value: "HDFCN52026122712" });
    expect(readUtr("HDFCR52026122712345678", false).ok).toBe(true);
    expect(readUtr("THANKYOUFORRENTS", false).ok).toBe(false);
  });
});

it("builds a UPI link that cannot be broken by names", () => {
  expect(upiLink({ upiId: "sunrise@okaxis", name: "A & B PG", amount: 5000, note: "Fees R0001" })).toBe("upi://pay?pa=sunrise@okaxis&pn=A%20%26%20B%20PG&am=5000.00&cu=INR&tn=Fees%20R0001");
});

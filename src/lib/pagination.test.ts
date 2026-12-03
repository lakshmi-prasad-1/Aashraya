import { describe, expect, it } from "vitest";
import { parsePageNumber, parsePageSize } from "./pagination";

describe("pagination query values", () => {
  it("defaults to 20 and only accepts supported page sizes", () => {
    expect(parsePageSize(undefined)).toBe(20);
    expect(parsePageSize("20")).toBe(20);
    expect(parsePageSize("50")).toBe(50);
    expect(parsePageSize("100")).toBe(100);
    expect(parsePageSize("25")).toBe(20);
  });

  it("accepts positive integer page numbers and safely defaults invalid values", () => {
    expect(parsePageNumber("1")).toBe(1);
    expect(parsePageNumber("12")).toBe(12);
    expect(parsePageNumber("0")).toBe(1);
    expect(parsePageNumber("-2")).toBe(1);
    expect(parsePageNumber("2.5")).toBe(1);
    expect(parsePageNumber("2x")).toBe(1);
    expect(parsePageNumber(undefined)).toBe(1);
    expect(parsePageNumber("99999")).toBe(10_000);
  });
});

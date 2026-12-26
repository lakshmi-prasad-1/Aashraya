import { describe, expect, it } from "vitest";
import { PAGE_PLACEHOLDER, pageHrefFromTemplate, pageWindow, parsePageNumber, parsePageSize } from "./pagination";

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

describe("wheel page window", () => {
  it("keeps the active page in the middle where it can", () => {
    expect(pageWindow(6, 20)).toEqual([4, 5, 6, 7, 8]);
  });
  it("stays inside the first and last page", () => {
    expect(pageWindow(1, 20)).toEqual([1, 2, 3, 4, 5]);
    expect(pageWindow(20, 20)).toEqual([16, 17, 18, 19, 20]);
  });
  it("shows fewer numbers when there are fewer pages", () => {
    expect(pageWindow(2, 3)).toEqual([1, 2, 3]);
    expect(pageWindow(1, 1)).toEqual([1]);
    expect(pageWindow(1, 0)).toEqual([]);
  });
  it("swaps the page number into a link", () => {
    expect(pageHrefFromTemplate(`/o/x/residents?q=987654321&page=${PAGE_PLACEHOLDER}`, 7)).toBe("/o/x/residents?q=987654321&page=7");
  });
});

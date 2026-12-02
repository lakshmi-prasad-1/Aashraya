import { describe, expect, it } from "vitest";
import {
  bedLabels,
  defaultRoomLabel,
  findDuplicate,
  floorNameFor,
  layoutSchema,
  layoutTotals,
  letterLabel,
  nextBedLabels,
  nextRoomLabels,
} from "./layout";

describe("bed labels", () => {
  it("generates spreadsheet-style letters", () => {
    expect(letterLabel(0)).toBe("A");
    expect(letterLabel(25)).toBe("Z");
    expect(letterLabel(26)).toBe("AA");
    expect(letterLabel(27)).toBe("AB");
    expect(letterLabel(701)).toBe("ZZ");
    expect(letterLabel(702)).toBe("AAA");
  });
  it("generates numbers or letters on demand", () => {
    expect(bedLabels(3, "letters")).toEqual(["A", "B", "C"]);
    expect(bedLabels(3, "numbers")).toEqual(["1", "2", "3"]);
    expect(bedLabels(0, "letters")).toEqual([]);
  });
  it("continues after existing beds and skips used labels", () => {
    expect(nextBedLabels(["A", "B"], 2, "letters")).toEqual(["C", "D"]);
    expect(nextBedLabels(["a", "C"], 2, "letters")).toEqual(["B", "D"]);
    expect(nextBedLabels([], 3, "numbers")).toEqual(["1", "2", "3"]);
  });
});

describe("room labels", () => {
  it("uses floor-based numbering", () => {
    expect(defaultRoomLabel(0, 1)).toBe("101");
    expect(defaultRoomLabel(2, 12)).toBe("312");
  });
  it("continues after the highest numeric room on the floor", () => {
    expect(nextRoomLabels(["101", "102", "105"], 0, 2)).toEqual(["106", "107"]);
    expect(nextRoomLabels([], 1, 3)).toEqual(["201", "202", "203"]);
    expect(nextRoomLabels(["G1", "G2"], 0, 1)).toEqual(["101"]);
  });
});

describe("floor names", () => {
  it("names floors naturally", () => {
    expect([0, 1, 2, 3, 4, 11, 12, 13, 21].map(floorNameFor)).toEqual([
      "Ground floor", "1st floor", "2nd floor", "3rd floor", "4th floor", "11th floor", "12th floor", "13th floor", "21st floor",
    ]);
  });
});

describe("layout validation", () => {
  const ok = {
    floors: [
      { label: "Ground", rooms: [{ label: "101", beds: ["A", "B"] }, { label: "102", beds: ["A"] }] },
      { label: "First", rooms: [{ label: "201", beds: [] }] },
    ],
  };

  it("accepts uneven floors, rooms and beds", () => {
    expect(layoutSchema.safeParse(ok).success).toBe(true);
    expect(layoutTotals(ok)).toEqual({ floors: 2, rooms: 3, beds: 3 });
  });
  it("rejects empty names and over-limit sizes", () => {
    expect(layoutSchema.safeParse({ floors: [{ label: "  ", rooms: [] }] }).success).toBe(false);
    const tooManyBeds = { floors: [{ label: "G", rooms: [{ label: "1", beds: Array.from({ length: 101 }, (_, i) => `b${i}`) }] }] };
    expect(layoutSchema.safeParse(tooManyBeds).success).toBe(false);
  });
  it("detects duplicates case-insensitively", () => {
    expect(findDuplicate(ok)).toBeNull();
    expect(findDuplicate({ floors: [{ label: "G", rooms: [] }, { label: "g", rooms: [] }] })).toMatch(/Floor/);
    expect(findDuplicate({ floors: [{ label: "G", rooms: [{ label: "1", beds: [] }] }, { label: "F", rooms: [{ label: "1", beds: [] }] }] })).toMatch(/Room/);
    expect(findDuplicate({ floors: [{ label: "G", rooms: [{ label: "1", beds: ["A", "a"] }] }] })).toMatch(/Bed/);
  });
});

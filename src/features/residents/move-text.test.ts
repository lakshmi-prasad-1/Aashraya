import { describe, expect, it } from "vitest";
import { feeLines, moveTitle } from "./move-text";

const fee = { label: "Rent", action: "amount" as const, old_amount: 6000, new_amount: 9000, from: "2027-01-17", extra: 0, credit: 0 };

describe("feeLines", () => {
  it("says when nothing changes", () => expect(feeLines({ fees: [], left_over: 0 }, "INR")).toEqual(["Fees stay the same."]));
  it("shows old, new and the start day", () => {
    const [line] = feeLines({ fees: [fee], left_over: 0 }, "INR");
    expect(line).toMatch(/6,000.*→.*9,000.*17 Jan 2027/);
  });
  it("shows the difference for the remaining days", () => {
    expect(feeLines({ fees: [{ ...fee, extra: 2032.26 }], left_over: 0 }, "INR")[1]).toMatch(/Extra.*2,032\.26/);
    expect(feeLines({ fees: [{ ...fee, new_amount: 3000, credit: 500 }], left_over: 0 }, "INR")[1]).toMatch(/Less.*500/);
  });
  it("a fee that goes along unchanged", () => expect(feeLines({ fees: [{ ...fee, action: "keep", new_amount: 6000 }], left_over: 0 }, "INR")[0]).toMatch(/stays.*6,000/));
  it("money to give back by hand", () => {
    const lines = feeLines({ fees: [{ ...fee, action: "stop", new_amount: undefined, credit: 400 }], left_over: 400 }, "INR");
    expect(lines[0]).toBe("Rent stops.");
    expect(lines.at(-1)).toMatch(/Give back.*400/);
  });
});

describe("moveTitle", () => {
  it("names both buildings only when the building changed", () => {
    expect(moveTitle({ kind: "building", from: "North", to: "South", from_label: "Room 1 · Bed A", to_label: "Room 2 · Bed B" })).toBe("North, Room 1 · Bed A → South, Room 2 · Bed B");
    expect(moveTitle({ kind: "bed", from: "North", to: "North", from_label: "Room 1 · Bed A", to_label: "Room 2 · Bed B" })).toBe("Room 1 · Bed A → Room 2 · Bed B");
  });
});

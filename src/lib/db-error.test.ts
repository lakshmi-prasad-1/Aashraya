import { describe, expect, it } from "vitest";
import { dbError } from "./db-error";

describe("dbError", () => {
  it("maps date errors", () => {
    expect(dbError({ code: "22008" })).toBe("That date is not valid");
    expect(dbError({ code: "22007" })).toBe("That date is not valid");
  });
  it("keeps other mappings", () => {
    expect(dbError({ code: "22P02" })).toMatch(/not in the right format/);
    expect(dbError({ code: "42501" })).toMatch(/permission/);
    expect(dbError({ code: "23514", message: 'violates check constraint "x"' })).toBe("That value isn't allowed.");
    expect(dbError({ code: "23514", message: "Bed is not free" })).toBe("Bed is not free");
    expect(dbError({ code: "XX000", message: "secret internals" })).toMatch(/Something went wrong/);
  });
});

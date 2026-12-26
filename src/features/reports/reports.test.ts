import { describe, expect, it } from "vitest";
import { all, TOO_MANY_ROWS } from "./reports";

/** A fake query over `total` numbered rows that honours the requested range. */
function source(total: number) {
  return async (from: number, to: number) => ({
    data: Array.from({ length: Math.max(0, Math.min(to + 1, total) - from) }, (_, i) => from + i),
    error: null,
  });
}

describe("all (paged reads)", () => {
  it("reads every page", async () => {
    expect(await all(source(2500))).toHaveLength(2500);
    expect(await all(source(0))).toHaveLength(0);
    expect(await all(source(1000))).toHaveLength(1000);
  });
  it("allows exactly the maximum", async () => {
    expect(await all(source(20000))).toHaveLength(20000);
  });
  it("throws instead of silently truncating", async () => {
    await expect(all(source(20001))).rejects.toThrow(TOO_MANY_ROWS);
    await expect(all(source(5000), 3000)).rejects.toThrow("20,000 rows");
  });
  it("surfaces database errors", async () => {
    await expect(all(async () => ({ data: null, error: { message: "boom" } }))).rejects.toThrow("boom");
  });
});

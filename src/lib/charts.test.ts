import { describe, expect, it } from "vitest";
import { buildDonutSlices, calcDelta, calcRate, compactNumber, describeArcSegment, niceScale } from "./charts";

describe("chart helpers", () => {
  it("formats compact rupee amounts in Indian style", () => {
    expect(compactNumber(0)).toBe("₹0");
    expect(compactNumber(750)).toBe("₹750");
    expect(compactNumber(999)).toBe("₹999");
    expect(compactNumber(1000)).toBe("₹1,000");
    expect(compactNumber(45000)).toBe("₹45,000");
    expect(compactNumber(99999)).toBe("₹99,999");
    expect(compactNumber(100000)).toBe("₹1L");
    expect(compactNumber(120000)).toBe("₹1.2L");
    expect(compactNumber(250000)).toBe("₹2.5L");
    expect(compactNumber(15000000)).toBe("₹1.5Cr");
    expect(compactNumber(12000000)).toBe("₹1.2Cr");
    expect(compactNumber(-4500)).toBe("-₹4,500");
  });

  it("picks nice 4-step grid scales", () => {
    expect(niceScale(0)).toEqual({ step: 250, max: 1000 });
    expect(niceScale(85000)).toEqual({ step: 25000, max: 100000 });
    expect(niceScale(190)).toEqual({ step: 50, max: 200 });
  });

  it("builds sorted donut slices and collapses overflow into Other", () => {
    const items = [
      { key: "a", label: "A", value: 10 },
      { key: "b", label: "B", value: 50 },
      { key: "c", label: "C", value: 0 },
      { key: "d", label: "D", value: 20 },
      { key: "e", label: "E", value: 5 },
      { key: "f", label: "F", value: 15 },
    ];
    const res = buildDonutSlices(items, 4);
    expect(res.total).toBe(100);
    expect(res.slices).toHaveLength(4);
    expect(res.slices.map((s) => s.key)).toEqual(["b", "d", "f", "__other__"]);
    expect(res.slices[3].value).toBe(15);
    expect(res.slices[0].percent).toBeCloseTo(50, 5);
  });

  it("generates valid SVG arc segments for partial and full circles", () => {
    const partial = describeArcSegment(100, 100, 80, 50, 0, Math.PI / 2);
    expect(partial.startsWith("M ")).toBe(true);
    expect(partial.endsWith(" Z")).toBe(true);

    const full = describeArcSegment(100, 100, 80, 50, -Math.PI / 2, Math.PI * 1.5);
    expect(full.split("Z").length - 1).toBe(2);
  });

  it("calculates deltas and rates accurately", () => {
    expect(calcDelta(120, 100)).toEqual({ diff: 20, pct: 20, direction: "up" });
    expect(calcDelta(80, 100)).toEqual({ diff: -20, pct: -20, direction: "down" });
    expect(calcDelta(100, 0)).toEqual({ diff: 100, pct: null, direction: "up" });
    expect(calcRate(45, 100)).toBe(45);
    expect(calcRate(10, 0)).toBe(0);
  });
});

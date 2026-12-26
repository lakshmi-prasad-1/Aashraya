export const CHART_PALETTE = [
  "#41694d", // deep botanical green
  "#bd744b", // warm terracotta
  "#2f5d62", // slate teal
  "#d49a3a", // warm ochre
  "#5b6e7a", // mineral slate
  "#9c4a3b", // rust red
  "#7da477", // sage green
  "#8a7968", // warm taupe
] as const;

export type ChartInputItem = {
  key: string;
  label: string;
  value: number;
  color?: string;
  meta?: string;
};

export type DonutSlice = ChartInputItem & {
  color: string;
  percent: number;
  startAngle: number;
  endAngle: number;
};

/**
 * Rupee amounts for chart axes and centre labels, in Indian style:
 * under 1 lakh the full amount with Indian grouping (₹750, ₹45,000), then ₹1.2L and ₹1.2Cr.
 */
export function compactNumber(n: number): string {
  const sign = n < 0 ? "-" : "";
  const abs = Math.abs(n);
  if (abs >= 1e7) return `${sign}₹${+(abs / 1e7).toFixed(1)}Cr`;
  if (abs >= 1e5) return `${sign}₹${+(abs / 1e5).toFixed(1)}L`;
  return `${sign}₹${Math.round(abs).toLocaleString("en-IN")}`;
}

/** Computes 4 equal round gridline steps covering maxValue. */
export function niceScale(maxValue: number): { step: number; max: number } {
  if (maxValue <= 0) return { step: 250, max: 1000 };
  const raw = maxValue / 4;
  const p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((f) => f * p).find((s) => s >= raw) ?? raw;
  return { step, max: step * 4 };
}

/** Normalizes items into sorted donut slices, collapsing tiny tail items into "Other". */
export function buildDonutSlices(items: ChartInputItem[], maxSlices = 6): { total: number; slices: DonutSlice[] } {
  const positive = items
    .filter((item) => Number.isFinite(item.value) && item.value > 0)
    .map((item) => ({ ...item, value: Number(item.value) }))
    .sort((a, b) => b.value - a.value);

  const total = positive.reduce((sum, item) => sum + item.value, 0);
  if (total <= 0) return { total: 0, slices: [] };

  let grouped = positive;
  if (positive.length > maxSlices) {
    const head = positive.slice(0, maxSlices - 1);
    const tail = positive.slice(maxSlices - 1);
    const tailSum = tail.reduce((sum, item) => sum + item.value, 0);
    grouped = [
      ...head,
      {
        key: "__other__",
        label: `Other (${tail.length})`,
        value: tailSum,
        color: "#8a7968",
      },
    ];
  }

  let cursor = -Math.PI / 2;
  const slices: DonutSlice[] = grouped.map((item, idx) => {
    const fraction = item.value / total;
    const sweep = fraction * Math.PI * 2;
    const startAngle = cursor;
    const endAngle = cursor + sweep;
    cursor = endAngle;
    return {
      ...item,
      color: item.color ?? CHART_PALETTE[idx % CHART_PALETTE.length],
      percent: fraction * 100,
      startAngle,
      endAngle,
    };
  });

  return { total, slices };
}

/** Returns an SVG path for an annular sector (donut slice) or pie wedge when innerRadius is 0. */
export function describeArcSegment(
  cx: number,
  cy: number,
  outerRadius: number,
  innerRadius: number,
  startAngle: number,
  endAngle: number,
): string {
  const sweep = endAngle - startAngle;
  // Full circle: split into two 180-degree arcs so SVG arc flags work cleanly.
  if (sweep >= Math.PI * 2 - 0.0001) {
    const mid = startAngle + Math.PI;
    return `${describeArcSegment(cx, cy, outerRadius, innerRadius, startAngle, mid)} ${describeArcSegment(
      cx,
      cy,
      outerRadius,
      innerRadius,
      mid,
      startAngle + Math.PI * 2 - 0.0001,
    )}`;
  }

  const largeArc = sweep > Math.PI ? 1 : 0;
  const x1 = cx + outerRadius * Math.cos(startAngle);
  const y1 = cy + outerRadius * Math.sin(startAngle);
  const x2 = cx + outerRadius * Math.cos(endAngle);
  const y2 = cy + outerRadius * Math.sin(endAngle);

  if (innerRadius <= 0) {
    return `M ${cx} ${cy} L ${x1} ${y1} A ${outerRadius} ${outerRadius} 0 ${largeArc} 1 ${x2} ${y2} Z`;
  }

  const x3 = cx + innerRadius * Math.cos(endAngle);
  const y3 = cy + innerRadius * Math.sin(endAngle);
  const x4 = cx + innerRadius * Math.cos(startAngle);
  const y4 = cy + innerRadius * Math.sin(startAngle);

  return `M ${x1} ${y1} A ${outerRadius} ${outerRadius} 0 ${largeArc} 1 ${x2} ${y2} L ${x3} ${y3} A ${innerRadius} ${innerRadius} 0 ${largeArc} 0 ${x4} ${y4} Z`;
}

export function calcDelta(current: number, previous: number): {
  diff: number;
  pct: number | null;
  direction: "up" | "down" | "flat";
} {
  const diff = current - previous;
  const direction = Math.abs(diff) < 0.005 ? "flat" : diff > 0 ? "up" : "down";
  if (Math.abs(previous) < 0.005) {
    return { diff, pct: null, direction };
  }
  return { diff, pct: (diff / Math.abs(previous)) * 100, direction };
}

export function calcRate(numerator: number, denominator: number): number {
  if (denominator <= 0) return 0;
  return Math.round((numerator / denominator) * 100);
}

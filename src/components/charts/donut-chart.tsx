"use client";

import { useState } from "react";
import { buildDonutSlices, compactNumber, describeArcSegment, type ChartInputItem } from "@/lib/charts";
import { formatMoney } from "@/lib/format";

type ValueKind = "money" | "count";

export function DonutChart({
  items,
  valueKind = "money",
  currency = "INR",
  centerLabel = "Total",
  emptyText = "No data for this period",
  maxSlices = 6,
  variant = "donut",
}: {
  items: ChartInputItem[];
  valueKind?: ValueKind;
  currency?: string;
  centerLabel?: string;
  emptyText?: string;
  maxSlices?: number;
  variant?: "donut" | "pie";
}) {
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const { total, slices } = buildDonutSlices(items, maxSlices);
  const active = slices.find((s) => s.key === activeKey) ?? null;

  const formatVal = (n: number) => (valueKind === "money" ? formatMoney(n, currency) : n.toLocaleString("en-IN"));
  const formatCompact = (n: number) => (valueKind === "money" ? compactNumber(n) : n.toLocaleString("en-IN"));

  if (total <= 0 || slices.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-zinc-200 bg-zinc-50/60 px-4 py-8 text-center">
        <svg viewBox="0 0 120 120" className="h-24 w-24 text-zinc-200" aria-hidden="true">
          <circle cx="60" cy="60" r="44" fill="none" stroke="currentColor" strokeWidth="14" strokeDasharray="6 6" />
        </svg>
        <p className="mt-3 text-sm text-zinc-500">{emptyText}</p>
      </div>
    );
  }

  const size = 200;
  const cx = size / 2;
  const cy = size / 2;
  const outerR = 86;
  const innerR = variant === "pie" ? 0 : 54;
  const gap = slices.length > 1 ? 0.025 : 0;

  return (
    <div className="@container">
      <div className="flex flex-col gap-4 @md:flex-row @md:items-center @md:gap-5">
        <div className="relative mx-auto h-44 w-44 shrink-0 @md:mx-0 @md:h-48 @md:w-48">
        <svg viewBox={`0 0 ${size} ${size}`} className="h-full w-full overflow-visible" role="img" aria-label={`${centerLabel} breakdown`}>
          {slices.map((slice) => {
            const isActive = active?.key === slice.key;
            const dimmed = active !== null && !isActive;
            const pad = Math.min(gap / 2, (slice.endAngle - slice.startAngle) * 0.15);
            const d = describeArcSegment(
              cx,
              cy,
              isActive ? outerR + 4 : outerR,
              innerR,
              slice.startAngle + pad,
              slice.endAngle - pad,
            );
            return (
              <path
                key={slice.key}
                d={d}
                fill={slice.color}
                opacity={dimmed ? 0.35 : 1}
                className="cursor-pointer transition-all duration-150 outline-none"
                tabIndex={0}
                role="button"
                aria-label={`${slice.label}: ${formatVal(slice.value)} (${slice.percent.toFixed(1)}%)`}
                onMouseEnter={() => setActiveKey(slice.key)}
                onMouseLeave={() => setActiveKey(null)}
                onFocus={() => setActiveKey(slice.key)}
                onBlur={() => setActiveKey(null)}
                onClick={() => setActiveKey((prev) => (prev === slice.key ? null : slice.key))}
              >
                <title>{`${slice.label}: ${formatVal(slice.value)} (${slice.percent.toFixed(1)}%)`}</title>
              </path>
            );
          })}
        </svg>

        {variant === "donut" ? (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-7 text-center">
            <span className="line-clamp-1 text-[11px] font-medium uppercase tracking-wider text-zinc-500">
              {active ? active.label : centerLabel}
            </span>
            <span className="mt-0.5 font-display text-lg font-semibold leading-tight text-zinc-900">
              {active ? formatCompact(active.value) : formatCompact(total)}
            </span>
            <span className="mt-0.5 text-[11px] font-medium text-zinc-500">
              {active ? `${active.percent.toFixed(1)}%` : `${slices.length} ${slices.length === 1 ? "group" : "groups"}`}
            </span>
          </div>
        ) : null}
      </div>

      <ul className="min-w-0 flex-1 space-y-1.5">
        {slices.map((slice) => {
          const isActive = active?.key === slice.key;
          return (
            <li key={slice.key}>
              <button
                type="button"
                onMouseEnter={() => setActiveKey(slice.key)}
                onMouseLeave={() => setActiveKey(null)}
                onFocus={() => setActiveKey(slice.key)}
                onBlur={() => setActiveKey(null)}
                onClick={() => setActiveKey((prev) => (prev === slice.key ? null : slice.key))}
                className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm transition-colors ${
                  isActive ? "bg-zinc-100" : "hover:bg-zinc-50"
                }`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: slice.color }} />
                  <span className="truncate font-medium text-zinc-800">{slice.label}</span>
                  {slice.meta ? <span className="hidden truncate text-xs text-zinc-400 sm:inline">· {slice.meta}</span> : null}
                </span>
                <span className="flex shrink-0 items-baseline gap-2 tabular-nums">
                  <span className="font-semibold text-zinc-900">{formatVal(slice.value)}</span>
                  <span className="w-11 text-right text-xs text-zinc-500">{slice.percent.toFixed(0)}%</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      </div>
    </div>
  );
}

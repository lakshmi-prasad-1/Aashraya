"use client";

import { useState } from "react";
import { calcRate, compactNumber, niceScale } from "@/lib/charts";
import { formatMoney } from "@/lib/format";

export type TrendPoint = {
  month: string;
  billed: number;
  collected: number;
  spent: number;
  net: number;
};

const COLOR_BILLED = "#5b6e7a";
const COLOR_COLLECTED = "#41694d";
const COLOR_SPENT = "#bd744b";
const COLOR_NET = "#1d2c24";

function monthShort(ym: string) {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-IN", { month: "short", year: "2-digit", timeZone: "UTC" });
}

function monthFull(ym: string) {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
}

export function RevenueTrendChart({
  data,
  showFees,
  currency,
}: {
  data: TrendPoint[];
  showFees: boolean;
  currency: string;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [showBilled, setShowBilled] = useState(true);
  const [showNetLine, setShowNetLine] = useState(true);

  const fmt = (n: number) => formatMoney(n, currency);
  const activeIdx = hoveredIdx ?? (data.length > 0 ? data.length - 1 : null);
  const active = activeIdx !== null ? data[activeIdx] : null;

  const visibleMax = Math.max(
    ...data.flatMap((d) => [
      showFees ? d.collected : 0,
      showFees && showBilled ? d.billed : 0,
      d.spent,
      showFees && showNetLine ? Math.max(0, d.net) : 0,
    ]),
    0,
  );
  const { step, max } = niceScale(visibleMax);

  const W = 680;
  const H = 270;
  const L = 48;
  const R = 14;
  const T = 16;
  const B = 32;
  const iw = W - L - R;
  const ih = H - T - B;
  const y = (v: number) => T + ih - (Math.max(0, v) / max) * ih;
  const slot = iw / Math.max(data.length, 1);

  const seriesCount = (showFees ? 1 : 0) + (showFees && showBilled ? 1 : 0) + 1;
  const bw = Math.min(18, (slot * 0.68) / Math.max(seriesCount, 1));
  const ticks = [0, 1, 2, 3, 4].map((i) => i * step);

  const netPoints = data
    .map((d, i) => {
      const cx = L + slot * i + slot / 2;
      return `${cx},${y(d.net)}`;
    })
    .join(" ");

  return (
    <figure>
      <div className="mb-4 space-y-2.5">
        <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-600">
          {showFees ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-zinc-100 px-2.5 py-1 font-medium text-zinc-700">
              <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: COLOR_COLLECTED }} />
              Collected
            </span>
          ) : null}
          {showFees ? (
            <button
              type="button"
              onClick={() => setShowBilled((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-medium transition-colors ${
                showBilled ? "border-zinc-300 bg-white text-zinc-700" : "border-zinc-200 bg-zinc-50 text-zinc-400 line-through"
              }`}
            >
              <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: COLOR_BILLED }} />
              Billed
            </button>
          ) : null}
          <span className="inline-flex items-center gap-1.5 rounded-full bg-zinc-100 px-2.5 py-1 font-medium text-zinc-700">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: COLOR_SPENT }} />
            Spent
          </span>
          {showFees ? (
            <button
              type="button"
              onClick={() => setShowNetLine((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-medium transition-colors ${
                showNetLine ? "border-zinc-300 bg-white text-zinc-700" : "border-zinc-200 bg-zinc-50 text-zinc-400 line-through"
              }`}
            >
              <span className="h-0.5 w-3 rounded-full" style={{ backgroundColor: COLOR_NET }} />
              Net cash
            </button>
          ) : null}
        </div>

        {active ? (
          <div className="flex min-h-9 items-center gap-x-4 overflow-x-auto whitespace-nowrap rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-1.5 text-xs tabular-nums">
            <span className="min-w-28 font-semibold text-zinc-800">{monthFull(active.month)}</span>
            {showFees ? (
              <>
                <span className="text-zinc-600">
                  Collected <strong className="text-emerald-700">{fmt(active.collected)}</strong>
                </span>
                {showBilled ? (
                  <span className="text-zinc-600">
                    Billed <strong className="text-zinc-800">{fmt(active.billed)}</strong>
                    {active.billed > 0 ? ` (${calcRate(active.collected, active.billed)}%)` : ""}
                  </span>
                ) : null}
              </>
            ) : null}
            <span className="text-zinc-600">
              Spent <strong className="text-amber-800">{fmt(active.spent)}</strong>
            </span>
            {showFees ? (
              <span className="text-zinc-600">
                Net{" "}
                <strong className={active.net >= 0 ? "text-emerald-700" : "text-red-700"}>
                  {fmt(active.net)}
                </strong>
              </span>
            ) : null}
          </div>
        ) : null}
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label="Six-month financial trend showing billed, collected, spent, and net cash"
        className="h-auto w-full select-none"
        onMouseLeave={() => setHoveredIdx(null)}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line
              x1={L}
              x2={W - R}
              y1={y(t)}
              y2={y(t)}
              stroke="#e8e4d8"
              strokeWidth={t === 0 ? 1.25 : 1}
              strokeDasharray={t === 0 ? undefined : "3 4"}
            />
            <text x={L - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="#716b60">
              {compactNumber(t)}
            </text>
          </g>
        ))}

        {data.map((d, i) => {
          const cx = L + slot * i + slot / 2;
          const isHighlighted = activeIdx === i;
          const bars: { value: number; color: string; title: string }[] = [];
          if (showFees && showBilled) bars.push({ value: d.billed, color: COLOR_BILLED, title: `Billed: ${fmt(d.billed)}` });
          if (showFees) bars.push({ value: d.collected, color: COLOR_COLLECTED, title: `Collected: ${fmt(d.collected)}` });
          bars.push({ value: d.spent, color: COLOR_SPENT, title: `Spent: ${fmt(d.spent)}` });

          const totalGroupW = bars.length * bw + Math.max(0, bars.length - 1) * 3;
          const startX = cx - totalGroupW / 2;

          return (
            <g
              key={d.month}
              className="cursor-pointer outline-none"
              onMouseEnter={() => setHoveredIdx(i)}
              onFocus={() => setHoveredIdx(i)}
              onBlur={() => setHoveredIdx(null)}
              onClick={() => setHoveredIdx(i)}
              tabIndex={0}
            >
              <rect
                x={L + slot * i}
                y={0}
                width={slot}
                height={H}
                fill="transparent"
              />
              <rect
                x={L + slot * i + 2}
                y={T}
                width={Math.max(slot - 4, 1)}
                height={ih}
                rx={8}
                fill={isHighlighted ? "rgba(65, 105, 77, 0.06)" : "transparent"}
                className="pointer-events-none"
              />
              {bars.map((b, bi) => {
                const bx = startX + bi * (bw + 3);
                const h = Math.max(0, (b.value / max) * ih);
                if (h <= 0) return null;
                const r = Math.min(4, bw / 2, h);
                const path = `M${bx},${T + ih} V${y(b.value) + r} Q${bx},${y(b.value)} ${bx + r},${y(b.value)} H${bx + bw - r} Q${bx + bw},${y(b.value)} ${bx + bw},${y(b.value) + r} V${T + ih} Z`;
                return (
                  <path key={bi} d={path} fill={b.color} opacity={hoveredIdx !== null && !isHighlighted ? 0.55 : 1}>
                    <title>{`${monthFull(d.month)} — ${b.title}`}</title>
                  </path>
                );
              })}
              <text
                x={cx}
                y={H - 10}
                textAnchor="middle"
                fontSize="11"
                fontWeight={isHighlighted ? "600" : "400"}
                fill={isHighlighted ? "#1d2c24" : "#716b60"}
              >
                {monthShort(d.month)}
              </text>
            </g>
          );
        })}

        {showFees && showNetLine && data.length > 1 ? (
          <g className="pointer-events-none">
            <polyline fill="none" stroke={COLOR_NET} strokeWidth="2" strokeDasharray="4 3" points={netPoints} />
            {data.map((d, i) => {
              const cx = L + slot * i + slot / 2;
              const isHighlighted = activeIdx === i;
              return (
                <circle
                  key={d.month}
                  cx={cx}
                  cy={y(d.net)}
                  r={isHighlighted ? 4.5 : 3}
                  fill={d.net >= 0 ? COLOR_NET : "#b91c1c"}
                  stroke="#ffffff"
                  strokeWidth="1.5"
                />
              );
            })}
          </g>
        ) : null}
      </svg>

      <details className="mt-3 text-sm">
        <summary className="cursor-pointer font-medium text-blue-700 hover:underline">View monthly table</summary>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-zinc-200 text-zinc-500">
              <tr>
                <th className="py-1.5 pr-3 font-medium">Month</th>
                {showFees ? <th className="py-1.5 pr-3 font-medium">Billed</th> : null}
                {showFees ? <th className="py-1.5 pr-3 font-medium">Collected</th> : null}
                {showFees ? <th className="py-1.5 pr-3 font-medium">Collection %</th> : null}
                <th className="py-1.5 pr-3 font-medium">Spent</th>
                {showFees ? <th className="py-1.5 font-medium">Net cash</th> : null}
              </tr>
            </thead>
            <tbody>
              {data.map((d) => (
                <tr key={d.month} className="border-t border-zinc-100">
                  <td className="py-1.5 pr-3 font-medium text-zinc-800">{monthFull(d.month)}</td>
                  {showFees ? <td className="py-1.5 pr-3 tabular-nums">{fmt(d.billed)}</td> : null}
                  {showFees ? <td className="py-1.5 pr-3 tabular-nums text-emerald-700">{fmt(d.collected)}</td> : null}
                  {showFees ? <td className="py-1.5 pr-3 tabular-nums">{d.billed > 0 ? `${calcRate(d.collected, d.billed)}%` : "—"}</td> : null}
                  <td className="py-1.5 pr-3 tabular-nums">{fmt(d.spent)}</td>
                  {showFees ? (
                    <td className={`py-1.5 font-medium tabular-nums ${d.net >= 0 ? "text-emerald-700" : "text-red-700"}`}>
                      {fmt(d.net)}
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}

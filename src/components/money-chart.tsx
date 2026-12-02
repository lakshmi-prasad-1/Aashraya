type Point = { month: string; collected: number; spent: number };

const BLUE = "#257de0"; // collected  (validated categorical slot 1)
const ORANGE = "#f47230"; // spent     (validated categorical slot 2)

function compact(n: number) {
  if (n >= 1e7) return `${+(n / 1e7).toFixed(1)}Cr`;
  if (n >= 1e5) return `${+(n / 1e5).toFixed(1)}L`;
  if (n >= 1e3) return `${+(n / 1e3).toFixed(1)}k`;
  return String(Math.round(n));
}
/** Four equal steps with round numbers (e.g. 0, 2L, 4L, 6L, 8L), so every gridline label is easy to read. */
function niceScale(v: number) {
  if (v <= 0) return { step: 250, max: 1000 };
  const raw = v / 4;
  const p = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 2.5, 5, 10].map((f) => f * p).find((s) => s >= raw) as number);
  return { step, max: step * 4 };
}
function monthShort(ym: string) {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-IN", { month: "short", timeZone: "UTC" });
}

/** Collected vs spent for each month. Thin bars on a baseline, a faint grid, values on hover and in the table below. */
export function MoneyChart(props: { data: Point[]; showCollected: boolean; format: (n: number) => string }) {
  // Two layouts are drawn and CSS shows one: a roomy one for wide screens and a compact one whose text stays readable on phones.
  return (
    <figure>
      <div className="mb-2 flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-zinc-600">
        {props.showCollected ? <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: BLUE }} />Collected</span> : null}
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: ORANGE }} />Spent</span>
      </div>
      <div className="sm:hidden"><Bars {...props} W={330} H={220} L={34} /></div>
      <div className="hidden sm:block"><Bars {...props} W={640} H={250} L={44} /></div>
      <details className="mt-2 text-sm">
        <summary className="cursor-pointer text-blue-700">View as table</summary>
        <table className="mt-2 w-full text-left text-xs">
          <thead className="text-zinc-500"><tr><th className="py-1 font-medium">Month</th><th className="py-1 font-medium">Collected</th><th className="py-1 font-medium">Spent</th></tr></thead>
          <tbody>
            {props.data.map((d) => (
              <tr key={d.month} className="border-t border-zinc-100">
                <td className="py-1">{d.month}</td>
                <td className="py-1">{props.showCollected ? props.format(d.collected) : "—"}</td>
                <td className="py-1">{props.format(d.spent)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

function Bars({ data, showCollected, format, W, H, L }: { data: Point[]; showCollected: boolean; format: (n: number) => string; W: number; H: number; L: number }) {
  const R = 6, T = 12, B = 28;
  const iw = W - L - R, ih = H - T - B;
  const { step, max } = niceScale(Math.max(...data.flatMap((d) => [showCollected ? d.collected : 0, d.spent]), 0));
  const y = (v: number) => T + ih - (v / max) * ih;
  const slot = iw / Math.max(data.length, 1);
  const bw = Math.min(20, slot / 3.2);
  const ticks = [0, 1, 2, 3, 4].map((i) => i * step);

  const bar = (x: number, v: number, color: string, label: string) => {
    const h = Math.max(0, (v / max) * ih);
    if (h === 0) return null;
    const r = Math.min(4, bw / 2, h);
    // rounded top, flat bottom anchored to the baseline
    const d = `M${x},${T + ih} V${y(v) + r} Q${x},${y(v)} ${x + r},${y(v)} H${x + bw - r} Q${x + bw},${y(v)} ${x + bw},${y(v) + r} V${T + ih} Z`;
    return <path d={d} fill={color}><title>{label}</title></path>;
  };

  return (
    <>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Money collected and spent in each of the last six months" className="h-auto w-full">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke="#e2e8f0" strokeWidth={t === 0 ? 1.25 : 1} strokeDasharray={t === 0 ? undefined : "3 4"} />
            <text x={L - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="#64748b">{compact(t)}</text>
          </g>
        ))}
        {data.map((d, i) => {
          const cx = L + slot * i + slot / 2;
          const x1 = showCollected ? cx - bw - 1 : cx - bw / 2;
          const x2 = showCollected ? cx + 1 : cx - bw / 2;
          return (
            <g key={d.month}>
              {showCollected ? bar(x1, d.collected, BLUE, `${monthShort(d.month)}: collected ${format(d.collected)}`) : null}
              {bar(x2, d.spent, ORANGE, `${monthShort(d.month)}: spent ${format(d.spent)}`)}
              <text x={cx} y={H - 8} textAnchor="middle" fontSize="11" fill="#64748b">{monthShort(d.month)}</text>
            </g>
          );
        })}
      </svg>
    </>
  );
}

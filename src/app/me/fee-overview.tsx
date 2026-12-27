import { SectionTitle, StatCard, TableCard, td, th } from "@/components/kit";
import { formatMoney } from "@/lib/format";
import type { FeeSummary, Totals } from "@/features/portal/fee-summary";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthName = (value: string) => `${MONTHS[Number(value.slice(5, 7)) - 1]} ${value.slice(0, 4)}`;

/** The whole amount, what is paid, what is still pending, and what is due by today. */
export function FeeTotals({ summary: s, currency, credit }: { summary: FeeSummary; currency: string; credit: number }) {
  const period = !s.from || !s.to ? "No fees yet"
    : monthName(s.from) === monthName(s.to) ? monthName(s.from) : `${monthName(s.from)} to ${monthName(s.to)}`;
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <StatCard label="Total Fees" value={formatMoney(s.total, currency)} note={period} />
      <StatCard label="Paid" value={formatMoney(s.paid, currency)} note={credit > 0 ? `Advance ${formatMoney(credit, currency)}` : undefined} />
      <StatCard label="Pending" value={formatMoney(s.left, currency)} />
      <StatCard label="Due" value={formatMoney(s.dueNow, currency)} tone={s.dueNow > 0 ? "bad" : "default"} />
    </div>
  );
}

/** Total, paid and left for each row (a month or a year). */
export function FeeBreakdown({ title, hint, first, rows, currency }: { title: string; hint?: string; first: string; rows: (Totals & { key: string; label: string })[]; currency: string }) {
  // tighter than the management tables, so four money columns fit a phone without sideways scrolling
  const head = `${th} !px-2.5 sm:!px-4`;
  const cell = `${td} !px-2.5 sm:!px-4 whitespace-nowrap text-right tabular-nums`;
  return (
    <div>
      <SectionTitle hint={hint}>{title}</SectionTitle>
      <TableCard>
        <table className="w-full text-sm">
          <thead>
            <tr><th scope="col" className={head}>{first}</th><th scope="col" className={`${head} !text-right`}>Total</th><th scope="col" className={`${head} !text-right`}>Paid</th><th scope="col" className={`${head} !text-right`}>Pending</th></tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {rows.map((r) => (
              <tr key={r.key}>
                <th scope="row" className={`${td} !px-2.5 sm:!px-4 whitespace-nowrap text-left font-medium`}>{r.label}</th>
                <td className={cell}>{formatMoney(r.total, currency)}</td>
                <td className={cell}>{formatMoney(r.paid, currency)}</td>
                <td className={`${cell} font-semibold`}>{formatMoney(r.left, currency)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableCard>
    </div>
  );
}

export const monthRows = (s: FeeSummary) => s.months.map((m) => ({ ...m, key: m.month, label: monthName(m.month) }));
export const yearRows = (s: FeeSummary) => s.years.map((y) => ({ ...y, key: y.year, label: y.year }));

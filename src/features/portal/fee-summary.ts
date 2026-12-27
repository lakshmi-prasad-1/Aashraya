/**
 * The numbers a resident sees about their fees. Worked out from the bills the database already returns, so there is
 * still only one definition of what is left on a bill (the database's): a bill's total is what was paid plus what is left,
 * which already includes discounts, waivers and penalties.
 */
export type Bill = { due_date: string; paid: number; outstanding: number };

export type Totals = { total: number; paid: number; left: number };

export type FeeSummary = Totals & {
  /** Left on bills whose due date has arrived (today included). */
  dueNow: number;
  /** Left on bills due on a later date. */
  later: number;
  /** First and last due date of all bills; null when there are none. */
  from: string | null;
  to: string | null;
  thisMonth: Totals;
  /** Oldest first, one row per month that has a bill (YYYY-MM). */
  months: (Totals & { month: string })[];
  years: (Totals & { year: string })[];
};

// add in whole paise, so 0.1 + 0.2 never shows as 0.30000000000000004
const paise = (n: number) => Math.round(Number(n) * 100);

function totals(bills: Bill[]): Totals {
  const paid = bills.reduce((sum, b) => sum + paise(b.paid), 0);
  const left = bills.reduce((sum, b) => sum + paise(b.outstanding), 0);
  return { total: (paid + left) / 100, paid: paid / 100, left: left / 100 };
}

function groupBy(bills: Bill[], length: number): [string, Totals][] {
  const groups = new Map<string, Bill[]>();
  for (const bill of bills) {
    const key = bill.due_date.slice(0, length);
    groups.set(key, [...(groups.get(key) ?? []), bill]);
  }
  return [...groups].sort(([a], [b]) => a.localeCompare(b)).map(([key, list]) => [key, totals(list)]);
}

export function summarizeFees(bills: Bill[], today: string): FeeSummary {
  const dates = bills.map((b) => b.due_date).sort();
  return {
    ...totals(bills),
    dueNow: totals(bills.filter((b) => b.due_date <= today)).left,
    later: totals(bills.filter((b) => b.due_date > today)).left,
    from: dates[0] ?? null,
    to: dates[dates.length - 1] ?? null,
    thisMonth: totals(bills.filter((b) => b.due_date.slice(0, 7) === today.slice(0, 7))),
    months: groupBy(bills, 7).map(([month, t]) => ({ month, ...t })),
    years: groupBy(bills, 4).map(([year, t]) => ({ year, ...t })),
  };
}

export type Cycle = { amount: number; cycle_unit: string | null; cycle_every: number | null };

/** "every month", "every 3 months", "one time". */
export function cycleLabel({ cycle_unit: unit, cycle_every: every }: Cycle): string {
  if (!unit) return "one time";
  return (every ?? 1) === 1 ? `every ${unit}` : `every ${every} ${unit}s`;
}

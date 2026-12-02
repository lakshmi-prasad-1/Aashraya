/** Money values come back from Postgres numeric as strings or numbers; format them for display (Indian grouping). */
export function formatMoney(value: number | string | null | undefined, currency = "INR"): string {
  const n = Number(value ?? 0);
  return new Intl.NumberFormat("en-IN", { style: "currency", currency, maximumFractionDigits: 2 }).format(n);
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return "";
  const d = new Date(`${value.slice(0, 10)}T00:00:00`);
  return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

/** Today's date (YYYY-MM-DD) in the organization's timezone, so "today" and "overdue" match the owner's wall clock. */
export function todayIn(timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

/** Adds whole days to a YYYY-MM-DD date and returns YYYY-MM-DD (calendar math, no timezone surprises). */
export function addDays(value: string, days: number): string {
  const d = new Date(`${value}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export type DueStatus = "paid" | "partial" | "overdue" | "pending";

export function dueStatus(
  due: { outstanding: number | string | null; paid: number | string | null; amount: number | string | null; due_date: string | null },
  today: string,
): DueStatus {
  const out = Number(due.outstanding ?? 0);
  if (out <= 0) return "paid";
  if (due.due_date && due.due_date < today) return "overdue";
  return Number(due.paid ?? 0) > 0 ? "partial" : "pending";
}

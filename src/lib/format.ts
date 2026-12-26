/** How numbers are grouped for each currency (lakh grouping for rupees, thousands for the rest). Unknown currencies use plain English. */
const LOCALE_BY_CURRENCY: Record<string, string> = {
  INR: "en-IN", USD: "en-US", GBP: "en-GB", EUR: "en-IE", AED: "en-AE", SGD: "en-SG", AUD: "en-AU", CAD: "en-CA", NPR: "en-NP", LKR: "en-LK", BDT: "en-BD",
};
export const localeForCurrency = (currency: string) => LOCALE_BY_CURRENCY[currency] ?? "en";

/** The symbol for a currency code ("INR" -> "₹"), for labels. Falls back to the code. */
export function currencySymbol(currency = "INR"): string {
  try {
    return new Intl.NumberFormat(localeForCurrency(currency), { style: "currency", currency }).formatToParts(0).find((p) => p.type === "currency")?.value ?? currency;
  } catch {
    return currency;
  }
}

/** Money values come back from Postgres numeric as strings or numbers; format them for display in the organization's currency. */
export function formatMoney(value: number | string | null | undefined, currency = "INR"): string {
  const n = Number(value ?? 0);
  // Whole amounts read better without ".00" (5,000); amounts with decimals keep both digits (5,000.50).
  const digits = Number.isInteger(Math.round(n * 100) / 100) ? 0 : 2;
  try {
    return new Intl.NumberFormat(localeForCurrency(currency), { style: "currency", currency, minimumFractionDigits: digits, maximumFractionDigits: 2 }).format(n);
  } catch {
    return `${currency} ${n.toFixed(digits)}`; // not a valid currency code
  }
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return "";
  const d = new Date(`${value.slice(0, 10)}T00:00:00`);
  return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

/**
 * Short "how long ago" label for a timestamp ("just now", "5 min ago", "3 h ago"); anything a day or older shows the
 * date ("02 Dec"). Whole minutes/hours are rounded down, so "1 h ago" never means 59 minutes. `now` is injectable for tests.
 */
export function timeAgo(iso: string | null | undefined, now: number = Date.now()): string {
  const t = iso ? new Date(iso).getTime() : NaN;
  if (Number.isNaN(t)) return "";
  const minutes = Math.floor((now - t) / 60000);
  if (minutes < 1) return "just now"; // also covers timestamps slightly in the future (clock skew)
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} h ago`;
  return new Date(t).toLocaleDateString("en-IN", { day: "2-digit", month: "short" });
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

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-12" or "2026-12-01" -> "Dec 2026". Anything that is not a real year and month is returned unchanged. */
export function formatMonth(value: string): string {
  const match = /^(\d{4})-(0[1-9]|1[0-2])(?:-\d{2})?$/.exec(value ?? "");
  if (!match) return value;
  return `${MONTH_NAMES[Number(match[2]) - 1]} ${match[1]}`;
}

/** First and last day (YYYY-MM-DD) of a month given as YYYY-MM. */
export function monthBounds(ym: string): { start: string; end: string } {
  const [y, m] = ym.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { start: `${ym}-01`, end: `${ym}-${String(lastDay).padStart(2, "0")}` };
}

/** Accepts only a real YYYY-MM; anything else falls back. */
export function parseMonth(value: string | undefined, fallback: string): string {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(value ?? "") ? (value as string) : fallback;
}

/** Accepts only a real YYYY-MM-DD; anything else falls back. */
export function parseDay(value: string | undefined, fallback: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value ?? "")) return fallback;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value ? (value as string) : fallback;
}

/**
 * Dates that come from a timestamp (when something was created, reversed...) must be shown in the organization's time
 * zone. Cutting the ISO text gives the UTC date, which is the wrong day for the first 5½ hours after midnight in India.
 */
export function formatTimestamp(value: string | null | undefined, timeZone = "Asia/Kolkata", withTime = false): string {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("en-IN", {
    timeZone, day: "2-digit", month: "short", year: "numeric",
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
  });
}

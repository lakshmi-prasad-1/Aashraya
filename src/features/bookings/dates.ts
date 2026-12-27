/** Adds calendar months to a YYYY-MM-DD date. The 31st becomes the last day of a shorter month (31 Jan + 1 = 28 Feb). */
export function addMonths(iso: string, months: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, lastDay));
  return target.toISOString().slice(0, 10);
}

/** Phone numbers are compared by their digits, so "98765 43210" and "98765-43210" are the same person. */
export function plainPhone(phone: string): string {
  return phone.replace(/[\s()-]/g, "");
}

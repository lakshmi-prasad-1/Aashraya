/**
 * What a payment will cover. This only PREVIEWS: the database does the real thing when the payment is approved, in the same order
 * (oldest due date first, the rest kept as advance). All sums are in whole paise.
 */
export type OpenDue = { label: string; due_date: string; outstanding: number };

const paise = (n: number) => Math.round(Number(n) * 100);

export function payOptions(dues: OpenDue[], today: string, waiting: number): { month: number; pending: number; left: number } {
  const sum = (list: OpenDue[]) => list.reduce((s, d) => s + paise(d.outstanding), 0);
  const pending = sum(dues);
  return {
    month: sum(dues.filter((d) => d.due_date.slice(0, 7) === today.slice(0, 7))) / 100,
    pending: pending / 100,
    // what is left once the payments already sent are approved: paying more than this is an advance
    left: Math.max(pending - paise(waiting), 0) / 100,
  };
}

/** Which bills `amount` pays, after the payments still being checked have paid theirs. */
export function coverage(dues: OpenDue[], amount: number, waiting: number): { lines: { label: string; amount: number; full: boolean }[]; advance: number } {
  let skip = paise(waiting);
  let free = paise(amount);
  const lines: { label: string; amount: number; full: boolean }[] = [];
  for (const due of dues) {
    const open = paise(due.outstanding);
    const taken = Math.min(skip, open);
    skip -= taken;
    const left = open - taken;
    if (left <= 0) continue;
    if (free <= 0) break;
    const pay = Math.min(free, left);
    lines.push({ label: due.label, amount: pay / 100, full: pay === left });
    free -= pay;
  }
  return { lines, advance: free / 100 };
}

/** The UTR in one spelling, or an error. The database checks it again. */
export function readUtr(value: unknown, upi: boolean): { ok: true; value: string } | { ok: false; error: string } {
  const utr = String(value ?? "").replace(/[\s-]/g, "").toUpperCase();
  if (!utr) return { ok: false, error: "Enter the UTR" };
  const twelve = /^\d{12}$/.test(utr) && !/^(.)\1+$/.test(utr);
  if (twelve) return { ok: true, value: utr };
  if (upi) return { ok: false, error: "The UTR is the 12-digit number in your UPI app. Please check it." };
  if (/^([A-Z0-9]{16}|[A-Z0-9]{22})$/.test(utr) && /^[A-Z]{4}/.test(utr) && /\d{6}/.test(utr)) return { ok: true, value: utr };
  return { ok: false, error: "Enter the UTR of the transfer: 12 digits, or 16 or 22 letters and digits" };
}

/** Opens the resident's UPI app with the details filled in. */
export function upiLink(p: { upiId: string; name: string; amount: number; note: string }): string {
  const q = [["pa", p.upiId], ["pn", p.name], ["am", p.amount.toFixed(2)], ["cu", "INR"], ["tn", p.note.slice(0, 50)]];
  return `upi://pay?${q.map(([k, v]) => `${k}=${encodeURIComponent(v).replace(/%40/g, "@")}`).join("&")}`;
}

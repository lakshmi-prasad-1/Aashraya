/**
 * The one money parser. Reads a decimal string typed by a person ("5,000", "1200.5", "₹ 12,500.50"): digits with at most
 * 2 decimals (no exponents, hex or signs), up to 99999999.99. `mustBePositive: false` allows 0.
 */
export function parseAmount(raw: FormDataEntryValue | null, mustBePositive: boolean): { ok: true; value: number } | { ok: false; error: string } {
  const text = typeof raw === "string" ? raw.replace(/[,\s₹]/g, "") : "";
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return { ok: false, error: "Enter an amount like 5000 or 1250.50" };
  const value = Math.round(Number(text) * 100) / 100;
  if (mustBePositive && value <= 0) return { ok: false, error: "The amount must be more than 0" };
  if (value >= 100_000_000) return { ok: false, error: "That amount is too large" };
  return { ok: true, value };
}

/** An optional amount that may be 0 (salaries, deductions). Blank gives `fallback`; anything else must pass parseAmount. */
export function parseNonNegAmount(raw: FormDataEntryValue | null, fallback = 0): { ok: true; value: number } | { ok: false; error: string } {
  if (String(raw ?? "").trim() === "") return { ok: true, value: fallback };
  const parsed = parseAmount(raw, false);
  return parsed.ok ? parsed : { ok: false, error: "Enter a valid amount (0 or more, up to 2 decimals)" };
}

/** "once" -> one-time, "1|3|6|12" -> every N months, "custom" -> uses customMonths (1-60). */
export function parsePeriod(raw: FormDataEntryValue | null, custom: FormDataEntryValue | null): { ok: true; months: number | null } | { ok: false; error: string } {
  const p = typeof raw === "string" ? raw : "";
  if (p === "once") return { ok: true, months: null };
  const text = p === "custom" ? String(custom ?? "") : p;
  const months = Number(text);
  if (!Number.isInteger(months) || months < 1 || months > 60) return { ok: false, error: "Choose how often the fee repeats (1 to 60 months)" };
  return { ok: true, months };
}

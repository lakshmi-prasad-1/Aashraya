// Plain-language descriptions and form parsing for billing rules. The dates themselves are always worked out by the
// database (see docs/BILLING-DESIGN.md); nothing here decides when something is due.

export const CYCLE_UNITS = ["day", "week", "month", "year"] as const;
export type CycleUnit = (typeof CYCLE_UNITS)[number];

export const UNIT_MAX: Record<CycleUnit, number> = { day: 366, week: 104, month: 120, year: 10 };

/** The shape stored in billing_rules (and copied onto each resident fee). */
export type RuleTerms = {
  cycle_unit: string | null;
  cycle_every: number | null;
  period_anchor: string;
  first_period: string;
  due_basis: string;
  due_offset_days: number;
  due_day_of_month: number | null;
  due_month_shift: number;
  checkout_rule: string;
  auto_extend_days: number | null;
  initial_terms: number;
};

/** What an organization uses until its owner sets a rule (matches the database default: monthly from the joining date, due on the first day, next bill added 7 days ahead). */
export const SYSTEM_DEFAULT_RULE: RuleTerms = {
  cycle_unit: "month", cycle_every: 1, period_anchor: "start_date", first_period: "full", due_basis: "period_start",
  due_offset_days: 0, due_day_of_month: null, due_month_shift: 0, checkout_rule: "full_period", auto_extend_days: 7, initial_terms: 1,
};

export function ordinal(n: number): string {
  const v = n % 100;
  if (v >= 11 && v <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10 > 3 ? 0 : n % 10]}`;
}

/** "every month", "every 3 months", "every week", "every 10 days"; no cycle means a single charge. */
export function describeCycle(unit: string | null | undefined, every: number | null | undefined): string {
  if (!unit || !every) return "one time";
  return every === 1 ? `every ${unit}` : `every ${every} ${unit}s`;
}

const PER_YEAR: Record<string, number> = { day: 365, week: 52, month: 12, year: 1 };

/** One sentence that makes a wrong choice easy to notice: "₹80,000 in total, charged once." or "₹80,000 every month, which is ₹9,60,000 in a year." */
export function feeMeaning(amount: number, cycle: { unit: string; every: number } | null, money: (n: number) => string, continues = true): string {
  if (!cycle) return `${money(amount)} in total, charged once.`;
  const yearly = Math.round((amount * 100 * (PER_YEAR[cycle.unit] ?? 0)) / cycle.every) / 100;
  const text = `${money(amount)} ${describeCycle(cycle.unit, cycle.every)}`;
  const year = cycle.unit === "year" || cycle.every * (cycle.unit === "month" ? 1 : 0) >= 12 || !yearly ? "" : `, which is ${money(yearly)} in a year`;
  return `${text}${year}.${continues ? "" : " Your billing rule does not add the next bill by itself."}`;
}

/** The deadline in words. */
export function describeDue(r: Pick<RuleTerms, "due_basis" | "due_offset_days" | "due_day_of_month" | "due_month_shift">): string {
  if (r.due_day_of_month) {
    const day = ordinal(r.due_day_of_month);
    if (r.due_month_shift === 0) return `due on the ${day} of the month`;
    if (r.due_month_shift === 1) return `due on the ${day} of the next month`;
    return `due on the ${day}, ${r.due_month_shift} months later`;
  }
  const from = r.due_basis === "period_end" ? "the period ends" : "the period starts";
  const n = r.due_offset_days;
  if (n === 0) return r.due_basis === "period_end" ? "due on the last day of each period" : "due on the first day of each period";
  return n > 0 ? `due ${n} day${n === 1 ? "" : "s"} after ${from}` : `due ${-n} day${n === -1 ? "" : "s"} before ${from}`;
}

/** One sentence for "this is how rent is billed here". */
export function describeRule(r: RuleTerms): string {
  const cycle = describeCycle(r.cycle_unit, r.cycle_every);
  const periods = r.period_anchor === "calendar" ? "periods follow the calendar months" : "each period starts on the joining date";
  const parts = [`Billed ${cycle}`, periods, describeDue(r)];
  if (r.period_anchor === "calendar") {
    parts.push(r.first_period === "prorate" ? "a part first period is charged by days" : r.first_period === "free" ? "a part first period is free" : "a part first period is charged in full");
  }
  if (r.checkout_rule === "prorate") parts.push("the last period is charged by days stayed");
  if (r.auto_extend_days !== null) parts.push(`new dues are added automatically ${r.auto_extend_days} day${r.auto_extend_days === 1 ? "" : "s"} ahead`);
  return parts.join("; ") + ".";
}

// ---------------------------------------------------------------------------------------------------------------
// Reading the form. The same field names are used by the billing rule form, the fee plan form and the "assign a fee" form.
type Get = (key: string) => string | null | undefined;
type Fail = { ok: false; error: string };

const text = (get: Get, key: string) => String(get(key) ?? "").trim();

function wholeNumber(raw: string, min: number, max: number, message: string): number | Fail {
  if (!/^-?\d+$/.test(raw)) return { ok: false, error: message };
  const n = Number(raw);
  return n >= min && n <= max ? n : { ok: false, error: message };
}

export type CycleChoice =
  | { ok: true; cycle: "rule" | "once" } | { ok: true; cycle: "every"; unit: CycleUnit; every: number } | Fail;

/** "Repeats": follow the rule / one time / every N days, weeks, months or years. */
export function readCycle(get: Get, allowRule: boolean): CycleChoice {
  // no silent default: a total saved as "every month" is a twelve times mistake
  const c = text(get, "cycle");
  if (c === "once") return { ok: true, cycle: "once" };
  if (c === "rule") return allowRule ? { ok: true, cycle: "rule" } : { ok: false, error: "Choose how the fee is charged" };
  if (c !== "every") return { ok: false, error: "Choose how the fee is charged" };
  const unit = text(get, "cycleUnit") as CycleUnit;
  if (!CYCLE_UNITS.includes(unit)) return { ok: false, error: "Choose days, weeks, months or years" };
  const every = wholeNumber(text(get, "cycleEvery"), 1, UNIT_MAX[unit], `Repeat every 1 to ${UNIT_MAX[unit]} ${unit}s`);
  if (typeof every !== "number") return every;
  return { ok: true, cycle: "every", unit, every };
}

export type AdvancedTerms = {
  anchor: "start_date" | "calendar";
  first_period: "full" | "prorate" | "free";
  due_basis: "period_start" | "period_end";
  due_mode: "offset" | "day";
  due_offset_days: number;
  due_day_of_month: number | null;
  due_month_shift: number;
  checkout_rule: "full_period" | "prorate";
  auto_extend_days: number | null;
};

/** Anchor, first period, deadline, check-out and automatic extension. */
export function readAdvanced(get: Get): { ok: true; value: AdvancedTerms } | Fail {
  const anchor = text(get, "anchor") || "start_date";
  if (anchor !== "start_date" && anchor !== "calendar") return { ok: false, error: "Choose when each period starts" };
  const first = text(get, "firstPeriod") || "full";
  if (first !== "full" && first !== "prorate" && first !== "free") return { ok: false, error: "Choose how a part first period is charged" };
  const basis = text(get, "dueBasis") || "period_start";
  if (basis !== "period_start" && basis !== "period_end") return { ok: false, error: "Choose whether the deadline counts from the start or the end of the period" };
  const mode = text(get, "dueMode") || "offset";
  if (mode !== "offset" && mode !== "day") return { ok: false, error: "Choose how the deadline is set" };
  let offset = 0, day: number | null = null, shift = 0;
  if (mode === "day") {
    const d = wholeNumber(text(get, "dueDayOfMonth"), 1, 31, "The due day must be between 1 and 31");
    if (typeof d !== "number") return d;
    const s = wholeNumber(text(get, "dueMonthShift") || "0", 0, 12, "Months later must be between 0 and 12");
    if (typeof s !== "number") return s;
    day = d; shift = s;
  } else {
    const o = wholeNumber(text(get, "dueOffsetDays") || "0", -60, 365, "Days must be between -60 and 365");
    if (typeof o !== "number") return o;
    offset = o;
  }
  const checkout = text(get, "checkoutRule") || "full_period";
  if (checkout !== "full_period" && checkout !== "prorate") return { ok: false, error: "Choose how the last period is charged" };
  let ext: number | null = null;
  if (text(get, "autoExtend") === "on") {
    const e = wholeNumber(text(get, "autoExtendDays") || "0", 0, 366, "Add new dues between 0 and 366 days ahead");
    if (typeof e !== "number") return e;
    ext = e;
  }
  return { ok: true, value: { anchor, first_period: first, due_basis: basis, due_mode: mode, due_offset_days: offset, due_day_of_month: day, due_month_shift: shift, checkout_rule: checkout, auto_extend_days: ext } };
}

/** Options for the database (create_fee_assignment / preview_billing). With `advanced` false only the cycle is sent, so the rule decides the rest. */
export function toOptions(cycle: Exclude<CycleChoice, Fail>, advanced: AdvancedTerms | null, terms?: number): Record<string, unknown> {
  const o: Record<string, unknown> = { cycle: cycle.cycle };
  if (cycle.cycle === "every") { o.cycle_unit = cycle.unit; o.cycle_every = cycle.every; }
  if (advanced) {
    o.anchor = advanced.anchor; o.first_period = advanced.first_period; o.due_basis = advanced.due_basis; o.due_mode = advanced.due_mode;
    o.due_offset_days = advanced.due_offset_days; o.due_day_of_month = advanced.due_day_of_month; o.due_month_shift = advanced.due_month_shift;
    o.checkout_rule = advanced.checkout_rule; o.auto_extend = advanced.auto_extend_days === null ? "off" : advanced.auto_extend_days;
  }
  if (terms) o.terms = terms;
  return o;
}

/** A full row for billing_rules. */
export function toRuleRow(cycle: { unit: CycleUnit; every: number }, a: AdvancedTerms, initialTerms: number) {
  return {
    cycle_unit: cycle.unit, cycle_every: cycle.every,
    period_anchor: a.anchor === "calendar" && (cycle.unit === "month" || cycle.unit === "year") ? "calendar" : "start_date",
    first_period: a.first_period, due_basis: a.due_basis, due_offset_days: a.due_offset_days,
    due_day_of_month: a.due_day_of_month, due_month_shift: a.due_month_shift,
    checkout_rule: a.checkout_rule, auto_extend_days: a.auto_extend_days, initial_terms: initialTerms,
  };
}

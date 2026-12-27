"use client";

import { useEffect, useRef, useState } from "react";
import { Field, Select } from "@/components/ui";
import { formatMoney } from "@/lib/format";
import { CYCLE_UNITS, describeCycle, feeMeaning, UNIT_MAX, type CycleUnit } from "./cycle";

const UNIT_PLURAL: Record<CycleUnit, string> = { day: "days", week: "weeks", month: "months", year: "years" };
const COMMON = ["month:1", "month:3", "month:6", "year:1"];

/** What a plan says about how often it is charged. `rule` plans follow the billing rule. */
export type PlanCycle = { amount: number; cycle_mode: string; cycle_unit: string | null; cycle_every: number | null };
type Rhythm = { unit: string; every: number } | "once" | null;

const parseMoney = (raw: string) => {
  const n = Number(raw.replace(/[,\s]/g, ""));
  return raw.trim() && Number.isFinite(n) && n > 0 ? n : null;
};

/** The value of the choice for a stored rhythm. */
export const rhythmValue = (unit: string | null, every: number | null) => (!unit || !every ? "once" : COMMON.includes(`${unit}:${every}`) ? `${unit}:${every}` : "other");

/**
 * "How is it charged?": one total, or an amount that repeats. Nothing is chosen in advance for a custom amount, because a yearly
 * total saved as "every month" is a twelve times mistake. Sends the fields cycle, cycleEvery and cycleUnit (see readCycle).
 */
export function HowCharged({ value, onChange, planText, other, onOther, label = "How is it charged?" }: {
  value: string; onChange: (v: string) => void;
  /** Set when a plan is chosen: adds "As in the plan (...)". */
  planText?: string;
  other: { unit: string; every: string }; onOther: (o: { unit: string; every: string }) => void; label?: string;
}) {
  const [unit, every] = value.includes(":") ? value.split(":") : ["", ""];
  return (
    <>
      <Select label={label} name="howCharged" value={value} onChange={(e) => onChange(e.target.value)} required>
        {planText ? <option value="rule">As in the plan ({planText})</option> : <option value="" disabled>Choose…</option>}
        <option value="once">Total fee (one time)</option>
        <option value="month:1">Every month</option>
        <option value="month:3">Every 3 months</option>
        <option value="month:6">Every 6 months</option>
        <option value="year:1">Every year</option>
        <option value="other">Other…</option>
      </Select>
      <input type="hidden" name="cycle" value={value === "" ? "" : value === "once" || value === "rule" ? value : "every"} />
      {value === "other" ? (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Every" name="cycleEvery" type="number" min={1} max={UNIT_MAX[other.unit as CycleUnit] ?? 120} value={other.every} onChange={(e) => onOther({ ...other, every: e.target.value })} required />
          <Select label="Unit" name="cycleUnit" value={other.unit} onChange={(e) => onOther({ ...other, unit: e.target.value })}>
            {CYCLE_UNITS.map((u) => <option key={u} value={u}>{UNIT_PLURAL[u]}</option>)}
          </Select>
        </div>
      ) : unit ? <><input type="hidden" name="cycleUnit" value={unit} /><input type="hidden" name="cycleEvery" value={every} /></> : null}
    </>
  );
}

function rhythmOf(value: string, other: { unit: string; every: string }, plan: PlanCycle | undefined, rule: { cycle_unit: string | null; cycle_every: number | null }): Rhythm {
  if (value === "once") return "once";
  if (value === "other") return Number(other.every) > 0 ? { unit: other.unit, every: Number(other.every) } : null;
  if (value === "rule" && plan) {
    if (plan.cycle_mode === "once") return "once";
    const from = plan.cycle_mode === "rule" ? rule : plan;
    return from.cycle_unit && from.cycle_every ? { unit: from.cycle_unit, every: from.cycle_every } : "once";
  }
  const [unit, every] = value.split(":");
  return unit && every ? { unit, every: Number(every) } : null;
}

/** What a plan costs and how often, for lists: "every month", "one time". */
export function planRhythm(plan: PlanCycle, rule: { cycle_unit: string | null; cycle_every: number | null }): string {
  const r = rhythmOf("rule", { unit: "", every: "" }, plan, rule);
  return r === "once" || !r ? "one time" : describeCycle(r.unit, r.every);
}

/** How a fee is charged, its amount, and one sentence saying what that means in money. Give it a new `key` when the plan changes. */
export function FeeAmountFields({ amountName, plan, rule, currency, payBy = false, onFormReset }: {
  amountName: string; plan?: PlanCycle; rule: { cycle_unit: string | null; cycle_every: number | null; auto_extend_days: number | null }; currency: string;
  /** Also ask for a last date to pay a one-time fee. */
  payBy?: boolean;
  /** Called when the form is cleared after saving. */
  onFormReset?: () => void;
}) {
  const [how, setHow] = useState(plan ? "rule" : "");
  const [other, setOther] = useState({ unit: "month", every: "2" });
  const [raw, setRaw] = useState("");
  const anchor = useRef<HTMLDivElement>(null);
  const onReset = useRef(onFormReset);
  useEffect(() => { onReset.current = onFormReset; });
  // the form is cleared after a successful save: clear these fields too, so the same fee is not added twice by accident
  useEffect(() => {
    const form = anchor.current?.closest("form");
    if (!form) return;
    const clear = () => { setHow(""); setRaw(""); onReset.current?.(); };
    form.addEventListener("reset", clear);
    return () => form.removeEventListener("reset", clear);
  }, []);
  const rhythm = rhythmOf(how, other, plan, rule);
  const amount = raw.trim() ? parseMoney(raw) : plan?.amount ?? null;
  const label = rhythm === null ? "Amount" : rhythm === "once" ? "Total fee" : `Fee for ${rhythm.every === 1 ? `each ${rhythm.unit}` : `every ${rhythm.every} ${rhythm.unit}s`}`;
  return (
    <>
      <div ref={anchor} className="grid gap-3 sm:grid-cols-2">
        <HowCharged value={how} onChange={setHow} other={other} onOther={setOther} planText={plan ? planRhythm(plan, rule) : undefined} />
        <Field label={`${label} (${currency})`} name={amountName} inputMode="decimal" value={raw} onChange={(e) => setRaw(e.target.value)} required={!plan} optional={Boolean(plan)}
          placeholder={plan ? String(plan.amount) : undefined} hint={plan ? "Empty = the plan's amount" : undefined} />
        {payBy && rhythm === "once" ? <Field label="Pay by" name="payBy" type="date" optional hint="Empty = the joining date. They can pay in parts." /> : null}
      </div>
      {rhythm && amount ? (
        <p role="status" className="rounded-lg bg-zinc-50 px-3.5 py-3 text-sm font-medium text-zinc-800">
          {feeMeaning(amount, rhythm === "once" ? null : rhythm, (n) => formatMoney(n, currency), rule.auto_extend_days !== null)}
        </p>
      ) : null}
    </>
  );
}

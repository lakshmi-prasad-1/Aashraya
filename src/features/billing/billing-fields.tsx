"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Field, Select } from "@/components/ui";
import { formatDate, formatMoney } from "@/lib/format";
import { CYCLE_UNITS, describeCycle, UNIT_MAX, type CycleUnit, type RuleTerms } from "./cycle";
import { previewBilling, type PreviewRow } from "./actions";

const UNIT_PLURAL: Record<CycleUnit, string> = { day: "days", week: "weeks", month: "months", year: "years" };

/** "Repeats": follow the rule / one time / every N days, weeks, months or years. Field names: cycle, cycleUnit, cycleEvery. */
export function CycleFields({
  allowRule, ruleSummary, followText, defaultCycle = "rule", defaultUnit = "month", defaultEvery = 1, label = "Repeats",
}: {
  allowRule: boolean; ruleSummary?: string; followText?: string; defaultCycle?: "rule" | "once" | "every"; defaultUnit?: string | null; defaultEvery?: number | null; label?: string;
}) {
  const [cycle, setCycle] = useState<string>(allowRule ? defaultCycle : "every");
  const [unit, setUnit] = useState<string>(defaultUnit ?? "month");
  return (
    <>
      {allowRule ? (
        <Select label={label} name="cycle" value={cycle} onChange={(e) => setCycle(e.target.value)}>
          <option value="rule">{followText ?? (ruleSummary ? `As the billing rule (${ruleSummary})` : "As the billing rule")}</option>
          <option value="once">One time only</option>
          <option value="every">Every few days, weeks, months or years</option>
        </Select>
      ) : <input type="hidden" name="cycle" value="every" />}
      {cycle === "every" ? (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Every" name="cycleEvery" type="number" min={1} max={UNIT_MAX[unit as CycleUnit] ?? 120} defaultValue={defaultEvery ?? 1} required />
          <Select label="Unit" name="cycleUnit" value={unit} onChange={(e) => setUnit(e.target.value)}>
            {CYCLE_UNITS.map((u) => <option key={u} value={u}>{UNIT_PLURAL[u]}</option>)}
          </Select>
        </div>
      ) : <span />}
    </>
  );
}

type TermsDefaults = Pick<RuleTerms, "period_anchor" | "first_period" | "due_basis" | "due_offset_days" | "due_day_of_month" | "due_month_shift" | "checkout_rule" | "auto_extend_days" | "initial_terms">;

/** Anchor, first period, deadline, last period and automatic extension. Field names: anchor, firstPeriod, dueMode, dueBasis, ... */
export function TermsFields({ defaults, showTerms = true }: { defaults: TermsDefaults; showTerms?: boolean }) {
  const [anchor, setAnchor] = useState(defaults.period_anchor);
  const [dueMode, setDueMode] = useState(defaults.due_day_of_month ? "day" : "offset");
  const [auto, setAuto] = useState(defaults.auto_extend_days !== null);
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Select label="Each period starts" name="anchor" value={anchor} onChange={(e) => setAnchor(e.target.value)}
          hint={anchor === "calendar" ? "On the 1st of the month. Works with months and years." : "On the day the resident's fee starts, then the same day each time."}>
          <option value="start_date">On the joining date (17th to 16th)</option>
          <option value="calendar">On the 1st of the month (calendar months)</option>
        </Select>
        {anchor === "calendar" ? (
          <Select label="If someone joins part-way through the first period" name="firstPeriod" defaultValue={defaults.first_period}>
            <option value="full">Charge the full amount</option>
            <option value="prorate">Charge only the days left</option>
            <option value="free">No charge until the next period</option>
          </Select>
        ) : <input type="hidden" name="firstPeriod" value={defaults.first_period} />}
      </div>

      <fieldset className="rounded-lg border border-zinc-200 p-3 sm:p-4">
        <legend className="px-1 text-sm font-medium text-zinc-700">Deadline to pay</legend>
        <div className="grid gap-3 sm:grid-cols-3">
          <Select label="Counted from" name="dueBasis" defaultValue={defaults.due_basis} hint="Paid in advance, or after the period is over.">
            <option value="period_start">The start of the period</option>
            <option value="period_end">The end of the period</option>
          </Select>
          <Select label="Set as" name="dueMode" value={dueMode} onChange={(e) => setDueMode(e.target.value)}>
            <option value="offset">A number of days</option>
            <option value="day">A day of the month</option>
          </Select>
          {dueMode === "offset" ? (
            <Field label="Days" name="dueOffsetDays" type="number" min={-60} max={365} defaultValue={defaults.due_offset_days} hint="0 = that same day. Negative = earlier, for example -3." />
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Day" name="dueDayOfMonth" type="number" min={1} max={31} defaultValue={defaults.due_day_of_month ?? 5} required hint="31 means the last day in short months." />
              <Field label="Months later" name="dueMonthShift" type="number" min={0} max={12} defaultValue={defaults.due_month_shift} hint="0 = same month." />
            </div>
          )}
        </div>
      </fieldset>

      <div className="grid gap-3 sm:grid-cols-2">
        <Select label="When a resident leaves part-way through a period" name="checkoutRule" defaultValue={defaults.checkout_rule}>
          <option value="full_period">Charge the whole period</option>
          <option value="prorate">Charge only the days stayed (the rest is waived)</option>
        </Select>
        {showTerms ? <Field label="Periods to bill when a fee is added" name="terms" type="number" min={1} max={60} defaultValue={defaults.initial_terms} /> : <span />}
      </div>

      <div className="space-y-2">
        <label className="flex min-h-10 items-center gap-2 text-sm font-medium text-zinc-700">
          <input type="checkbox" name="autoExtend" value="on" checked={auto} onChange={(e) => setAuto(e.target.checked)} className="h-5 w-5" />
          Keep adding the next period automatically until the resident leaves
        </label>
        {auto ? (
          <div className="max-w-xs">
            <Field label="Add each new period this many days before it starts" name="autoExtendDays" type="number" min={0} max={366} defaultValue={defaults.auto_extend_days ?? 15} />
          </div>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Shows the periods and deadlines the form above would produce, using the database's own calculation. It reads every named
 * input of the surrounding form, so it works for the rule form, the plan form and the assign-fee form without extra wiring.
 */
export function BillingPreview({
  slug, buildingId, mode, defaultStart, sampleAmount = 5000, currency, planId,
}: {
  slug: string; buildingId: string | null; mode: "rule" | "fee"; defaultStart: string; sampleAmount?: number; currency: string; planId?: string | null;
}) {
  const anchor = useRef<HTMLDivElement>(null);
  const [rows, setRows] = useState<PreviewRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [usedStart, setUsedStart] = useState(defaultStart);
  const [pending, startTransition] = useTransition();
  const counter = useRef(0);

  useEffect(() => {
    const form = anchor.current?.closest("form");
    if (!form) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const run = () => {
      const fd = new FormData(form);
      const fields: Record<string, string> = {};
      fd.forEach((v, k) => { if (typeof v === "string") fields[k] = v; });
      const start = fields.startDate || fields.sampleStart || defaultStart;
      const amountRaw = (fields.amount || fields.sampleAmount || "").replace(/[,\s]/g, "");
      const amount = Number(amountRaw);
      const id = ++counter.current;
      startTransition(async () => {
        const res = await previewBilling({
          slug, buildingId, planId: fields.planId || planId || null, startDate: start,
          amount: Number.isFinite(amount) && amount > 0 ? amount : sampleAmount,
          fields, advanced: mode === "rule" || fields.customize === "on", terms: 4,
        });
        if (id !== counter.current) return; // a newer answer is on its way
        if ("error" in res) { setError(res.error); setRows(null); } else { setError(null); setRows(res.rows); setUsedStart(start); }
      });
    };
    const schedule = () => { clearTimeout(timer); timer = setTimeout(run, 350); };
    form.addEventListener("input", schedule);
    form.addEventListener("change", schedule);
    run();
    return () => { clearTimeout(timer); form.removeEventListener("input", schedule); form.removeEventListener("change", schedule); };
  }, [slug, buildingId, mode, defaultStart, sampleAmount, planId]);

  return (
    <div ref={anchor} className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 sm:p-4" aria-live="polite">
      <p className="text-sm font-medium text-zinc-800">What this does {pending ? <span className="font-normal text-zinc-500">(updating)</span> : null}</p>
      {error ? <p className="mt-2 text-sm text-amber-800">{error}</p> : null}
      {rows && rows.length > 0 ? (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[28rem] text-left text-sm">
            <thead className="text-zinc-600"><tr><th className="py-1 pr-3 font-medium">Period</th><th className="py-1 pr-3 font-medium">Pay by</th><th className="py-1 text-right font-medium">Amount</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.term} className="border-t border-zinc-200">
                  <td className="py-1.5 pr-3">{formatDate(r.start)}{r.end ? ` to ${formatDate(r.end)}` : ""}{r.part ? <span className="ml-1 text-zinc-600">(part period)</span> : null}</td>
                  <td className="py-1.5 pr-3 font-medium">{formatDate(r.due)}</td>
                  <td className="py-1.5 text-right tabular-nums">{formatMoney(r.amount, currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-xs text-zinc-600">Shown for a start date of {formatDate(usedStart)}. Dates are worked out the same way for real fees.</p>
        </div>
      ) : !error ? <p className="mt-2 text-sm text-zinc-600">Fill in the fields to see the dates.</p> : null}
    </div>
  );
}

/** "every 3 months" etc. for lists, from a plan or fee. */
export function cycleText(unit: string | null, every: number | null) {
  return describeCycle(unit, every);
}

"use client";

import { useState } from "react";
import { payMonthSalaries } from "@/features/staff/actions";
import { ActionForm, ConfirmButton, Field, Select } from "@/components/ui";
import { formatMoney, formatMonth } from "@/lib/format";

export type PayrollCandidate = {
  staffId: string;
  fullName: string;
  jobTitle: string;
  gross: number;
  advanceBalance: number;
};

type Amounts = { gross: string; deductions: string; recovery: string };

/** Reads what was typed in an amount box. Anything that is not a number counts as zero here; the server checks the real value. */
function amount(text: string): number {
  const n = Number(text.replace(/,/g, "").trim());
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export function BulkPayrollForm({
  slug,
  orgId,
  month,
  today,
  currency,
  candidates,
}: {
  slug: string;
  orgId: string;
  month: string;
  today: string;
  currency: string;
  candidates: PayrollCandidate[];
}) {
  const startingAmounts = (c: PayrollCandidate): Amounts => ({
    gross: String(c.gross),
    deductions: "0",
    recovery: String(c.advanceBalance > 0 ? Math.min(c.advanceBalance, c.gross) : 0),
  });
  const [selected, setSelected] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(candidates.map((c) => [c.staffId, true])),
  );
  // The amounts are kept in state so the confirmation can state the total that will be paid.
  const [amounts, setAmounts] = useState<Record<string, Amounts>>(() =>
    Object.fromEntries(candidates.map((c) => [c.staffId, startingAmounts(c)])),
  );
  const amountsOf = (c: PayrollCandidate): Amounts => amounts[c.staffId] ?? startingAmounts(c);
  const setAmount = (c: PayrollCandidate, key: keyof Amounts, value: string) =>
    setAmounts((prev) => ({ ...prev, [c.staffId]: { ...(prev[c.staffId] ?? startingAmounts(c)), [key]: value } }));

  if (candidates.length === 0) {
    return <p className="mt-2 text-sm text-zinc-600">All active staff have been paid for {formatMonth(month)}.</p>;
  }

  const chosen = candidates.filter((c) => selected[c.staffId]);
  const total = chosen.reduce((sum, c) => {
    const a = amountsOf(c);
    return sum + Math.max(0, amount(a.gross) - amount(a.deductions) - amount(a.recovery));
  }, 0);
  const count = chosen.length;
  const label = "Pay this month's salaries";

  return (
    <ActionForm action={payMonthSalaries} hidden={{ slug, orgId, month }} className="mt-3 space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Select label="Payment method" name="method" defaultValue="bank_transfer">
          <option value="bank_transfer">Bank transfer</option>
          <option value="upi">UPI</option>
          <option value="cash">Cash</option>
          <option value="cheque">Cheque</option>
          <option value="card">Card</option>
          <option value="other">Other</option>
        </Select>
        <Field label="Paid on" name="paidOn" type="date" defaultValue={today} required />
      </div>

      <ul className="space-y-3">
        {candidates.map((c) => {
          const checked = selected[c.staffId] ?? false;
          const a = amountsOf(c);
          return (
            <li key={c.staffId} className={`rounded-xl border p-4 ${checked ? "border-zinc-300 bg-white" : "border-zinc-200 bg-zinc-50"}`}>
              <label className="flex min-h-10 cursor-pointer items-center gap-3">
                <input
                  type="checkbox"
                  name="staffIds"
                  value={c.staffId}
                  checked={checked}
                  onChange={(e) => setSelected((prev) => ({ ...prev, [c.staffId]: e.target.checked }))}
                  className="h-5 w-5 shrink-0"
                />
                <span className="min-w-0">
                  <span className="block font-medium text-zinc-900">Pay {c.fullName}</span>
                  <span className="block text-sm text-zinc-600">
                    {c.jobTitle}
                    {c.advanceBalance > 0 ? ` · Advance balance ${formatMoney(c.advanceBalance, currency)}` : ""}
                  </span>
                </span>
              </label>
              <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Field label="Salary" name={`gross_${c.staffId}`} value={a.gross} onChange={(e) => setAmount(c, "gross", e.target.value)} inputMode="decimal" />
                <Field label="Deductions" name={`deductions_${c.staffId}`} value={a.deductions} onChange={(e) => setAmount(c, "deductions", e.target.value)} inputMode="decimal" />
                <Field label="Advance recovery" name={`advanceRecovered_${c.staffId}`} value={a.recovery} onChange={(e) => setAmount(c, "recovery", e.target.value)} inputMode="decimal" />
                <Field label="Reference" name={`reference_${c.staffId}`} optional />
              </div>
            </li>
          );
        })}
      </ul>

      <div className="flex flex-wrap items-center gap-3">
        {count > 0 ? (
          <ConfirmButton
            dialog
            confirm={`Pay ${count} staff for ${formatMonth(month)}? The total is ${formatMoney(total, currency)}. It will be added to Expenses.`}
            dialogTitle={label}
            dialogConfirmLabel={`Pay ${formatMoney(total, currency)}`}
            pendingText="Paying…"
          >
            {label}
          </ConfirmButton>
        ) : (
          <button type="button" disabled className="inline-flex min-h-10 items-center justify-center rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm font-semibold text-zinc-700 opacity-70">
            {label}
          </button>
        )}
        <p className="text-sm text-zinc-600" aria-live="polite">
          {count > 0 ? `${count} of ${candidates.length} ticked · ${formatMoney(total, currency)} to pay` : "Tick at least one staff member"}
        </p>
      </div>
    </ActionForm>
  );
}

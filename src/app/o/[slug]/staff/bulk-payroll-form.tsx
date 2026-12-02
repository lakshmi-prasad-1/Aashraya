"use client";

import { useState } from "react";
import { payMonthSalaries } from "@/features/staff/actions";
import { ActionForm, Field, Select, SubmitButton } from "@/components/ui";
import { formatMoney } from "@/lib/format";

export type PayrollCandidate = {
  staffId: string;
  fullName: string;
  jobTitle: string;
  gross: number;
  advanceBalance: number;
};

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
  const [selected, setSelected] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(candidates.map((c) => [c.staffId, true])),
  );

  if (candidates.length === 0) {
    return <p className="mt-2 text-sm text-zinc-500">All active staff have already been paid for {month}.</p>;
  }

  return (
    <ActionForm action={payMonthSalaries} hidden={{ slug, orgId, month }} className="mt-3 space-y-3">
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

      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-zinc-200 text-xs uppercase text-zinc-500">
            <tr>
              <th className="py-1.5 pr-2">Pay</th>
              <th className="py-1.5 pr-2">Staff</th>
              <th className="py-1.5 pr-2">Gross ({currency})</th>
              <th className="py-1.5 pr-2">Deductions</th>
              <th className="py-1.5 pr-2">Advance recovery</th>
              <th className="py-1.5">Reference</th>
            </tr>
          </thead>
          <tbody>
            {candidates.map((c) => {
              const checked = selected[c.staffId] ?? false;
              const defaultRecovery = c.advanceBalance > 0 ? Math.min(c.advanceBalance, c.gross) : 0;
              return (
                <tr key={c.staffId} className="border-t border-zinc-100 align-top">
                  <td className="py-2 pr-2">
                    <input
                      type="checkbox"
                      name="staffIds"
                      value={c.staffId}
                      checked={checked}
                      onChange={(e) => setSelected((prev) => ({ ...prev, [c.staffId]: e.target.checked }))}
                      aria-label={`Pay ${c.fullName}`}
                    />
                  </td>
                  <td className="py-2 pr-2">
                    <div className="font-medium">{c.fullName}</div>
                    <div className="text-xs text-zinc-500">
                      {c.jobTitle}
                      {c.advanceBalance > 0 ? ` · Adv bal: ${formatMoney(c.advanceBalance, currency)}` : ""}
                    </div>
                  </td>
                  <td className="py-1.5 pr-2">
                    <input
                      name={`gross_${c.staffId}`}
                      defaultValue={String(c.gross)}
                      inputMode="decimal"
                      aria-label={`Gross for ${c.fullName}`}
                      className="w-28 rounded border border-zinc-300 px-2 py-1"
                    />
                  </td>
                  <td className="py-1.5 pr-2">
                    <input
                      name={`deductions_${c.staffId}`}
                      defaultValue="0"
                      inputMode="decimal"
                      aria-label={`Deductions for ${c.fullName}`}
                      className="w-24 rounded border border-zinc-300 px-2 py-1"
                    />
                  </td>
                  <td className="py-1.5 pr-2">
                    <input
                      name={`advanceRecovered_${c.staffId}`}
                      defaultValue={String(defaultRecovery)}
                      inputMode="decimal"
                      aria-label={`Advance recovery for ${c.fullName}`}
                      className="w-28 rounded border border-zinc-300 px-2 py-1"
                    />
                  </td>
                  <td className="py-1.5">
                    <input
                      name={`reference_${c.staffId}`}
                      placeholder="Optional"
                      aria-label={`Reference for ${c.fullName}`}
                      className="w-32 rounded border border-zinc-300 px-2 py-1"
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <SubmitButton pendingText="Paying…">Pay this month&apos;s salaries</SubmitButton>
    </ActionForm>
  );
}

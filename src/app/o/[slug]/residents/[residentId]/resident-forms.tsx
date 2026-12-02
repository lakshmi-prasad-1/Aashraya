"use client";

import { useState } from "react";
import Link from "next/link";
import { assignFee, recordPayment } from "@/features/fees/actions";
import { ActionForm, Field, FormMessage, PendingProvider, Select, SubmitButton, useActionForm } from "@/components/ui";
import { FileField } from "@/components/file-input";
import { formatDate, formatMoney } from "@/lib/format";

export type OpenDue = { due_id: string; label: string; due_date: string; outstanding: number };
export type PlanOption = { id: string; name: string; amount: number; period_months: number | null; service: string };

const METHODS: [string, string][] = [
  ["cash", "Cash"], ["upi", "UPI"], ["bank_transfer", "Bank transfer"], ["card", "Card"], ["cheque", "Cheque"], ["other", "Other"],
];

/** Records a payment. A fresh idempotency key per submission makes double clicks / retries safe. */
export function RecordPaymentForm({
  slug, residentId, openDues, today, currency, credit,
}: { slug: string; residentId: string; openDues: OpenDue[]; today: string; currency: string; credit: number }) {
  const { state, pending, formProps } = useActionForm(recordPayment);
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [seen, setSeen] = useState(state);

  // After each completed submission, use a brand-new key so the NEXT payment is not mistaken for a retry.
  // (Adjusting state while rendering is React's recommended alternative to an effect here.)
  if (state !== seen) {
    setSeen(state);
    if (state?.success) setKey(crypto.randomUUID());
  }

  const receiptId = state?.success ? state.success.split("|")[1] : null;
  const message = state?.success ? { success: state.success.split("|")[0] } : state;

  return (
    <PendingProvider pending={pending}>
    <form {...formProps} className="space-y-3">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="residentId" value={residentId} />
      <input type="hidden" name="idempotencyKey" value={key} />
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label={`Amount (${currency})`} name="amount" inputMode="decimal" required placeholder="e.g. 5000" />
        <Select label="Paid by" name="method" defaultValue="cash">
          {METHODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </Select>
        <Field label="Date" name="paidOn" type="date" defaultValue={today} max={today} required />
        <Field label="Reference (UPI id, cheque no.)" name="reference" />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Note (optional)" name="note" />
        <FileField label="Payment proof (optional)" name="proof" />
      </div>
      {openDues.length > 0 ? (
        <details className="text-sm">
          <summary className="cursor-pointer text-zinc-600">Choose which dues this pays (otherwise the oldest are paid first)</summary>
          <div className="mt-2 space-y-1">
            {openDues.map((d) => (
              <label key={d.due_id} className="flex items-center gap-2">
                <input type="checkbox" name="dueIds" value={d.due_id} />
                {d.label} <span className="text-zinc-500">· due {formatDate(d.due_date)} · {formatMoney(d.outstanding, currency)}</span>
              </label>
            ))}
          </div>
        </details>
      ) : (
        <p className="text-sm text-zinc-500">Nothing is due right now. Any amount you record is kept as advance credit{credit > 0 ? ` (on top of ${formatMoney(credit, currency)})` : ""}.</p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton pendingText="Recording…">Record payment</SubmitButton>
        {receiptId ? <Link href={`/o/${slug}/receipts/${receiptId}`} className="text-sm text-blue-700 underline">Open receipt</Link> : null}
      </div>
      <FormMessage state={message} />
    </form>
    </PendingProvider>
  );
}

/** Assign a fee: pick a plan, or describe a custom one. */
export function AssignFeeForm({ slug, residentId, plans, today }: { slug: string; residentId: string; plans: PlanOption[]; today: string }) {
  const [planId, setPlanId] = useState("");
  // With no plan chosen the "As in the plan" option doesn't exist, so start on a real option (monthly).
  const [period, setPeriod] = useState("1");
  const plan = plans.find((p) => p.id === planId);
  const recurring = planId ? (period === "plan" ? plan?.period_months != null : period !== "once") : period !== "once" && period !== "plan";

  return (
    <ActionForm action={assignFee} hidden={{ slug, residentId }} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <Select label="Fee plan" name="planId" value={planId} onChange={(e) => { setPlanId(e.target.value); setPeriod(e.target.value ? "plan" : "1"); }}>
          <option value="">Custom (no plan)</option>
          {plans.map((p) => (
            <option key={p.id} value={p.id}>{p.name} · {formatMoney(p.amount)}{p.period_months ? ` / ${p.period_months} mo` : " one-time"}</option>
          ))}
        </Select>
        <Field label={planId ? "Name (optional)" : "Name"} name="label" required={!planId} placeholder={plan?.name ?? "e.g. Hostel fee"} />
        <Field label={planId ? "Amount (leave empty for plan amount)" : "Amount"} name="amount" inputMode="decimal" required={!planId} placeholder={plan ? String(plan.amount) : ""} />
      </div>
      <div className="grid gap-3 sm:grid-cols-4">
        <Select label="Repeats" name="period" value={period} onChange={(e) => setPeriod(e.target.value)}>
          {planId ? <option value="plan">As in the plan</option> : null}
          <option value="once">One time only</option>
          <option value="1">Every month</option>
          <option value="3">Every 3 months</option>
          <option value="6">Every 6 months (semester)</option>
          <option value="12">Every year</option>
          <option value="custom">Every N months…</option>
        </Select>
        {period === "custom" ? <Field label="Months" name="customMonths" type="number" min={1} max={60} defaultValue={4} /> : <span />}
        <Field label="Starts on" name="startDate" type="date" defaultValue={today} required />
        {recurring ? <Field label="How many terms to create now" name="terms" type="number" min={1} max={60} defaultValue={1} /> : <input type="hidden" name="terms" value="1" />}
      </div>
      <details className="text-sm">
        <summary className="cursor-pointer text-zinc-600">Advanced</summary>
        <div className="mt-2 w-64">
          <Field label="Due this many days after each period starts" name="dueOffset" type="number" min={-60} max={365} defaultValue={0} hint="0 = due on the first day. Negative = due earlier." />
        </div>
      </details>
      <SubmitButton pendingText="Assigning…">Assign fee</SubmitButton>
    </ActionForm>
  );
}

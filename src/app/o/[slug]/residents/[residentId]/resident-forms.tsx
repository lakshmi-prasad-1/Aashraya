"use client";

import { useState } from "react";
import Link from "next/link";
import { assignFee, correctFeeCycle, recordPayment } from "@/features/fees/actions";
import { ActionForm, Field, FormMessage, PendingProvider, Select, SubmitButton, useActionForm } from "@/components/ui";
import { FileField } from "@/components/file-input";
import { formatDate, formatMoney } from "@/lib/format";
import { BillingPreview, TermsFields } from "@/features/billing/billing-fields";
import { FeeAmountFields, HowCharged, planRhythm } from "@/features/billing/fee-amount-fields";
import { describeCycle, describeRule, feeMeaning, type RuleTerms } from "@/features/billing/cycle";

export type OpenDue = { due_id: string; label: string; due_date: string; outstanding: number };
export type PlanOption = { id: string; name: string; amount: number; cycle_mode: string; cycle_unit: string | null; cycle_every: number | null; service: string };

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
      <FormMessage state={message} />
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label="Amount" name="amount" inputMode="decimal" required placeholder="e.g. 5000" />
        <Select label="Paid by" name="method" defaultValue="cash">
          {METHODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </Select>
        <Field label="Date" name="paidOn" type="date" defaultValue={today} max={today} required />
        <Field label="Reference" optional hint="UPI id or cheque number" name="reference" />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Note" optional name="note" />
        <FileField label="Payment proof (optional)" name="proof" />
      </div>
      {openDues.length > 0 ? (
        <details className="text-sm">
          <summary className="inline-flex min-h-10 cursor-pointer items-center font-medium text-zinc-700">Pay for (default: oldest first)</summary>
          <div className="mt-1 space-y-1">
            {openDues.map((d) => (
              <label key={d.due_id} className="flex min-h-10 items-center gap-2">
                <input type="checkbox" name="dueIds" value={d.due_id} />
                {d.label} <span className="text-zinc-600">· due {formatDate(d.due_date)} · {formatMoney(d.outstanding, currency)}</span>
              </label>
            ))}
          </div>
        </details>
      ) : (
        <p className="text-sm text-zinc-600">No pending fees. This will be kept as advance{credit > 0 ? ` (on top of ${formatMoney(credit, currency)})` : ""}.</p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton pendingText="Recording…">Record payment</SubmitButton>
        {receiptId ? <Link href={`/o/${slug}/receipts/${receiptId}`} className="inline-flex min-h-10 items-center text-sm font-medium text-blue-700 underline">Open receipt</Link> : null}
      </div>
    </form>
    </PendingProvider>
  );
}

/** Assign a fee: pick a plan, or describe a custom one. The building's billing rule decides the rest unless the box is ticked. */
export function AssignFeeForm({
  slug, residentId, buildingId, plans, today, rule, ruleSource, currency,
}: {
  slug: string; residentId: string; buildingId: string; plans: PlanOption[]; today: string; rule: RuleTerms;
  ruleSource: "building" | "organization" | "default"; currency: string;
}) {
  const [planId, setPlanId] = useState("");
  const [customize, setCustomize] = useState(false);
  const plan = plans.find((p) => p.id === planId);
  const where = ruleSource === "building" ? "this building's own rule" : ruleSource === "organization" ? "the organization's rule" : "the standard rule";

  return (
    <ActionForm action={assignFee} hidden={{ slug, residentId }} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Select label="Fee plan" name="planId" value={planId} onChange={(e) => setPlanId(e.target.value)}>
          <option value="">Custom (no plan)</option>
          {plans.map((p) => (
            <option key={p.id} value={p.id}>{p.name} · {formatMoney(p.amount, currency)} {planRhythm(p, rule)}</option>
          ))}
        </Select>
        <Field label="Name" optional={Boolean(planId)} name="label" required={!planId} placeholder={plan?.name ?? "e.g. Hostel fee"} />
      </div>
      <FeeAmountFields key={plan?.id ?? "custom"} amountName="amount" plan={plan} rule={rule} currency={currency} onFormReset={() => setPlanId("")} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Starts on" name="startDate" type="date" defaultValue={today} required />
        <Field label="Bills to add now" name="terms" type="number" min={1} max={60} optional placeholder={String(rule.initial_terms)} hint={`Empty = ${rule.initial_terms}.`} />
      </div>
      <p className="text-sm text-zinc-600">Deadline and periods follow {where}: {describeRule(rule)}</p>
      <label className="flex min-h-10 items-center gap-2 text-sm font-medium text-zinc-700">
        <input type="checkbox" name="customize" value="on" checked={customize} onChange={(e) => setCustomize(e.target.checked)} className="h-5 w-5" />
        Use different billing terms for this fee only
      </label>
      {customize ? <TermsFields defaults={rule} showTerms={false} /> : null}
      <BillingPreview slug={slug} buildingId={buildingId} mode="fee" defaultStart={today} currency={currency} planId={planId || null} />
      <SubmitButton pendingText="Adding…">Add fee</SubmitButton>
    </ActionForm>
  );
}

export type FeeToCorrect = { id: string; label: string; amount: number; cycle_unit: string | null; cycle_every: number | null };

/** For a fee saved with the wrong rhythm, for example a total that was saved as "every month". */
export function CorrectFeeForm({ slug, fee, currency }: { slug: string; fee: FeeToCorrect; currency: string }) {
  const [how, setHow] = useState("");
  const [other, setOther] = useState({ unit: "month", every: "2" });
  const [unit, every] = how === "other" ? [other.unit, other.every] : how.split(":");
  const ready = how === "once" || (Boolean(unit) && Number(every) > 0);
  return (
    <ActionForm action={correctFeeCycle} hidden={{ slug, assignmentId: fee.id }} className="space-y-3">
      <p className="text-sm text-zinc-700">Now: {formatMoney(fee.amount, currency)} {describeCycle(fee.cycle_unit, fee.cycle_every)}. Use this when it was saved wrongly. Payments stay as they are.</p>
      <div className="grid gap-3 sm:grid-cols-2"><HowCharged label="Should be" value={how} onChange={setHow} other={other} onOther={setOther} /></div>
      {ready ? <p role="status" className="rounded-lg bg-zinc-50 px-3.5 py-3 text-sm font-medium text-zinc-800">{feeMeaning(fee.amount, how === "once" ? null : { unit, every: Number(every) }, (n) => formatMoney(n, currency))}</p> : null}
      <SubmitButton>Correct this fee</SubmitButton>
    </ActionForm>
  );
}

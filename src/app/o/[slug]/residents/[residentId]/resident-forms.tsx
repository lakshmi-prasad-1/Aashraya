"use client";

import { useState } from "react";
import Link from "next/link";
import { assignFee, recordPayment } from "@/features/fees/actions";
import { ActionForm, Field, FormMessage, PendingProvider, Select, SubmitButton, useActionForm } from "@/components/ui";
import { FileField } from "@/components/file-input";
import { formatDate, formatMoney } from "@/lib/format";
import { BillingPreview, CycleFields, TermsFields } from "@/features/billing/billing-fields";
import { describeCycle, describeRule, type RuleTerms } from "@/features/billing/cycle";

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
          <summary className="inline-flex min-h-10 cursor-pointer items-center font-medium text-zinc-700">Choose which dues this pays (otherwise the oldest are paid first)</summary>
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
        <p className="text-sm text-zinc-600">Nothing is due right now. Any amount you record is kept as paid in advance{credit > 0 ? ` (on top of ${formatMoney(credit, currency)})` : ""}.</p>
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
  const planCycle = (p: PlanOption) => (p.cycle_mode === "rule" ? null : p.cycle_mode === "once" ? "one time" : describeCycle(p.cycle_unit, p.cycle_every));
  const followText = plan && planCycle(plan) ? `As in the plan (${planCycle(plan)})` : `As the billing rule (${describeCycle(rule.cycle_unit, rule.cycle_every)})`;
  const where = ruleSource === "building" ? "this building's own rule" : ruleSource === "organization" ? "the organization's rule" : "the standard rule";

  return (
    <ActionForm action={assignFee} hidden={{ slug, residentId }} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <Select label="Fee plan" name="planId" value={planId} onChange={(e) => setPlanId(e.target.value)}>
          <option value="">Custom (no plan)</option>
          {plans.map((p) => (
            <option key={p.id} value={p.id}>{p.name} · {formatMoney(p.amount, currency)}{planCycle(p) ? ` · ${planCycle(p)}` : ""}</option>
          ))}
        </Select>
        <Field label="Name" optional={Boolean(planId)} name="label" required={!planId} placeholder={plan?.name ?? "e.g. Hostel fee"} />
        <Field label="Amount" hint={planId ? "Leave empty to use the plan amount." : undefined} name="amount" inputMode="decimal" required={!planId} placeholder={plan ? String(plan.amount) : ""} />
      </div>
      <div className="grid gap-3 sm:grid-cols-4">
        <CycleFields allowRule followText={followText} defaultCycle="rule" />
        <Field label="Starts on" name="startDate" type="date" defaultValue={today} required />
        <Field label="Periods to add now" name="terms" type="number" min={1} max={60} optional placeholder={String(rule.initial_terms)} hint={`Empty = ${rule.initial_terms}.`} />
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

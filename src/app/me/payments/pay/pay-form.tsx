"use client";

import { useState } from "react";
import { CopyButton } from "@/components/copy-button";
import { FileField } from "@/components/file-input";
import { Icon } from "@/components/icons";
import { Field, FormMessage, PendingProvider, Select, SubmitButton, useActionForm } from "@/components/ui";
import { formatDate, formatMoney } from "@/lib/format";
import { submitMyPayment } from "@/features/payments/actions";
import { isUpiKind, KIND_LABEL, methodSummary, qrSrc, type PayMethod, type PayQuestion } from "@/features/payments/kinds";
import { coverage, payOptions, upiLink, type OpenDue } from "@/features/payments/pay-math";

type Purpose = "month" | "pending" | "custom";
const step = "font-display text-xl font-medium text-zinc-900";
const card = "min-w-0 rounded-xl border border-zinc-200 bg-white p-4 shadow-card sm:p-6";
const choice = "flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border border-zinc-300 px-3 py-2.5 text-sm has-[:checked]:border-blue-700 has-[:checked]:bg-blue-50";

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 py-2">
      <div className="min-w-0"><div className="text-xs text-zinc-600">{label}</div><div className="break-all text-base font-semibold text-zinc-900">{value}</div></div>
      <CopyButton value={value} what={label} />
    </div>
  );
}

/** One of the property's own questions. The name carries the question's id, which is how the answer finds its question. */
function Question({ q }: { q: PayQuestion }) {
  const base = { label: q.label, name: `q:${q.id}`, required: q.required, optional: !q.required };
  if (q.type === "boolean" || q.type === "select") {
    return (
      <Select {...base} defaultValue="">
        <option value="">Choose</option>
        {(q.type === "boolean" ? ["Yes", "No"] : q.options).map((o) => <option key={o} value={o}>{o}</option>)}
      </Select>
    );
  }
  if (q.type === "textarea") {
    return (
      <label className="block text-sm">
        <span className="mb-2 block font-medium text-zinc-700">{q.label}{q.required ? null : <span className="ml-1.5 text-xs font-normal text-zinc-500">(optional)</span>}</span>
        <textarea name={base.name} rows={3} maxLength={1000} required={q.required} className="w-full border bg-white px-3 py-2 text-base sm:text-sm" />
      </label>
    );
  }
  return <Field {...base} {...(q.type === "number" ? { type: "number", step: "any", inputMode: "decimal" as const } : q.type === "date" ? { type: "date" } : { maxLength: 200 })} />;
}

/** Choose the amount, pay in the UPI app, then send the UTR. One page, in the order people do it. */
export function PayForm({ id: firstId, today, currency, orgName, code, dues, waiting, methods }: {
  /** Made on the server for this form: sending the same form twice is one payment. */
  id: string; today: string; currency: string; orgName: string; code: string | null; dues: OpenDue[]; waiting: number; methods: PayMethod[];
}) {
  const [id] = useState(firstId); // the page can be refreshed under an open form; it is still the same payment
  const { state, pending, formProps } = useActionForm(submitMyPayment);
  const options = payOptions(dues, today, waiting);
  const month = Math.min(options.month, options.left);
  const [purpose, setPurpose] = useState<Purpose>(options.left > 0 ? (month > 0 && month < options.left ? "month" : "pending") : "custom");
  const [typed, setTyped] = useState("");
  const [methodId, setMethodId] = useState(methods.length === 1 ? methods[0].id : "");

  const typedAmount = /^\d+(\.\d{1,2})?$/.test(typed.replace(/[,\s₹]/g, "")) ? Number(typed.replace(/[,\s₹]/g, "")) : 0;
  const amount = purpose === "month" ? month : purpose === "pending" ? options.left : typedAmount;
  const covers = coverage(dues, amount, waiting);
  const method = methods.find((m) => m.id === methodId);
  const money = (n: number) => formatMoney(n, currency);

  if (state?.success) {
    return (
      <div className={`${card} text-center`} role="status">
        <Icon name="checkCircle" className="mx-auto h-10 w-10 text-emerald-700" />
        <h2 className="mt-3 font-display text-xl font-medium">Sent</h2>
        <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-zinc-600">Your manager will check it with their bank. Your pending fee goes down once it is approved.</p>
        {/* a full load, so the next form starts empty with its own number */}
        <a href="/me/payments" className="mt-5 inline-flex min-h-11 items-center rounded-lg bg-blue-700 px-5 text-sm font-semibold text-white hover:bg-blue-800">See my payments</a>
      </div>
    );
  }

  return (
    <PendingProvider pending={pending}>
      <form {...formProps} className="space-y-5">
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="amount" value={purpose === "custom" ? typed : String(amount)} />

        <fieldset className={card}>
          <legend className="sr-only">Amount</legend>
          <h2 className={step}>1. Amount</h2>
          <div className="mt-4 space-y-2">
            {month > 0 && month < options.left ? (
              <label className={choice}><input type="radio" name="purpose" value="month" checked={purpose === "month"} onChange={() => setPurpose("month")} /><span className="flex-1 font-medium">This month</span><b className="font-semibold">{money(month)}</b></label>
            ) : null}
            {options.left > 0 ? (
              <label className={choice}><input type="radio" name="purpose" value="pending" checked={purpose === "pending"} onChange={() => setPurpose("pending")} /><span className="flex-1 font-medium">All pending</span><b className="font-semibold">{money(options.left)}</b></label>
            ) : null}
            <label className={choice}><input type="radio" name="purpose" value="custom" checked={purpose === "custom"} onChange={() => setPurpose("custom")} /><span className="flex-1 font-medium">Other amount</span></label>
          </div>
          {purpose === "custom" ? <div className="mt-3"><Field label={`Amount (${currency})`} name="typedAmount" inputMode="decimal" required value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="e.g. 5000" /></div> : null}

          {amount > 0 ? (
            <div className="mt-4 rounded-lg bg-zinc-50 px-3 py-2.5 text-sm" aria-live="polite">
              {covers.lines.length > 0 ? <p className="font-medium text-zinc-700">This pays, oldest first:</p> : null}
              <ul className="mt-1 space-y-1">
                {covers.lines.map((l, i) => <li key={i} className="flex justify-between gap-3"><span className="min-w-0 text-zinc-700">{l.label}{l.full ? "" : " (part)"}</span><span className="shrink-0 tabular-nums">{money(l.amount)}</span></li>)}
                {covers.advance > 0 ? <li className="flex justify-between gap-3 font-medium"><span>Advance</span><span className="tabular-nums">{money(covers.advance)}</span></li> : null}
              </ul>
            </div>
          ) : null}
          {covers.advance > 0 ? (
            <label className="mt-3 flex min-h-10 items-start gap-2 text-sm"><input type="checkbox" name="advanceOk" required className="mt-1" /><span>{money(covers.advance)} is more than what is pending. Keep it as advance for later fees.</span></label>
          ) : null}
        </fieldset>

        <fieldset className={card}>
          <legend className="sr-only">Pay to</legend>
          <h2 className={step}>2. Pay</h2>
          <div className="mt-4 space-y-2">
            {methods.map((m) => (
              <label key={m.id} className={choice}>
                <input type="radio" name="accountId" value={m.id} required checked={methodId === m.id} onChange={() => setMethodId(m.id)} />
                <span className="min-w-0 flex-1"><span className="block truncate font-medium">{m.label}</span><span className="block truncate text-zinc-600">{KIND_LABEL[m.kind]}{methodSummary(m) && m.kind !== "bank" ? ` · ${methodSummary(m)}` : ""}</span></span>
              </label>
            ))}
          </div>
          {method ? (
            <div className="mt-4 rounded-lg border border-zinc-200 p-4">
              {method.qr_version ? (
                <div className="mb-3 text-center">
                  {/* eslint-disable-next-line @next/next/no-img-element -- private picture, served per person */}
                  <img src={qrSrc(method.id, method.qr_version)} alt={`QR code for ${method.label}`} className="mx-auto max-h-80 w-auto max-w-full rounded-lg border border-zinc-200" />
                  <a href={`${qrSrc(method.id, method.qr_version)}&download`} className="mt-1 inline-flex min-h-10 items-center text-sm font-medium text-blue-700 underline">Save QR code</a>
                </div>
              ) : null}
              <div className="divide-y divide-zinc-100">
                {method.upi_id ? <Row label="UPI ID" value={method.upi_id} /> : null}
                {method.phone ? <Row label="Phone number" value={method.phone} /> : null}
                {method.account_number ? <Row label="Account number" value={method.account_number} /> : null}
                {method.ifsc ? <Row label="IFSC" value={method.ifsc} /> : null}
                {method.holder_name ? <div className="py-2"><div className="text-xs text-zinc-600">Name</div><div className="text-sm font-medium">{method.holder_name}{method.bank_name ? `, ${method.bank_name}` : ""}</div></div> : null}
              </div>
              {method.instructions ? <p className="mt-2 whitespace-pre-wrap break-words text-sm text-zinc-700">{method.instructions}</p> : null}
              {method.upi_id && currency === "INR" && amount > 0 ? (
                <a href={upiLink({ upiId: method.upi_id, name: method.holder_name ?? orgName, amount, note: `Fees ${code ?? ""}`.trim() })}
                  className="mt-3 inline-flex min-h-11 w-full items-center justify-center rounded-lg border border-blue-700 px-4 text-sm font-semibold text-blue-700 hover:bg-blue-50 sm:hidden">Open UPI app to pay {money(amount)}</a>
              ) : null}
            </div>
          ) : null}
        </fieldset>

        <fieldset className={card}>
          <legend className="sr-only">Payment details</legend>
          <h2 className={step}>3. Send the details</h2>
          <div className="mt-4 space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="UTR number" name="utr" required autoComplete="off" inputMode={method && !isUpiKind(method.kind) ? "text" : "numeric"} maxLength={30}
                hint={method && !isUpiKind(method.kind) ? "The reference number of your transfer" : "12 digits. In your UPI app: open the payment, look for UTR or UPI transaction ID"} />
              <Field label="Paid on" name="paidOn" type="date" required max={today} defaultValue={today} />
            </div>
            {method?.proof_rule === "off" ? null : <FileField label={method?.proof_rule === "required" ? "Screenshot" : "Screenshot (optional)"} name="proof" required={method?.proof_rule === "required"} />}
            {method?.questions.map((q) => <Question key={q.id} q={q} />)}
            <Field label="Note" name="note" optional maxLength={300} />
            <FormMessage state={state} />
            <SubmitButton pendingText="Sending…">{amount > 0 ? `Send ${money(amount)} for checking` : "Send for checking"}</SubmitButton>
            {waiting > 0 ? <p className="text-sm text-zinc-600">{money(waiting)} you sent before is still being checked. It is already taken off the amounts above.</p> : null}
            {dues[0] && dues[0].due_date < today ? <p className="text-sm text-zinc-600">Your oldest fee was due on {formatDate(dues[0].due_date)}.</p> : null}
          </div>
        </fieldset>
      </form>
    </PendingProvider>
  );
}

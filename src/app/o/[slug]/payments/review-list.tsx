"use client";

import Link from "next/link";
import { useState } from "react";
import { CopyButton } from "@/components/copy-button";
import { InlineDisclosure } from "@/components/disclosure";
import { Badge } from "@/components/kit";
import { ActionForm, Field, FormMessage, SmallButton } from "@/components/ui";
import { formatDate, formatMoney, formatTimestamp } from "@/lib/format";
import { SUBMISSION_TONE } from "@/lib/status";
import { approvePayment, rejectPayment } from "@/features/payments/actions";
import { SUBMISSION_LABEL } from "@/features/payments/kinds";
import type { SubmissionRow } from "@/features/payments/data";
import type { FormState } from "@/app/login/actions";

type Action = (prev: FormState, formData: FormData) => Promise<FormState>;

const warn = "rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900";

/** The payments residents sent. A decided one leaves the list, so its result is shown here, above the list. */
export function ReviewList({ rows, slug, currency, timezone }: { rows: SubmissionRow[]; slug: string; currency: string; timezone: string }) {
  const [result, setResult] = useState<FormState>();
  const reporting = (action: Action): Action => async (prev, formData) => {
    const state = await action(prev, formData);
    if (state?.success) setResult(state);
    return state;
  };
  const money = (n: number) => formatMoney(n, currency);

  return (
    <>
      {result ? <div className="mb-4"><FormMessage state={result} /></div> : null}
      <ul className="grid items-start gap-4 lg:grid-cols-2">
        {rows.map((s) => {
          const extra = Math.round((s.amount - s.pending_fees) * 100) / 100;
          const hidden = { slug, id: s.id, currency };
          return (
            <li key={s.id} aria-label={`${s.resident}, ${money(s.amount)}`} className="rounded-xl border border-zinc-200 bg-white p-4 shadow-card sm:p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <Link href={`/o/${slug}/residents/${s.resident_id}#payments`} className="break-words font-medium text-blue-700 hover:underline">{s.resident}</Link>
                  <p className="text-sm text-zinc-600">{[s.code, s.building].filter(Boolean).join(" · ")}</p>
                </div>
                <span className="shrink-0 font-display text-2xl font-medium tabular-nums">{money(s.amount)}</span>
              </div>

              <div className="mt-3 flex items-center justify-between gap-3 rounded-lg bg-zinc-50 px-3 py-2">
                <div className="min-w-0"><div className="text-xs text-zinc-600">UTR</div><div className="break-all font-semibold tabular-nums tracking-wide">{s.utr}</div></div>
                <CopyButton value={s.utr} what="UTR" />
              </div>
              <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
                <dt className="text-zinc-600">Paid on</dt><dd>{formatDate(s.paid_on)}</dd>
                <dt className="text-zinc-600">Paid to</dt><dd className="break-words">{s.account.label}{s.account.upi_id ?? s.account.phone ?? (s.account.account_end && `account ending ${s.account.account_end}`) ? ` (${s.account.upi_id ?? s.account.phone ?? `account ending ${s.account.account_end}`})` : ""}{s.account_off && s.status === "pending" ? ", now turned off" : ""}</dd>
                <dt className="text-zinc-600">Sent</dt><dd>{formatTimestamp(s.created_at, timezone)}</dd>
                {s.status === "pending" ? <><dt className="text-zinc-600">Pending fees</dt><dd>{money(s.pending_fees)}{extra > 0 ? `. ${money(extra)} will be kept as advance` : ""}</dd></> : null}
                {s.note ? <><dt className="text-zinc-600">Note</dt><dd className="break-words">{s.note}</dd></> : null}
              </dl>
              {s.answers.length > 0 ? (
                <dl aria-label="Their answers" className="mt-3 space-y-2 border-t border-zinc-100 pt-3 text-sm">
                  {s.answers.map((a) => <div key={a.label}><dt className="break-words text-zinc-600">{a.label}</dt><dd className="whitespace-pre-wrap break-words font-medium">{a.type === "date" ? formatDate(a.value) : a.value}</dd></div>)}
                </dl>
              ) : null}
              {s.proof_id
                ? <a href={`/o/${slug}/files/${s.proof_id}`} target="_blank" rel="noreferrer" className="mt-1 inline-flex min-h-10 items-center text-sm font-medium text-blue-700 underline">View screenshot</a>
                : <p className="mt-2 text-sm text-zinc-600">No screenshot</p>}

              {s.recorded ? <p className={`${warn} mt-2`}>{s.recorded.same ? `This transfer is already on receipt ${s.recorded.receipt_no}. Approving links it to that receipt and adds nothing.` : `This UTR is already on receipt ${s.recorded.receipt_no} for a different resident or amount.`}</p> : null}
              {s.before ? <p className={`${warn} mt-2`}>{s.before.same_resident ? "Sent again. Rejected before" : "Another resident sent this UTR before and it was rejected"}: {s.before.reason}</p> : null}

              {s.status === "pending" ? (
                <div className="mt-3 border-t border-zinc-100 pt-3">
                  <ActionForm action={reporting(approvePayment)} hidden={hidden}>
                    <SmallButton primary dialog dialogTitle="Is the money in your account?" dialogConfirmLabel="Yes, approve" pendingText="Approving…"
                      confirm={`Check your bank or UPI app for ${money(s.amount)} with UTR ${s.utr}. Do not go by the screenshot alone. Approving makes a receipt.`}>Approve</SmallButton>
                  </ActionForm>
                  <div className="mt-2"><InlineDisclosure label="Reject">
                    <ActionForm action={reporting(rejectPayment)} hidden={hidden}>
                      <Field label="Reason (the resident sees this)" name="reason" required minLength={3} maxLength={300} list="reject-reasons" autoComplete="off" />
                      <SmallButton danger pendingText="Rejecting…">Reject payment</SmallButton>
                    </ActionForm>
                  </InlineDisclosure></div>
                </div>
              ) : (
                <div className="mt-3 border-t border-zinc-100 pt-3 text-sm">
                  <Badge tone={s.reversed ? "bad" : SUBMISSION_TONE[s.status]}>{s.reversed ? "Reversed" : SUBMISSION_LABEL[s.status]}</Badge>
                  <p className="mt-1 text-zinc-600">By {s.reviewer ?? "someone"} on {formatTimestamp(s.reviewed_at ?? s.created_at, timezone)}</p>
                  {s.reject_reason ? <p className="mt-1 break-words text-red-700">{s.reject_reason}</p> : null}
                  {s.payment_id ? <Link href={`/o/${slug}/receipts/${s.payment_id}`} className="inline-flex min-h-10 items-center font-medium text-blue-700 underline">Receipt {s.receipt_no}</Link> : null}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <datalist id="reject-reasons">{["This payment is not in our bank account", "The amount is different from what we received", "The UTR number is wrong", "The screenshot is not clear"].map((r) => <option key={r} value={r} />)}</datalist>
    </>
  );
}

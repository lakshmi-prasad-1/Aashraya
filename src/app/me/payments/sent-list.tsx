import { Badge, SectionTitle } from "@/components/kit";
import { ActionForm, SmallButton } from "@/components/ui";
import { formatDate, formatMoney } from "@/lib/format";
import { SUBMISSION_TONE } from "@/lib/status";
import type { MyPayments } from "@/features/payments/data";
import { withdrawMyPayment } from "@/features/payments/actions";
import { SUBMISSION_LABEL } from "@/features/payments/kinds";
import { listClass } from "../parts";

/** What the resident sent for checking, and what became of it. Only approved ones are money; those also appear under Receipts. */
export function SentPayments({ payments: p }: { payments: MyPayments }) {
  if (p.submissions.length === 0) return null;
  return (
    <>
      <SectionTitle>Payments you sent</SectionTitle>
      <ul className={listClass} aria-label="Payments you sent">
        {p.submissions.map((s) => (
          <li key={s.id} className="px-4 py-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm font-semibold">{formatMoney(s.amount, p.currency)}</div>
                <div className="break-words text-sm text-zinc-600">{formatDate(s.paid_on)}{s.method ? ` · ${s.method}` : ""} · UTR {s.utr}</div>
              </div>
              <Badge tone={s.reversed ? "bad" : SUBMISSION_TONE[s.status]}>{s.reversed ? "Reversed" : SUBMISSION_LABEL[s.status]}</Badge>
            </div>
            {s.answers.length > 0 ? <p className="mt-1 break-words text-sm text-zinc-600">{s.answers.map((a) => `${a.label}: ${a.type === "date" ? formatDate(a.value) : a.value}`).join(" · ")}</p> : null}
            {s.status === "rejected" ? <p className="mt-1 text-sm text-red-700">Reason: {s.reject_reason}</p> : null}
            {s.reversed ? <p className="mt-1 text-sm text-red-700">Receipt {s.receipt_no} was reversed: {s.reverse_reason}</p> : null}
            <div className="flex flex-wrap items-center gap-x-4">
              {s.status === "approved" && !s.reversed ? <span className="text-sm text-zinc-600">Receipt {s.receipt_no}</span> : null}
              {s.has_proof ? <a href={`/me/payments/proof/${s.id}`} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center text-sm font-medium text-blue-700 underline">Screenshot</a> : null}
              {s.status === "pending" ? (
                <ActionForm action={withdrawMyPayment} hidden={{ id: s.id }} className="my-1">
                  <SmallButton dialog confirm="Do this only if you typed something wrong. Then send it again with the right details. It does not return any money." dialogTitle="Take back this payment?" dialogConfirmLabel="Take back">Take back</SmallButton>
                </ActionForm>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

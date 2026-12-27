import { redirect } from "next/navigation";
import { ButtonLink, EmptyState, PageHeader, SectionTitle } from "@/components/kit";
import { Icon } from "@/components/icons";
import { formatDate, formatMoney } from "@/lib/format";
import { PAYMENT_METHOD_LABEL } from "@/lib/payment-methods";
import { getPortal } from "@/features/portal/data";
import { summarizeFees } from "@/features/portal/fee-summary";
import { FeeBreakdown, FeeTotals, monthRows, yearRows } from "../fee-overview";
import { FeePlanCard } from "../fee-plan-card";
import { DueList, listClass } from "../parts";
import { getMyPayments } from "@/features/payments/data";
import { SentPayments } from "./sent-list";

export const metadata = { title: "Payments" };

export default async function PaymentsPage() {
  const [p, mine] = await Promise.all([getPortal(), getMyPayments()]);
  if (!p) return null;
  if (!p.sections.fees && !p.sections.payments) redirect("/me");
  const cur = p.resident.currency;
  const summary = p.dues ? summarizeFees(p.dues, p.today) : null;

  return (
    <>
      <PageHeader title="Payments" actions={mine ? <ButtonLink href="/me/payments/pay" icon="rupee">Pay</ButtonLink> : undefined} />
      {mine && mine.waiting > 0 ? <p role="status" className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">{formatMoney(mine.waiting, cur)} is waiting to be checked. It is not counted as paid yet.</p> : null}

      {summary ? (
        <>
          <FeeTotals summary={summary} currency={cur} credit={Number(p.balance?.credit ?? 0)} />
          {p.balance ? <p className="mt-3 text-sm text-zinc-600">Deposit: <b className="font-semibold text-zinc-900">{formatMoney(p.balance.deposit, cur)}</b></p> : null}
          {mine && mine.submissions.length > 0 ? <div className="mt-8"><SentPayments payments={mine} /></div> : null}
          <div className="mt-8 grid items-start gap-8 lg:grid-cols-2">
            {summary.months.length > 0 ? <FeeBreakdown title="Monthly" first="Month" rows={monthRows(summary)} currency={cur} /> : null}
            {summary.years.length > 0 ? <FeeBreakdown title="Yearly" first="Year" rows={yearRows(summary)} currency={cur} /> : null}
            <FeePlanCard currency={cur} />
          </div>
        </>
      ) : null}

      {p.dues ? (
        <>
          <SectionTitle>Bills</SectionTitle>
          {p.dues.length === 0
            ? <EmptyState icon="receipt" title="No fees yet" />
            : <DueList dues={p.dues} today={p.today} currency={cur} />}
        </>
      ) : null}

      {p.payments ? (
        <>
          <SectionTitle>Receipts</SectionTitle>
          {p.payments.length === 0 ? <p className="text-sm text-zinc-600">No payments recorded yet.</p> : (
            <ul className={listClass}>
              {p.payments.map((x) => (
                <li key={x.receipt_no} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium">Receipt {x.receipt_no}</div>
                    <div className="text-sm text-zinc-600">{formatDate(x.paid_on)} · {PAYMENT_METHOD_LABEL[x.method] ?? x.method}</div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <div className="text-right">
                      {x.reversed ? <div className="text-xs text-zinc-500">Reversed</div> : null}
                      <div className={`text-sm font-semibold ${x.reversed ? "text-zinc-500 line-through" : ""}`}>{formatMoney(x.amount, cur)}</div>
                    </div>
                    {/* a plain link: it downloads a file, so there is no page to prefetch */}
                    <a href={`/me/receipts/${encodeURIComponent(x.receipt_no)}`} aria-label={`Download receipt ${x.receipt_no}`} className="flex h-11 w-11 items-center justify-center rounded-lg border border-zinc-300 text-zinc-700 hover:bg-zinc-50">
                      <Icon name="download" className="h-4 w-4" />
                    </a>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : null}
    </>
  );
}

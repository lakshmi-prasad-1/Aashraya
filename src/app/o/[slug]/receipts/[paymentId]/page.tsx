import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { formatDate, formatMoney, formatTimestamp } from "@/lib/format";
import { PrintButton } from "./print-button";
import { loadReceipt } from "@/features/fees/receipt-data";

const METHOD_LABEL: Record<string, string> = { cash: "Cash", upi: "UPI", bank_transfer: "Bank transfer", card: "Card", cheque: "Cheque", other: "Other" };

export default async function ReceiptPage({ params }: { params: Promise<{ slug: string; paymentId: string }> }) {
  const { slug, paymentId } = await params;
  if (!z.string().uuid().safeParse(paymentId).success) notFound();
  const { org, can } = await getOrgContext(slug);
  if (!(await can("fees.view"))) notFound();
  const supabase = await createClient();

  const r = await loadReceipt(supabase, org.id, paymentId);
  if (!r) notFound();
  const payment = r.payment;
  const advance = r.advance;
  const proof = r.proof;

  return (
    <div className="mx-auto max-w-xl">
      <div className="mb-4 flex items-center justify-between print:hidden">
        <Link href={`/o/${slug}/residents/${payment.resident_id}`} className="text-sm text-blue-700 hover:underline">← Back to resident</Link>
        <div className="flex items-center gap-3"><a href={`/o/${slug}/receipts/${paymentId}/pdf`} className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm hover:bg-zinc-50">Download PDF</a><PrintButton /></div>
      </div>

      <article className="rounded-lg border border-zinc-300 bg-white p-8 print:border-0 print:p-0">
        <header className="border-b border-zinc-300 pb-3 text-center">
          <h1 className="text-xl font-semibold">{org.name}</h1>
          <p className="text-sm text-zinc-600">{r.buildingName}{r.buildingAddress ? ` · ${r.buildingAddress}` : ""}</p>
          <p className="mt-2 text-sm font-medium tracking-wide">PAYMENT RECEIPT</p>
        </header>

        {payment.reversed_at ? (
          <p className="mt-3 rounded border border-red-300 bg-red-50 px-3 py-2 text-center text-sm font-semibold text-red-700">
            REVERSED on {formatTimestamp(payment.reversed_at, org.timezone)}: {payment.reverse_reason}. This receipt is no longer valid.
          </p>
        ) : null}

        <dl className="mt-4 grid grid-cols-2 gap-y-2 text-sm">
          <dt className="text-zinc-500">Receipt no.</dt><dd className="text-right font-medium">{payment.receipt_no}</dd>
          <dt className="text-zinc-500">Date</dt><dd className="text-right">{formatDate(payment.paid_on)}</dd>
          <dt className="text-zinc-500">Received from</dt><dd className="text-right">{r.residentName} ({r.residentCode})</dd>
          <dt className="text-zinc-500">Paid by</dt><dd className="text-right">{METHOD_LABEL[payment.method]}{payment.reference ? ` · ${payment.reference}` : ""}</dd>
        </dl>

        <table className="mt-5 w-full text-left text-sm">
          <thead className="border-b border-zinc-300 text-xs uppercase text-zinc-500"><tr><th className="py-1">Towards</th><th className="text-right">Amount</th></tr></thead>
          <tbody>
            {r.lines.map((a) => (
              <tr key={a.dueId} className="border-b border-zinc-100"><td className="py-1.5">{a.label}</td><td className="text-right">{formatMoney(a.amount, org.currency)}</td></tr>
            ))}
            {advance > 0 ? <tr className="border-b border-zinc-100"><td className="py-1.5">Advance (kept as credit)</td><td className="text-right">{formatMoney(advance, org.currency)}</td></tr> : null}
          </tbody>
          <tfoot><tr><td className="pt-2 font-semibold">Total received</td><td className="pt-2 text-right text-base font-semibold">{formatMoney(payment.amount, org.currency)}</td></tr></tfoot>
        </table>

        {payment.note ? <p className="mt-3 text-sm text-zinc-600">Note: {payment.note}</p> : null}
        <p className="mt-8 text-xs text-zinc-500">Received by {r.receivedBy ?? "—"}. This is a computer-generated receipt.</p>
      </article>
      {proof ? (
        <p className="mt-3 text-right text-sm print:hidden">
          <a href={`/o/${slug}/files/${proof.id}`} target="_blank" rel="noreferrer" className="text-blue-700 underline">
            Open attached payment proof ({proof.file_name})
          </a>
        </p>
      ) : null}
    </div>
  );
}

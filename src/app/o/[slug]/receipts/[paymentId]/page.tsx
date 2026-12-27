import { notFound } from "next/navigation";
import { z } from "zod";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { formatDate, formatMoney, formatTimestamp } from "@/lib/format";
import { PageHeader } from "@/components/kit";
import { LogoMark } from "@/components/logo-mark";
import { logoFor } from "@/lib/branding/logo-url";
import { receiptWhatsAppUrl } from "@/lib/whatsapp";
import { PrintButton } from "./print-button";
import { loadReceipt } from "@/features/fees/receipt-data";

const METHOD_LABEL: Record<string, string> = { cash: "Cash", upi: "UPI", bank_transfer: "Bank transfer", card: "Card", cheque: "Cheque", other: "Other" };

export const metadata = { title: "Receipt" };

const actionLink = "inline-flex min-h-11 items-center justify-center rounded-lg border px-4 py-2.5 text-sm font-semibold";

export default async function ReceiptPage({ params }: { params: Promise<{ slug: string; paymentId: string }> }) {
  const { slug, paymentId } = await params;
  if (!z.string().uuid().safeParse(paymentId).success) notFound();
  const supabase = await createClient();
  // the receipt is read while the organization loads; a receipt of another organization is simply not found
  const [{ org, can }, r] = await Promise.all([getOrgContext(slug), loadReceipt(supabase, paymentId)]);
  if (!(await can("fees.view"))) notFound();
  if (!r || r.orgId !== org.id) notFound();
  const payment = r.payment;
  const advance = r.advance;
  const proof = r.proof;
  const receiptLogo = logoFor({ id: org.id, at: org.logo_updated_at }, { id: payment.building_id, at: r.buildingLogoAt });

  // The resident's phone for the WhatsApp button. Not part of the receipt itself, so it is read separately.
  const { data: phoneRow } = payment.reversed_at ? { data: null } : await supabase.from("residents").select("phone").eq("id", payment.resident_id).maybeSingle();
  const whatsappUrl = receiptWhatsAppUrl(phoneRow?.phone, {
    residentName: r.residentName,
    orgName: org.name,
    receiptNo: payment.receipt_no,
    amountText: formatMoney(payment.amount, org.currency),
    paidOnText: formatDate(payment.paid_on),
  });

  return (
    <div className="mx-auto max-w-xl">
      <div className="print:hidden">
        <PageHeader
          title="Receipt"
          subtitle={payment.receipt_no}
          back={{ href: `/o/${slug}/residents/${payment.resident_id}`, label: "Back to resident" }}
          actions={
            <>
              {whatsappUrl ? (
                <a href={whatsappUrl} target="_blank" rel="noreferrer" className={`${actionLink} border-blue-700 bg-blue-700 text-white hover:bg-blue-800`}>Send receipt on WhatsApp</a>
              ) : (
                <span className="text-sm text-zinc-600">{payment.reversed_at ? "Reversed receipts are not sent" : "No phone number for WhatsApp"}</span>
              )}
              <a href={`/o/${slug}/receipts/${paymentId}/pdf`} className={`${actionLink} border-zinc-300 bg-white text-zinc-800 hover:border-zinc-400 hover:bg-zinc-50`}>Download PDF</a>
              <PrintButton />
            </>
          }
        />
      </div>

      <article className="rounded-xl border border-zinc-300 bg-white p-5 shadow-card sm:p-8 print:border-0 print:p-0 print:shadow-none">
        <header className="border-b border-zinc-300 pb-3 text-center">
          {receiptLogo ? <LogoMark src={receiptLogo} className="mx-auto mb-2 h-14 w-14 !border-0" /> : null}
          <p className="font-display text-xl font-medium">{org.name}</p>
          <p className="text-sm text-zinc-600">{r.buildingName}{r.buildingAddress ?? r.org.address ? ` · ${r.buildingAddress ?? r.org.address}` : ""}</p>
          {r.org.phone ? <p className="text-sm text-zinc-600">Phone {r.org.phone}</p> : null}
          <h1 className="mt-2 text-sm font-semibold">Payment receipt</h1>
        </header>

        {payment.reversed_at ? (
          <p className="mt-3 rounded border border-red-300 bg-red-50 px-3 py-2 text-center text-sm font-semibold text-red-700">
            Reversed on {formatTimestamp(payment.reversed_at, org.timezone)}: {payment.reverse_reason}. This receipt is no longer valid.
          </p>
        ) : null}

        <dl className="mt-4 grid grid-cols-2 gap-y-2 text-sm">
          <dt className="text-zinc-500">Receipt no.</dt><dd className="text-right font-medium">{payment.receipt_no}</dd>
          <dt className="text-zinc-500">Date</dt><dd className="text-right">{formatDate(payment.paid_on)}</dd>
          <dt className="text-zinc-500">Received from</dt><dd className="text-right">{r.residentName} ({r.residentCode})</dd>
          <dt className="text-zinc-500">Paid by</dt><dd className="text-right">{METHOD_LABEL[payment.method]}{payment.reference ? ` · ${payment.reference}` : ""}</dd>
        </dl>

        <table className="mt-5 w-full text-left text-sm">
          <thead className="border-b border-zinc-300 text-sm text-zinc-600"><tr><th className="py-1 font-medium">Towards</th><th className="text-right font-medium">Amount</th></tr></thead>
          <tbody>
            {r.lines.map((a) => (
              <tr key={a.dueId} className="border-b border-zinc-100"><td className="py-1.5">{a.label}</td><td className="text-right">{formatMoney(a.amount, org.currency)}</td></tr>
            ))}
            {advance > 0 ? <tr className="border-b border-zinc-100"><td className="py-1.5">Advance</td><td className="text-right">{formatMoney(advance, org.currency)}</td></tr> : null}
          </tbody>
          <tfoot><tr><td className="pt-2 font-semibold">Total received</td><td className="pt-2 text-right text-base font-semibold">{formatMoney(payment.amount, org.currency)}</td></tr></tfoot>
        </table>

        {payment.note ? <p className="mt-3 text-sm text-zinc-600">Note: {payment.note}</p> : null}
        {r.org.upiId ? <p className="mt-3 text-sm text-zinc-600">Pay rent by UPI to <span className="font-medium text-zinc-900">{r.org.upiId}</span></p> : null}
        {r.org.note ? <p className="mt-2 whitespace-pre-line text-sm text-zinc-600">{r.org.note}</p> : null}
        <p className="mt-8 text-xs text-zinc-600">Received by {r.receivedBy ?? "Not recorded"}. This is a computer-generated receipt.</p>
        <p className="mt-3 flex items-center gap-2 text-xs text-zinc-500">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icons/icon-192.png" alt="" width={20} height={20} className="h-5 w-5 rounded" /> Receipt issued with Aashraya
        </p>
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

import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { formatDate, formatMoney } from "@/lib/format";
import { PrintButton } from "./print-button";

const METHOD_LABEL: Record<string, string> = { cash: "Cash", upi: "UPI", bank_transfer: "Bank transfer", card: "Card", cheque: "Cheque", other: "Other" };

export default async function ReceiptPage({ params }: { params: Promise<{ slug: string; paymentId: string }> }) {
  const { slug, paymentId } = await params;
  if (!z.string().uuid().safeParse(paymentId).success) notFound();
  const { org, can } = await getOrgContext(slug);
  if (!(await can("fees.view"))) notFound();
  const supabase = await createClient();

  const { data: payment } = await supabase.from("payments").select("*").eq("id", paymentId).eq("organization_id", org.id).maybeSingle();
  if (!payment) notFound();

  const [resident, building, allocations, receivedBy, proofRes] = await Promise.all([
    supabase.from("residents").select("full_name, code, phone").eq("id", payment.resident_id).single(),
    supabase.from("buildings").select("name, address").eq("id", payment.building_id).single(),
    supabase.from("payment_allocations").select("due_id, amount").eq("payment_id", paymentId),
    payment.received_by ? supabase.from("profiles").select("full_name").eq("id", payment.received_by).maybeSingle() : Promise.resolve({ data: null }),
    supabase.from("attachments").select("id, file_name").eq("organization_id", org.id).eq("entity_type", "payment").eq("entity_id", paymentId).is("archived_at", null).maybeSingle(),
  ]);
  const proof = proofRes.data;
  const dueIds = (allocations.data ?? []).map((a) => a.due_id);
  const dueRows = dueIds.length ? (await supabase.from("fee_dues").select("id, label").in("id", dueIds)).data ?? [] : [];
  const dueLabel = new Map(dueRows.map((d) => [d.id, d.label]));
  const allocated = (allocations.data ?? []).reduce((s, a) => s + Number(a.amount), 0);
  const advance = Number(payment.amount) - allocated;

  return (
    <div className="mx-auto max-w-xl">
      <div className="mb-4 flex items-center justify-between print:hidden">
        <Link href={`/o/${slug}/residents/${payment.resident_id}`} className="text-sm text-blue-700 hover:underline">← Back to resident</Link>
        <PrintButton />
      </div>

      <article className="rounded-lg border border-zinc-300 bg-white p-8 print:border-0 print:p-0">
        <header className="border-b border-zinc-300 pb-3 text-center">
          <h1 className="text-xl font-semibold">{org.name}</h1>
          <p className="text-sm text-zinc-600">{building.data?.name}{building.data?.address ? ` · ${building.data.address}` : ""}</p>
          <p className="mt-2 text-sm font-medium tracking-wide">PAYMENT RECEIPT</p>
        </header>

        {payment.reversed_at ? (
          <p className="mt-3 rounded border border-red-300 bg-red-50 px-3 py-2 text-center text-sm font-semibold text-red-700">
            REVERSED on {formatDate(payment.reversed_at)}: {payment.reverse_reason}. This receipt is no longer valid.
          </p>
        ) : null}

        <dl className="mt-4 grid grid-cols-2 gap-y-2 text-sm">
          <dt className="text-zinc-500">Receipt no.</dt><dd className="text-right font-medium">{payment.receipt_no}</dd>
          <dt className="text-zinc-500">Date</dt><dd className="text-right">{formatDate(payment.paid_on)}</dd>
          <dt className="text-zinc-500">Received from</dt><dd className="text-right">{resident.data?.full_name} ({resident.data?.code})</dd>
          <dt className="text-zinc-500">Paid by</dt><dd className="text-right">{METHOD_LABEL[payment.method]}{payment.reference ? ` · ${payment.reference}` : ""}</dd>
        </dl>

        <table className="mt-5 w-full text-left text-sm">
          <thead className="border-b border-zinc-300 text-xs uppercase text-zinc-500"><tr><th className="py-1">Towards</th><th className="text-right">Amount</th></tr></thead>
          <tbody>
            {(allocations.data ?? []).map((a) => (
              <tr key={a.due_id} className="border-b border-zinc-100"><td className="py-1.5">{dueLabel.get(a.due_id) ?? "Fee"}</td><td className="text-right">{formatMoney(a.amount, org.currency)}</td></tr>
            ))}
            {advance > 0 ? <tr className="border-b border-zinc-100"><td className="py-1.5">Advance (kept as credit)</td><td className="text-right">{formatMoney(advance, org.currency)}</td></tr> : null}
          </tbody>
          <tfoot><tr><td className="pt-2 font-semibold">Total received</td><td className="pt-2 text-right text-base font-semibold">{formatMoney(payment.amount, org.currency)}</td></tr></tfoot>
        </table>

        {payment.note ? <p className="mt-3 text-sm text-zinc-600">Note: {payment.note}</p> : null}
        <p className="mt-8 text-xs text-zinc-500">Received by {receivedBy.data?.full_name ?? "—"}. This is a computer-generated receipt.</p>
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

import { readFile } from "node:fs/promises";
import path from "node:path";
import { notFound } from "next/navigation";
import { z } from "zod";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { formatDate, formatTimestamp, localeForCurrency } from "@/lib/format";
import { loadReceipt } from "@/features/fees/receipt-data";
import { buildReceiptPdf } from "@/lib/pdf/receipt";

export const dynamic = "force-dynamic";

const METHOD: Record<string, string> = { cash: "Cash", upi: "UPI", bank_transfer: "Bank transfer", card: "Card", cheque: "Cheque", other: "Other" };
// Standard PDF fonts only cover basic Latin, so the currency prints as text: "Rs." for rupees, the currency code for others.
const moneyIn = (currency: string) => (n: number) =>
  `${currency === "INR" ? "Rs." : currency} ${new Intl.NumberFormat(localeForCurrency(currency), { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)}`;

export async function GET(_req: Request, { params }: { params: Promise<{ slug: string; paymentId: string }> }) {
  const { slug, paymentId } = await params;
  if (!z.string().uuid().safeParse(paymentId).success) notFound();
  const { org, can } = await getOrgContext(slug);
  if (!(await can("fees.view"))) notFound();

  const supabase = await createClient();
  const r = await loadReceipt(supabase, org.id, paymentId);
  if (!r) notFound();
  const p = r.payment;
  const money = moneyIn(org.currency);

  const lines = r.lines.map((l) => ({ label: l.label, amountText: money(l.amount) }));
  if (r.advance > 0) lines.push({ label: "Advance (kept as credit)", amountText: money(r.advance) });

  const logoPng = await readFile(path.join(process.cwd(), "public", "icons", "icon-192.png")).catch(() => null);
  const bytes = await buildReceiptPdf({
    orgName: org.name,
    buildingLine: `${r.buildingName}${r.buildingAddress ?? r.org.address ? ` - ${r.buildingAddress ?? r.org.address}` : ""}`,
    contactLine: r.org.phone ? `Phone ${r.org.phone}` : null,
    upiLine: r.org.upiId ? `Pay rent by UPI to ${r.org.upiId}` : null,
    footerNote: r.org.note,
    logoPng,
    receiptNo: p.receipt_no,
    dateText: formatDate(p.paid_on),
    residentLine: `${r.residentName} (${r.residentCode})`,
    paidByLine: `${METHOD[p.method] ?? p.method}${p.reference ? ` - ${p.reference}` : ""}`,
    lines,
    totalText: money(Number(p.amount)),
    note: p.note,
    receivedBy: r.receivedBy,
    reversedText: p.reversed_at ? `REVERSED on ${formatTimestamp(p.reversed_at, org.timezone)}: ${p.reverse_reason}. This receipt is no longer valid.` : null,
  });

  return new Response(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="Receipt-${p.receipt_no}.pdf"`,
      "Cache-Control": "no-store",
    },
  });
}

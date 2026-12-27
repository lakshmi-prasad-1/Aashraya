import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { formatDate, formatTimestamp, localeForCurrency } from "@/lib/format";
import { PAYMENT_METHOD_LABEL } from "@/lib/payment-methods";
import { buildReceiptPdf } from "@/lib/pdf/receipt";

/** What goes on a receipt, however it was read (staff screens and the resident portal read it differently). */
export type ReceiptDocument = {
  orgName: string;
  currency: string;
  timezone: string;
  orgAddress: string | null;
  orgPhone: string | null;
  upiId: string | null;
  footerNote: string | null;
  buildingName: string;
  buildingAddress: string | null;
  residentName: string;
  residentCode: string | null;
  receiptNo: string;
  paidOn: string;
  amount: number;
  method: string;
  reference: string | null;
  note: string | null;
  reversedAt: string | null;
  reverseReason: string | null;
  receivedBy: string | null;
  lines: { label: string; amount: number }[];
  /** The organization's or building's own logo as PNG bytes, printed at the top. */
  logo?: Uint8Array | null;
};

// Standard PDF fonts only cover basic Latin, so the currency prints as text: "Rs." for rupees, the currency code for others.
const moneyIn = (currency: string) => (n: number) =>
  `${currency === "INR" ? "Rs." : currency} ${new Intl.NumberFormat(localeForCurrency(currency), { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)}`;

/** The receipt as a downloadable PDF. */
export async function receiptPdfResponse(r: ReceiptDocument): Promise<Response> {
  const money = moneyIn(r.currency);
  const lines = r.lines.map((l) => ({ label: l.label, amountText: money(l.amount) }));
  const advance = Math.round((r.amount - r.lines.reduce((sum, l) => sum + l.amount, 0)) * 100) / 100;
  if (advance > 0) lines.push({ label: "Advance", amountText: money(advance) });

  const address = r.buildingAddress ?? r.orgAddress;
  const logoPng = await readFile(path.join(process.cwd(), "public", "icons", "icon-192.png")).catch(() => null);
  const bytes = await buildReceiptPdf({
    orgName: r.orgName,
    buildingLine: `${r.buildingName}${address ? ` - ${address}` : ""}`,
    contactLine: r.orgPhone ? `Phone ${r.orgPhone}` : null,
    upiLine: r.upiId ? `Pay rent by UPI to ${r.upiId}` : null,
    footerNote: r.footerNote,
    logoPng,
    headerLogoPng: r.logo ?? null,
    receiptNo: r.receiptNo,
    dateText: formatDate(r.paidOn),
    residentLine: r.residentCode ? `${r.residentName} (${r.residentCode})` : r.residentName,
    paidByLine: `${PAYMENT_METHOD_LABEL[r.method] ?? r.method}${r.reference ? ` - ${r.reference}` : ""}`,
    lines,
    totalText: money(r.amount),
    note: r.note,
    receivedBy: r.receivedBy,
    reversedText: r.reversedAt ? `REVERSED on ${formatTimestamp(r.reversedAt, r.timezone)}: ${r.reverseReason}. This receipt is no longer valid.` : null,
  });

  return new Response(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="Receipt-${r.receiptNo.replace(/[^\w.-]+/g, "-")}.pdf"`,
      "Cache-Control": "no-store",
    },
  });
}

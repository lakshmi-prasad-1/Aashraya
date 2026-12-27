import { notFound } from "next/navigation";
import { z } from "zod";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { loadReceipt } from "@/features/fees/receipt-data";
import { receiptPdfResponse } from "@/features/fees/receipt-pdf";
import { readLogoFor } from "@/lib/branding/logo";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ slug: string; paymentId: string }> }) {
  const { slug, paymentId } = await params;
  if (!z.string().uuid().safeParse(paymentId).success) notFound();
  const supabase = await createClient();
  const [{ org, can }, r] = await Promise.all([getOrgContext(slug), loadReceipt(supabase, paymentId)]);
  if (!(await can("fees.view"))) notFound();
  if (!r || r.orgId !== org.id) notFound();
  const p = r.payment;
  const logo = await readLogoFor({ id: org.id, at: org.logo_updated_at }, { id: p.building_id, at: r.buildingLogoAt });

  return receiptPdfResponse({
    orgName: org.name,
    currency: org.currency,
    timezone: org.timezone,
    orgAddress: r.org.address,
    orgPhone: r.org.phone,
    upiId: r.org.upiId,
    footerNote: r.org.note,
    buildingName: r.buildingName,
    buildingAddress: r.buildingAddress,
    residentName: r.residentName,
    residentCode: r.residentCode,
    receiptNo: p.receipt_no,
    paidOn: p.paid_on,
    amount: Number(p.amount),
    method: p.method,
    reference: p.reference,
    note: p.note,
    reversedAt: p.reversed_at,
    reverseReason: p.reverse_reason,
    receivedBy: r.receivedBy,
    lines: r.lines,
    logo,
  });
}

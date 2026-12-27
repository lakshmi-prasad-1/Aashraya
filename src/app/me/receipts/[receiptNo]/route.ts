import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { receiptPdfResponse } from "@/features/fees/receipt-pdf";
import { getBranding } from "@/features/portal/branding";
import { readLogoFor } from "@/lib/branding/logo";

export const dynamic = "force-dynamic";

const receiptSchema = z.object({
  org: z.object({
    name: z.string(), currency: z.string(), timezone: z.string(),
    address: z.string().nullable(), phone: z.string().nullable(), upi_id: z.string().nullable(), note: z.string().nullable(),
  }),
  payment: z.object({
    receipt_no: z.string(), paid_on: z.string(), amount: z.number(), method: z.string(),
    reference: z.string().nullable(), note: z.string().nullable(), reversed_at: z.string().nullable(), reverse_reason: z.string().nullable(),
  }),
  resident: z.object({ name: z.string(), code: z.string().nullable() }),
  building: z.object({ name: z.string(), address: z.string().nullable() }),
  received_by: z.string().nullable(),
  lines: z.array(z.object({ label: z.string(), amount: z.number() })),
});

/** A resident's own receipt. The database function decides whose it is; a number that is not theirs is simply not found. */
export async function GET(_request: Request, { params }: { params: Promise<{ receiptNo: string }> }) {
  const { receiptNo } = await params;
  const notFound = () => NextResponse.json({ error: "Not found" }, { status: 404 });
  if (receiptNo.length > 60) return notFound();

  await requireUser();
  const supabase = await createClient();
  const [{ data, error }, branding] = await Promise.all([supabase.rpc("resident_receipt", { p_receipt_no: receiptNo }), getBranding()]);
  if (error?.code === "42501") return notFound();
  if (error) return NextResponse.json({ error: "Could not load the receipt." }, { status: 500 });
  if (!data) return notFound();
  const parsed = receiptSchema.safeParse(data);
  if (!parsed.success) return NextResponse.json({ error: "Could not load the receipt." }, { status: 500 });
  const { org, payment, resident, building, received_by, lines } = parsed.data;

  return receiptPdfResponse({
    orgName: org.name,
    currency: org.currency,
    timezone: org.timezone,
    orgAddress: org.address,
    orgPhone: org.phone,
    upiId: org.upi_id,
    footerNote: org.note,
    buildingName: building.name,
    buildingAddress: building.address,
    residentName: resident.name,
    residentCode: resident.code,
    receiptNo: payment.receipt_no,
    paidOn: payment.paid_on,
    amount: payment.amount,
    method: payment.method,
    reference: payment.reference,
    note: payment.note,
    reversedAt: payment.reversed_at,
    reverseReason: payment.reverse_reason,
    receivedBy: received_by,
    lines,
    logo: branding ? await readLogoFor({ id: branding.orgId, at: branding.orgLogo }, { id: branding.buildingId, at: branding.buildingLogo }) : null,
  });
}

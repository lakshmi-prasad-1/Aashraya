import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";

export type ReceiptData = {
  payment: Database["public"]["Tables"]["payments"]["Row"];
  residentName: string;
  residentCode: string;
  buildingName: string;
  buildingAddress: string | null;
  buildingLogoAt: string | null;
  receivedBy: string | null;
  lines: { dueId: string; label: string; amount: number }[];
  advance: number;
  proof: { id: string; file_name: string } | null;
  org: { address: string | null; city: string | null; phone: string | null; upiId: string | null; note: string | null };
};

/**
 * Everything a receipt shows, read as the signed-in user (row level security decides whether they may see it).
 * Two steps instead of four: the payment, its allocations and its proof need only the payment id and are read together;
 * everything else needs something from the payment (resident, building, organization, due ids) and is read together next.
 * The caller starts this at the same time as it loads the organization, then checks `payment.organization_id` against it.
 */
export async function loadReceipt(supabase: SupabaseClient<Database>, paymentId: string): Promise<(ReceiptData & { orgId: string }) | null> {
  const [paymentRes, allocations, proof] = await Promise.all([
    supabase.from("payments").select("*").eq("id", paymentId).maybeSingle(),
    supabase.from("payment_allocations").select("due_id, amount").eq("payment_id", paymentId),
    supabase.from("attachments").select("id, file_name").eq("entity_type", "payment").eq("entity_id", paymentId).is("archived_at", null).limit(1).maybeSingle(),
  ]);
  const payment = paymentRes.data;
  if (!payment) return null;
  const allocs = allocations.data ?? [];
  const dueIds = allocs.map((a) => a.due_id);

  const [resident, building, receivedBy, orgRow, dueRows, upi] = await Promise.all([
    supabase.from("residents").select("full_name, code").eq("id", payment.resident_id).maybeSingle(),
    supabase.from("buildings").select("name, address, logo_updated_at").eq("id", payment.building_id).single(),
    payment.received_by ? supabase.from("profiles").select("full_name").eq("id", payment.received_by).maybeSingle() : Promise.resolve({ data: null }),
    supabase.from("organizations").select("address, city, phone, receipt_note").eq("id", payment.organization_id).maybeSingle(),
    dueIds.length ? supabase.from("fee_dues").select("id, label").in("id", dueIds) : Promise.resolve({ data: [] as { id: string; label: string }[] }),
    supabase.rpc("receipt_upi", { p_building: payment.building_id }), // the UPI ID residents of this building are shown now
  ]);
  // Someone who has moved to a building this person cannot open: the receipt still needs their name.
  const past = resident.data ? null : (await supabase.rpc("moved_resident_names", { p_org: payment.organization_id })).data?.find((r) => r.id === payment.resident_id);
  const label = new Map((dueRows.data ?? []).map((d) => [d.id, d.label]));
  const allocated = allocs.reduce((s, a) => s + Number(a.amount), 0);

  return {
    orgId: payment.organization_id,
    payment,
    residentName: resident.data?.full_name ?? past?.full_name ?? "",
    residentCode: resident.data?.code ?? past?.code ?? "",
    buildingName: building.data?.name ?? "",
    buildingAddress: building.data?.address ?? null,
    buildingLogoAt: building.data?.logo_updated_at ?? null,
    receivedBy: receivedBy.data?.full_name ?? null,
    lines: allocs.map((a) => ({ dueId: a.due_id, label: label.get(a.due_id) ?? "Fee", amount: Number(a.amount) })),
    advance: Math.round((Number(payment.amount) - allocated) * 100) / 100,
    proof: proof.data ?? null,
    org: {
      address: orgRow.data?.address ?? null, city: orgRow.data?.city ?? null, phone: orgRow.data?.phone ?? null,
      upiId: upi.data ?? null, note: orgRow.data?.receipt_note ?? null,
    },
  };
}

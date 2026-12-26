import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";

export type ReceiptData = {
  payment: Database["public"]["Tables"]["payments"]["Row"];
  residentName: string;
  residentCode: string;
  buildingName: string;
  buildingAddress: string | null;
  receivedBy: string | null;
  lines: { dueId: string; label: string; amount: number }[];
  advance: number;
  proof: { id: string; file_name: string } | null;
  org: { address: string | null; city: string | null; phone: string | null; upiId: string | null; note: string | null };
};

/** Everything a receipt shows, read as the signed-in user (row level security decides whether they may see it). */
export async function loadReceipt(supabase: SupabaseClient<Database>, orgId: string, paymentId: string): Promise<ReceiptData | null> {
  const { data: payment } = await supabase.from("payments").select("*").eq("id", paymentId).eq("organization_id", orgId).maybeSingle();
  if (!payment) return null;

  const [resident, building, allocations, receivedBy, proof, orgRow] = await Promise.all([
    supabase.from("residents").select("full_name, code").eq("id", payment.resident_id).single(),
    supabase.from("buildings").select("name, address").eq("id", payment.building_id).single(),
    supabase.from("payment_allocations").select("due_id, amount").eq("payment_id", paymentId),
    payment.received_by ? supabase.from("profiles").select("full_name").eq("id", payment.received_by).maybeSingle() : Promise.resolve({ data: null }),
    supabase.from("attachments").select("id, file_name").eq("organization_id", orgId).eq("entity_type", "payment").eq("entity_id", paymentId).is("archived_at", null).limit(1).maybeSingle(),
    supabase.from("organizations").select("address, city, phone, upi_id, receipt_note").eq("id", orgId).maybeSingle(),
  ]);
  const allocs = allocations.data ?? [];
  const dueIds = allocs.map((a) => a.due_id);
  const dueRows = dueIds.length ? (await supabase.from("fee_dues").select("id, label").in("id", dueIds)).data ?? [] : [];
  const label = new Map(dueRows.map((d) => [d.id, d.label]));
  const allocated = allocs.reduce((s, a) => s + Number(a.amount), 0);

  return {
    payment,
    residentName: resident.data?.full_name ?? "",
    residentCode: resident.data?.code ?? "",
    buildingName: building.data?.name ?? "",
    buildingAddress: building.data?.address ?? null,
    receivedBy: receivedBy.data?.full_name ?? null,
    lines: allocs.map((a) => ({ dueId: a.due_id, label: label.get(a.due_id) ?? "Fee", amount: Number(a.amount) })),
    advance: Math.round((Number(payment.amount) - allocated) * 100) / 100,
    proof: proof.data ?? null,
    org: {
      address: orgRow.data?.address ?? null, city: orgRow.data?.city ?? null, phone: orgRow.data?.phone ?? null,
      upiId: orgRow.data?.upi_id ?? null, note: orgRow.data?.receipt_note ?? null,
    },
  };
}

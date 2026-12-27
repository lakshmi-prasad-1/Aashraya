import "server-only";
import { requireUser } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

/**
 * The fees currently charged to the signed-in resident (what, how much, how often).
 * Residents have no table access to these, so they are read with the server key, limited to the resident record that the
 * person's own login points to. Call it only when the portal shares the fees section.
 */
export async function getMyFeePlan() {
  const user = await requireUser();
  const supabase = await createClient();
  const { data: link, error: linkError } = await supabase.from("resident_logins").select("organization_id, resident_id").eq("profile_id", user.id).maybeSingle();
  if (linkError || !link) return [];

  const { data, error } = await createAdminClient()
    .from("resident_fee_assignments")
    .select("id, label, amount, cycle_unit, cycle_every")
    .eq("organization_id", link.organization_id)
    .eq("resident_id", link.resident_id)
    .eq("status", "active")
    .order("created_at");
  if (error) throw new Error("Could not load your fee plan.");
  return data.map((fee) => ({ ...fee, amount: Number(fee.amount) }));
}

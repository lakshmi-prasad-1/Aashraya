import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { formatMoney } from "@/lib/format";

/** On the resident page: money they say they sent and nobody has checked yet, so it is not recorded a second time by hand. */
export async function WaitingPayments({ slug, residentId, currency }: { slug: string; residentId: string; currency: string }) {
  const supabase = await createClient();
  const { data } = await supabase.from("payment_submissions").select("amount").eq("resident_id", residentId).eq("status", "pending");
  if (!data?.length) return null;
  const total = data.reduce((s, r) => s + Math.round(Number(r.amount) * 100), 0) / 100;
  return (
    <p className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
      They sent {formatMoney(total, currency)} that is waiting to be checked. <Link href={`/o/${slug}/payments?resident=${residentId}`} className="font-semibold underline">Check it</Link>
    </p>
  );
}

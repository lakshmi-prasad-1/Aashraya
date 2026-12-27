import "server-only";
import { cache } from "react";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";

export type OrgInfo = {
  id: string;
  name: string;
  slug: string;
  city: string | null;
  status: string;
  currency: string;
  timezone: string;
  plan: string;
  plan_until: string | null;
  bed_limit: number | null;
  logo_updated_at: string | null;
};

type OrgContextRow = { org: OrgInfo; permissions: string[]; role: string | null };

/** What the sidebar shows as "needs attention". A count is null when the person cannot act on that item. */
export type NavSignals = {
  unread: number;
  openComplaints: number | null;
  pendingRequests: number | null;
  newEnquiries: number | null;
  /** Payments residents sent that nobody has checked yet. */
  pendingPayments: number | null;
  overdue: { residents: number; amount: number } | null;
};

/**
 * Loads the organization for a URL slug (RLS only returns it if the user belongs to it, or is L0) together with the
 * user's permissions and role name, in ONE database call that runs while the sign-in is being checked. `can()` is then
 * a plain lookup, so pages can ask for as many permissions as they like for free.
 * The counts shown in the sidebar are NOT here: they are only needed by the layout, see `getNavSignals`.
 */
export const getOrgContext = cache(async (slug: string) => {
  const supabase = await createClient();
  const [user, ctx] = await Promise.all([requireUser(), supabase.rpc("my_org_context", { p_slug: slug })]);

  const row = ctx.data as unknown as OrgContextRow | null;
  if (!row?.org) notFound();

  const granted = new Set(row.permissions ?? []);
  async function can(permission: string): Promise<boolean> {
    return granted.has(permission);
  }

  return { user, org: row.org, can, role: row.role };
});

type NavSignalsRow = {
  unread?: number; open_complaints?: number | null; pending_requests?: number | null; new_enquiries?: number | null; pending_payments?: number | null;
  overdue?: { residents: number; amount: number } | null;
};

/** The sidebar counts, in one call. Only the layout asks for this, so ordinary page changes do not pay for it. */
export const getNavSignals = cache(async (slug: string): Promise<NavSignals> => {
  const supabase = await createClient();
  const { data } = await supabase.rpc("nav_signals", { p_slug: slug });
  const row = (data ?? {}) as NavSignalsRow;
  const count = (n: number | null | undefined) => (n == null ? null : Number(n));
  return {
    unread: Number(row.unread ?? 0),
    openComplaints: count(row.open_complaints),
    pendingRequests: count(row.pending_requests),
    newEnquiries: count(row.new_enquiries),
    pendingPayments: count(row.pending_payments),
    overdue: row.overdue ? { residents: Number(row.overdue.residents), amount: Number(row.overdue.amount) } : null,
  };
});

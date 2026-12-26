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
};

type OrgContextRow = { org: OrgInfo; permissions: string[]; role: string | null; unread: number; open_complaints: number | null; pending_requests: number | null };

/**
 * Loads the organization for a URL slug (RLS only returns it if the user belongs to it, or is L0) together with the
 * user's permissions, role name and unread notification count, in ONE database call that runs while the sign-in is
 * being verified. `can()` is then a plain lookup, so pages can ask for as many permissions as they like for free.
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

  return {
    user, org: row.org, can, role: row.role, unread: Number(row.unread ?? 0),
    openComplaints: Number(row.open_complaints ?? 0), pendingRequests: Number(row.pending_requests ?? 0),
  };
});

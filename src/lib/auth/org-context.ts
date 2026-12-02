import "server-only";
import { cache } from "react";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";

/** Loads the organization for a URL slug (RLS only returns it if the user belongs to it, or is L0) plus a permission checker. */
export const getOrgContext = cache(async (slug: string) => {
  const user = await requireUser();
  const supabase = await createClient();

  const { data: org } = await supabase
    .from("organizations")
    .select("id, name, slug, city, status, currency, timezone")
    .eq("slug", slug)
    .maybeSingle();
  if (!org) notFound();

  const perms = new Map<string, boolean>();
  async function can(permission: string): Promise<boolean> {
    if (!perms.has(permission)) {
      const { data } = await supabase.rpc("has_permission", { org: org!.id, perm: permission });
      perms.set(permission, data === true);
    }
    return perms.get(permission)!;
  }

  return { user, org, can };
});

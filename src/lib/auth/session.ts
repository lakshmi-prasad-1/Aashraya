import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export type CurrentUser = {
  id: string;
  loginId: string;
  fullName: string;
  mustChangePassword: boolean;
  isPlatformAdmin: boolean;
  status: string;
};

/**
 * The signed-in user's profile. Cached per request.
 *
 * The session token is checked by its signature and expiry (`getClaims`, no network call). The old `getUser()` asked the
 * Auth server on every page, which cost a full round trip before any page data could load. Nothing is weakened by this:
 * the database already trusts the same signed token for every row it returns (row-level security reads `auth.uid()` from
 * it), and the profile lookup below still checks on every request that the account is active.
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getClaims();
  const userId = auth?.claims?.sub;
  if (!userId) return null;

  const { data: profile } = await supabase
    .from("profiles")
    .select("id, login_id, full_name, must_change_password, is_platform_admin, status")
    .eq("id", userId)
    .maybeSingle();

  if (!profile || profile.status !== "active") return null;

  return {
    id: profile.id,
    loginId: profile.login_id,
    fullName: profile.full_name,
    mustChangePassword: profile.must_change_password,
    isPlatformAdmin: profile.is_platform_admin,
    status: profile.status,
  };
});

export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.mustChangePassword) redirect("/change-password");
  return user;
}

export async function requirePlatformAdmin(): Promise<CurrentUser> {
  const user = await requireUser();
  if (!user.isPlatformAdmin) redirect("/");
  return user;
}

/** Organizations the current user belongs to (filters by profile_id since org_members_select also allows viewing colleagues). */
export async function getMyOrganizations() {
  const user = await getCurrentUser();
  if (!user) return [];
  const supabase = await createClient();
  const { data } = await supabase
    .from("org_members")
    .select("organization_id, status, organizations(id, name, slug, logo_updated_at), roles(name, is_owner)")
    .eq("profile_id", user.id)
    .eq("status", "active");
  return data ?? [];
}

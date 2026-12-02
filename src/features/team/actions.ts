"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createAccount, deleteAccount } from "@/lib/auth/accounts";
import { passwordSchema } from "@/lib/auth/login-id";
import type { FormState } from "@/app/login/actions";

const uuid = z.string().uuid();

/** Verifies the signed-in user may manage members of this organization; returns the org id. */
async function authorize(slug: string) {
  const user = await requireUser();
  const supabase = await createClient();
  const { data: org } = await supabase.from("organizations").select("id").eq("slug", slug).maybeSingle();
  if (!org) return null;
  const { data: allowed } = await supabase.rpc("has_permission", { org: org.id, perm: "members.manage" });
  if (allowed !== true) return null;
  return { user, supabase, orgId: org.id };
}

const DENIED = "You don't have permission to manage the team.";
const denied: FormState = { error: DENIED };

export async function addTeamMember(_prev: FormState, formData: FormData): Promise<FormState> {
  const slug = String(formData.get("slug"));
  const auth = await authorize(slug);
  if (!auth) return denied;
  const { supabase, orgId } = auth;

  const roleName = String(formData.get("role") ?? "");
  const buildingIds = z.array(uuid).safeParse(formData.getAll("buildingIds"));
  if (!buildingIds.success) return { error: "Invalid building selection" };

  const { data: role } = await supabase.from("roles").select("id").eq("organization_id", orgId).eq("name", roleName).maybeSingle();
  if (!role) return { error: "Choose a valid role" };

  // buildings must belong to this organization (RLS only returns ones the caller can see)
  if (buildingIds.data.length > 0) {
    const { data: found } = await supabase
      .from("buildings").select("id").eq("organization_id", orgId).in("id", buildingIds.data);
    if ((found?.length ?? 0) !== new Set(buildingIds.data).size) return { error: "One of the selected buildings was not found" };
  }

  const account = await createAccount({
    fullName: String(formData.get("fullName") ?? ""),
    loginId: String(formData.get("loginId") ?? ""),
    password: String(formData.get("password") ?? ""),
    phone: String(formData.get("phone") ?? ""),
  });
  if (!account.ok) return { error: account.error };

  const admin = createAdminClient();
  const { data: member, error: memberError } = await admin
    .from("org_members")
    .insert({ organization_id: orgId, profile_id: account.id, role_id: role.id })
    .select("id")
    .single();
  if (memberError || !member) {
    await deleteAccount(account.id);
    return { error: "Could not add the member" };
  }

  if (buildingIds.data.length > 0) {
    const { error: accessError } = await admin.from("building_access").insert(
      [...new Set(buildingIds.data)].map((b) => ({ organization_id: orgId, member_id: member.id, building_id: b })),
    );
    if (accessError) {
      await deleteAccount(account.id); // cascades profile + membership
      return { error: "Could not assign the buildings" };
    }
  }

  revalidatePath(`/o/${slug}/team`);
  return { success: `${roleName} login created. They must set a new password the first time they sign in.` };
}

export async function updateMemberBuildings(_prev: FormState, formData: FormData): Promise<FormState> {
  const slug = String(formData.get("slug"));
  const auth = await authorize(slug);
  if (!auth) return denied;

  const memberId = uuid.safeParse(formData.get("memberId"));
  const buildingIds = z.array(uuid).safeParse(formData.getAll("buildingIds"));
  if (!memberId.success || !buildingIds.success) return { error: "Invalid request" };

  const { error } = await auth.supabase.rpc("set_member_buildings", {
    p_member: memberId.data,
    p_buildings: [...new Set(buildingIds.data)],
  });
  if (error) {
    return { error: error.code === "42501" ? DENIED : error.code === "23503" ? "A selected building was not found" : "Could not save" };
  }
  revalidatePath(`/o/${slug}/team`);
  return { success: "Building access saved" };
}

export async function setMemberActive(_prev: FormState, formData: FormData): Promise<FormState> {
  const slug = String(formData.get("slug"));
  const auth = await authorize(slug);
  if (!auth) return denied;

  const memberId = uuid.safeParse(formData.get("memberId"));
  const status = z.enum(["active", "disabled"]).safeParse(formData.get("status"));
  if (!memberId.success || !status.success) return { error: "Invalid request" };

  const { data: target } = await auth.supabase
    .from("org_members")
    .select("id, profile_id, status, roles(is_owner)")
    .eq("id", memberId.data)
    .eq("organization_id", auth.orgId)
    .maybeSingle();
  if (!target) return { error: "Member not found" };
  if (target.profile_id === auth.user.id) return { error: "You can't disable your own login." };

  const role = Array.isArray(target.roles) ? target.roles[0] : target.roles;
  if (status.data === "disabled" && role?.is_owner) {
    const { data: owners } = await auth.supabase
      .from("org_members").select("id, roles!inner(is_owner)").eq("organization_id", auth.orgId).eq("status", "active").eq("roles.is_owner", true);
    if ((owners?.length ?? 0) <= 1) return { error: "An organization must keep at least one active owner." };
  }

  const { error } = await auth.supabase.from("org_members").update({ status: status.data }).eq("id", memberId.data);
  if (error) return { error: "Could not update" };
  revalidatePath(`/o/${slug}/team`);
  return { success: status.data === "active" ? "Login enabled" : "Login disabled" };
}

export async function resetTeamPassword(_prev: FormState, formData: FormData): Promise<FormState> {
  const slug = String(formData.get("slug"));
  const auth = await authorize(slug);
  if (!auth) return denied;

  const memberId = uuid.safeParse(formData.get("memberId"));
  const password = passwordSchema.safeParse(formData.get("password"));
  if (!memberId.success) return { error: "Invalid request" };
  if (!password.success) return { error: password.error.issues[0].message };

  const { data: target } = await auth.supabase
    .from("org_members").select("profile_id").eq("id", memberId.data).eq("organization_id", auth.orgId).maybeSingle();
  if (!target) return { error: "Member not found" };

  const admin = createAdminClient();
  const { error } = await admin.auth.admin.updateUserById(target.profile_id, { password: password.data });
  if (error) return { error: "Could not reset the password" };
  await admin.from("profiles").update({ must_change_password: true }).eq("id", target.profile_id);
  return { success: "Password reset. They must choose a new one at next sign-in." };
}

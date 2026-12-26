"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requirePlatformAdmin } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { createAccount, deleteAccount, revokeSessions } from "@/lib/auth/accounts";
import { passwordSchema } from "@/lib/auth/login-id";
import { isValidIsoDate, uuid } from "@/lib/validation";
import { PLANS } from "@/lib/plans";
import type { FormState } from "@/app/login/actions";

const optionalInt = z
  .string()
  .trim()
  .transform((v) => (v === "" ? null : Number(v)))
  .refine((v) => v === null || (Number.isInteger(v) && v >= 0), "Must be a whole number, 0 or more");

const orgSchema = z.object({
  name: z.string().trim().min(2, "Organization name is required").max(120),
  address: z.string().trim().max(300).optional(),
  city: z.string().trim().max(80).optional(),
  state: z.string().trim().max(80).optional(),
  pincode: z.string().trim().max(12).optional(),
  expectedBuildings: optionalInt,
  avgStrength: optionalInt,
});

function slugify(name: string) {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  return base || "org";
}

export async function createOrganization(_prev: FormState, formData: FormData): Promise<FormState> {
  const me = await requirePlatformAdmin();

  const parsed = orgSchema.safeParse({
    name: formData.get("name"),
    address: formData.get("address") ?? "",
    city: formData.get("city") ?? "",
    state: formData.get("state") ?? "",
    pincode: formData.get("pincode") ?? "",
    expectedBuildings: formData.get("expectedBuildings") ?? "",
    avgStrength: formData.get("avgStrength") ?? "",
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const admin = createAdminClient();

  // 1. organization (a trigger creates its Owner / Manager / Staff roles)
  const baseSlug = slugify(parsed.data.name);
  let org: { id: string; slug: string } | null = null;
  for (let attempt = 0; attempt < 5 && !org; attempt++) {
    const slug = attempt === 0 ? baseSlug : `${baseSlug}-${Math.random().toString(36).slice(2, 6)}`;
    const { data, error } = await admin
      .from("organizations")
      .insert({
        name: parsed.data.name,
        slug,
        address: parsed.data.address || null,
        city: parsed.data.city || null,
        state: parsed.data.state || null,
        pincode: parsed.data.pincode || null,
        expected_building_count: parsed.data.expectedBuildings,
        avg_strength: parsed.data.avgStrength,
        created_by: me.id,
      })
      .select("id, slug")
      .single();
    if (data) org = data;
    else if (error?.code !== "23505") return { error: "Could not create the organization" };
  }
  if (!org) return { error: "Could not create a unique web address for this organization" };

  // 2. the first owner's login + membership; undo everything if any step fails
  const ownerResult = await addMemberTo(org.id, "Owner", {
    fullName: String(formData.get("ownerName") ?? ""),
    loginId: String(formData.get("ownerLoginId") ?? ""),
    password: String(formData.get("ownerPassword") ?? ""),
    phone: String(formData.get("ownerPhone") ?? ""),
  });
  if (!ownerResult.ok) {
    await admin.from("organizations").delete().eq("id", org.id);
    return { error: ownerResult.error };
  }

  revalidatePath("/l0");
  redirect(`/l0/${org.id}`);
}

async function addMemberTo(
  orgId: string,
  roleName: string,
  person: { fullName: string; loginId: string; password: string; phone?: string },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const admin = createAdminClient();

  const { data: role } = await admin
    .from("roles")
    .select("id")
    .eq("organization_id", orgId)
    .eq("name", roleName)
    .maybeSingle();
  if (!role) return { ok: false, error: "That role does not exist in this organization" };

  const account = await createAccount(person);
  if (!account.ok) return account;

  const { error } = await admin
    .from("org_members")
    .insert({ organization_id: orgId, profile_id: account.id, role_id: role.id });
  if (error) {
    await deleteAccount(account.id);
    return { ok: false, error: "Could not add the member to the organization" };
  }
  return { ok: true };
}

export async function addMember(_prev: FormState, formData: FormData): Promise<FormState> {
  await requirePlatformAdmin();

  const orgId = uuid.safeParse(formData.get("orgId"));
  if (!orgId.success) return { error: "Invalid organization" };
  const roleName = String(formData.get("role") ?? "");

  const result = await addMemberTo(orgId.data, roleName, {
    fullName: String(formData.get("fullName") ?? ""),
    loginId: String(formData.get("loginId") ?? ""),
    password: String(formData.get("password") ?? ""),
    phone: String(formData.get("phone") ?? ""),
  });
  if (!result.ok) return { error: result.error };

  revalidatePath(`/l0/${orgId.data}`);
  return { success: `${roleName} account created. They must set a new password at first login.` };
}

export async function setOrganizationStatus(formData: FormData) {
  await requirePlatformAdmin();
  const orgId = uuid.safeParse(formData.get("orgId"));
  const status = z.enum(["active", "suspended"]).safeParse(formData.get("status"));
  if (!orgId.success || !status.success) return; // a form action cannot show a message; an invalid request changes nothing

  const admin = createAdminClient();
  const { data, error } = await admin.from("organizations").update({ status: status.data }).eq("id", orgId.data).select("id");
  if (error || !data?.length) {
    console.error("setOrganizationStatus failed:", error?.message ?? "organization not found");
    throw new Error("Could not change the organization's status. Please try again.");
  }
  revalidatePath(`/l0/${orgId.data}`);
  revalidatePath("/l0");
}

export async function resetMemberPassword(_prev: FormState, formData: FormData): Promise<FormState> {
  await requirePlatformAdmin();
  const profileId = uuid.safeParse(formData.get("profileId"));
  const password = passwordSchema.safeParse(formData.get("password"));
  if (!profileId.success) return { error: "Invalid user" };
  if (!password.success) return { error: password.error.issues[0].message };

  const admin = createAdminClient();
  const { error } = await admin.auth.admin.updateUserById(profileId.data, { password: password.data });
  if (error) return { error: "Could not reset the password" };
  const { error: flagError } = await admin.from("profiles").update({ must_change_password: true }).eq("id", profileId.data);
  if (flagError) return { error: "The password was changed, but the user could not be asked to choose a new one. Please try again." };
  // sessions are revoked by revokeSessions(userId)
  await revokeSessions(profileId.data);
  return { success: "Password reset. They must choose a new one at next login." };
}

/** Sets which plan an organization is on, until when, and how many beds it may have. No payment is taken here; this records what was agreed. */
export async function updateOrganizationPlan(_prev: FormState, formData: FormData): Promise<FormState> {
  await requirePlatformAdmin();
  const orgId = uuid.safeParse(formData.get("orgId"));
  const plan = z.enum(PLANS.map((p) => p[0]) as [string, ...string[]]).safeParse(formData.get("plan"));
  const untilText = String(formData.get("planUntil") ?? "").trim();
  const limitText = String(formData.get("bedLimit") ?? "").trim();
  if (!orgId.success || !plan.success) return { error: "Invalid request" };
  if (untilText && !isValidIsoDate(untilText)) return { error: "Enter a valid date" };
  if (limitText && !/^\d{1,6}$/.test(limitText)) return { error: "Bed limit must be a whole number" };
  const bedLimit = limitText ? Number(limitText) : null;
  if (bedLimit !== null && bedLimit < 1) return { error: "Bed limit must be at least 1, or leave it empty for no limit" };

  const admin = createAdminClient();
  const { data, error } = await admin.from("organizations")
    .update({ plan: plan.data, plan_until: untilText || null, bed_limit: bedLimit }).eq("id", orgId.data).select("id");
  if (error || !data?.length) return { error: "Could not save the plan" };
  revalidatePath(`/l0/${orgId.data}`);
  return { success: "Plan saved" };
}

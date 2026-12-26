"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createAccount, deleteAccount, revokeSessions } from "@/lib/auth/accounts";
import { loginIdSchema, passwordSchema } from "@/lib/auth/login-id";
import { uuid } from "@/lib/validation";
import type { FormState } from "@/app/login/actions";

/** Confirms the caller may manage this resident (permission + building access) before any privileged work. */
async function authorize(residentId: string) {
  await requireUser();
  const supabase = await createClient();
  const { data: resident } = await supabase.from("residents").select("id, organization_id, building_id, full_name, phone, status").eq("id", residentId).maybeSingle();
  if (!resident) return null;
  const { data: allowed } = await supabase.rpc("has_permission", { org: resident.organization_id, perm: "residents.manage" });
  if (allowed !== true) return null;
  return resident;
}

export async function createResidentLogin(_prev: FormState, formData: FormData): Promise<FormState> {
  const slug = String(formData.get("slug"));
  const residentId = uuid.safeParse(formData.get("residentId"));
  const loginId = loginIdSchema.safeParse(formData.get("loginId"));
  const password = passwordSchema.safeParse(formData.get("password"));
  if (!residentId.success) return { error: "Invalid resident" };
  if (!loginId.success) return { error: loginId.error.issues[0].message };
  if (!password.success) return { error: password.error.issues[0].message };

  const resident = await authorize(residentId.data);
  if (!resident) return { error: "Not found, or you don't have permission." };
  if (resident.status !== "active") return { error: "Only residents who are currently staying can get a login." };

  const admin = createAdminClient();
  const { data: existing } = await admin.from("resident_logins").select("profile_id").eq("resident_id", resident.id).maybeSingle();
  if (existing) return { error: "This resident already has a login." };

  const account = await createAccount({ loginId: loginId.data, fullName: resident.full_name, password: password.data, phone: resident.phone });
  if (!account.ok) return { error: account.error };

  const { error } = await admin.from("resident_logins").insert({
    profile_id: account.id, organization_id: resident.organization_id, building_id: resident.building_id, resident_id: resident.id,
  });
  if (error) {
    await deleteAccount(account.id); // no half-created accounts
    return { error: "Could not link the login to the resident. Nothing was created." };
  }
  revalidatePath(`/o/${slug}/residents/${resident.id}`);
  return { success: `Login created. Share the ID "${account.loginId}" and the temporary password with the resident; they will choose their own at first sign-in.` };
}

export async function resetResidentPassword(_prev: FormState, formData: FormData): Promise<FormState> {
  const slug = String(formData.get("slug"));
  const residentId = uuid.safeParse(formData.get("residentId"));
  const password = passwordSchema.safeParse(formData.get("password"));
  if (!residentId.success) return { error: "Invalid resident" };
  if (!password.success) return { error: password.error.issues[0].message };
  const resident = await authorize(residentId.data);
  if (!resident) return { error: "Not found, or you don't have permission." };

  const admin = createAdminClient();
  const { data: link } = await admin.from("resident_logins").select("profile_id").eq("resident_id", resident.id).maybeSingle();
  if (!link) return { error: "This resident has no login." };
  const { error } = await admin.auth.admin.updateUserById(link.profile_id, { password: password.data });
  if (error) return { error: "Could not reset the password." };
  const { error: flagError } = await admin.from("profiles").update({ must_change_password: true }).eq("id", link.profile_id);
  if (flagError) return { error: "The password was changed, but the resident could not be asked to choose a new one. Please try again." };
  // sessions are revoked by revokeSessions(userId)
  await revokeSessions(link.profile_id);
  revalidatePath(`/o/${slug}/residents/${resident.id}`);
  return { success: "Password reset. The resident must choose a new one at next sign-in." };
}

export async function setResidentLoginStatus(_prev: FormState, formData: FormData): Promise<FormState> {
  const slug = String(formData.get("slug"));
  const residentId = uuid.safeParse(formData.get("residentId"));
  const status = z.enum(["active", "disabled"]).safeParse(formData.get("status"));
  if (!residentId.success || !status.success) return { error: "Invalid request" };
  const resident = await authorize(residentId.data);
  if (!resident) return { error: "Not found, or you don't have permission." };

  const admin = createAdminClient();
  const { data: link } = await admin.from("resident_logins").select("profile_id").eq("resident_id", resident.id).maybeSingle();
  if (!link) return { error: "This resident has no login." };
  const { error } = await admin.from("profiles").update({ status: status.data }).eq("id", link.profile_id);
  if (error) return { error: "Could not update the login." };
  revalidatePath(`/o/${slug}/residents/${resident.id}`);
  return { success: status.data === "active" ? "Login enabled" : "Login disabled. The resident can no longer sign in." };
}

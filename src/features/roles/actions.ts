"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { dbError } from "@/lib/db-error";
import type { FormState } from "@/app/login/actions";
import { uuid } from "@/lib/validation";

const keys = z.array(z.string().regex(/^[a-z_]+\.[a-z_.]+$/)).max(60);
const refresh = (slug: string) => revalidatePath(`/o/${slug}`, "layout");

export async function saveRolePermissions(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = String(formData.get("slug"));
  const role = uuid.safeParse(formData.get("roleId"));
  const list = keys.safeParse(formData.getAll("keys").map(String));
  if (!role.success || !list.success) return { error: "Invalid request" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_role_permissions", { p_role: role.data, p_keys: list.data });
  if (error) return { error: dbError(error) };
  refresh(slug);
  return { success: "Permissions saved. People with this role get them the next time they open a page." };
}

export async function createRole(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = String(formData.get("slug"));
  const name = z.string().trim().min(1, "Give the role a name").max(40, "Keep the name under 40 characters").safeParse(formData.get("name"));
  const list = keys.safeParse(formData.getAll("keys").map(String));
  if (!name.success) return { error: name.error.issues[0].message };
  if (!list.success) return { error: "Invalid permissions" };
  const supabase = await createClient();
  const { data: org } = await supabase.from("organizations").select("id").eq("slug", slug).maybeSingle();
  if (!org) return { error: "Organization not found" };
  const { error } = await supabase.rpc("create_custom_role", { p_org: org.id, p_name: name.data, p_keys: list.data });
  if (error) return { error: dbError(error) };
  refresh(slug);
  return { success: `Role "${name.data}" created. You can now choose it when adding a team member.` };
}

export async function deleteRole(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = String(formData.get("slug"));
  const role = uuid.safeParse(formData.get("roleId"));
  if (!role.success) return { error: "Invalid request" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("delete_custom_role", { p_role: role.data });
  if (error) return { error: dbError(error) };
  refresh(slug);
  return { success: "Role deleted" };
}

"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { dbError } from "@/lib/db-error";
import { keyFromLabel } from "@/features/residents/custom-fields";
import type { FormState } from "@/app/login/actions";

async function orgFor(slug: string) {
  await requireUser();
  const supabase = await createClient();
  const { data: org } = await supabase.from("organizations").select("id").eq("slug", slug).maybeSingle();
  return { supabase, orgId: org?.id as string | undefined };
}

export async function addResidentType(_prev: FormState, formData: FormData): Promise<FormState> {
  const slug = String(formData.get("slug"));
  const { supabase, orgId } = await orgFor(slug);
  if (!orgId) return { error: "Organization not found" };
  const name = z.string().trim().min(1, "Enter a name").max(40).safeParse(formData.get("name"));
  if (!name.success) return { error: name.error.issues[0].message };
  const stay = formData.get("includesStay") === "on";
  const food = formData.get("includesFood") === "on";
  if (!stay && !food) return { error: "A resident type must include accommodation, food, or both" };

  const { error } = await supabase.from("resident_types").insert({
    organization_id: orgId, name: name.data, includes_stay: stay, includes_food: food, sort_order: 100,
  });
  if (error) return { error: dbError(error) };
  revalidatePath(`/o/${slug}/settings`);
  return { success: "Resident type added" };
}

export async function archiveResidentType(_prev: FormState, formData: FormData): Promise<FormState> {
  const slug = String(formData.get("slug"));
  const { supabase, orgId } = await orgFor(slug);
  const id = z.string().uuid().safeParse(formData.get("id"));
  if (!orgId || !id.success) return { error: "Invalid request" };
  const { data, error } = await supabase
    .from("resident_types").update({ archived_at: new Date().toISOString() }).eq("id", id.data).eq("organization_id", orgId).select("id");
  if (error) return { error: dbError(error) };
  if (!data?.length) return { error: "Not found, or you don't have permission." };
  revalidatePath(`/o/${slug}/settings`);
  return { success: "Removed from the list (existing residents keep it)" };
}

export async function addCustomField(_prev: FormState, formData: FormData): Promise<FormState> {
  const slug = String(formData.get("slug"));
  const { supabase, orgId } = await orgFor(slug);
  if (!orgId) return { error: "Organization not found" };
  const parsed = z
    .object({
      label: z.string().trim().min(1, "Enter a field name").max(60),
      fieldType: z.enum(["text", "number", "date", "boolean", "select"]),
      options: z.string().max(1000).optional(),
    })
    .safeParse({ label: formData.get("label"), fieldType: formData.get("fieldType"), options: formData.get("options") ?? "" });
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const options = (parsed.data.options ?? "").split("\n").map((o) => o.trim()).filter(Boolean);
  if (parsed.data.fieldType === "select" && options.length < 2) return { error: "Give at least 2 options, one per line" };
  if (new Set(options.map((o) => o.toLowerCase())).size !== options.length) return { error: "Options must be different from each other" };

  const base = keyFromLabel(parsed.data.label);
  const { data: existing } = await supabase
    .from("custom_field_definitions").select("key").eq("organization_id", orgId).eq("entity", "resident");
  const used = new Set((existing ?? []).map((e) => e.key));
  let key = base;
  for (let n = 2; used.has(key); n++) key = `${base.slice(0, 36)}_${n}`;

  const { error } = await supabase.from("custom_field_definitions").insert({
    organization_id: orgId, entity: "resident", key, label: parsed.data.label, field_type: parsed.data.fieldType,
    options: parsed.data.fieldType === "select" ? options : [], required: formData.get("required") === "on", sort_order: used.size + 1,
  });
  if (error) return { error: dbError(error) };
  revalidatePath(`/o/${slug}/settings`);
  revalidatePath(`/o/${slug}/residents`, "layout");
  return { success: "Field added to the resident form" };
}

export async function archiveCustomField(_prev: FormState, formData: FormData): Promise<FormState> {
  const slug = String(formData.get("slug"));
  const { supabase, orgId } = await orgFor(slug);
  const id = z.string().uuid().safeParse(formData.get("id"));
  if (!orgId || !id.success) return { error: "Invalid request" };
  const { data, error } = await supabase
    .from("custom_field_definitions").update({ archived_at: new Date().toISOString() }).eq("id", id.data).eq("organization_id", orgId).select("id");
  if (error) return { error: dbError(error) };
  if (!data?.length) return { error: "Not found, or you don't have permission." };
  revalidatePath(`/o/${slug}/settings`);
  revalidatePath(`/o/${slug}/residents`, "layout");
  return { success: "Field removed from the form (existing values are kept)" };
}

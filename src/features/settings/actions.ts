"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { dbError } from "@/lib/db-error";
import { keyFromLabel } from "@/features/residents/custom-fields";
import { RESIDENT_PORTAL_FIELDS, RESIDENT_PORTAL_SECTIONS } from "@/features/residents/portal-fields";
import type { FormState } from "@/app/login/actions";

async function orgFor(slug: string) {
  const user = await requireUser();
  const supabase = await createClient();
  const { data: org } = await supabase.from("organizations").select("id").eq("slug", slug).maybeSingle();
  return { supabase, orgId: org?.id as string | undefined, user };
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

export async function saveResidentPortalPermissions(_prev: FormState, formData: FormData): Promise<FormState> {
  const slug = String(formData.get("slug") ?? "");
  const { supabase, orgId, user } = await orgFor(slug);
  if (!orgId) return { error: "Organization not found" };

  const { data: canManage, error: permissionError } = await supabase.rpc("has_permission", {
    org: orgId,
    perm: "org.manage",
  });
  if (permissionError) return { error: dbError(permissionError) };
  if (canManage !== true) return { error: "Not found, or you don't have permission." };

  const { data: customFields, error: fieldsError } = await supabase
    .from("custom_field_definitions")
    .select("key")
    .eq("organization_id", orgId)
    .eq("entity", "resident")
    .is("archived_at", null);
  if (fieldsError) return { error: dbError(fieldsError) };

  const allowedKeys = new Set([
    ...RESIDENT_PORTAL_FIELDS.map((field) => field.key),
    ...RESIDENT_PORTAL_SECTIONS.map((section) => section.key),
    ...(customFields ?? []).map((field) => `custom:${field.key}`),
  ]);
  const editableKeys = new Set([
    ...RESIDENT_PORTAL_FIELDS.filter((field) => field.residentEditable).map((field) => field.key),
    ...(customFields ?? []).map((field) => `custom:${field.key}`),
  ]);
  const submittedVisible = formData.getAll("visibleKeys");
  const submittedEditable = formData.getAll("editableKeys");
  if ([...submittedVisible, ...submittedEditable].some((key) => typeof key !== "string")) {
    return { error: "Invalid resident portal settings" };
  }

  const visible = new Set(submittedVisible.filter((key): key is string => typeof key === "string"));
  const editable = new Set(submittedEditable.filter((key): key is string => typeof key === "string"));
  if ([...visible, ...editable].some((key) => !allowedKeys.has(key))) {
    return { error: "The settings include an unknown resident field. Refresh and try again." };
  }
  if ([...editable].some((key) => !editableKeys.has(key))) {
    return { error: "A manager-managed field cannot be edited by residents." };
  }

  const rows = [...allowedKeys].map((field_key) => ({
    organization_id: orgId,
    field_key,
    visible: visible.has(field_key),
    editable: visible.has(field_key) && editable.has(field_key),
    updated_by: user.id,
  }));
  const { error } = await supabase
    .from("resident_portal_permissions")
    .upsert(rows, { onConflict: "organization_id,field_key" });
  if (error) return { error: dbError(error) };

  revalidatePath(`/o/${slug}/settings`);
  revalidatePath("/me");
  return { success: "Resident portal settings saved" };
}

export async function publishResidentAnnouncement(_prev: FormState, formData: FormData): Promise<FormState> {
  const slug = String(formData.get("slug") ?? "");
  const { supabase, orgId, user } = await orgFor(slug);
  if (!orgId) return { error: "Organization not found" };

  const canManage = await supabase.rpc("has_permission", { org: orgId, perm: "org.manage" });
  if (canManage.error) return { error: dbError(canManage.error) };
  if (canManage.data !== true) return { error: "Not found, or you don't have permission." };

  const announcement = z.object({
    title: z.string().trim().min(1, "Enter a title").max(120),
    body: z.string().trim().min(1, "Enter a message").max(5000),
  }).safeParse({
    title: formData.get("title"),
    body: formData.get("body"),
  });
  if (!announcement.success) return { error: announcement.error.issues[0].message };

  const { error } = await supabase.from("resident_announcements").insert({
    organization_id: orgId,
    title: announcement.data.title,
    body: announcement.data.body,
    created_by: user.id,
  });
  if (error) return { error: dbError(error) };

  revalidatePath(`/o/${slug}/settings`);
  revalidatePath("/me");
  return { success: "Announcement published" };
}

export async function archiveResidentAnnouncement(_prev: FormState, formData: FormData): Promise<FormState> {
  const slug = String(formData.get("slug") ?? "");
  const { supabase, orgId } = await orgFor(slug);
  const id = z.string().uuid().safeParse(formData.get("id"));
  if (!orgId || !id.success) return { error: "Invalid request" };

  const { data, error } = await supabase
    .from("resident_announcements")
    .update({ archived_at: new Date().toISOString() })
    .eq("id", id.data)
    .eq("organization_id", orgId)
    .is("archived_at", null)
    .select("id");
  if (error) return { error: dbError(error) };
  if (!data?.length) return { error: "Not found, or you don't have permission." };

  revalidatePath(`/o/${slug}/settings`);
  revalidatePath("/me");
  return { success: "Announcement removed" };
}

/** Name, city, currency and time zone of the organization. Each organization sets its own; nothing assumes one country. */
export async function updateOrganization(_prev: FormState, formData: FormData): Promise<FormState> {
  const slug = String(formData.get("slug"));
  const { supabase, orgId } = await orgFor(slug);
  if (!orgId) return { error: "Organization not found" };
  const name = z.string().trim().min(1, "Enter the organization name").max(80).safeParse(formData.get("name"));
  const city = z.string().trim().max(60).safeParse(formData.get("city") ?? "");
  const currency = z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, "Use a 3-letter currency code, for example INR or USD").safeParse(formData.get("currency"));
  const timezone = z.string().trim().min(1, "Choose a time zone").safeParse(formData.get("timezone"));
  const address = z.string().trim().max(200, "Address is too long (200 characters at most)").safeParse(formData.get("address") ?? "");
  const phone = z.string().trim().max(20, "Phone is too long").regex(/^[0-9+()\-\s]*$/, "Phone can have digits, spaces, + and - only").safeParse(formData.get("phone") ?? "");
  const upiId = z.string().trim().toLowerCase().max(80).regex(/^([a-z0-9._-]{2,64}@[a-z][a-z0-9]{1,31})?$/, "UPI ID looks like name@bank").safeParse(formData.get("upiId") ?? "");
  const receiptNote = z.string().trim().max(300, "Receipt note is too long (300 characters at most)").safeParse(formData.get("receiptNote") ?? "");
  if (!address.success) return { error: address.error.issues[0].message };
  if (!phone.success) return { error: phone.error.issues[0].message };
  if (!upiId.success) return { error: upiId.error.issues[0].message };
  if (!receiptNote.success) return { error: receiptNote.error.issues[0].message };
  if (!name.success) return { error: name.error.issues[0].message };
  if (!city.success) return { error: "City is too long" };
  if (!currency.success) return { error: currency.error.issues[0].message };
  if (!timezone.success) return { error: timezone.error.issues[0].message };
  try { new Intl.NumberFormat("en", { style: "currency", currency: currency.data }); } catch { return { error: "That currency code is not recognised" }; }
  try { new Intl.DateTimeFormat("en", { timeZone: timezone.data }); } catch { return { error: "That time zone is not recognised. Use a name like Asia/Kolkata or Europe/London" }; }

  const { error } = await supabase.from("organizations")
    .update({
      name: name.data, city: city.data || null, currency: currency.data, timezone: timezone.data,
      address: address.data || null, phone: phone.data || null, upi_id: upiId.data || null, receipt_note: receiptNote.data || null,
    }).eq("id", orgId);
  if (error) return { error: dbError(error) };
  revalidatePath(`/o/${slug}`, "layout");
  return { success: "Organization settings saved. Dates and amounts now follow them." };
}

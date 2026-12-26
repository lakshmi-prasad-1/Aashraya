"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { dbError } from "@/lib/db-error";
import { saveAttachment } from "@/lib/storage/attachments";
import { validateUploadedFile } from "@/lib/storage/validation";
import { parseAmount } from "@/features/fees/parse";
import { uuid } from "@/lib/validation";
import type { FormState } from "@/app/login/actions";
import { CATEGORIES, PRIORITIES } from "./constants";

const optionalUuid = uuid.nullable();
const refresh = (slug: string) => revalidatePath(`/o/${slug}`, "layout");

export async function createComplaint(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = String(formData.get("slug"));
  const building = uuid.safeParse(formData.get("buildingId"));
  const title = z.string().trim().min(1, "Give the complaint a short title").max(120, "Keep the title under 120 characters").safeParse(formData.get("title"));
  const description = z.string().trim().max(2000, "Keep the description under 2000 characters").safeParse(formData.get("description") ?? "");
  const category = z.enum(CATEGORIES.map((c) => c[0]) as [string, ...string[]]).safeParse(formData.get("category"));
  const priority = z.enum(PRIORITIES.map((p) => p[0]) as [string, ...string[]]).safeParse(formData.get("priority"));
  const resident = optionalUuid.safeParse(formData.get("residentId") || null);
  if (!building.success) return { error: "Choose a building" };
  if (!title.success) return { error: title.error.issues[0].message };
  if (!description.success) return { error: description.error.issues[0].message };
  if (!category.success || !priority.success || !resident.success) return { error: "Check the complaint details" };

  const photo = await validateUploadedFile(formData.get("photo"));
  if (photo && !photo.ok) return { error: photo.error };

  const supabase = await createClient();
  const { data: id, error } = await supabase.rpc("create_complaint", {
    p_building: building.data, p_title: title.data, p_description: description.data, p_category: category.data, p_priority: priority.data,
    p_resident: resident.data as string, p_room: null as unknown as string, p_area: null as unknown as string,
  });
  if (error || !id) return { error: error ? dbError(error) : "Could not save the complaint" };

  if (photo?.ok) {
    const { data: row } = await supabase.from("complaints").select("organization_id, building_id").eq("id", id).maybeSingle();
    if (row) {
      const saved = await saveAttachment({ supabase, orgId: row.organization_id, buildingId: row.building_id, entityType: "complaint", entityId: id, label: "Photo", file: photo });
      if (!saved.ok) { refresh(slug); return { success: `Complaint saved (photo upload failed: ${saved.error}).|${id}`, id }; }
    }
  }
  refresh(slug);
  return { success: `Complaint saved.|${id}`, id };
}

export async function setComplaintStatus(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = String(formData.get("slug"));
  const id = uuid.safeParse(formData.get("complaintId"));
  const status = z.enum(["open", "in_progress", "resolved", "closed"]).safeParse(formData.get("status"));
  const note = z.string().trim().max(500).safeParse(formData.get("note") ?? "");
  if (!id.success || !status.success || !note.success) return { error: "Invalid request" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_complaint_status", { p_complaint: id.data, p_status: status.data, p_note: note.data });
  if (error) return { error: dbError(error) };
  refresh(slug);
  return { success: "Status updated" };
}

export async function assignComplaint(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = String(formData.get("slug"));
  const id = uuid.safeParse(formData.get("complaintId"));
  const staff = optionalUuid.safeParse(formData.get("staffId") || null);
  if (!id.success || !staff.success) return { error: "Invalid request" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("assign_complaint", { p_complaint: id.data, p_staff: staff.data as string });
  if (error) return { error: dbError(error) };
  refresh(slug);
  return { success: staff.data ? "Assigned" : "Unassigned" };
}

export async function addComplaintComment(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = String(formData.get("slug"));
  const id = uuid.safeParse(formData.get("complaintId"));
  const note = z.string().trim().min(1, "Write a note first").max(1000, "Keep the note under 1000 characters").safeParse(formData.get("note"));
  if (!id.success) return { error: "Invalid request" };
  if (!note.success) return { error: note.error.issues[0].message };
  const supabase = await createClient();
  const { error } = await supabase.rpc("add_complaint_comment", { p_complaint: id.data, p_note: note.data });
  if (error) return { error: dbError(error) };
  refresh(slug);
  return { success: "Note added" };
}

export async function setComplaintCost(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = String(formData.get("slug"));
  const id = uuid.safeParse(formData.get("complaintId"));
  const amount = parseAmount(formData.get("amount"), false);
  const note = z.string().trim().max(300).safeParse(formData.get("note") ?? "");
  if (!id.success || !note.success) return { error: "Invalid request" };
  if (!amount.ok) return { error: amount.error };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_complaint_cost", { p_complaint: id.data, p_amount: amount.value, p_note: note.data });
  if (error) return { error: dbError(error) };
  refresh(slug);
  return { success: "Cost saved" };
}

export async function addComplaintPhoto(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = String(formData.get("slug"));
  const id = uuid.safeParse(formData.get("complaintId"));
  if (!id.success) return { error: "Invalid request" };
  const photo = await validateUploadedFile(formData.get("photo"));
  if (!photo) return { error: "Choose a photo or PDF" };
  if (!photo.ok) return { error: photo.error };
  const supabase = await createClient();
  const { data: row } = await supabase.from("complaints").select("organization_id, building_id").eq("id", id.data).maybeSingle();
  if (!row) return { error: "Not found, or you don't have permission." };
  const saved = await saveAttachment({ supabase, orgId: row.organization_id, buildingId: row.building_id, entityType: "complaint", entityId: id.data, label: "Photo", file: photo });
  if (!saved.ok) return { error: saved.error };
  refresh(slug);
  return { success: "Photo added" };
}

"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { dbError } from "@/lib/db-error";
import { saveAttachment } from "@/lib/storage/attachments";
import { validateUploadedFile } from "@/lib/storage/validation";
import { isoDate, uuid } from "@/lib/validation";
import type { FormState } from "@/app/login/actions";
import { parseCustomFields, type FieldDef } from "./custom-fields";

const optional = (max: number) => z.string().trim().max(max).optional().transform((v) => v || null);
const phone = z
  .string().trim().max(20).optional()
  .refine((v) => !v || /^[0-9+\-\s()]{6,20}$/.test(v), "Phone numbers can only have digits, +, - and spaces")
  .transform((v) => v || null);

const detailsSchema = z.object({
  fullName: z.string().trim().min(1, "Enter the resident's name").max(100),
  residentTypeId: uuid,
  phone,
  altPhone: phone,
  guardianName: optional(100),
  guardianPhone: phone,
  address: optional(300),
  notes: optional(500),
  joinDate: isoDate,
});

function readDetails(formData: FormData) {
  return detailsSchema.safeParse({
    fullName: formData.get("fullName"),
    residentTypeId: formData.get("residentTypeId"),
    phone: formData.get("phone") ?? "",
    altPhone: formData.get("altPhone") ?? "",
    guardianName: formData.get("guardianName") ?? "",
    guardianPhone: formData.get("guardianPhone") ?? "",
    address: formData.get("address") ?? "",
    notes: formData.get("notes") ?? "",
    joinDate: formData.get("joinDate"),
  });
}

async function loadFieldDefs(supabase: Awaited<ReturnType<typeof createClient>>, orgId: string): Promise<FieldDef[]> {
  const { data } = await supabase
    .from("custom_field_definitions").select("id, key, label, field_type, options, required")
    .eq("organization_id", orgId).eq("entity", "resident").is("archived_at", null).order("sort_order");
  return (data ?? []) as FieldDef[];
}

export async function createResident(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = String(formData.get("slug"));
  const buildingId = uuid.safeParse(formData.get("buildingId"));
  if (!buildingId.success) return { error: "Choose a building" };
  const details = readDetails(formData);
  if (!details.success) return { error: details.error.issues[0].message };

  const supabase = await createClient();
  const { data: building } = await supabase.from("buildings").select("id, organization_id").eq("id", buildingId.data).maybeSingle();
  if (!building) return { error: "Building not found" };

  const custom = parseCustomFields(formData, await loadFieldDefs(supabase, building.organization_id));
  if (!custom.ok) return { error: custom.error };

  const bedId = uuid.safeParse(formData.get("bedId") || undefined);
  const v = details.data;
  const { data: resident, error } = await supabase
    .from("residents")
    .insert({
      organization_id: building.organization_id, building_id: building.id, resident_type_id: v.residentTypeId,
      full_name: v.fullName, phone: v.phone, alt_phone: v.altPhone, guardian_name: v.guardianName,
      guardian_phone: v.guardianPhone, address: v.address, notes: v.notes, join_date: v.joinDate, custom: custom.values,
    })
    .select("id")
    .single();
  if (error || !resident) return { error: error ? dbError(error) : "Could not save the resident" };

  let notice = "";
  if (bedId.success) {
    const { error: stayError } = await supabase.rpc("check_in", { p_resident: resident.id, p_bed: bedId.data, p_start: v.joinDate });
    if (stayError) notice = `?notice=${encodeURIComponent(`Saved, but the bed could not be assigned: ${dbError(stayError)}`)}`;
  }
  // added from an enquiry: mark that enquiry as joined (a failure here must never lose the resident that was just saved)
  const enquiryId = uuid.safeParse(formData.get("enquiryId") || undefined);
  if (enquiryId.success) {
    const { error: linkError } = await supabase.rpc("link_enquiry_resident", { p_enquiry: enquiryId.data, p_resident: resident.id });
    if (linkError) console.error("could not link enquiry to resident", linkError.message);
    revalidatePath(`/o/${slug}/enquiries`);
  }
  revalidatePath(`/o/${slug}/residents`);
  redirect(`/o/${slug}/residents/${resident.id}${notice}`);
}

export async function updateResident(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = String(formData.get("slug"));
  const id = uuid.safeParse(formData.get("residentId"));
  if (!id.success) return { error: "Invalid resident" };
  const details = readDetails(formData);
  if (!details.success) return { error: details.error.issues[0].message };

  const supabase = await createClient();
  const { data: current } = await supabase.from("residents").select("id, organization_id").eq("id", id.data).maybeSingle();
  if (!current) return { error: "Resident not found" };
  const custom = parseCustomFields(formData, await loadFieldDefs(supabase, current.organization_id));
  if (!custom.ok) return { error: custom.error };

  const v = details.data;
  const { data, error } = await supabase
    .from("residents")
    .update({
      resident_type_id: v.residentTypeId, full_name: v.fullName, phone: v.phone, alt_phone: v.altPhone,
      guardian_name: v.guardianName, guardian_phone: v.guardianPhone, address: v.address, notes: v.notes,
      join_date: v.joinDate, custom: custom.values,
    })
    .eq("id", id.data)
    .select("id");
  if (error) return { error: dbError(error) };
  if (!data?.length) return { error: "Not found, or you don't have permission." };
  revalidatePath(`/o/${slug}/residents`, "layout");
  revalidatePath("/me");
  return { success: "Details saved" };
}

export async function checkInResident(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = String(formData.get("slug"));
  const parsed = z.object({ residentId: uuid, bedId: uuid, date: isoDate }).safeParse({
    residentId: formData.get("residentId"), bedId: formData.get("bedId"), date: formData.get("date"),
  });
  if (!parsed.success) return { error: "Choose a bed and a date" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("check_in", { p_resident: parsed.data.residentId, p_bed: parsed.data.bedId, p_start: parsed.data.date });
  if (error) return { error: dbError(error) };
  revalidatePath(`/o/${slug}/residents`, "layout");
  revalidatePath("/me");
  return { success: "Checked in" };
}

export async function transferResident(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = String(formData.get("slug"));
  const parsed = z.object({ residentId: uuid, bedId: uuid, date: isoDate }).safeParse({
    residentId: formData.get("residentId"), bedId: formData.get("bedId"), date: formData.get("date"),
  });
  if (!parsed.success) return { error: "Choose the new bed and the move date" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("transfer_bed", { p_resident: parsed.data.residentId, p_new_bed: parsed.data.bedId, p_date: parsed.data.date });
  if (error) return { error: dbError(error) };
  revalidatePath(`/o/${slug}/residents`, "layout");
  revalidatePath("/me");
  return { success: "Moved to the new bed" };
}

export async function reviewBedChangeRequest(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const parsed = z.object({
    id: uuid,
    slug: z.string().min(1),
    status: z.enum(["approved", "declined"]),
    managerNote: z.string().trim().max(1000),
  }).safeParse({
    id: formData.get("id"),
    slug: formData.get("slug"),
    status: formData.get("status"),
    managerNote: formData.get("managerNote") ?? "",
  });
  if (!parsed.success) return { error: "Invalid room change review." };

  const supabase = await createClient();
  const { data: org } = await supabase.from("organizations").select("id").eq("slug", parsed.data.slug).maybeSingle();
  if (!org) return { error: "Organization not found." };
  const { data, error } = await supabase
    .from("resident_bed_change_requests")
    .update({
      status: parsed.data.status,
      manager_note: parsed.data.managerNote || null,
      reviewed_by: user.id,
      reviewed_at: new Date().toISOString(),
    })
    .eq("id", parsed.data.id)
    .eq("organization_id", org.id)
    .eq("status", "pending")
    .select("id");
  if (error) return { error: dbError(error) };
  if (!data?.length) return { error: "Request not found, already reviewed, or you don't have permission." };

  revalidatePath(`/o/${parsed.data.slug}/requests`);
  revalidatePath("/me");
  return { success: `Room change request ${parsed.data.status}.` };
}

export async function checkOutResident(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = String(formData.get("slug"));
  const parsed = z
    .object({ residentId: uuid, date: isoDate, waive: z.boolean(), reason: z.string().trim().max(300) })
    .safeParse({
      residentId: formData.get("residentId"), date: formData.get("date"),
      waive: formData.get("waive") === "on", reason: String(formData.get("reason") ?? ""),
    });
  if (!parsed.success) return { error: "Enter the check-out date" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("check_out", {
    p_resident: parsed.data.residentId, p_date: parsed.data.date, p_waive_remaining: parsed.data.waive, p_reason: parsed.data.reason,
  });
  if (error) return { error: dbError(error) };

  // A resident who has left must not keep portal access to fees, receipts and complaints. This runs only after the
  // check_out function above succeeded (it enforces permission and building access); the profile is switched off the
  // same way "Disable login" does it, so it can be re-enabled from the resident page if ever needed.
  let loginNote = "";
  const admin = createAdminClient();
  const { data: link } = await admin.from("resident_logins").select("profile_id").eq("resident_id", parsed.data.residentId).maybeSingle();
  if (link) {
    const { error: disableError } = await admin.from("profiles").update({ status: "disabled" }).eq("id", link.profile_id);
    loginNote = disableError
      ? " The resident's portal login could not be switched off. Please disable it from the resident page."
      : " Their portal login was switched off.";
  }
  revalidatePath(`/o/${slug}/residents`, "layout");
  revalidatePath("/me");
  return { success: `Checked out.${loginNote}` };
}

export async function reactivateResident(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = String(formData.get("slug"));
  const id = uuid.safeParse(formData.get("residentId"));
  if (!id.success) return { error: "Invalid resident" };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("residents").update({ status: "active", left_on: null }).eq("id", id.data).eq("status", "left").select("id");
  if (error) return { error: dbError(error) };
  if (!data?.length) return { error: "Not found, or you don't have permission." };
  revalidatePath(`/o/${slug}/residents`, "layout");
  revalidatePath("/me");
  return { success: "Resident is active again. Assign a bed and fees to start a new stay." };
}

export async function addResidentDocument(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = String(formData.get("slug"));
  const residentId = uuid.safeParse(formData.get("residentId"));
  const docType = z.string().trim().min(1, "Choose a document type").max(60).safeParse(formData.get("docType"));
  if (!residentId.success) return { error: "Invalid resident" };
  if (!docType.success) return { error: docType.error.issues[0].message };

  const fileCheck = await validateUploadedFile(formData.get("file"));
  if (!fileCheck) return { error: "Choose a file to upload" };
  if (!fileCheck.ok) return { error: fileCheck.error };

  const supabase = await createClient();
  const { data: resident } = await supabase
    .from("residents")
    .select("id, organization_id, building_id")
    .eq("id", residentId.data)
    .maybeSingle();
  if (!resident) return { error: "Resident not found, or you don't have permission." };

  const saved = await saveAttachment({
    supabase,
    orgId: resident.organization_id,
    buildingId: resident.building_id,
    entityType: "resident_document",
    entityId: resident.id,
    label: docType.data,
    file: fileCheck,
  });
  if (!saved.ok) return { error: saved.error };

  revalidatePath(`/o/${slug}/residents/${resident.id}`);
  return { success: "Document uploaded" };
}

export async function archiveResidentDocument(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = String(formData.get("slug"));
  const attachmentId = uuid.safeParse(formData.get("attachmentId"));
  const residentId = uuid.safeParse(formData.get("residentId"));
  if (!attachmentId.success || !residentId.success) return { error: "Invalid request" };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("attachments")
    .update({ archived_at: new Date().toISOString() })
    .eq("id", attachmentId.data)
    .eq("entity_type", "resident_document")
    .eq("entity_id", residentId.data)
    .select("id");
  if (error) return { error: dbError(error) };
  if (!data?.length) return { error: "Not found, or you don't have permission." };

  revalidatePath(`/o/${slug}/residents/${residentId.data}`);
  return { success: "Document removed" };
}

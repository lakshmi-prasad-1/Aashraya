"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { dbError } from "@/lib/db-error";
import { uuid } from "@/lib/validation";
import { deletePhotoFile, processPhoto, savePhoto } from "@/lib/photos/resident-photo";
import type { FormState } from "@/app/login/actions";

export async function saveResidentPhoto(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const id = uuid.safeParse(formData.get("residentId"));
  if (!id.success) return { error: "Invalid resident" };
  const photo = await processPhoto(formData.get("photo"));
  if (!photo) return { error: "Choose a photo first." };
  if (!photo.ok) return { error: photo.error };
  const problem = await savePhoto(await createClient(), id.data, photo.image);
  if (problem) return { error: problem };
  revalidatePath(`/o/${String(formData.get("slug"))}/residents`, "layout");
  return { success: "Photo saved" };
}

export async function removeResidentPhoto(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const id = uuid.safeParse(formData.get("residentId"));
  if (!id.success) return { error: "Invalid resident" };
  const supabase = await createClient();
  const { data, error } = await supabase.from("residents").update({ photo_updated_at: null }).eq("id", id.data).select("id");
  if (error) return { error: dbError(error) };
  if (!data?.length) return { error: "You do not have permission to change this photo." };
  await deletePhotoFile(id.data);
  revalidatePath(`/o/${String(formData.get("slug"))}/residents`, "layout");
  return { success: "Photo removed" };
}

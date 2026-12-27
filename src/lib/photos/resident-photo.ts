import "server-only";
import sharp from "sharp";
import { createAdminClient } from "@/lib/supabase/admin";
import type { createClient } from "@/lib/supabase/server";
import { matchesMagicBytes } from "@/lib/storage/validation";
import { dbError } from "@/lib/db-error";
import { PHOTO_MAX_BYTES, PHOTO_SIDE } from "./photo-url";

const BUCKET = "resident-photos";
const MIN_SIDE = 64;
const pathFor = (residentId: string) => `${residentId}.webp`;

export type ProcessedPhoto = { ok: true; image: Buffer } | { ok: false; error: string };

/**
 * Checks an uploaded photo and turns it into the one format the app keeps: a small square WebP. Re-encoding also removes
 * everything hidden in a phone photo (such as the place where it was taken). Null when no file was chosen.
 */
export async function processPhoto(entry: FormDataEntryValue | null): Promise<ProcessedPhoto | null> {
  if (!entry || typeof entry === "string" || entry.size === 0) return null;
  if (entry.size > PHOTO_MAX_BYTES) return { ok: false, error: "The photo must be 4 MB or smaller." };
  const mime = entry.type;
  if (mime !== "image/png" && mime !== "image/jpeg" && mime !== "image/webp") return { ok: false, error: "Use a JPG, PNG or WebP photo." };
  const bytes = new Uint8Array(await entry.arrayBuffer());
  if (!matchesMagicBytes(bytes, mime)) return { ok: false, error: "The file contents do not match its file type." };
  try {
    const photo = sharp(bytes, { limitInputPixels: 40_000_000, failOn: "error" }).rotate();
    const meta = await photo.metadata();
    if (!meta.width || !meta.height || Math.min(meta.width, meta.height) < MIN_SIDE) return { ok: false, error: `The photo is too small. Use one that is at least ${MIN_SIDE} pixels wide and tall.` };
    return { ok: true, image: await photo.resize({ width: PHOTO_SIDE, height: PHOTO_SIDE, fit: "cover" }).webp({ quality: 82 }).toBuffer() };
  } catch {
    return { ok: false, error: "That photo could not be read. Try saving it again as a JPG." };
  }
}

type UserClient = Awaited<ReturnType<typeof createClient>>;

/** Permission first (the database refuses anyone who may not change this resident), then the picture itself. */
export async function savePhoto(supabase: UserClient, residentId: string, image: Buffer): Promise<string | null> {
  const { data: before } = await supabase.from("residents").select("photo_updated_at").eq("id", residentId).maybeSingle();
  const { data, error } = await supabase.from("residents").update({ photo_updated_at: new Date().toISOString() }).eq("id", residentId).select("id");
  if (error) return dbError(error);
  if (!data?.length) return "You do not have permission to change this photo.";
  const { error: storageError } = await createAdminClient().storage.from(BUCKET).upload(pathFor(residentId), image, { contentType: "image/webp", upsert: true });
  if (storageError) {
    console.error("resident photo could not be stored", storageError);
    await supabase.from("residents").update({ photo_updated_at: before?.photo_updated_at ?? null }).eq("id", residentId);
    return "Could not save the photo. Please try again.";
  }
  return null;
}

/** Removes the file only. Callers check permission first. */
export async function deletePhotoFile(residentId: string): Promise<void> {
  const { error } = await createAdminClient().storage.from(BUCKET).remove([pathFor(residentId)]);
  if (error) console.error("resident photo file could not be removed", error);
}

export async function readPhoto(residentId: string): Promise<Buffer | null> {
  const { data, error } = await createAdminClient().storage.from(BUCKET).download(pathFor(residentId));
  return error || !data ? null : Buffer.from(await data.arrayBuffer());
}

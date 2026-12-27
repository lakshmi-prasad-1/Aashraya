import "server-only";
import sharp from "sharp";
import { createAdminClient } from "@/lib/supabase/admin";
import { matchesMagicBytes, MAX_ATTACHMENT_BYTES } from "@/lib/storage/validation";

const BUCKET = "payment-qr";
const pathFor = (version: string) => `${version}.jpg`;

/** Checks an uploaded QR picture and turns it into one safe format, large enough to scan. Null when no file was chosen. */
export async function processQr(entry: FormDataEntryValue | null): Promise<{ ok: true; jpg: Buffer } | { ok: false; error: string } | null> {
  if (!entry || typeof entry === "string" || entry.size === 0) return null;
  if (entry.size > MAX_ATTACHMENT_BYTES) return { ok: false, error: "The picture must be 5 MB or smaller." };
  const mime = entry.type;
  if (mime !== "image/png" && mime !== "image/jpeg" && mime !== "image/webp") return { ok: false, error: "Use a PNG, JPG or WebP picture of the QR code." };
  const bytes = new Uint8Array(await entry.arrayBuffer());
  if (!matchesMagicBytes(bytes, mime)) return { ok: false, error: "The file contents do not match its file type." };
  try {
    const image = sharp(bytes, { limitInputPixels: 40_000_000, failOn: "error" }).rotate();
    const meta = await image.metadata();
    if (!meta.width || !meta.height || Math.min(meta.width, meta.height) < 150) return { ok: false, error: "The picture is too small to scan. Use one that is at least 150 pixels wide." };
    const jpg = await image.flatten({ background: "#ffffff" }).resize({ width: 1200, height: 1600, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 90, chromaSubsampling: "4:4:4" }).toBuffer();
    return { ok: true, jpg };
  } catch {
    return { ok: false, error: "That picture could not be read. Try another one." };
  }
}

/** Every picture gets its own name, so an old one can never be shown in place of a new one. */
export async function storeQr(version: string, jpg: Buffer): Promise<boolean> {
  const { error } = await createAdminClient().storage.from(BUCKET).upload(pathFor(version), jpg, { contentType: "image/jpeg", upsert: false });
  return !error;
}
export async function deleteQr(version: string): Promise<void> {
  await createAdminClient().storage.from(BUCKET).remove([pathFor(version)]);
}
export async function readQr(version: string): Promise<Buffer | null> {
  const { data, error } = await createAdminClient().storage.from(BUCKET).download(pathFor(version));
  return error || !data ? null : Buffer.from(await data.arrayBuffer());
}

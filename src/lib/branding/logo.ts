import "server-only";
import sharp from "sharp";
import { createAdminClient } from "@/lib/supabase/admin";
import { matchesMagicBytes } from "@/lib/storage/validation";
import { LOGO_MAX_UPLOAD_BYTES, type LogoKind } from "./logo-url";

const BUCKET = "logos";
/** The longest side of the stored picture. A logo is shown small, so this is plenty and keeps every page light. */
const MAX_SIDE = 512;
const MIN_SIDE = 48;

const pathFor = (kind: LogoKind, id: string) => `${kind}/${id}.png`;

export type ProcessedLogo = { ok: true; png: Buffer } | { ok: false; error: string };

/**
 * Checks an uploaded picture and turns it into the one format the app keeps: a PNG no larger than 512 px, with its
 * shape and any transparent background unchanged. Only photo formats are accepted (not SVG, which can carry scripts).
 */
export async function processLogo(entry: FormDataEntryValue | null): Promise<ProcessedLogo | null> {
  if (!entry || typeof entry === "string" || entry.size === 0) return null;
  if (entry.size > LOGO_MAX_UPLOAD_BYTES) return { ok: false, error: "The picture must be 2 MB or smaller." };
  const mime = entry.type;
  if (mime !== "image/png" && mime !== "image/jpeg" && mime !== "image/webp") return { ok: false, error: "Use a PNG, JPG or WebP picture." };
  const bytes = new Uint8Array(await entry.arrayBuffer());
  if (!matchesMagicBytes(bytes, mime)) return { ok: false, error: "The file contents do not match its file type." };

  try {
    const image = sharp(bytes, { limitInputPixels: 40_000_000, failOn: "error" }).rotate();
    const meta = await image.metadata();
    if (!meta.width || !meta.height || Math.max(meta.width, meta.height) < MIN_SIDE) {
      return { ok: false, error: `The picture is too small. Use one that is at least ${MIN_SIDE} pixels wide or tall.` };
    }
    const png = await image.resize({ width: MAX_SIDE, height: MAX_SIDE, fit: "inside", withoutEnlargement: true }).png({ compressionLevel: 9 }).toBuffer();
    return { ok: true, png };
  } catch {
    return { ok: false, error: "That picture could not be read. Try saving it again as a PNG or JPG." };
  }
}

/** Stores the processed picture, replacing any earlier one. Uses the server's own access: callers check permission first. */
export async function storeLogo(kind: LogoKind, id: string, png: Buffer): Promise<boolean> {
  const { error } = await createAdminClient().storage.from(BUCKET).upload(pathFor(kind, id), png, { contentType: "image/png", upsert: true });
  return !error;
}

export async function deleteLogoFile(kind: LogoKind, id: string): Promise<void> {
  await createAdminClient().storage.from(BUCKET).remove([pathFor(kind, id)]);
}

/** The stored PNG, or null when there is none. */
export async function readLogo(kind: LogoKind, id: string): Promise<Buffer | null> {
  const { data, error } = await createAdminClient().storage.from(BUCKET).download(pathFor(kind, id));
  if (error || !data) return null;
  return Buffer.from(await data.arrayBuffer());
}

/** The logo a document should carry: the building's own if it has one, otherwise the organization's, otherwise none. */
export async function readLogoFor(org: { id: string; at: string | null | undefined }, building?: { id: string; at: string | null | undefined } | null): Promise<Buffer | null> {
  const own = building?.at ? await readLogo("building", building.id) : null;
  if (own) return own;
  return org.at ? readLogo("org", org.id) : null;
}

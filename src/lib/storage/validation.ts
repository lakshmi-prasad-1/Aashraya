export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024; // 5 MB

export const ALLOWED_ATTACHMENT_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
] as const;

export type AllowedMimeType = (typeof ALLOWED_ATTACHMENT_MIME_TYPES)[number];

export const MIME_EXTENSION: Record<AllowedMimeType, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};

export function isAllowedMimeType(mime: string): mime is AllowedMimeType {
  return (ALLOWED_ATTACHMENT_MIME_TYPES as readonly string[]).includes(mime);
}

/** Verifies magic bytes match the declared MIME type so renamed executables or HTML cannot masquerade as images/PDFs. */
export function matchesMagicBytes(bytes: Uint8Array, mime: AllowedMimeType): boolean {
  if (bytes.length < 4) return false;
  switch (mime) {
    case "application/pdf":
      return bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46; // %PDF
    case "image/png":
      return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47; // \x89PNG
    case "image/jpeg":
      return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    case "image/webp":
      return (
        bytes.length >= 12 &&
        bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && // RIFF
        bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50 // WEBP
      );
  }
}

export function sanitizeFileName(name: string): string {
  const cleaned = name.trim().replace(/[^a-zA-Z0-9._-]+/g, "_").slice(0, 120);
  return cleaned || "file";
}

export type ValidatedFile =
  | { ok: true; mime: AllowedMimeType; bytes: Uint8Array; fileName: string; size: number }
  | { ok: false; error: string };

/** Reads and validates a FormData File entry (size, MIME type, and magic bytes). Returns null if no file was chosen. */
export async function validateUploadedFile(entry: FormDataEntryValue | null): Promise<ValidatedFile | null> {
  if (!entry || typeof entry === "string" || entry.size === 0) return null;
  if (entry.size > MAX_ATTACHMENT_BYTES) {
    return { ok: false, error: "File must be 5 MB or smaller." };
  }
  const mime = entry.type;
  if (!isAllowedMimeType(mime)) {
    return { ok: false, error: "Only JPG, PNG, WebP images and PDF files are allowed." };
  }
  const buffer = new Uint8Array(await entry.arrayBuffer());
  if (buffer.byteLength === 0 || buffer.byteLength > MAX_ATTACHMENT_BYTES) {
    return { ok: false, error: "File must be 5 MB or smaller." };
  }
  if (!matchesMagicBytes(buffer, mime)) {
    return { ok: false, error: "The file contents do not match its file type." };
  }
  return {
    ok: true,
    mime,
    bytes: buffer,
    fileName: sanitizeFileName(entry.name),
    size: buffer.byteLength,
  };
}

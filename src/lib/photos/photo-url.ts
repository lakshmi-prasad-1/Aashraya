/** Resident photos: the parts that are safe anywhere (pages and client components). Storage is in resident-photo.ts. */
export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const PHOTO_MAX_BYTES = 4 * 1024 * 1024;
/** The stored photo is a square of this many pixels. */
export const PHOTO_SIDE = 400;

/** The address of a resident's photo, or null when there is none. A new photo changes the address, so it shows at once. */
export function photoSrc(residentId: string, updatedAt: string | null | undefined): string | null {
  const version = updatedAt ? new Date(updatedAt).getTime() : NaN;
  return Number.isFinite(version) ? `/photo/resident/${residentId}?v=${version}` : null;
}

/** "Asha Rao" becomes "AR": shown when there is no photo. */
export function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => Array.from(p)[0].toUpperCase()).join("");
}

/**
 * Logos for an organization and for its buildings. This file holds only the parts that are safe anywhere (pages,
 * client components); the parts that touch storage are in `logo.ts`.
 */
export type LogoKind = "org" | "building";

export const LOGO_MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
export const LOGO_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;

/**
 * The address of a logo picture, or null when none has been set. `uploadedAt` is the row's `logo_updated_at`: a new
 * upload changes it, which changes the address, so the new picture shows at once while an unchanged one stays cached.
 */
export function logoSrc(kind: LogoKind, id: string | null | undefined, uploadedAt: string | null | undefined): string | null {
  if (!id || !uploadedAt) return null;
  const version = new Date(uploadedAt).getTime();
  return Number.isFinite(version) ? `/logo/${kind}/${id}?v=${version}` : null;
}

/** A building's logo if it has one, otherwise the organization's. */
export function logoFor(org: { id: string; at: string | null | undefined }, building?: { id: string; at: string | null | undefined } | null): string | null {
  return (building ? logoSrc("building", building.id, building.at) : null) ?? logoSrc("org", org.id, org.at);
}

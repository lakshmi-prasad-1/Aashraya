import { z } from "zod";

export const LIMITS = { floors: 100, roomsPerFloor: 500, bedsPerRoom: 100, label: 40 } as const;

export type BedStyle = "letters" | "numbers";

/** A, B, … Z, AA, AB, … (spreadsheet-style) */
export function letterLabel(index: number): string {
  let n = index;
  let s = "";
  do {
    s = String.fromCharCode(65 + (n % 26)) + s;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return s;
}

export function bedLabel(index: number, style: BedStyle): string {
  return style === "letters" ? letterLabel(index) : String(index + 1);
}

/** The first `count` bed labels in the chosen style, e.g. ["A","B","C"]. */
export function bedLabels(count: number, style: BedStyle): string[] {
  return Array.from({ length: Math.max(0, count) }, (_, i) => bedLabel(i, style));
}

/**
 * Next `count` bed labels that are not already used in the room (case-insensitive),
 * continuing the style: existing A,B + 2 more -> C,D.
 */
export function nextBedLabels(existing: string[], count: number, style: BedStyle): string[] {
  const used = new Set(existing.map((l) => l.trim().toLowerCase()));
  const out: string[] = [];
  for (let i = 0; out.length < count && i < 100_000; i++) {
    const candidate = bedLabel(i, style);
    if (!used.has(candidate.toLowerCase())) out.push(candidate);
  }
  return out;
}

/** Default room number for the n-th room (1-based) on the floor at `floorIndex` (0-based): 101, 102 … 201, 202 … */
export function defaultRoomLabel(floorIndex: number, n: number): string {
  return String((floorIndex + 1) * 100 + n);
}

/**
 * Next room labels for a floor, continuing after the highest numeric label that already exists
 * on that floor (or starting at the floor's default if none).
 */
export function nextRoomLabels(existing: string[], floorIndex: number, count: number): string[] {
  const used = new Set(existing.map((l) => l.trim().toLowerCase()));
  const nums = existing.map((l) => Number(l)).filter((n) => Number.isInteger(n) && n > 0);
  let next = nums.length > 0 ? Math.max(...nums) + 1 : (floorIndex + 1) * 100 + 1;
  const out: string[] = [];
  while (out.length < count) {
    const label = String(next++);
    if (!used.has(label.toLowerCase())) out.push(label);
  }
  return out;
}

export function floorNameFor(index: number): string {
  if (index === 0) return "Ground floor";
  const n = index;
  const suffix = n % 100 >= 11 && n % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th";
  return `${n}${suffix} floor`;
}

// ---- Layout payload (what the wizard sends and the database function receives) ------------------------------

const label = z.string().trim().min(1, "Names can't be empty").max(LIMITS.label, `Names can be at most ${LIMITS.label} characters`);

export const layoutSchema = z.object({
  floors: z
    .array(
      z.object({
        label,
        rooms: z
          .array(
            z.object({
              label,
              category_id: z.string().uuid().nullable().optional(),
              beds: z.array(label).max(LIMITS.bedsPerRoom, `A room can have at most ${LIMITS.bedsPerRoom} beds`),
            }),
          )
          .max(LIMITS.roomsPerFloor, `A floor can have at most ${LIMITS.roomsPerFloor} rooms`),
      }),
    )
    .max(LIMITS.floors, `A building can have at most ${LIMITS.floors} floors`),
});

export type Layout = z.infer<typeof layoutSchema>;

/** Returns a human message for the first duplicate found, or null. Floors are unique per building, rooms per building, beds per room. */
export function findDuplicate(layout: Layout): string | null {
  const floors = new Set<string>();
  const rooms = new Set<string>();
  for (const f of layout.floors) {
    const fk = f.label.toLowerCase();
    if (floors.has(fk)) return `Floor name "${f.label}" is used twice`;
    floors.add(fk);
    for (const r of f.rooms) {
      const rk = r.label.toLowerCase();
      if (rooms.has(rk)) return `Room "${r.label}" is used twice in this building`;
      rooms.add(rk);
      const beds = new Set<string>();
      for (const b of r.beds) {
        const bk = b.toLowerCase();
        if (beds.has(bk)) return `Bed "${b}" is used twice in room ${r.label}`;
        beds.add(bk);
      }
    }
  }
  return null;
}

export function layoutTotals(layout: Layout) {
  const rooms = layout.floors.reduce((s, f) => s + f.rooms.length, 0);
  const beds = layout.floors.reduce((s, f) => s + f.rooms.reduce((t, r) => t + r.beds.length, 0), 0);
  return { floors: layout.floors.length, rooms, beds };
}

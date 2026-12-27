type One<T> = T | T[] | null | undefined;
const first = <T,>(v: One<T>): T | null => (Array.isArray(v) ? v[0] ?? null : v ?? null);

/** "Room 101 · Bed A" from a bed embedded as beds(label, rooms(label)). */
export function bedLabel(bed: One<{ label: string; rooms: One<{ label: string }> }>): string {
  const b = first(bed);
  return `Room ${first(b?.rooms)?.label ?? "?"} · Bed ${b?.label ?? "?"}`;
}

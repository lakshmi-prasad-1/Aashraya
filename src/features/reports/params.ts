import { z } from "zod";
import { parseDay } from "@/lib/format";

export type RawReportParams = { report?: string; building?: string; from?: string; to?: string };

/** Turns untrusted query-string values into a safe range and building. A building id is only used if the caller can see it. */
export function readReportParams(raw: RawReportParams, today: string, buildingIds: string[]) {
  const monthStart = `${today.slice(0, 7)}-01`;
  let from = parseDay(raw.from, monthStart);
  let to = parseDay(raw.to, today);
  if (from > to) [from, to] = [to, from];
  const b = z.string().uuid().safeParse(raw.building);
  const building = b.success && buildingIds.includes(b.data) ? b.data : null;
  return { from, to, building };
}

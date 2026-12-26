import { z } from "zod";

export const uuid = z.string().uuid();

/** True when `text` is a real calendar date written as YYYY-MM-DD (2027-02-31 is not). */
export function isValidIsoDate(text: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

/** A calendar date as YYYY-MM-DD that round-trips (rejects 2027-02-31 and the like). */
export const isoDate = z.string().refine(isValidIsoDate, "Enter a valid date");

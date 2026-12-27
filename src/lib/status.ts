import type { Tone } from "@/components/kit";
import type { DueStatus } from "@/lib/format";

/**
 * The one place that decides which tone a status gets. Pages pass these to <Badge tone={...}>.
 * Rule: green (good) means done or paid only. Normal or in-progress states are neutral or brand (dark neutral).
 * Amber (warn) means needs attention soon, red (bad) means overdue, urgent or failed.
 */

export const COMPLAINT_STATUS_TONE: Record<string, Tone> = {
  open: "warn", assigned: "brand", in_progress: "brand", resolved: "good", closed: "neutral",
};
export const COMPLAINT_STATUS_LABEL: Record<string, string> = {
  open: "Open", assigned: "Assigned", in_progress: "In progress", resolved: "Resolved", closed: "Closed",
};

/** Normal priority is neutral everywhere, so only high and urgent draw the eye. */
export const PRIORITY_TONE: Record<string, Tone> = {
  low: "neutral", normal: "neutral", high: "warn", urgent: "bad",
};

/** Rent due states (see dueStatus in format.ts). */
export const DUE_STATUS_TONE: Record<DueStatus, Tone> = {
  paid: "good", partial: "warn", overdue: "bad", pending: "neutral",
};
export const DUE_STATUS_LABEL: Record<DueStatus, string> = {
  paid: "Paid", partial: "Part paid", overdue: "Overdue", pending: "Not yet due",
};

/** A bed as shown in room and building views. */
export const BED_STATE_TONE: Record<string, Tone> = {
  occupied: "brand", vacant: "neutral", maintenance: "warn", blocked: "neutral", unavailable: "warn",
};
export const BED_STATE_LABEL: Record<string, string> = {
  occupied: "Occupied", vacant: "Vacant", maintenance: "Maintenance", blocked: "Blocked", unavailable: "Unavailable",
};
/** Alias kept short for pages that only need the tone. */
export const BED_STATE = BED_STATE_TONE;

/** Room change requests and other approve or decline flows. */
export const REQUEST_STATUS_TONE: Record<string, Tone> = {
  pending: "warn", approved: "good", declined: "bad",
};

/** Payments a resident sent for checking. */
export const SUBMISSION_TONE: Record<string, Tone> = {
  pending: "warn", approved: "good", rejected: "bad", withdrawn: "neutral",
};

/** A resident is either staying or has left. */
export const RESIDENT_STATE_TONE: Record<string, Tone> = { staying: "brand", left: "neutral" };

/** Organizations, team logins and other records that can be switched off. */
export const ACTIVE_STATUS_TONE: Record<string, Tone> = { active: "brand", suspended: "bad", disabled: "bad", inactive: "neutral" };

/** Looks a tone up, falling back to neutral for statuses the map does not know. */
export function toneOf(map: Record<string, Tone>, key: string | null | undefined): Tone {
  return (key && map[key]) || "neutral";
}

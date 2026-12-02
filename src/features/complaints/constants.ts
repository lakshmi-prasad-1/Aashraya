export const CATEGORIES = [
  ["plumbing", "Plumbing / water"], ["electrical", "Electrical"], ["cleaning", "Cleaning"], ["food", "Food"], ["internet", "Internet"],
  ["furniture", "Furniture / room"], ["noise", "Noise / behaviour"], ["security", "Security"], ["other", "Other"],
] as const;
export const PRIORITIES = [["low", "Low"], ["normal", "Normal"], ["high", "High"], ["urgent", "Urgent"]] as const;
export const STATUS_LABEL: Record<string, string> = {
  open: "Open", assigned: "Assigned", in_progress: "In progress", resolved: "Resolved", closed: "Closed",
};
export const STATUS_TONE: Record<string, "neutral" | "brand" | "good" | "warn" | "bad"> = {
  open: "warn", assigned: "brand", in_progress: "brand", resolved: "good", closed: "neutral",
};
export const PRIORITY_TONE: Record<string, "neutral" | "brand" | "good" | "warn" | "bad"> = {
  low: "neutral", normal: "neutral", high: "warn", urgent: "bad",
};
/** Moves offered in the UI for each status (the database enforces the same rules). */
export const NEXT_STATUS: Record<string, string[]> = {
  open: ["in_progress", "resolved", "closed"],
  assigned: ["in_progress", "resolved", "closed"],
  in_progress: ["resolved"],
  resolved: ["closed", "in_progress"],
  closed: ["open"],
};

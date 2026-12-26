export const CATEGORIES = [
  ["plumbing", "Plumbing / water"], ["electrical", "Electrical"], ["cleaning", "Cleaning"], ["food", "Food"], ["internet", "Internet"],
  ["furniture", "Furniture / room"], ["noise", "Noise / behaviour"], ["security", "Security"], ["other", "Other"],
] as const;
export const PRIORITIES = [["low", "Low"], ["normal", "Normal"], ["high", "High"], ["urgent", "Urgent"]] as const;
export const NEXT_STATUS: Record<string, string[]> = {
  open: ["in_progress", "resolved", "closed"],
  assigned: ["in_progress", "resolved", "closed"],
  in_progress: ["resolved"],
  resolved: ["closed", "in_progress"],
  closed: ["open"],
};

export const ENQUIRY_SOURCES = [
  ["walk_in", "Walk-in"],
  ["phone", "Phone call"],
  ["website", "Website"],
  ["referral", "Referral"],
  ["social", "Social media"],
  ["broker", "Broker"],
  ["other", "Other"],
] as const;

export const ENQUIRY_STATUSES = [
  ["new", "New"],
  ["contacted", "Contacted"],
  ["visit_scheduled", "Visit planned"],
  ["visited", "Visited"],
  ["booked", "Booked"],
  ["joined", "Joined"],
  ["lost", "Lost"],
] as const;

export const ENQUIRY_STATUS_LABEL: Record<string, string> = Object.fromEntries(ENQUIRY_STATUSES);
export const ENQUIRY_SOURCE_LABEL: Record<string, string> = Object.fromEntries(ENQUIRY_SOURCES);

export const UTILITY_KINDS = [
  ["electricity", "Electricity"],
  ["water", "Water"],
  ["internet", "Internet"],
  ["gas", "Gas"],
  ["other", "Other"],
] as const;

export const UTILITY_KIND_LABEL: Record<string, string> = Object.fromEntries(UTILITY_KINDS);

export type PortalFieldType = "text" | "number" | "date" | "boolean" | "select" | "textarea";

export type ResidentPortalField = {
  key: string;
  label?: string | null;
  type: PortalFieldType;
  value: string | number | boolean | null;
  editable: boolean;
  required: boolean;
  options?: string[];
};

export const RESIDENT_PORTAL_FIELDS = [
  { key: "full_name", label: "Full name", type: "text", defaultVisible: true, residentEditable: true },
  { key: "resident_code", label: "Resident code", type: "text", defaultVisible: true, residentEditable: false },
  { key: "phone", label: "Phone number", type: "text", defaultVisible: true, residentEditable: true },
  { key: "alt_phone", label: "Alternate phone", type: "text", defaultVisible: true, residentEditable: true },
  { key: "guardian_name", label: "Guardian / emergency contact", type: "text", defaultVisible: true, residentEditable: true },
  { key: "guardian_phone", label: "Guardian phone", type: "text", defaultVisible: true, residentEditable: true },
  { key: "address", label: "Home address", type: "textarea", defaultVisible: true, residentEditable: true },
  { key: "notes", label: "Notes", type: "textarea", defaultVisible: false, residentEditable: true },
  { key: "join_date", label: "Joining date", type: "date", defaultVisible: true, residentEditable: false },
  { key: "status", label: "Resident status", type: "text", defaultVisible: true, residentEditable: false },
  { key: "left_on", label: "Left on", type: "date", defaultVisible: true, residentEditable: false },
  { key: "resident_type", label: "Resident type", type: "text", defaultVisible: true, residentEditable: false },
  { key: "building", label: "Building", type: "text", defaultVisible: true, residentEditable: false },
  { key: "room", label: "Room", type: "text", defaultVisible: true, residentEditable: false },
  { key: "bed", label: "Bed", type: "text", defaultVisible: true, residentEditable: false },
] as const;

export const RESIDENT_PORTAL_SECTIONS = [
  { key: "section:fees", label: "Fees and balances", defaultVisible: true },
  { key: "section:payments", label: "Payment history", defaultVisible: true },
  { key: "section:complaints", label: "Complaints and maintenance", defaultVisible: true },
  { key: "section:documents", label: "Resident documents", defaultVisible: false },
  { key: "section:announcements", label: "Notices and announcements", defaultVisible: true },
  { key: "section:mess", label: "Food menu", defaultVisible: true },
  { key: "section:bed_changes", label: "Room/bed change requests", defaultVisible: true },
] as const;

export const RESIDENT_EDITABLE_FIELD_KEYS = RESIDENT_PORTAL_FIELDS
  .filter((field) => field.residentEditable)
  .map((field) => field.key);

export function residentPortalFieldLabel(key: string, customLabel?: string | null): string {
  if (key.startsWith("custom:")) return customLabel ?? key.slice("custom:".length);
  return RESIDENT_PORTAL_FIELDS.find((field) => field.key === key)?.label ?? key;
}

export function readResidentPortalForm(formData: FormData): Record<string, string> {
  const values: Record<string, string> = {};
  for (const [name, value] of formData.entries()) {
    if (!name.startsWith("field:") || typeof value !== "string") continue;
    const key = name.slice("field:".length);
    if (key) values[key] = value;
  }
  return values;
}

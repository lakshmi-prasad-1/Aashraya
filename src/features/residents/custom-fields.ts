export type FieldType = "text" | "number" | "date" | "boolean" | "select";

export type FieldDef = {
  id: string;
  key: string;
  label: string;
  field_type: FieldType;
  options: unknown; // jsonb array of strings
  required: boolean;
};

export const FIELD_TYPE_LABEL: Record<FieldType, string> = {
  text: "Text", number: "Number", date: "Date", boolean: "Yes / No", select: "Choose from a list",
};

export const fieldOptions = (d: FieldDef): string[] =>
  Array.isArray(d.options) ? d.options.filter((o): o is string => typeof o === "string") : [];

/** "Company name" -> "company_name" (must match the database rule ^[a-z][a-z0-9_]{0,39}$) */
export function keyFromLabel(label: string): string {
  const base = label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 36);
  return /^[a-z]/.test(base) ? base : `f_${base}`.slice(0, 40);
}

/**
 * Reads the owner-defined fields (named cf_<key>) from a submitted form and validates them against the definitions.
 * Server-side only is trusted: the browser can send anything.
 */
export function parseCustomFields(
  formData: FormData,
  defs: FieldDef[],
): { ok: true; values: Record<string, string | number | boolean> } | { ok: false; error: string } {
  const values: Record<string, string | number | boolean> = {};

  for (const d of defs) {
    const raw = formData.get(`cf_${d.key}`);
    const text = typeof raw === "string" ? raw.trim() : "";

    if (d.field_type === "boolean") {
      const checked = raw === "on" || raw === "true";
      if (d.required && !checked) return { ok: false, error: `${d.label} is required` };
      if (checked) values[d.key] = true;
      continue;
    }

    if (text === "") {
      if (d.required) return { ok: false, error: `${d.label} is required` };
      continue;
    }

    switch (d.field_type) {
      case "number": {
        const n = Number(text);
        if (!Number.isFinite(n)) return { ok: false, error: `${d.label} must be a number` };
        values[d.key] = n;
        break;
      }
      case "date":
        if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || Number.isNaN(Date.parse(text))) return { ok: false, error: `${d.label} must be a valid date` };
        values[d.key] = text;
        break;
      case "select":
        if (!fieldOptions(d).includes(text)) return { ok: false, error: `${d.label}: choose one of the listed options` };
        values[d.key] = text;
        break;
      default:
        if (text.length > 500) return { ok: false, error: `${d.label} is too long` };
        values[d.key] = text;
    }
  }
  return { ok: true, values };
}

import { Field, PhoneField, Select } from "@/components/ui";
import { fieldOptions, type FieldDef } from "./custom-fields";

export type ResidentDefaults = {
  fullName?: string; residentTypeId?: string; phone?: string | null; altPhone?: string | null;
  guardianName?: string | null; guardianPhone?: string | null; address?: string | null; notes?: string | null;
  joinDate?: string; custom?: Record<string, unknown>;
};

export type ResidentTypeOption = { id: string; name: string; includes_stay: boolean; includes_food: boolean };

/** Core resident fields (shared by the add and edit forms). */
export function ResidentFields({ types, defaults = {}, today }: { types: ResidentTypeOption[]; defaults?: ResidentDefaults; today: string }) {
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Full name" name="fullName" required defaultValue={defaults.fullName ?? ""} maxLength={100} />
        <Select label="Resident type" name="residentTypeId" defaultValue={defaults.residentTypeId ?? types[0]?.id}>
          {types.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name} ({[t.includes_stay ? "bed" : null, t.includes_food ? "food" : null].filter(Boolean).join(" + ")})
            </option>
          ))}
        </Select>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <PhoneField label="Phone" name="phone" optional defaultValue={defaults.phone ?? ""} />
        <PhoneField label="Alternate phone" name="altPhone" optional defaultValue={defaults.altPhone ?? ""} />
        <Field label="Joining date" name="joinDate" type="date" required defaultValue={defaults.joinDate ?? today} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Guardian / emergency contact name" name="guardianName" defaultValue={defaults.guardianName ?? ""} />
        <PhoneField label="Guardian / emergency phone" name="guardianPhone" optional defaultValue={defaults.guardianPhone ?? ""} />
      </div>
      <Field label="Home address" name="address" defaultValue={defaults.address ?? ""} />
      <Field label="Notes" name="notes" defaultValue={defaults.notes ?? ""} />
    </>
  );
}

/** The owner-defined extra fields. */
export function CustomFieldInputs({ defs, values = {} }: { defs: FieldDef[]; values?: Record<string, unknown> }) {
  if (defs.length === 0) return null;
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {defs.map((d) => {
        const name = `cf_${d.key}`;
        const current = values[d.key];
        if (d.field_type === "boolean") {
          return (
            <label key={d.id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" name={name} defaultChecked={current === true} /> {d.label}{d.required ? " *" : ""}
            </label>
          );
        }
        if (d.field_type === "select") {
          return (
            <Select key={d.id} label={`${d.label}${d.required ? " *" : ""}`} name={name} defaultValue={typeof current === "string" ? current : ""}>
              <option value="">Choose…</option>
              {fieldOptions(d).map((o) => <option key={o} value={o}>{o}</option>)}
            </Select>
          );
        }
        return (
          <Field
            key={d.id}
            label={`${d.label}${d.required ? " *" : ""}`}
            name={name}
            type={d.field_type === "number" ? "number" : d.field_type === "date" ? "date" : "text"}
            step={d.field_type === "number" ? "any" : undefined}
            defaultValue={current === undefined || current === null ? "" : String(current)}
          />
        );
      })}
    </div>
  );
}

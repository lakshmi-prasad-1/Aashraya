"use client";

import { Card } from "@/components/kit";
import { ActionForm, Field, Select, SubmitButton } from "@/components/ui";
import { formatDate } from "@/lib/format";
import { residentPortalFieldLabel, type ResidentPortalField } from "@/features/residents/portal-fields";
import { updateMyProfile } from "@/features/portal/actions";

function fieldValue(field: ResidentPortalField): string {
  if (field.value === null) return "";
  if (typeof field.value === "boolean") return field.value ? "true" : "false";
  return String(field.value);
}

function displayValue(field: ResidentPortalField): string {
  if (field.value === null || field.value === "") return "Not provided";
  if (field.type === "boolean") return field.value === true ? "Yes" : "No";
  if (field.type === "date" && typeof field.value === "string") return formatDate(field.value);
  return String(field.value);
}

function ProfileInput({ field }: { field: ResidentPortalField }) {
  const name = `field:${field.key}`;
  const label = residentPortalFieldLabel(field.key, field.label);
  const value = fieldValue(field);

  if (field.type === "boolean") {
    return (
      <label className="flex min-h-11 items-center gap-2 text-sm text-zinc-700">
        <input type="hidden" name={name} value="false" />
        <input type="checkbox" name={name} value="true" defaultChecked={field.value === true} required={field.required} />
        {label}
      </label>
    );
  }

  if (field.type === "select") {
    return (
      <Select label={label} optional={!field.required} name={name} defaultValue={value} required={field.required}>
        <option value="">Choose…</option>
        {(field.options ?? []).map((option) => <option key={option} value={option}>{option}</option>)}
      </Select>
    );
  }

  if (field.type === "textarea") {
    return (
      <label className="block text-sm">
        <span className="mb-2 flex flex-wrap items-baseline gap-x-1.5 font-medium text-zinc-700">{label}{field.required ? null : <span className="text-xs font-normal text-zinc-500">(optional)</span>}</span>
        <textarea name={name} defaultValue={value} maxLength={field.key === "address" ? 300 : 500} required={field.required}
          className="min-h-24 w-full border bg-white px-3.5 py-3 text-base sm:text-sm" />
      </label>
    );
  }

  return (
    <Field
      label={label}
      optional={!field.required}
      name={name}
      type={field.type === "number" || field.type === "date" ? field.type : "text"}
      inputMode={field.key === "phone" || field.key === "alt_phone" || field.key === "guardian_phone" ? "tel" : undefined}
      defaultValue={value}
      required={field.required}
      maxLength={field.key === "full_name" ? 100 : field.type === "text" ? 500 : undefined}
    />
  );
}

export function MyProfile({ fields }: { fields: ResidentPortalField[] }) {
  const editableFields = fields.filter((field) => field.editable);

  return (
    <Card className="mt-7">
      <div>
        <h2 id="my-profile-heading" className="font-display text-xl font-medium tracking-tight text-zinc-900">My details</h2>
        <p className="mt-1 text-sm text-zinc-600">These come from your resident record.</p>
      </div>

      {fields.length > 0 ? (
        <dl className="mt-5 grid gap-x-6 gap-y-4 sm:grid-cols-2">
          {fields.map((field) => {
            const label = residentPortalFieldLabel(field.key, field.label);
            return (
            <div key={field.key} className={field.type === "textarea" ? "sm:col-span-2" : ""}>
              <dt className="text-sm font-medium text-zinc-600">{label}</dt>
              <dd className="mt-1 whitespace-pre-wrap break-words text-sm text-zinc-900">{displayValue(field)}</dd>
            </div>
            );
          })}
        </dl>
      ) : (
        <p className="mt-4 rounded-lg bg-zinc-50 px-3 py-3 text-sm text-zinc-600">
          Your property has not shared profile fields yet. Please contact the property team if you need help.
        </p>
      )}

      {editableFields.length > 0 ? (
        <details className="mt-5 border-t border-zinc-100 pt-4">
          <summary className="inline-flex min-h-10 cursor-pointer list-none items-center rounded-lg border border-zinc-300 bg-white px-3 text-sm font-semibold text-zinc-700 hover:bg-zinc-50 [&::-webkit-details-marker]:hidden">Edit details</summary>
          <ActionForm action={updateMyProfile} className="mt-4 space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              {editableFields.map((field) => <ProfileInput key={field.key} field={field} />)}
            </div>
            <SubmitButton pendingText="Saving profile…">Save changes</SubmitButton>
          </ActionForm>
        </details>
      ) : null}
    </Card>
  );
}

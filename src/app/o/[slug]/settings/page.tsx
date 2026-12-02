import { redirect } from "next/navigation";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { ActionForm, Field, Select, SmallButton, SubmitButton } from "@/components/ui";
import { addCustomField, addResidentType, archiveCustomField, archiveResidentType } from "@/features/settings/actions";
import { FIELD_TYPE_LABEL, fieldOptions, type FieldDef, type FieldType } from "@/features/residents/custom-fields";

export default async function SettingsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { org, can } = await getOrgContext(slug);
  if (!(await can("org.manage"))) redirect(`/o/${slug}`);
  const supabase = await createClient();

  const [types, fields] = await Promise.all([
    supabase.from("resident_types").select("id, name, includes_stay, includes_food").eq("organization_id", org.id).is("archived_at", null).order("sort_order"),
    supabase.from("custom_field_definitions").select("id, key, label, field_type, options, required").eq("organization_id", org.id).eq("entity", "resident").is("archived_at", null).order("sort_order"),
  ]);

  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>

      <section className="mt-6 rounded-xl border border-zinc-200 bg-white shadow-card p-4">
        <h2 className="text-base font-semibold">Resident types</h2>
        <p className="mb-3 text-sm text-zinc-600">
          Decide who gets what. A &ldquo;Food only&rdquo; person never needs a bed; a &ldquo;Stay only&rdquo; person is simply never charged a food fee unless you assign one.
        </p>
        <ul className="divide-y divide-zinc-100">
          {(types.data ?? []).map((t) => (
            <li key={t.id} className="flex flex-wrap items-center gap-3 py-2">
              <span className="min-w-40 font-medium">{t.name}</span>
              <span className="text-sm text-zinc-500">{[t.includes_stay ? "Accommodation" : null, t.includes_food ? "Food" : null].filter(Boolean).join(" + ")}</span>
              <ActionForm action={archiveResidentType} hidden={{ slug, id: t.id }} className="ml-auto">
                <SmallButton danger confirm={`Remove "${t.name}" from the list? Existing residents keep it.`}>Remove</SmallButton>
              </ActionForm>
            </li>
          ))}
        </ul>
        <ActionForm action={addResidentType} hidden={{ slug }} className="mt-3 flex flex-wrap items-end gap-3 border-t border-zinc-100 pt-3">
          <Field label="New type name" name="name" required placeholder="e.g. Staff quarters" />
          <label className="flex items-center gap-1.5 pb-2 text-sm"><input type="checkbox" name="includesStay" defaultChecked /> Accommodation</label>
          <label className="flex items-center gap-1.5 pb-2 text-sm"><input type="checkbox" name="includesFood" /> Food</label>
          <SubmitButton>Add type</SubmitButton>
        </ActionForm>
      </section>

      <section className="mt-6 rounded-xl border border-zinc-200 bg-white shadow-card p-4">
        <h2 className="text-base font-semibold">Resident form: your own fields</h2>
        <p className="mb-3 text-sm text-zinc-600">
          Name, phone, guardian and address are always there. Add anything else you need to keep, such as company, course, blood group or ID number.
        </p>
        <ul className="divide-y divide-zinc-100">
          {(fields.data ?? []).length === 0 ? <li className="py-2 text-sm text-zinc-400">No extra fields yet.</li> : null}
          {((fields.data ?? []) as FieldDef[]).map((f) => (
            <li key={f.id} className="flex flex-wrap items-center gap-3 py-2">
              <span className="min-w-40 font-medium">{f.label}{f.required ? <span className="text-red-600"> *</span> : null}</span>
              <span className="text-sm text-zinc-500">
                {FIELD_TYPE_LABEL[f.field_type as FieldType]}
                {f.field_type === "select" ? `: ${fieldOptions(f).join(", ")}` : ""}
              </span>
              <ActionForm action={archiveCustomField} hidden={{ slug, id: f.id }} className="ml-auto">
                <SmallButton danger confirm={`Remove "${f.label}" from the form? Values already saved are kept.`}>Remove</SmallButton>
              </ActionForm>
            </li>
          ))}
        </ul>
        <ActionForm action={addCustomField} hidden={{ slug }} className="mt-3 space-y-3 border-t border-zinc-100 pt-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Field name" name="label" required placeholder="e.g. Company name" />
            <Select label="Kind of answer" name="fieldType" defaultValue="text">
              {Object.entries(FIELD_TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
            <label className="flex items-end gap-1.5 pb-2 text-sm"><input type="checkbox" name="required" /> Required</label>
          </div>
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-zinc-700">Options (only for &ldquo;Choose from a list&rdquo;, one per line)</span>
            <textarea name="options" rows={3} className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-base" />
          </label>
          <SubmitButton>Add field</SubmitButton>
        </ActionForm>
      </section>
    </>
  );
}

import { redirect } from "next/navigation";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { dbError } from "@/lib/db-error";
import { ActionForm, Field, Select, SmallButton, SubmitButton } from "@/components/ui";
import { formatTimestamp } from "@/lib/format";
import { addCustomField, addResidentType, archiveCustomField, archiveResidentAnnouncement, archiveResidentType, publishResidentAnnouncement, saveResidentPortalPermissions } from "@/features/settings/actions";
import { FIELD_TYPE_LABEL, fieldOptions, type FieldDef, type FieldType } from "@/features/residents/custom-fields";
import { RESIDENT_PORTAL_FIELDS, RESIDENT_PORTAL_SECTIONS } from "@/features/residents/portal-fields";

export default async function SettingsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { org, can } = await getOrgContext(slug);
  if (!(await can("org.manage"))) redirect(`/o/${slug}`);
  const supabase = await createClient();

  const [types, fields, portalPermissions, announcements] = await Promise.all([
    supabase.from("resident_types").select("id, name, includes_stay, includes_food").eq("organization_id", org.id).is("archived_at", null).order("sort_order"),
    supabase.from("custom_field_definitions").select("id, key, label, field_type, options, required").eq("organization_id", org.id).eq("entity", "resident").is("archived_at", null).order("sort_order"),
    supabase.from("resident_portal_permissions").select("field_key, visible, editable").eq("organization_id", org.id),
    supabase.from("resident_announcements").select("id, title, body, created_at").eq("organization_id", org.id).is("archived_at", null).order("created_at", { ascending: false }),
  ]);
  if (portalPermissions.error) {
    return <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800">Could not load resident portal settings: {dbError(portalPermissions.error)}</p>;
  }
  if (announcements.error) {
    return <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800">Could not load resident announcements: {dbError(announcements.error)}</p>;
  }
  const portalPermissionByKey = new Map((portalPermissions.data ?? []).map((p) => [p.field_key, p]));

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

      <section className="mt-6 rounded-xl border border-zinc-200 bg-white p-4 shadow-card">
        <h2 className="text-base font-semibold">Resident portal access</h2>
        <p className="mb-4 text-sm text-zinc-600">
          Choose which resident details and sections are shared. Editable profile changes are saved to the resident&apos;s existing record.
          Resident code, status, dates, type and accommodation changes remain manager-managed. Hiding a field also disables resident edits for it.
        </p>
        <ActionForm action={saveResidentPortalPermissions} hidden={{ slug }} className="space-y-5">
          <div>
            <h3 className="mb-2 text-sm font-semibold text-zinc-800">Profile fields</h3>
            <div className="divide-y divide-zinc-100 rounded-xl border border-zinc-200">
              {RESIDENT_PORTAL_FIELDS.map((field) => {
                const saved = portalPermissionByKey.get(field.key);
                return (
                  <div key={field.key} className="grid gap-3 px-3 py-3 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center">
                    <div>
                      <p className="text-sm font-medium text-zinc-800">{field.label}</p>
                      <p className="text-xs text-zinc-500">{field.residentEditable ? "Resident profile field" : "Managed by the property team"}</p>
                    </div>
                    <label className="flex items-center gap-2 text-sm text-zinc-700">
                      <input type="checkbox" name="visibleKeys" value={field.key} defaultChecked={saved?.visible ?? field.defaultVisible} />
                      Visible to resident
                    </label>
                    <label className="flex items-center gap-2 text-sm text-zinc-700">
                      <input
                        type="checkbox"
                        name="editableKeys"
                        value={field.key}
                        defaultChecked={field.residentEditable && (saved?.editable ?? false)}
                        disabled={!field.residentEditable}
                      />
                      Editable by resident
                    </label>
                  </div>
                );
              })}
              {((fields.data ?? []) as FieldDef[]).map((field) => {
                const key = `custom:${field.key}`;
                const saved = portalPermissionByKey.get(key);
                return (
                  <div key={field.id} className="grid gap-3 px-3 py-3 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center">
                    <div>
                      <p className="text-sm font-medium text-zinc-800">{field.label}</p>
                      <p className="text-xs text-zinc-500">{FIELD_TYPE_LABEL[field.field_type as FieldType]} custom field</p>
                    </div>
                    <label className="flex items-center gap-2 text-sm text-zinc-700">
                      <input type="checkbox" name="visibleKeys" value={key} defaultChecked={saved?.visible ?? false} />
                      Visible to resident
                    </label>
                    <label className="flex items-center gap-2 text-sm text-zinc-700">
                      <input type="checkbox" name="editableKeys" value={key} defaultChecked={saved?.editable ?? false} />
                      Editable by resident
                    </label>
                  </div>
                );
              })}
            </div>
          </div>

          <div>
            <h3 className="mb-2 text-sm font-semibold text-zinc-800">Portal sections</h3>
            <div className="divide-y divide-zinc-100 rounded-xl border border-zinc-200">
              {RESIDENT_PORTAL_SECTIONS.map((section) => (
                <label key={section.key} className="flex min-h-12 items-center justify-between gap-3 px-3 py-2 text-sm">
                  <span className="font-medium text-zinc-800">{section.label}</span>
                  <span className="flex items-center gap-2 text-zinc-600">
                    <input
                      type="checkbox"
                      name="visibleKeys"
                      value={section.key}
                      defaultChecked={portalPermissionByKey.get(section.key)?.visible ?? section.defaultVisible}
                    />
                    Visible to resident
                  </span>
                </label>
              ))}
            </div>
          </div>

          <SubmitButton pendingText="Saving settings…">Save resident portal settings</SubmitButton>
        </ActionForm>
      </section>

      <section className="mt-6 rounded-xl border border-zinc-200 bg-white p-4 shadow-card">
        <h2 className="text-base font-semibold">Resident notices</h2>
        <p className="mb-3 text-sm text-zinc-600">Publish property-wide updates for residents. Notices appear in the resident portal while the notices section is enabled.</p>
        <ul className="divide-y divide-zinc-100">
          {(announcements.data ?? []).length === 0 ? <li className="py-2 text-sm text-zinc-400">No active notices.</li> : null}
          {(announcements.data ?? []).map((announcement) => (
            <li key={announcement.id} className="flex flex-wrap items-start gap-3 py-3">
              <div className="min-w-0 flex-1">
                <p className="font-medium">{announcement.title}</p>
                <p className="mt-1 whitespace-pre-wrap text-sm text-zinc-600">{announcement.body}</p>
                <p className="mt-1 text-xs text-zinc-400">{formatTimestamp(announcement.created_at)}</p>
              </div>
              <ActionForm action={archiveResidentAnnouncement} hidden={{ slug, id: announcement.id }}>
                <SmallButton danger confirm={`Remove the notice "${announcement.title}" from the resident portal?`}>Remove</SmallButton>
              </ActionForm>
            </li>
          ))}
        </ul>
        <ActionForm action={publishResidentAnnouncement} hidden={{ slug }} className="mt-3 space-y-3 border-t border-zinc-100 pt-3">
          <Field label="Notice title" name="title" required maxLength={120} placeholder="e.g. Water maintenance on Friday" />
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-zinc-700">Message</span>
            <textarea name="body" required maxLength={5000} rows={4} className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-base" />
          </label>
          <SubmitButton>Publish notice</SubmitButton>
        </ActionForm>
      </section>
    </>
  );
}

import { redirect } from "next/navigation";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { ActionForm, Field, Select, SmallButton, SubmitButton } from "@/components/ui";
import { Card, PageHeader } from "@/components/kit";
import { formatTimestamp } from "@/lib/format";
import { addCustomField, addResidentType, updateOrganization, archiveCustomField, archiveResidentAnnouncement, archiveResidentType, publishResidentAnnouncement, saveResidentPortalPermissions } from "@/features/settings/actions";
import { FIELD_TYPE_LABEL, fieldOptions, type FieldDef, type FieldType } from "@/features/residents/custom-fields";
import { RESIDENT_PORTAL_FIELDS, RESIDENT_PORTAL_SECTIONS } from "@/features/residents/portal-fields";

export const metadata = { title: "Settings" };

const h2 = "font-display text-xl font-medium text-zinc-900";
const hint = "mb-4 mt-1 text-sm text-zinc-600";
const textarea = "w-full border bg-white px-3 py-2 text-base";
const check = "flex min-h-10 items-center gap-2 text-sm text-zinc-700";

export default async function SettingsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { org, can } = await getOrgContext(slug);
  if (!(await can("org.manage"))) redirect(`/o/${slug}`);
  const supabase = await createClient();

  const [orgRow, types, fields, portalPermissions, announcements] = await Promise.all([
    supabase.from("organizations").select("name, city, currency, timezone, address, phone, upi_id, receipt_note").eq("id", org.id).single(),
    supabase.from("resident_types").select("id, name, includes_stay, includes_food").eq("organization_id", org.id).is("archived_at", null).order("sort_order"),
    supabase.from("custom_field_definitions").select("id, key, label, field_type, options, required").eq("organization_id", org.id).eq("entity", "resident").is("archived_at", null).order("sort_order"),
    supabase.from("resident_portal_permissions").select("field_key, visible, editable").eq("organization_id", org.id),
    supabase.from("resident_announcements").select("id, title, body, created_at").eq("organization_id", org.id).is("archived_at", null).order("created_at", { ascending: false }),
  ]);
  if (orgRow.error || portalPermissions.error || announcements.error || types.error || fields.error) {
    console.error("settings page: could not load settings", types.error ?? fields.error ?? portalPermissions.error ?? announcements.error);
    return <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800">Could not load settings. Please refresh.</p>;
  }
  const portalPermissionByKey = new Map((portalPermissions.data ?? []).map((p) => [p.field_key, p]));

  return (
    <>
      <PageHeader title="Settings" />

      <div className="space-y-6">
      <Card>
        <h2 className={h2}>Organization</h2>
        <p className={hint}>Currency and time zone decide how amounts are shown and what today is for due dates. <a className="font-medium text-blue-700 underline" href={`/o/${slug}/billing`}>How rent is billed is set under Billing rules.</a></p>
        <ActionForm action={updateOrganization} hidden={{ slug }} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Name" name="name" defaultValue={orgRow.data?.name ?? org.name} required />
            <Field label="City" name="city" optional defaultValue={orgRow.data?.city ?? ""} />
            <Field label="Currency" name="currency" list="currency-codes" defaultValue={orgRow.data?.currency ?? org.currency} required hint="3-letter code, for example INR, USD, AED." />
            <Field label="Time zone" name="timezone" list="time-zones" defaultValue={orgRow.data?.timezone ?? org.timezone} required hint="For example Asia/Kolkata." />
          </div>
          <div className="grid gap-3 border-t border-zinc-100 pt-3 sm:grid-cols-2">
            <Field label="Address on receipts" name="address" optional defaultValue={orgRow.data?.address ?? ""} />
            <Field label="Phone on receipts" name="phone" type="tel" optional defaultValue={orgRow.data?.phone ?? ""} />
            <Field label="UPI ID to receive rent" name="upiId" optional defaultValue={orgRow.data?.upi_id ?? ""} placeholder="name@bank" hint="Printed on receipts so residents know where to pay." />
            <label className="block text-sm">
              <span className="mb-2 flex flex-wrap items-baseline gap-x-1.5 font-medium text-zinc-700">Note at the bottom of receipts <span className="text-xs font-normal text-zinc-500">(optional)</span></span>
              <textarea name="receiptNote" rows={3} maxLength={300} defaultValue={orgRow.data?.receipt_note ?? ""} className={textarea} />
            </label>
          </div>
          <datalist id="currency-codes">{["INR", "USD", "AED", "GBP", "EUR", "SGD", "AUD", "CAD", "NPR", "LKR", "BDT"].map((c) => <option key={c} value={c} />)}</datalist>
          <datalist id="time-zones">{["Asia/Kolkata", "Asia/Dubai", "Asia/Kathmandu", "Asia/Colombo", "Asia/Dhaka", "Asia/Singapore", "Europe/London", "America/New_York", "America/Los_Angeles", "Australia/Sydney"].map((z) => <option key={z} value={z} />)}</datalist>
          <SubmitButton pendingText="Saving…">Save organization</SubmitButton>
        </ActionForm>
      </Card>

      <Card>
        <h2 className={h2}>Resident types</h2>
        <p className={hint}>Types decide whether a resident gets a bed, food, or both.</p>
        <ul className="divide-y divide-zinc-100">
          {(types.data ?? []).map((t) => (
            <li key={t.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
              <span className="min-w-40 font-medium text-zinc-900">{t.name}</span>
              <span className="text-sm text-zinc-600">{[t.includes_stay ? "Bed" : null, t.includes_food ? "Food" : null].filter(Boolean).join(" + ")}</span>
              <ActionForm action={archiveResidentType} hidden={{ slug, id: t.id }} className="ml-auto">
                <SmallButton danger confirm={`Remove "${t.name}" from the list? Existing residents keep it.`}>Remove</SmallButton>
              </ActionForm>
            </li>
          ))}
        </ul>
        <ActionForm action={addResidentType} hidden={{ slug }} className="mt-4 space-y-3 border-t border-zinc-100 pt-4">
          <div className="max-w-sm"><Field label="New type name" name="name" required placeholder="e.g. Staff quarters" /></div>
          <div className="flex flex-wrap gap-x-6">
            <label className={check}><input type="checkbox" name="includesStay" defaultChecked /> Bed</label>
            <label className={check}><input type="checkbox" name="includesFood" /> Food</label>
          </div>
          <SubmitButton>Add type</SubmitButton>
        </ActionForm>
      </Card>

      <Card>
        <h2 className={h2}>Resident fields</h2>
        <p className={hint}>
          Name, phone, guardian and address are always there. Add anything else you need to keep, such as company, course, blood group or ID number.
        </p>
        <ul className="divide-y divide-zinc-100">
          {(fields.data ?? []).length === 0 ? <li className="py-2 text-sm text-zinc-600">No extra fields yet.</li> : null}
          {((fields.data ?? []) as FieldDef[]).map((f) => (
            <li key={f.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
              <span className="min-w-40 font-medium text-zinc-900">{f.label}{f.required ? <span className="ml-2 text-sm font-normal text-zinc-600">Required</span> : null}</span>
              <span className="text-sm text-zinc-600">
                {FIELD_TYPE_LABEL[f.field_type as FieldType]}
                {f.field_type === "select" ? `: ${fieldOptions(f).join(", ")}` : ""}
              </span>
              <ActionForm action={archiveCustomField} hidden={{ slug, id: f.id }} className="ml-auto">
                <SmallButton danger confirm={`Remove "${f.label}" from the form? Values already saved are kept.`}>Remove</SmallButton>
              </ActionForm>
            </li>
          ))}
        </ul>
        <ActionForm action={addCustomField} hidden={{ slug }} className="mt-4 space-y-3 border-t border-zinc-100 pt-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Field name" name="label" required placeholder="e.g. Company name" />
            <Select label="Kind of answer" name="fieldType" defaultValue="text">
              {Object.entries(FIELD_TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </div>
          <label className={check}><input type="checkbox" name="required" /> Required</label>
          <label className="block text-sm">
            <span className="mb-2 flex flex-wrap items-baseline gap-x-1.5 font-medium text-zinc-700">Options <span className="text-xs font-normal text-zinc-500">(optional)</span></span>
            <textarea name="options" rows={3} className={textarea} aria-describedby="options-hint" />
            <span id="options-hint" className="mt-2 block text-xs text-zinc-600">Only for Choose from a list. One option per line.</span>
          </label>
          <SubmitButton>Add field</SubmitButton>
        </ActionForm>
      </Card>

      <Card>
        <h2 className={h2}>Resident login visibility</h2>
        <p className={hint}>Choose what residents can see and edit in their login.</p>
        <ActionForm action={saveResidentPortalPermissions} hidden={{ slug }} className="space-y-5">
          <div>
            <h3 className="mb-2 text-sm font-medium text-zinc-900">Profile fields</h3>
            <div className="divide-y divide-zinc-100 rounded-lg border border-zinc-200">
              {RESIDENT_PORTAL_FIELDS.map((field) => {
                const saved = portalPermissionByKey.get(field.key);
                return (
                  <div key={field.key} className="grid gap-3 px-3 py-3 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center">
                    <div>
                      <p className="text-sm font-medium text-zinc-800">{field.label}</p>
                      <p className="text-sm text-zinc-600">{field.residentEditable ? "Resident profile field" : "Managed by the property team"}</p>
                    </div>
                    <label className={check}>
                      <input type="checkbox" name="visibleKeys" value={field.key} defaultChecked={saved?.visible ?? field.defaultVisible} />
                      Visible to resident
                    </label>
                    <label className={check}>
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
                      <p className="text-sm text-zinc-600">{FIELD_TYPE_LABEL[field.field_type as FieldType]} field you added</p>
                    </div>
                    <label className={check}>
                      <input type="checkbox" name="visibleKeys" value={key} defaultChecked={saved?.visible ?? false} />
                      Visible to resident
                    </label>
                    <label className={check}>
                      <input type="checkbox" name="editableKeys" value={key} defaultChecked={saved?.editable ?? false} />
                      Editable by resident
                    </label>
                  </div>
                );
              })}
            </div>
          </div>

          <div>
            <h3 className="mb-2 text-sm font-medium text-zinc-900">Sections</h3>
            <div className="divide-y divide-zinc-100 rounded-lg border border-zinc-200">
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

          <SubmitButton pendingText="Saving…">Save visibility</SubmitButton>
        </ActionForm>
      </Card>

      <Card>
        <h2 className={h2}>Notices</h2>
        <p className={hint}>Notices show in the resident login while the Notices section is visible.</p>
        <ul className="divide-y divide-zinc-100">
          {(announcements.data ?? []).length === 0 ? <li className="py-2 text-sm text-zinc-600">No active notices.</li> : null}
          {(announcements.data ?? []).map((announcement) => (
            <li key={announcement.id} className="flex flex-wrap items-start gap-3 py-3">
              <div className="min-w-0 flex-1">
                <p className="font-medium text-zinc-900">{announcement.title}</p>
                <p className="mt-1 whitespace-pre-wrap text-sm text-zinc-700">{announcement.body}</p>
                <p className="mt-1 text-sm text-zinc-600">{formatTimestamp(announcement.created_at, org.timezone)}</p>
              </div>
              <ActionForm action={archiveResidentAnnouncement} hidden={{ slug, id: announcement.id }}>
                <SmallButton danger confirm={`Remove the notice "${announcement.title}" from the resident portal?`}>Remove</SmallButton>
              </ActionForm>
            </li>
          ))}
        </ul>
        <ActionForm action={publishResidentAnnouncement} hidden={{ slug }} className="mt-4 space-y-3 border-t border-zinc-100 pt-4">
          <Field label="Notice title" name="title" required maxLength={120} placeholder="e.g. Water maintenance on Friday" />
          <label className="block text-sm">
            <span className="mb-2 block font-medium text-zinc-700">Message</span>
            <textarea name="body" required maxLength={5000} rows={4} className={textarea} />
          </label>
          <SubmitButton>Add notice</SubmitButton>
        </ActionForm>
      </Card>
      </div>
    </>
  );
}

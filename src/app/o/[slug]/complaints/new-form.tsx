"use client";

import Link from "next/link";
import { useState } from "react";
import { createComplaint } from "@/features/complaints/actions";
import { CATEGORIES, PRIORITIES } from "@/features/complaints/constants";
import { FileField } from "@/components/file-input";
import { Field, FormMessage, PendingProvider, Select, SubmitButton, useActionForm } from "@/components/ui";

const RESIDENT_LIMIT = 300;

type Resident = { id: string; full_name: string; code: string | null; building_id: string };

export function NewComplaintForm({ slug, buildings, residents, residentsCapped = false }: { slug: string; buildings: { id: string; name: string }[]; residents: Resident[]; residentsCapped?: boolean }) {
  const { state, pending, formProps } = useActionForm(createComplaint);
  const [building, setBuilding] = useState(buildings[0]?.id ?? "");
  const complaintId = state?.success ? state.success.split("|")[1] : null;
  const message = state?.success ? { success: state.success.split("|")[0] } : state;

  return (
    <PendingProvider pending={pending}>
      <form {...formProps} className="space-y-4">
        <input type="hidden" name="slug" value={slug} />
        <FormMessage state={message} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Select label="Building" name="buildingId" value={building} onChange={(e) => setBuilding(e.target.value)} required>
            {buildings.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </Select>
          <Select label="Raised by" optional name="residentId" defaultValue="" hint={residentsCapped ? `Showing the first ${RESIDENT_LIMIT}; type to search.` : undefined}>
            <option value="">Common area / not a specific resident</option>
            {residents.filter((r) => r.building_id === building).map((r) => <option key={r.id} value={r.id}>{r.full_name} ({r.code})</option>)}
          </Select>
        </div>
        <Field label="Problem" name="title" placeholder="e.g. Tap leaking in Room 101" maxLength={120} required />
        <label className="block text-sm">
          <span className="mb-2 flex flex-wrap items-baseline gap-x-1.5 font-medium text-zinc-700">Details <span className="text-xs font-normal text-zinc-500">(optional)</span></span>
          <textarea name="description" rows={3} maxLength={2000} className="w-full border px-3.5 py-3 text-base sm:text-sm" />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <Select label="Category" name="category" defaultValue="other">
            {CATEGORIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </Select>
          <Select label="Priority" name="priority" defaultValue="normal">
            {PRIORITIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </Select>
        </div>
        <FileField label="Photo (optional)" name="photo" />
        <div className="flex flex-wrap items-center gap-3">
          <SubmitButton pendingText="Saving…">Raise complaint</SubmitButton>
          {complaintId ? <Link href={`/o/${slug}/complaints/${complaintId}`} className="inline-flex min-h-10 items-center text-sm font-medium text-blue-700 underline">Open complaint</Link> : null}
        </div>
      </form>
    </PendingProvider>
  );
}

"use client";

import Link from "next/link";
import { useState } from "react";
import { createComplaint } from "@/features/complaints/actions";
import { CATEGORIES, PRIORITIES } from "@/features/complaints/constants";
import { FileField } from "@/components/file-input";
import { Field, FormMessage, PendingProvider, Select, SubmitButton, useActionForm } from "@/components/ui";

type Resident = { id: string; full_name: string; code: string | null; building_id: string };

export function NewComplaintForm({ slug, buildings, residents }: { slug: string; buildings: { id: string; name: string }[]; residents: Resident[] }) {
  const { state, pending, formProps } = useActionForm(createComplaint);
  const [building, setBuilding] = useState(buildings[0]?.id ?? "");
  const complaintId = state?.success ? state.success.split("|")[1] : null;
  const message = state?.success ? { success: state.success.split("|")[0] } : state;

  return (
    <PendingProvider pending={pending}>
      <form {...formProps} className="space-y-4">
        <input type="hidden" name="slug" value={slug} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Select label="Building" name="buildingId" value={building} onChange={(e) => setBuilding(e.target.value)} required>
            {buildings.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </Select>
          <Select label="From (optional)" name="residentId" defaultValue="">
            <option value="">Common area / not a specific resident</option>
            {residents.filter((r) => r.building_id === building).map((r) => <option key={r.id} value={r.id}>{r.full_name} ({r.code})</option>)}
          </Select>
        </div>
        <Field label="What is the problem?" name="title" placeholder="e.g. Tap leaking in Room 101" maxLength={120} required />
        <label className="block text-sm">
          <span className="mb-1.5 block font-medium text-zinc-700">Details (optional)</span>
          <textarea name="description" rows={3} maxLength={2000} className="w-full border px-3 py-2.5 text-base shadow-sm sm:text-sm" />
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
          {complaintId ? <Link href={`/o/${slug}/complaints/${complaintId}`} className="text-sm font-medium text-blue-700 underline">Open complaint</Link> : null}
        </div>
        <FormMessage state={message} />
      </form>
    </PendingProvider>
  );
}

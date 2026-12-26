"use client";

import { raiseMyComplaint } from "@/features/portal/actions";
import { CATEGORIES } from "@/features/complaints/constants";
import { ActionForm, Field, Select, SubmitButton } from "@/components/ui";

export function MyComplaintForm() {
  return (
    <ActionForm action={raiseMyComplaint} className="space-y-3">
      <Field label="What is the problem?" name="title" placeholder="e.g. No hot water in my room" maxLength={120} required />
      <label className="block text-sm">
        <span className="mb-2 flex flex-wrap items-baseline gap-x-1.5 font-medium text-zinc-700">Details <span className="text-xs font-normal text-zinc-500">(optional)</span></span>
        <textarea name="description" rows={3} maxLength={2000} className="w-full border px-3.5 py-3 text-base sm:text-sm" />
      </label>
      <Select label="Category" name="category" defaultValue="other">
        {CATEGORIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </Select>
      <SubmitButton pendingText="Sending…">Raise complaint</SubmitButton>
    </ActionForm>
  );
}

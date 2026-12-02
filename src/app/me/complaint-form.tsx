"use client";

import { raiseMyComplaint } from "@/features/portal/actions";
import { CATEGORIES } from "@/features/complaints/constants";
import { ActionForm, Field, Select, SubmitButton } from "@/components/ui";

export function MyComplaintForm() {
  return (
    <ActionForm action={raiseMyComplaint} className="space-y-3">
      <Field label="What is the problem?" name="title" placeholder="e.g. No hot water in my room" maxLength={120} required />
      <label className="block text-sm">
        <span className="mb-1.5 block font-medium text-zinc-700">Details (optional)</span>
        <textarea name="description" rows={3} maxLength={2000} className="w-full border px-3 py-2.5 text-base shadow-sm sm:text-sm" />
      </label>
      <Select label="Category" name="category" defaultValue="other">
        {CATEGORIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </Select>
      <SubmitButton pendingText="Sending…">Send complaint</SubmitButton>
    </ActionForm>
  );
}

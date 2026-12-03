"use client";

import { ActionForm, Field, SubmitButton } from "@/components/ui";
import { requestMyBedChange } from "@/features/portal/actions";

export function BedChangeForm() {
  return (
    <ActionForm action={requestMyBedChange} className="space-y-3">
      <Field label="Room or bed preference (optional)" name="preferredRoom" maxLength={100} placeholder="e.g. lower bunk or a quieter room" />
      <label className="block text-sm">
        <span className="mb-1.5 block font-medium text-zinc-700">Why would you like a change?</span>
        <textarea name="reason" rows={3} maxLength={1000} required className="w-full border px-3 py-2.5 text-base shadow-sm sm:text-sm" />
      </label>
      <SubmitButton pendingText="Sending…">Request a change</SubmitButton>
    </ActionForm>
  );
}

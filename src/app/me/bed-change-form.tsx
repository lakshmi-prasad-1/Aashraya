"use client";

import { ActionForm, Field, SubmitButton } from "@/components/ui";
import { requestMyBedChange } from "@/features/portal/actions";

export function BedChangeForm() {
  return (
    <ActionForm action={requestMyBedChange} className="space-y-3">
      <Field label="Preferred room" optional name="preferredRoom" maxLength={100} />
      <label className="block text-sm">
        <span className="mb-2 block font-medium text-zinc-700">Reason</span>
        <textarea name="reason" rows={3} maxLength={1000} required className="w-full border px-3.5 py-3 text-base sm:text-sm" />
      </label>
      <SubmitButton pendingText="Sending…">Send request</SubmitButton>
    </ActionForm>
  );
}

"use client";

import { useState } from "react";
import { ActionForm, Field, Select, SubmitButton } from "@/components/ui";
import { requestMyRenewal } from "@/features/bookings/actions";

export function StayLongerForm() {
  const [same, setSame] = useState("yes");
  return (
    <ActionForm action={requestMyRenewal} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Stay until" name="until" type="date" optional hint="Leave empty for no end date" />
        <Select label="Bed" name="sameBed" value={same} onChange={(e) => setSame(e.target.value)}>
          <option value="yes">Same bed</option>
          <option value="no">Another bed</option>
        </Select>
      </div>
      {same === "no" ? <Field label="Which room or bed would you like?" name="preferredBed" optional maxLength={100} /> : null}
      <Field label="Note" name="note" optional maxLength={500} />
      <SubmitButton pendingText="Sending…">Send request</SubmitButton>
    </ActionForm>
  );
}

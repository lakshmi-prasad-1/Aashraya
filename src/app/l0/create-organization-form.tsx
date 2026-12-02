"use client";

import { createOrganization } from "./actions";
import { ActionForm, Field, SubmitButton } from "@/components/ui";

export function CreateOrganizationForm() {
  return (
    <ActionForm action={createOrganization} className="space-y-6">
      <fieldset className="space-y-3">
        <legend className="mb-1 text-sm font-semibold text-zinc-900">Organization</legend>
        <Field label="Name" name="name" required />
        <Field label="Address" name="address" />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label="City" name="city" />
          <Field label="State" name="state" />
          <Field label="PIN code" name="pincode" inputMode="numeric" />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Number of buildings (approx.)" name="expectedBuildings" inputMode="numeric" />
          <Field label="Average strength (people)" name="avgStrength" inputMode="numeric" />
        </div>
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="mb-1 text-sm font-semibold text-zinc-900">First owner login</legend>
        <Field label="Owner name" name="ownerName" required />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Login ID (phone number or username)" name="ownerLoginId" required />
          <Field label="Phone (optional)" name="ownerPhone" inputMode="tel" />
        </div>
        <Field label="Temporary password" name="ownerPassword" type="text" autoComplete="off" hint="They will be forced to change it at first login." required />
      </fieldset>

      <SubmitButton pendingText="Creating…">Create organization</SubmitButton>
    </ActionForm>
  );
}

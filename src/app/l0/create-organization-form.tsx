"use client";

import { createOrganization } from "./actions";
import { ActionForm, Field, PhoneField, SubmitButton } from "@/components/ui";

export function CreateOrganizationForm() {
  return (
    <ActionForm action={createOrganization} className="space-y-6">
      <fieldset className="space-y-3">
        <legend className="mb-1 text-sm font-medium text-zinc-900">Organization</legend>
        <Field label="Name" name="name" required />
        <Field label="Address" name="address" optional />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label="City" name="city" optional />
          <Field label="State" name="state" optional />
          <Field label="PIN code" name="pincode" inputMode="numeric" optional />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Number of buildings" name="expectedBuildings" inputMode="numeric" hint="An estimate is fine." optional />
          <Field label="Average number of residents" name="avgStrength" inputMode="numeric" optional />
        </div>
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="mb-1 text-sm font-medium text-zinc-900">First owner login</legend>
        <Field label="Owner name" name="ownerName" required />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Login ID" name="ownerLoginId" required hint="A phone number or a username." />
          <PhoneField label="Phone" name="ownerPhone" optional />
        </div>
        <Field label="Temporary password" name="ownerPassword" type="text" autoComplete="off" hint="They must change it at first sign-in." required />
      </fieldset>

      <SubmitButton pendingText="Adding…">Add organization</SubmitButton>
    </ActionForm>
  );
}

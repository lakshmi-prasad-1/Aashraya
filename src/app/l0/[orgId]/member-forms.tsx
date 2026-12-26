"use client";

import { addMember, resetMemberPassword } from "../actions";
import { ActionForm, Field, PhoneField, Select, SmallButton, SubmitButton } from "@/components/ui";

export function AddMemberForm({ orgId }: { orgId: string }) {
  return (
    <ActionForm action={addMember} hidden={{ orgId }} className="space-y-3">
      <Select label="Role" name="role" defaultValue="Manager">
        <option value="Owner">Owner</option>
        <option value="Manager">Manager</option>
        <option value="Staff">Staff login</option>
      </Select>
      <Field label="Full name" name="fullName" required />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Login ID" name="loginId" required hint="A phone number or a username." />
        <PhoneField label="Phone" name="phone" optional />
      </div>
      <Field label="Temporary password" name="password" type="text" autoComplete="off" required hint="They must change it at first sign-in." />
      <SubmitButton pendingText="Adding…">Add login</SubmitButton>
    </ActionForm>
  );
}

export function ResetPasswordForm({ profileId, name }: { profileId: string; name?: string | null }) {
  return (
    <ActionForm action={resetMemberPassword} hidden={{ profileId }} className="flex flex-wrap items-end gap-2">
      <div className="w-full sm:w-64"><Field label="New temporary password" name="password" type="text" autoComplete="off" required /></div>
      <SmallButton dialog confirm="They will have to choose a new password when they next sign in." dialogTitle={`Reset password for ${name ?? "this person"}?`} dialogConfirmLabel="Reset password">Reset password</SmallButton>
    </ActionForm>
  );
}

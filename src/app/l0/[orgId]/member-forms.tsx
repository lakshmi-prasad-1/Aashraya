"use client";

import { addMember, resetMemberPassword } from "../actions";
import { ActionForm, Field, Select, SubmitButton } from "@/components/ui";

export function AddMemberForm({ orgId }: { orgId: string }) {
  return (
    <ActionForm action={addMember} hidden={{ orgId }} className="space-y-3">
      <Select label="Role" name="role" defaultValue="Manager">
        <option>Owner</option>
        <option>Manager</option>
        <option>Staff</option>
      </Select>
      <Field label="Full name" name="fullName" required />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Login ID (phone number or username)" name="loginId" required />
        <Field label="Phone (optional)" name="phone" inputMode="tel" />
      </div>
      <Field label="Temporary password" name="password" type="text" autoComplete="off" required />
      <SubmitButton pendingText="Creating…">Create login</SubmitButton>
    </ActionForm>
  );
}

export function ResetPasswordForm({ profileId }: { profileId: string }) {
  return (
    <ActionForm action={resetMemberPassword} hidden={{ profileId }} className="flex flex-wrap items-center gap-2 text-sm">
      <input
        name="password"
        type="text"
        autoComplete="off"
        placeholder="New temporary password"
        className="w-56 rounded-lg border border-zinc-300 px-2 py-1"
      />
      <SubmitButton pendingText="Resetting…">Reset password</SubmitButton>
    </ActionForm>
  );
}

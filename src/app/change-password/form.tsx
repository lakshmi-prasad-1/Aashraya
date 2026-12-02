"use client";

import { changePassword } from "./actions";
import { ActionForm, Field, SubmitButton } from "@/components/ui";

export function ChangePasswordForm() {
  return (
    <ActionForm action={changePassword} className="space-y-4">
      <Field label="New password" name="password" type="password" autoComplete="new-password" hint="At least 8 characters" required />
      <Field label="Confirm new password" name="confirm" type="password" autoComplete="new-password" required />
      <SubmitButton pendingText="Saving…">Save password</SubmitButton>
    </ActionForm>
  );
}

"use client";

import { login } from "./actions";
import { ActionForm, Field, SubmitButton } from "@/components/ui";

export function LoginForm({ notice }: { notice?: string }) {
  return (
    <ActionForm action={login} className="space-y-5">
      {notice ? <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-800">{notice}</p> : null}
      <Field label="Login ID or phone number" name="loginId" autoComplete="username" required autoFocus />
      <Field label="Password" name="password" type="password" autoComplete="current-password" required />
      <SubmitButton pendingText="Signing in…">Sign in</SubmitButton>
    </ActionForm>
  );
}

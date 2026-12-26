"use client";

import { createResidentLogin, resetResidentPassword, setResidentLoginStatus } from "@/features/residents/portal-actions";
import { Badge } from "@/components/kit";
import { ACTIVE_STATUS_TONE, toneOf } from "@/lib/status";
import { ActionForm, Field, FormMessage, PendingProvider, SmallButton, SubmitButton, useActionForm } from "@/components/ui";

/**
 * The whole login panel is one component that owns the "create login" result, so the "login created, share these
 * details with the resident" message stays on screen after the page refreshes and the panel switches from the
 * create form to the account details.
 */
export function ResidentLoginPanel({ slug, residentId, suggested, active, login }: {
  slug: string; residentId: string; suggested: string; active: boolean; login: { loginId: string; status: string } | null;
}) {
  const create = useActionForm(createResidentLogin);
  return (
    <div className="space-y-3">
      <FormMessage state={create.state} />
      {login ? (
        <div className="space-y-3">
          <p className="flex flex-wrap items-center gap-x-2 text-sm">Login ID <b>{login.loginId}</b> <Badge tone={toneOf(ACTIVE_STATUS_TONE, login.status === "active" ? "active" : "disabled")}>{login.status === "active" ? "Active" : "Disabled"}</Badge></p>
          <div className="flex flex-wrap items-end gap-4">
            <ResetPasswordForm slug={slug} residentId={residentId} />
            <LoginStatusForm slug={slug} residentId={residentId} enable={login.status !== "active"} />
          </div>
        </div>
      ) : active ? (
        <PendingProvider pending={create.pending}>
          <form {...create.formProps} className="space-y-3">
            <input type="hidden" name="slug" value={slug} />
            <input type="hidden" name="residentId" value={residentId} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Login ID" name="loginId" defaultValue={suggested} hint="Their phone number works well." required />
              <Field label="Temporary password" name="password" type="text" autoComplete="off" hint="At least 8 characters. They change it at first sign-in." required />
            </div>
            <SubmitButton pendingText="Creating…">Create resident login</SubmitButton>
          </form>
        </PendingProvider>
      ) : <p className="text-sm text-zinc-600">Only residents who are currently staying can get a login.</p>}
    </div>
  );
}

export function ResetPasswordForm({ slug, residentId }: { slug: string; residentId: string }) {
  return (
    <ActionForm action={resetResidentPassword} hidden={{ slug, residentId }} className="flex flex-wrap items-end gap-2">
      <Field label="New temporary password" name="password" type="text" autoComplete="off" required />
      <SmallButton dialog confirm="Reset this resident's password? Their current password stops working." dialogTitle="Reset password" dialogConfirmLabel="Reset">Reset password</SmallButton>
    </ActionForm>
  );
}

export function LoginStatusForm({ slug, residentId, enable }: { slug: string; residentId: string; enable: boolean }) {
  return (
    <ActionForm action={setResidentLoginStatus} hidden={{ slug, residentId, status: enable ? "active" : "disabled" }} className="inline">
      <SmallButton danger={!enable} dialog confirm={enable ? undefined : "Disable this login? The resident will not be able to sign in."} dialogTitle="Disable login" dialogConfirmLabel="Disable">{enable ? "Enable login" : "Disable login"}</SmallButton>
    </ActionForm>
  );
}

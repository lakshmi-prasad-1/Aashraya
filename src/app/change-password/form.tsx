"use client";

import { useState, type FormEvent } from "react";
import { changePassword } from "./actions";
import { Icon } from "@/components/icons";
import { PasswordField } from "@/components/password-field";
import { FormMessage, PendingProvider, SubmitButton, useActionForm } from "@/components/ui";
import { passwordProblem, passwordRules } from "@/lib/auth/password-rules";

export function ChangePasswordForm({ loginId, askCurrent }: { loginId: string; askCurrent: boolean }) {
  const { state, pending, formProps: { ref: formRef, onSubmit: send } } = useActionForm(changePassword);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<{ current?: string; password?: string; confirm?: string }>({});

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const current = String(new FormData(e.currentTarget).get("current") ?? "");
    const next = {
      current: askCurrent && !current ? "Enter your current password" : undefined,
      password: passwordProblem(password, loginId) ?? undefined,
      confirm: password === confirm ? undefined : "The two passwords don't match",
    };
    setErrors(next);
    if (next.current || next.password || next.confirm) return;
    send(e);
  };

  return (
    <PendingProvider pending={pending}>
      <form ref={formRef} onSubmit={onSubmit} method="post" noValidate className="space-y-5">
        <FormMessage state={state} />
        {/* lets a password manager know which account the new password belongs to */}
        <input type="text" name="username" autoComplete="username" value={loginId} readOnly hidden />

        {askCurrent ? <PasswordField label="Current password" name="current" autoComplete="current-password" maxLength={72} error={errors.current} /> : null}

        <PasswordField
          label="New password" name="password" autoComplete="new-password" maxLength={72} error={errors.password}
          value={password} onChange={(e) => { setPassword(e.target.value); setErrors((x) => ({ ...x, password: undefined })); }}
        />
        <ul aria-label="Password rules" className="!mt-3 space-y-1.5 text-xs">
          {passwordRules(password, loginId).map((rule) => (
            <li key={rule.id} className={`flex items-center gap-2 ${rule.ok ? "text-emerald-800" : "text-zinc-600"}`}>
              <Icon name={rule.ok ? "checkCircle" : "info"} className="h-3.5 w-3.5 shrink-0" />
              <span>{rule.label}<span className="sr-only">{rule.ok ? ": done" : ": not yet"}</span></span>
            </li>
          ))}
        </ul>

        <div>
          <PasswordField
            label="Confirm new password" name="confirm" autoComplete="new-password" maxLength={72} error={errors.confirm}
            value={confirm} onChange={(e) => { setConfirm(e.target.value); setErrors((x) => ({ ...x, confirm: undefined })); }}
          />
          {confirm && !errors.confirm ? (
            <p role="status" className={`mt-2 text-xs font-medium ${confirm === password ? "text-emerald-800" : "text-zinc-600"}`}>
              {confirm === password ? "Passwords match" : "Passwords don't match yet"}
            </p>
          ) : null}
        </div>

        <div className="[&>button]:w-full">
          <SubmitButton pendingText="Saving…">Save password</SubmitButton>
        </div>
      </form>
    </PendingProvider>
  );
}

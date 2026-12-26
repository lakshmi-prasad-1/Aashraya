"use client";

import { useId, useState } from "react";
import { login } from "./actions";
import { Icon } from "@/components/icons";
import { ActionForm, Field, SubmitButton } from "@/components/ui";

export function LoginForm({ notice }: { notice?: string }) {
  const [show, setShow] = useState(false);
  const passwordId = useId();
  return (
    <ActionForm action={login} className="space-y-5">
      {notice ? <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-800">{notice}</p> : null}

      <div className="relative">
        <Field label="Login ID or phone number" name="loginId" autoComplete="username" required autoFocus className="pl-11" />
        <span className="pointer-events-none absolute bottom-0 left-0 flex h-12 w-11 items-center justify-center text-zinc-500">
          <Icon name="user" className="h-[18px] w-[18px]" />
        </span>
      </div>

      <div className="relative">
        <Field id={passwordId} label="Password" name="password" type={show ? "text" : "password"} autoComplete="current-password" required className="px-11" />
        <span className="pointer-events-none absolute bottom-0 left-0 flex h-12 w-11 items-center justify-center text-zinc-500">
          <Icon name="lock" className="h-[18px] w-[18px]" />
        </span>
        <button
          type="button"
          onClick={() => setShow((v) => !v)}
          aria-label={show ? "Hide password" : "Show password"}
          aria-pressed={show}
          aria-controls={passwordId}
          className="absolute bottom-0 right-0 flex h-12 w-12 items-center justify-center rounded-lg text-zinc-600 hover:text-zinc-900"
        >
          <Icon name={show ? "eyeOff" : "eye"} className="h-5 w-5" />
        </button>
      </div>

      <div className="[&>button]:w-full">
        <SubmitButton pendingText="Signing in…">Sign in</SubmitButton>
      </div>

      <p className="flex items-start gap-2.5 rounded-lg bg-zinc-100 px-3.5 py-3 text-sm leading-5 text-zinc-600">
        <Icon name="info" className="mt-0.5 h-4 w-4 shrink-0 text-zinc-500" />
        Forgot your password? Ask your owner or administrator to reset it.
      </p>
    </ActionForm>
  );
}

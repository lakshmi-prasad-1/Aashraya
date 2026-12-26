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

      <div className="pt-1 [&>button]:w-full">
        <SubmitButton pendingText="Signing in…">Sign in</SubmitButton>
      </div>

      <div className="space-y-1.5 pt-2 text-center text-sm leading-6 text-zinc-600 lg:text-left">
        <p>Forgot your password? Ask your owner or administrator to reset it.</p>
        <p className="text-xs text-zinc-500">After 5 wrong passwords the account is locked for 15 minutes.</p>
      </div>
    </ActionForm>
  );
}

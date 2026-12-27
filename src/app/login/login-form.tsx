"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { login } from "./actions";
import { Icon } from "@/components/icons";
import { PasswordField } from "@/components/password-field";
import { Field, FormMessage, PendingProvider, SubmitButton, useActionForm } from "@/components/ui";

const REMEMBER_KEY = "aashraya-login-id";

export type LoginNotice = { tone: "warning" | "success"; text: string };

export function LoginForm({ notice }: { notice?: LoginNotice }) {
  const { state, pending, formProps: { ref: formRef, onSubmit: send } } = useActionForm(login);
  const [errors, setErrors] = useState<{ loginId?: string; password?: string }>({});
  const [remember, setRemember] = useState(true);
  const rememberRef = useRef<HTMLInputElement>(null);

  // Fill in the login ID used last time on this device, and put the cursor where the typing starts.
  // Only the ID is stored, never the password.
  useEffect(() => {
    const form = formRef.current;
    const idInput = form?.elements.namedItem("loginId") as HTMLInputElement | null;
    const passwordInput = form?.elements.namedItem("password") as HTMLInputElement | null;
    if (!idInput) return;
    let saved: string | null = null;
    try { saved = localStorage.getItem(REMEMBER_KEY); } catch { /* storage blocked: nothing to fill in */ }
    if (saved && !idInput.value) idInput.value = saved;
    (idInput.value ? passwordInput : idInput)?.focus();
  }, [formRef]);

  // A wrong password is selected, so typing again replaces it.
  useEffect(() => {
    if (!state?.error) return;
    const input = formRef.current?.elements.namedItem("password") as HTMLInputElement | null;
    input?.focus();
    input?.select();
  }, [state, formRef]);

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const loginId = String(data.get("loginId") ?? "").trim();
    const next = {
      loginId: loginId ? undefined : "Enter your login ID or phone number",
      password: data.get("password") ? undefined : "Enter your password",
    };
    setErrors(next);
    if (next.loginId || next.password) {
      (e.currentTarget.elements.namedItem(next.loginId ? "loginId" : "password") as HTMLInputElement).focus();
      return;
    }
    try {
      if (rememberRef.current?.checked) localStorage.setItem(REMEMBER_KEY, loginId);
      else localStorage.removeItem(REMEMBER_KEY);
    } catch { /* storage blocked: sign in anyway */ }
    send(e);
  };

  return (
    <PendingProvider pending={pending}>
      <form ref={formRef} onSubmit={onSubmit} method="post" noValidate className="space-y-5">
        {notice && !state ? (
          <p role="status" className={`rounded-lg border px-3 py-2.5 text-sm ${notice.tone === "warning" ? "border-amber-200 bg-amber-50 text-amber-800" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}>{notice.text}</p>
        ) : null}
        <FormMessage state={state} />

        <div className="relative">
          <Field
            label="Login ID or phone number" name="loginId" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false}
            required maxLength={32} error={errors.loginId} className="pl-11"
            onChange={() => errors.loginId && setErrors((x) => ({ ...x, loginId: undefined }))}
          />
          {/* aligned to the box itself (label above it is 1.75rem), so an error line below does not move the icon */}
          <span className="pointer-events-none absolute left-0 top-7 flex h-12 w-11 items-center justify-center text-zinc-500">
            <Icon name="user" className="h-[18px] w-[18px]" />
          </span>
        </div>

        <PasswordField
          label="Password" name="password" autoComplete="current-password" required maxLength={72} error={errors.password}
          onChange={() => errors.password && setErrors((x) => ({ ...x, password: undefined }))}
        />

        <label className="flex min-h-10 items-center gap-2.5 text-sm text-zinc-700">
          <input ref={rememberRef} type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="h-4 w-4 accent-blue-700" />
          Remember me
        </label>

        <div className="[&>button]:w-full">
          <SubmitButton pendingText="Signing in…">Sign in</SubmitButton>
        </div>

        <details className="group rounded-lg border border-zinc-200 bg-white text-sm">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3.5 font-medium text-zinc-700 [&::-webkit-details-marker]:hidden">
            Forgot password?
            <Icon name="chevron" className="h-4 w-4 shrink-0 text-zinc-500 group-open:rotate-90" />
          </summary>
          <div className="space-y-2 border-t border-zinc-100 px-3.5 py-3 leading-6 text-zinc-600">
            <p>Ask your owner or manager to reset it.</p>
          </div>
        </details>
      </form>
    </PendingProvider>
  );
}

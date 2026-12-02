"use client";

import { createContext, startTransition, useActionState, useContext, useEffect, useRef } from "react";
import type { FormEvent, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from "react";
import { useFormStatus } from "react-dom";
import type { FormState } from "@/app/login/actions";
import { Icon } from "./icons";

export function Field({ label, hint, ...props }: { label: string; hint?: string } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="block text-sm">
      <span className="mb-2 block font-semibold text-zinc-700">{label}</span>
      <input {...props} className="min-h-12 w-full border bg-white px-3.5 py-3 text-base shadow-sm shadow-zinc-900/[0.025] placeholder:text-zinc-400 disabled:bg-zinc-50 sm:text-sm" />
      {hint ? <span className="mt-2 block text-xs leading-relaxed text-zinc-500">{hint}</span> : null}
    </label>
  );
}

export function Select({ label, children, ...props }: { label?: string; children: ReactNode } & SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <label className="block text-sm">
      {label ? <span className="mb-2 block font-semibold text-zinc-700">{label}</span> : null}
      <select {...props} className="min-h-12 w-full border bg-white px-3.5 py-3 text-base shadow-sm shadow-zinc-900/[0.025] sm:text-sm">
        {children}
      </select>
    </label>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Forms
//
// React 19 clears every field of a <form action={...}> once the action finishes, even when the server rejected the input.
// That would wipe a whole resident form because of one wrong digit. So we submit through a transition ourselves:
// fields keep what the user typed when there is an error, and are cleared only after a success.
// ---------------------------------------------------------------------------------------------------------------
type FormAction = (prev: FormState, formData: FormData) => Promise<FormState>;

const PendingContext = createContext(false);

export function useActionForm(action: FormAction) {
  const [state, dispatch, pending] = useActionState(action, undefined);
  const ref = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state?.success) ref.current?.reset();
  }, [state]);

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (pending) return; // ignore double clicks while a request is running
    const formData = new FormData(e.currentTarget);
    startTransition(() => dispatch(formData));
  };

  return { state, pending, formProps: { ref, onSubmit } };
}

/** A form wired to a server action; shows its success/error message and keeps the input on errors. */
export function ActionForm({
  action,
  children,
  className = "space-y-3",
  hidden,
}: {
  action: FormAction;
  children: ReactNode;
  className?: string;
  hidden?: Record<string, string>;
}) {
  const { state, pending, formProps } = useActionForm(action);
  return (
    <PendingContext.Provider value={pending}>
      <form {...formProps} className={className}>
        {hidden ? Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />) : null}
        {children}
        <FormMessage state={state} />
      </form>
    </PendingContext.Provider>
  );
}

/** For forms that need custom layout/logic around useActionForm: provides the pending state to the buttons inside. */
export function PendingProvider({ pending, children }: { pending: boolean; children: ReactNode }) {
  return <PendingContext.Provider value={pending}>{children}</PendingContext.Provider>;
}

function usePending() {
  const fromContext = useContext(PendingContext);
  const { pending } = useFormStatus();
  return fromContext || pending;
}

export function SubmitButton({ children, pendingText = "Please wait…" }: { children: ReactNode; pendingText?: string }) {
  const pending = usePending();
  return (
    <button
      type="submit"
      disabled={pending}
      className="inline-flex min-h-11 items-center justify-center rounded-xl bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white shadow-sm shadow-blue-900/10 transition-all duration-200 hover:-translate-y-px hover:bg-blue-800 disabled:translate-y-0 disabled:opacity-60"
    >
      {pending ? pendingText : children}
    </button>
  );
}

/** Small secondary button; with `confirm` it asks before submitting. */
export function SmallButton({ children, confirm, danger }: { children: ReactNode; confirm?: string; danger?: boolean }) {
  const pending = usePending();
  return (
    <button
      type="submit"
      disabled={pending}
      onClick={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault();
      }}
      className={`inline-flex min-h-9 items-center justify-center rounded-lg border px-3 py-2 text-xs font-semibold transition-colors disabled:opacity-60 ${
        danger ? "border-red-200 bg-white text-red-700 hover:bg-red-50" : "border-zinc-300 bg-white text-zinc-700 hover:border-zinc-400 hover:bg-zinc-50"
      }`}
    >
      {pending ? "…" : children}
    </button>
  );
}

export function FormMessage({ state }: { state: { error?: string; success?: string } | undefined }) {
  if (!state) return null;
  if (state.error) return <p role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800"><Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0" /><span>{state.error}</span></p>;
  if (state.success) return <p role="status" className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-sm text-emerald-800"><Icon name="checkCircle" className="mt-0.5 h-4 w-4 shrink-0" /><span>{state.success}</span></p>;
  return null;
}

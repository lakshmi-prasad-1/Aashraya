"use client";

import { createContext, startTransition, useActionState, useContext, useEffect, useId, useRef, useState } from "react";
import type { FormEvent, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from "react";
import { useFormStatus } from "react-dom";
import type { FormState } from "@/app/login/actions";
import { ConfirmDialog } from "./dialog";
import { Icon } from "./icons";

const labelClass = "mb-2 flex flex-wrap items-baseline gap-x-1.5 font-medium text-zinc-700";
const controlClass = "min-h-12 w-full border bg-white px-3.5 py-3 text-base placeholder:text-zinc-500 disabled:bg-zinc-50 sm:text-sm";

/** Props for a phone number field. The server checks the digits (and accepts "98765 43210" or "+91 ..."), so the browser only
 *  limits the length and shows the phone keypad; a strict pattern would reject numbers the app itself accepts. */
const PHONE_PROPS = {
  type: "tel",
  inputMode: "tel",
  maxLength: 16,
  title: "Phone number, for example 98765 43210",
  autoComplete: "tel-national",
} as const;

type FieldExtras = {
  label: string;
  /** Helper text under the field. */
  hint?: string;
  /** Error text under the field, in red. Also sets aria-invalid. */
  error?: string;
  /** Shows "(optional)" next to the label. */
  optional?: boolean;
};

/** Hint and error lines under a control, wired to it with aria-describedby. */
function FieldNotes({ id, hint, error }: { id: string; hint?: string; error?: string }) {
  return (
    <>
      {hint ? <span id={`${id}-hint`} className="mt-2 block text-xs leading-relaxed text-zinc-600">{hint}</span> : null}
      {error ? <span id={`${id}-error`} className="mt-2 block text-sm font-medium text-red-700">{error}</span> : null}
    </>
  );
}

function describedBy(id: string, hint?: string, error?: string) {
  const ids = [hint ? `${id}-hint` : "", error ? `${id}-error` : ""].filter(Boolean).join(" ");
  return ids || undefined;
}

export function Field({
  label, hint, error, optional, variant, className, ...props
}: FieldExtras & { variant?: "phone" } & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  return (
    <label className="block text-sm">
      <span className={labelClass}>
        {label}
        {optional ? <span className="text-xs font-normal text-zinc-500">(optional)</span> : null}
      </span>
      <input
        {...(variant === "phone" ? PHONE_PROPS : {})}
        {...props}
        aria-invalid={error ? true : props["aria-invalid"]}
        aria-describedby={describedBy(id, hint, error) ?? props["aria-describedby"]}
        className={`${controlClass} ${error ? "border-red-500" : ""} ${className ?? ""}`}
      />
      <FieldNotes id={id} hint={hint} error={error} />
    </label>
  );
}

/** A 10-digit mobile number field (same as <Field variant="phone" />). */
export function PhoneField(props: FieldExtras & InputHTMLAttributes<HTMLInputElement>) {
  return <Field {...props} variant="phone" />;
}

export function Select({
  label, hint, error, optional, children, ...props
}: { label?: string; hint?: string; error?: string; optional?: boolean; children: ReactNode } & SelectHTMLAttributes<HTMLSelectElement>) {
  const id = useId();
  return (
    <label className="block text-sm">
      {label ? (
        <span className={labelClass}>
          {label}
          {optional ? <span className="text-xs font-normal text-zinc-500">(optional)</span> : null}
        </span>
      ) : null}
      <select
        {...props}
        aria-invalid={error ? true : props["aria-invalid"]}
        aria-describedby={describedBy(id, hint, error) ?? props["aria-describedby"]}
        className={`min-h-12 w-full border bg-white px-3.5 py-3 text-base sm:text-sm ${error ? "border-red-500" : ""}`}
      >
        {children}
      </select>
      <FieldNotes id={id} hint={hint} error={error} />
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
        {/* Above the fields and buttons, and scrolled into view, so a phone user sees the result of tapping Save. */}
        <FormMessage state={state} />
        {children}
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

/** Small spinner shown inside a button while it is saving. */
export function Spinner({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={`animate-spin ${className}`} aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="3" className="opacity-25" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export function SubmitButton({ children, pendingText = "Saving…" }: { children: ReactNode; pendingText?: string }) {
  const pending = usePending();
  return (
    <button
      type="submit"
      disabled={pending}
      aria-busy={pending}
      className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-70"
    >
      {pending ? <><Spinner />{pendingText}</> : children}
    </button>
  );
}

type SmallButtonProps = {
  children: ReactNode;
  /** Asks first. Passed to window.confirm unchanged, or shown in a ConfirmDialog when `dialog` is set. */
  confirm?: string;
  danger?: boolean;
  /** The main action of a card: filled instead of outlined. */
  primary?: boolean;
  /** Shown next to the spinner while saving. Defaults to the button's own label. */
  pendingText?: string;
  /** Use the in-page ConfirmDialog instead of window.confirm. */
  dialog?: boolean;
  /** Title of the dialog when `dialog` is set. Defaults to the button label when that is plain text. */
  dialogTitle?: string;
  /** Label of the dialog's confirm button. Defaults to the button label when that is plain text. */
  dialogConfirmLabel?: string;
};

/** Small secondary button; with `confirm` it asks before submitting. */
export function SmallButton({ children, confirm, danger, primary, pendingText, dialog, dialogTitle, dialogConfirmLabel }: SmallButtonProps) {
  const pending = usePending();
  const ref = useRef<HTMLButtonElement>(null);
  const [asking, setAsking] = useState(false);
  const plainLabel = typeof children === "string" ? children : undefined;
  const useDialog = Boolean(confirm && dialog);
  return (
    <>
      <button
        ref={ref}
        type="submit"
        disabled={pending}
        aria-busy={pending}
        onClick={(e) => {
          if (!confirm) return;
          if (useDialog) {
            e.preventDefault();
            setAsking(true);
          } else if (!window.confirm(confirm)) {
            e.preventDefault();
          }
        }}
        className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold disabled:opacity-70 ${
          primary ? "border-blue-700 bg-blue-700 text-white hover:bg-blue-800" : danger ? "border-red-200 bg-white text-red-700 hover:bg-red-50" : "border-zinc-300 bg-white text-zinc-700 hover:border-zinc-400 hover:bg-zinc-50"
        }`}
      >
        {pending ? <><Spinner className="h-3.5 w-3.5" />{pendingText ?? children}</> : children}
      </button>
      {useDialog ? (
        <ConfirmDialog
          open={asking}
          title={dialogTitle ?? plainLabel ?? "Are you sure?"}
          body={confirm}
          confirmLabel={dialogConfirmLabel ?? plainLabel ?? "Confirm"}
          danger={danger}
          onCancel={() => setAsking(false)}
          onConfirm={() => {
            setAsking(false);
            const button = ref.current;
            button?.form?.requestSubmit(button);
          }}
        />
      ) : null}
    </>
  );
}

/** A SmallButton that must ask first. Same as <SmallButton confirm="..." />. */
export function ConfirmButton(props: SmallButtonProps & { confirm: string }) {
  return <SmallButton {...props} />;
}

export function FormMessage({ state }: { state: { error?: string; success?: string } | undefined }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const shown = Boolean(state?.error || state?.success);
  useEffect(() => {
    if (shown) ref.current?.scrollIntoView({ block: "nearest" });
  }, [state, shown]);
  if (!state) return null;
  if (state.error) return <p ref={ref} role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800"><Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0" /><span>{state.error}</span></p>;
  if (state.success) return <p ref={ref} role="status" className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-sm text-emerald-800"><Icon name="checkCircle" className="mt-0.5 h-4 w-4 shrink-0" /><span>{state.success}</span></p>;
  return null;
}

"use client";

import { useId, useState, type InputHTMLAttributes, type KeyboardEvent } from "react";
import { Icon } from "@/components/icons";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "id"> & { label: string; error?: string };

/** Password box with a show/hide button and a Caps Lock warning. */
export function PasswordField({ label, error, className = "", onKeyUp, onKeyDown, onBlur, ...props }: Props) {
  const [show, setShow] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const id = useId();
  const readCaps = (e: KeyboardEvent<HTMLInputElement>) => setCapsLock(e.getModifierState?.("CapsLock") ?? false);
  const notes = [error ? `${id}-error` : "", capsLock ? `${id}-caps` : ""].filter(Boolean).join(" ");

  return (
    <div className="text-sm">
      <label htmlFor={id} className="mb-2 block font-medium text-zinc-700">{label}</label>
      <div className="relative">
        <span className="pointer-events-none absolute inset-y-0 left-0 flex w-11 items-center justify-center text-zinc-500">
          <Icon name="lock" className="h-[18px] w-[18px]" />
        </span>
        <input
          {...props}
          id={id}
          type={show ? "text" : "password"}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          aria-invalid={error ? true : undefined}
          aria-describedby={notes || undefined}
          onKeyDown={(e) => { readCaps(e); onKeyDown?.(e); }}
          onKeyUp={(e) => { readCaps(e); onKeyUp?.(e); }}
          onBlur={(e) => { setCapsLock(false); onBlur?.(e); }}
          className={`min-h-12 w-full border bg-white px-11 py-3 text-base sm:text-sm ${error ? "border-red-500" : ""} ${className}`}
        />
        <button
          type="button"
          onClick={() => setShow((v) => !v)}
          aria-label={show ? "Hide password" : "Show password"}
          aria-pressed={show}
          aria-controls={id}
          className="absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-lg text-zinc-600 hover:text-zinc-900"
        >
          <Icon name={show ? "eyeOff" : "eye"} className="h-5 w-5" />
        </button>
      </div>
      {capsLock ? <span id={`${id}-caps`} role="status" className="mt-2 block text-xs font-medium text-amber-800">Caps Lock is on</span> : null}
      {error ? <span id={`${id}-error`} className="mt-2 block text-sm font-medium text-red-700">{error}</span> : null}
    </div>
  );
}

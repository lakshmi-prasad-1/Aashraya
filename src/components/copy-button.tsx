"use client";

import { useEffect, useState } from "react";

/** Copies a value and says so. `what` names it for screen readers ("UPI ID"). */
export function CopyButton({ value, what }: { value: string; what: string }) {
  const [state, setState] = useState<"idle" | "done" | "failed">("idle");
  useEffect(() => {
    if (state === "idle") return;
    const t = setTimeout(() => setState("idle"), 2000);
    return () => clearTimeout(t);
  }, [state]);
  return (
    <button type="button" aria-label={`Copy ${what}`} onClick={() => navigator.clipboard.writeText(value).then(() => setState("done"), () => setState("failed"))}
      className="inline-flex min-h-10 shrink-0 items-center rounded-lg border border-zinc-300 bg-white px-3 text-sm font-semibold text-zinc-700 hover:bg-zinc-50">
      <span aria-live="polite">{state === "done" ? "Copied" : state === "failed" ? "Select and copy" : "Copy"}</span>
    </button>
  );
}

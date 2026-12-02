"use client";

import { useEffect } from "react";
import { Icon } from "@/components/icons";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    // Shows up in the hosting logs (and in Sentry or similar once connected). The message is not shown to the user.
    console.error("App error", error.digest, error.message);
  }, [error]);
  return (
    <main className="relative flex min-h-dvh flex-col items-center justify-center overflow-hidden bg-zinc-50 px-6 py-12 text-center">
      <div className="pointer-events-none absolute -right-36 -top-40 h-96 w-96 rounded-full bg-[#e6eadb] blur-3xl" aria-hidden="true" />
      <div className="pointer-events-none absolute -bottom-48 -left-36 h-96 w-96 rounded-full bg-[#e9e4d7] blur-3xl" aria-hidden="true" />
      <div className="relative max-w-md">
        <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-[1.4rem] bg-white text-amber-700 shadow-card ring-1 ring-zinc-200/80"><Icon name="alert" className="h-7 w-7" /></span>
        <p className="mt-7 text-xs font-bold uppercase tracking-[0.2em] text-amber-800">A brief interruption</p>
        <h1 className="mt-3 font-display text-4xl font-medium leading-tight tracking-tight text-zinc-900 sm:text-5xl">Something went wrong.</h1>
        <p className="mx-auto mt-4 max-w-sm text-sm leading-6 text-zinc-500">We could not load this page. Nothing you entered has been lost on the server. Please try again.</p>
        {error.digest ? <p className="mt-4 text-xs text-zinc-500">Reference: <span className="font-mono">{error.digest}</span></p> : null}
        <button onClick={reset} className="mt-7 inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-blue-700 px-5 py-3 text-sm font-semibold text-white shadow-sm shadow-blue-900/10 transition-all hover:-translate-y-px hover:bg-blue-800">
          Try again<Icon name="chevron" className="h-4 w-4" />
        </button>
        <p className="mt-8 text-xs font-medium text-zinc-500">PG Manager <span aria-hidden="true">·</span> The property desk</p>
      </div>
    </main>
  );
}

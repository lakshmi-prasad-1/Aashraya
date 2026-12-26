"use client";

import { useEffect } from "react";
import { Icon } from "@/components/icons";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    // Shows up in the hosting logs (and in Sentry or similar once connected). The message is not shown to the user.
    console.error("App error", error.digest, error.message);
  }, [error]);
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-zinc-50 px-6 py-12 text-center">
      <div className="max-w-md">
        <Icon name="alert" className="mx-auto h-10 w-10 text-zinc-400" strokeWidth={1.5} />
        <h1 className="mt-5 font-display text-3xl font-medium leading-tight tracking-tight text-zinc-900 sm:text-4xl">Something went wrong</h1>
        <p className="mx-auto mt-3 max-w-sm text-sm leading-6 text-zinc-600">This page did not load. Try again. If it keeps happening, tell your admin and quote the reference below.</p>
        {error.digest ? <p className="mt-4 text-sm text-zinc-600">Reference: <span className="font-mono">{error.digest}</span></p> : null}
        <button onClick={reset} className="mt-6 inline-flex min-h-11 items-center justify-center rounded-lg bg-blue-700 px-5 py-3 text-sm font-semibold text-white hover:bg-blue-800">
          Try again
        </button>
      </div>
    </main>
  );
}

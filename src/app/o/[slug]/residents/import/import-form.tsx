"use client";

import Link from "next/link";
import { startTransition, useActionState, useRef, useState } from "react";
import type { FormEvent } from "react";
import { th } from "@/components/kit";
import { PendingProvider, Select, Spinner } from "@/components/ui";
import { commitResidentImport, previewResidentImport, type ImportState } from "@/features/residents/import-actions";

type Option = { id: string; name: string };

export function ImportForm({ slug, buildings, types }: { slug: string; buildings: Option[]; types: Option[] }) {
  const [pState, pDispatch, pPending] = useActionState(previewResidentImport, undefined);
  const [cState, cDispatch, cPending] = useActionState(commitResidentImport, undefined);
  const [mode, setMode] = useState<"preview" | "import" | null>(null);
  const [batchKey, setBatchKey] = useState("");
  const [skipErrors, setSkipErrors] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const intent = useRef<"preview" | "import">("preview");
  const pending = pPending || cPending;

  const state: ImportState = mode === "import" ? cState : mode === "preview" ? pState : undefined;
  const preview = state?.preview ?? (mode === "import" ? pState?.preview : undefined);
  const imported = mode === "import" && !!cState?.success;

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (pending) return;
    const fd = new FormData(e.currentTarget);
    const which = intent.current;
    setMode(which);
    startTransition(() => (which === "import" ? cDispatch(fd) : pDispatch(fd)));
  };

  const problems = (preview?.rows ?? []).filter((r) => r.errors.length > 0 || r.warnings.length > 0);
  const canImport = !!preview && !preview.fatal && preview.validCount > 0 && !imported;

  return (
    <PendingProvider pending={pending}>
      <form ref={formRef} onSubmit={onSubmit} className="space-y-4 rounded-xl border border-zinc-200 bg-white p-4 shadow-card sm:p-6">
        <input type="hidden" name="slug" value={slug} />
        <input type="hidden" name="batchKey" value={batchKey} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Select label="Building" name="buildingId" required>
            {buildings.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </Select>
          <Select label="Type when the Type column is empty" name="defaultTypeId" required>
            {types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </Select>
        </div>
        <label className="block text-sm">
          <span className="mb-2 block font-medium text-zinc-700">CSV file</span>
          <input
            type="file" name="file" accept=".csv,text/csv" required
            onChange={() => { setMode(null); setBatchKey(crypto.randomUUID()); }}
            className="block w-full text-sm file:mr-3 file:rounded-lg file:border file:border-zinc-300 file:bg-white file:min-h-10 file:px-3 file:py-2"
          />
          <span className="mt-1 block text-xs text-zinc-600">Up to 500 residents and 1 MB. In Excel use Save As, then CSV (Comma delimited).</span>
        </label>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit" disabled={pending} onClick={() => { intent.current = "preview"; }}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-zinc-300 bg-white px-4 py-2.5 text-sm font-semibold text-zinc-800 hover:bg-zinc-50 disabled:opacity-60"
          >
            {pPending ? <><Spinner />Checking…</> : "1. Check file"}
          </button>
          <button
            type="submit" disabled={pending || !canImport || !batchKey} onClick={() => { intent.current = "import"; }}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
          >
            {cPending ? <><Spinner />Importing…</> : `2. Import ${preview && preview.validCount > 0 ? preview.validCount : ""} residents`}
          </button>
          {preview && preview.errorCount > 0 && !imported ? (
            <label className="flex min-h-10 items-center gap-2 text-sm text-zinc-700">
              <input type="checkbox" name="skipErrors" checked={skipErrors} onChange={(e) => setSkipErrors(e.target.checked)} />
              Skip rows with errors and import the rest
            </label>
          ) : null}
        </div>

        {state?.error ? <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800">{state.error}</p> : null}
        {state?.success ? (
          <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-sm text-emerald-800">
            {state.success} <Link href={`/o/${slug}/residents`} className="underline">View residents</Link>
          </p>
        ) : null}

        {preview && !imported ? (
          preview.fatal ? (
            <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800">{preview.fatal}</p>
          ) : (
            <div aria-label="Check result">
              <p className="text-sm">
                <b className="text-emerald-700">{preview.validCount} ready</b>
                {preview.errorCount > 0 ? <> · <b className="text-red-700">{preview.errorCount} with errors</b></> : null}
                {preview.warningCount > 0 ? <> · <b className="text-amber-700">{preview.warningCount} to look at</b></> : null}
              </p>
              {preview.ignoredColumns.length > 0 ? (
                <p className="mt-1 text-xs text-zinc-600">Ignored columns: {preview.ignoredColumns.join(", ")}</p>
              ) : null}
              {problems.length > 0 ? (
                <div className="mt-2 overflow-x-auto rounded-xl border border-zinc-200">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr><th className={th}>Row</th><th className={th}>Name</th><th className={th}>What to fix</th></tr>
                    </thead>
                    <tbody>
                      {problems.map((r) => (
                        <tr key={r.row} className="border-t border-zinc-100 align-top">
                          <td className="px-3 py-2">{r.row}</td>
                          <td className="px-3 py-2">{r.label}</td>
                          <td className="px-3 py-2">
                            {r.errors.map((m) => <div key={m} className="text-red-700">{m}</div>)}
                            {r.warnings.map((m) => <div key={m} className="text-amber-700">{m}</div>)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <p className="mt-1 text-sm text-zinc-600">No problems found.</p>}
            </div>
          )
        ) : null}
      </form>
    </PendingProvider>
  );
}

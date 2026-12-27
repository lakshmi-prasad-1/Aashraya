"use client";

import { useState } from "react";
import { Icon } from "@/components/icons";
import { Field, Select } from "@/components/ui";
import { MAX_QUESTIONS, QUESTION_TYPES, QUESTION_TYPE_LABEL, type PayQuestion, type ProofRule, type QuestionType } from "@/features/payments/kinds";

/** Choices are kept as typed (one per line) while editing. */
type Draft = Omit<PayQuestion, "options"> & { choices: string };

/** What residents must send with this method: the screenshot, and the property's own questions. Goes into the form as `proofRule` and `questions`. */
export function QuestionEditor({ proofRule, questions }: { proofRule: ProofRule; questions: PayQuestion[] }) {
  const [list, setList] = useState<Draft[]>(() => questions.map(({ options, ...q }) => ({ ...q, choices: options.join("\n") })));
  const change = (id: string, to: Partial<Draft>) => setList((l) => l.map((q) => (q.id === id ? { ...q, ...to } : q)));
  const value = list.map(({ choices, ...q }) => ({ ...q, options: q.type === "select" ? choices.split("\n").map((c) => c.trim()).filter(Boolean) : [] }));

  return (
    <fieldset className="space-y-4 border-t border-zinc-200 pt-4">
      <legend className="sr-only">What residents must send</legend>
      <div>
        <h3 className="font-medium text-zinc-900">What residents must send</h3>
        <p className="mt-1 text-sm text-zinc-600">Amount, date and UTR are always asked.</p>
      </div>
      <Select label="Screenshot" name="proofRule" defaultValue={proofRule}>
        <option value="optional">Optional</option>
        <option value="required">Mandatory</option>
        <option value="off">Don&apos;t ask</option>
      </Select>
      <input type="hidden" name="questions" value={JSON.stringify(value)} />
      {list.map((q, i) => (
        <div key={q.id} role="group" aria-label={`Question ${i + 1}`} className="space-y-3 rounded-lg border border-zinc-200 bg-zinc-50 p-3">
          <Field label={`Question ${i + 1}`} required maxLength={80} value={q.label} onChange={(e) => change(q.id, { label: e.target.value })} placeholder="e.g. Name on the UPI account" autoFocus={q.label === ""} />
          <Select label="Answer type" value={q.type} onChange={(e) => change(q.id, { type: e.target.value as QuestionType })}>
            {QUESTION_TYPES.map((t) => <option key={t} value={t}>{QUESTION_TYPE_LABEL[t]}</option>)}
          </Select>
          {q.type === "select" ? (
            <label className="block text-sm">
              <span className="mb-2 block font-medium text-zinc-700">Choices, one per line</span>
              <textarea rows={3} required value={q.choices} onChange={(e) => change(q.id, { choices: e.target.value })} placeholder={"PhonePe\nGoogle Pay"} className="w-full border bg-white px-3 py-2 text-base sm:text-sm" />
            </label>
          ) : null}
          <div className="flex items-center justify-between gap-3">
            <label className="flex min-h-10 items-center gap-2 text-sm font-medium"><input type="checkbox" checked={q.required} onChange={(e) => change(q.id, { required: e.target.checked })} /> Mandatory</label>
            <button type="button" onClick={() => setList((l) => l.filter((x) => x.id !== q.id))} aria-label={`Remove question ${i + 1}`} className="inline-flex min-h-10 items-center rounded-lg px-3 text-sm font-semibold text-red-700 hover:bg-red-50">Remove</button>
          </div>
        </div>
      ))}
      {list.length < MAX_QUESTIONS ? (
        <button type="button" onClick={() => setList((l) => [...l, { id: crypto.randomUUID(), label: "", type: "text", required: false, choices: "" }])}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-zinc-300 bg-white px-4 text-sm font-semibold text-zinc-800 hover:bg-zinc-50"><Icon name="plus" className="h-4 w-4" />Add a question</button>
      ) : null}
    </fieldset>
  );
}

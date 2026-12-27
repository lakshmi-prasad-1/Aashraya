"use client";

import { useState } from "react";
import { FileField } from "@/components/file-input";
import { Icon } from "@/components/icons";
import { Badge } from "@/components/kit";
import { Sheet } from "@/components/sheet";
import { ActionForm, Field, FormMessage, Select, SmallButton, SubmitButton } from "@/components/ui";
import { changePaymentMethod, savePaymentMethod } from "@/features/payments/actions";
import { ACCOUNT_KINDS, KIND_LABEL, asksSummary, methodSummary, qrSrc, type AccountKind, type PayMethod } from "@/features/payments/kinds";
import type { FormState } from "@/app/login/actions";
import { QuestionEditor } from "./question-editor";

export type MethodRow = PayMethod & { enabled: boolean };
const NAME_HINT: Record<AccountKind, string> = { upi: "e.g. Google Pay", qr: "e.g. Office QR code", phone: "e.g. PhonePe number", bank: "e.g. HDFC current account", other: "e.g. Pay at the office" };

function MethodForm({ slug, buildingId, id, method, onSaved }: { slug: string; buildingId: string | null; id: string; method?: MethodRow; onSaved: (s: FormState) => void }) {
  const [kind, setKind] = useState<AccountKind>(method?.kind ?? "upi");
  const save = async (prev: FormState, formData: FormData) => {
    const state = await savePaymentMethod(prev, formData);
    if (state?.success) onSaved(state);
    return state;
  };
  return (
    <ActionForm action={save} hidden={{ slug, id, buildingId: buildingId ?? "", ...(method ? { kind: method.kind } : {}) }} className="space-y-4">
      {method ? null : (
        <Select label="Type" name="kind" value={kind} onChange={(e) => setKind(e.target.value as AccountKind)}>
          {ACCOUNT_KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
        </Select>
      )}
      <Field label="Name residents see" name="label" required maxLength={60} defaultValue={method?.label ?? ""} placeholder={NAME_HINT[kind]} />
      {kind === "upi" || kind === "qr" ? <Field label="UPI ID" name="upiId" required={kind === "upi"} optional={kind === "qr"} defaultValue={method?.upi_id ?? ""} placeholder="name@bank" autoCapitalize="none" autoComplete="off" spellCheck={false} /> : null}
      {kind === "phone" ? <Field label="Phone number" name="phone" variant="phone" required defaultValue={method?.phone ?? ""} /> : null}
      {kind === "bank" ? (
        <>
          <Field label="Account number" name="accountNumber" required inputMode="numeric" autoComplete="off" defaultValue={method?.account_number ?? ""} />
          <Field label="IFSC" name="ifsc" required autoComplete="off" autoCapitalize="characters" defaultValue={method?.ifsc ?? ""} placeholder="HDFC0001234" />
          <Field label="Bank" name="bankName" optional maxLength={60} defaultValue={method?.bank_name ?? ""} />
        </>
      ) : null}
      {kind !== "other" ? <Field label="Account holder" name="holderName" required={kind === "bank"} optional={kind !== "bank"} maxLength={80} defaultValue={method?.holder_name ?? ""} hint="Residents compare this with the name in their UPI app" /> : null}
      {kind !== "other" ? (
        <div>
          {method?.qr_version ? (
            // eslint-disable-next-line @next/next/no-img-element -- private picture, served per person
            <img src={qrSrc(method.id, method.qr_version)} alt="QR code now" className="mb-2 h-32 w-auto rounded-lg border border-zinc-200" />
          ) : null}
          <FileField label={method?.qr_version ? "New QR code picture (optional)" : kind === "qr" ? "QR code picture" : "QR code picture (optional)"} name="qr" required={kind === "qr" && !method} hint="JPG, PNG or WebP, max 5 MB" />
          {method?.qr_version && kind !== "qr" ? <label className="mt-2 flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" name="removeQr" /> Remove the QR code</label> : null}
        </div>
      ) : null}
      <label className="block text-sm">
        <span className="mb-2 block font-medium text-zinc-700">{kind === "other" ? "How to pay" : "Instructions (optional)"}</span>
        <textarea name="instructions" rows={2} maxLength={300} required={kind === "other"} defaultValue={method?.instructions ?? ""} className="w-full border bg-white px-3 py-2 text-base sm:text-sm" />
      </label>
      <QuestionEditor proofRule={method?.proof_rule ?? "optional"} questions={method?.questions ?? []} />
      <SubmitButton>Save</SubmitButton>
    </ActionForm>
  );
}

/** The methods of one level (shared, or one building), in the order residents see them. */
export function MethodList({ slug, buildingId, place, methods, canEdit }: { slug: string; buildingId: string | null; place: string; methods: MethodRow[]; canEdit: boolean }) {
  const [editing, setEditing] = useState<{ id: string; method?: MethodRow } | null>(null);
  const [result, setResult] = useState<FormState>();
  const done = (s: FormState) => { setEditing(null); setResult(s); };
  const change = async (prev: FormState, formData: FormData) => {
    setResult(undefined);
    const state = await changePaymentMethod(prev, formData);
    if (state?.success && formData.get("do") === "remove") setResult(state);
    return state;
  };
  return (
    <div>
      {result ? <div className="mb-3"><FormMessage state={result} /></div> : null}
      {methods.length > 0 ? (
        <ul className="divide-y divide-zinc-100">
          {methods.map((m, i) => (
            <li key={m.id} className="py-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="break-words font-medium text-zinc-900">{m.label}</p>
                  <p className="break-words text-sm text-zinc-600">{[KIND_LABEL[m.kind], methodSummary(m)].filter(Boolean).join(" · ")}</p>
                  {asksSummary(m) ? <p className="mt-0.5 break-words text-sm text-zinc-600">{asksSummary(m)}</p> : null}
                </div>
                <Badge tone={m.enabled ? "brand" : "neutral"}>{m.enabled ? "On" : "Off"}</Badge>
              </div>
              {canEdit ? (
                <div className="mt-2 flex flex-wrap items-start gap-2">
                  <button type="button" onClick={() => { setResult(undefined); setEditing({ id: m.id, method: m }); }} className="inline-flex min-h-10 items-center rounded-lg border border-zinc-300 bg-white px-3 text-sm font-semibold text-zinc-700 hover:bg-zinc-50" aria-label={`Edit ${m.label}`}>Edit</button>
                  <ActionForm action={change} hidden={{ slug, id: m.id, do: m.enabled ? "off" : "on" }} className="space-y-2"><SmallButton>{m.enabled ? "Turn off" : "Turn on"}</SmallButton></ActionForm>
                  {i > 0 ? <ActionForm action={change} hidden={{ slug, id: m.id, do: "up" }} className="space-y-2"><SmallButton>Move up</SmallButton></ActionForm> : null}
                  <ActionForm action={change} hidden={{ slug, id: m.id, do: "remove" }} className="space-y-2">
                    <SmallButton danger dialog confirm={`Residents will no longer see "${m.label}". Payments already made to it stay in the history.`} dialogTitle="Remove payment method" dialogConfirmLabel="Remove">Remove</SmallButton>
                  </ActionForm>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      ) : <p className="py-2 text-sm text-zinc-600">None yet</p>}
      {canEdit ? (
        <button type="button" onClick={() => { setResult(undefined); setEditing({ id: crypto.randomUUID() }); }} aria-label={`Add payment method, ${place}`}
          className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-lg border border-zinc-300 bg-white px-4 text-sm font-semibold text-zinc-800 hover:bg-zinc-50"><Icon name="plus" className="h-4 w-4" />Add payment method</button>
      ) : null}
      <Sheet open={editing !== null} title={editing?.method ? "Edit payment method" : "Add payment method"} subtitle={place} onClose={() => setEditing(null)}>
        {editing ? <MethodForm key={editing.id} slug={slug} buildingId={buildingId} id={editing.id} method={editing.method} onSaved={done} /> : null}
      </Sheet>
    </div>
  );
}

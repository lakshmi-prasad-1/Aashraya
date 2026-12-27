"use client";

import { useState } from "react";
import { ActionForm, Field, PhoneField, Select, SubmitButton } from "@/components/ui";
import { PAYMENT_METHODS, PAYMENT_METHOD_LABEL } from "@/lib/payment-methods";
import { changeReservation, createReservation } from "./actions";
import { BedPicker } from "./bed-picker";

export type ReservationValues = { id: string; name: string; phone: string; from: string; to: string; holdUntil: string; note: string; bedId: string; buildingId: string };

/** Reserve a bed, or change an existing reservation (when `existing` is given). */
export function ReservationForm({ slug, buildings, today, currency, existing, prefill }: {
  slug: string; buildings: { id: string; name: string }[]; today: string; currency: string; existing?: ReservationValues;
  prefill?: { enquiryId: string; name: string; phone: string; buildingId: string | null; from: string | null };
}) {
  const first = existing?.buildingId ?? (buildings.some((b) => b.id === prefill?.buildingId) ? prefill!.buildingId! : buildings[0]?.id ?? "");
  const [buildingId, setBuildingId] = useState(first);
  const [from, setFrom] = useState(existing?.from ?? (prefill?.from && prefill.from >= today ? prefill.from : ""));
  const [to, setTo] = useState(existing?.to ?? "");
  const [token, setToken] = useState("");

  return (
    <ActionForm action={existing ? changeReservation : createReservation} className="space-y-4"
      hidden={{ slug, ...(existing ? { reservationId: existing.id } : {}), ...(prefill ? { enquiryId: prefill.enquiryId } : {}) }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name" name="name" required maxLength={80} defaultValue={existing?.name ?? prefill?.name ?? ""} />
        <PhoneField label="Phone" name="phone" optional defaultValue={existing?.phone ?? prefill?.phone ?? ""} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {existing ? null : (
          <Select label="Building" name="buildingId" value={buildingId} onChange={(e) => setBuildingId(e.target.value)}>
            {buildings.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </Select>
        )}
        <Field label="Arrives on" name="from" type="date" required min={existing && existing.from < today ? existing.from : today} value={from} onChange={(e) => setFrom(e.target.value)} />
        <Field label="Leaves on" name="to" type="date" optional min={from || today} value={to} onChange={(e) => setTo(e.target.value)} hint="Empty = no end date" />
        {existing
          ? <Field label="Hold the bed until" name="holdUntil" type="date" required min={from} defaultValue={existing.holdUntil} />
          : (
            <Select label="If they are late, hold for" name="holdDays" defaultValue="2">
              {[0, 1, 2, 3, 5, 7, 15, 30].map((n) => <option key={n} value={n}>{n === 0 ? "Arrival day only" : `${n} ${n === 1 ? "day" : "days"}`}</option>)}
            </Select>
          )}
      </div>
      <BedPicker buildingId={buildingId} from={from} to={to} reservationId={existing?.id} initialBedId={existing?.bedId} />
      {existing ? null : (
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={`Token paid (${currency})`} name="token" inputMode="decimal" optional value={token} onChange={(e) => setToken(e.target.value)} hint="Counted as a payment on arrival" />
          {token.trim() ? (
            <>
              <Select label="Paid by" name="tokenMethod" defaultValue="cash">
                {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{PAYMENT_METHOD_LABEL[m]}</option>)}
              </Select>
              <Field label="Paid on" name="tokenOn" type="date" max={today} defaultValue={today} required />
            </>
          ) : null}
        </div>
      )}
      <Field label="Note" name="note" optional maxLength={300} defaultValue={existing?.note ?? ""} />
      <SubmitButton pendingText="Saving…">{existing ? "Save changes" : "Reserve bed"}</SubmitButton>
    </ActionForm>
  );
}

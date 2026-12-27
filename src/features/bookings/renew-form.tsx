"use client";

import { useState } from "react";
import { ActionForm, Field, Select, SubmitButton } from "@/components/ui";
import { formatMoney } from "@/lib/format";
import { renewStay } from "./actions";
import { addMonths } from "./dates";
import { BedPicker } from "./bed-picker";

export type RentOption = { id: string; label: string; amount: number; extendsItself: boolean };

/** Extend a stay: new end date, same or another bed, and optionally a new rent. */
export function RenewForm({ slug, residentId, buildingId, today, currency, stayUntil, hasBed, canChangeFees, rents, request }: {
  slug: string; residentId: string; buildingId: string; today: string; currency: string; stayUntil: string | null;
  /** False for residents without accommodation: the bed questions are left out. */
  hasBed: boolean; canChangeFees: boolean; rents: RentOption[];
  /** What the resident asked for, when they sent a request. */
  request?: { until: string | null; sameBed: boolean };
}) {
  const base = stayUntil && stayUntil > today ? stayUntil : today;
  const [until, setUntil] = useState(request ? request.until ?? "" : "");
  const [openEnded, setOpenEnded] = useState(request ? request.until === null : false);
  const [other, setOther] = useState(hasBed && request ? !request.sameBed : false);
  const [moveOn, setMoveOn] = useState(base);
  const [rent, setRent] = useState("");
  const quick = "inline-flex min-h-10 items-center rounded-lg border border-zinc-300 bg-white px-3 text-sm font-medium text-zinc-700 hover:bg-zinc-50";
  const needsDues = rents.some((r) => !r.extendsItself);

  return (
    <ActionForm action={renewStay} hidden={{ slug, residentId }} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 sm:items-end">
        <Field label="Stays until" name="until" type="date" min={today} value={openEnded ? "" : until} disabled={openEnded} required={!openEnded} onChange={(e) => setUntil(e.target.value)} />
        <label className="flex min-h-12 items-center gap-2 text-sm"><input type="checkbox" name="openEnded" checked={openEnded} onChange={(e) => setOpenEnded(e.target.checked)} /> No end date</label>
      </div>
      {openEnded ? null : (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Quick choices">
          {([[1, "+1 month"], [6, "+6 months"], [11, "+11 months"], [12, "+1 year"]] as const).map(([n, l]) => (
            <button key={n} type="button" className={quick} onClick={() => setUntil(addMonths(base, n))}>{l}</button>
          ))}
        </div>
      )}

      {hasBed ? (
        <fieldset className="space-y-3">
          <legend className="mb-2 text-sm font-medium text-zinc-700">Bed</legend>
          <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
            <label className="flex min-h-10 items-center gap-2"><input type="radio" name="bedChoice" value="same" checked={!other} onChange={() => setOther(false)} /> Same bed</label>
            <label className="flex min-h-10 items-center gap-2"><input type="radio" name="bedChoice" value="other" checked={other} onChange={() => setOther(true)} /> Another bed</label>
          </div>
          {other ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Moves on" name="moveOn" type="date" required value={moveOn} onChange={(e) => setMoveOn(e.target.value)} hint={moveOn > today ? "Moves automatically on this day" : undefined} />
              <BedPicker label="New bed" buildingId={buildingId} from={moveOn} residentId={residentId} />
            </div>
          ) : null}
        </fieldset>
      ) : null}

      {canChangeFees && rents.length > 0 ? (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label={`New rent (${currency})`} name="rent" inputMode="decimal" optional value={rent} onChange={(e) => setRent(e.target.value)} hint="Empty = same rent" />
            {rent.trim() ? (
              <>
                <Select label="For which fee" name="assignmentId" defaultValue={rents[0].id}>
                  {rents.map((r) => <option key={r.id} value={r.id}>{r.label} (now {formatMoney(r.amount, currency)})</option>)}
                </Select>
                <Field label="New rent from" name="rentFrom" type="date" required defaultValue={base} hint="Paid months keep the old rent" />
              </>
            ) : null}
          </div>
          {needsDues && !openEnded ? (
            <label className="flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" name="extendDues" defaultChecked /> Add fees up to the new end date</label>
          ) : null}
        </div>
      ) : null}

      <Field label="Note" name="note" optional maxLength={500} hint={request ? "The resident sees this reply" : undefined} />
      <SubmitButton pendingText="Saving…">{request ? "Approve and extend" : "Extend stay"}</SubmitButton>
    </ActionForm>
  );
}

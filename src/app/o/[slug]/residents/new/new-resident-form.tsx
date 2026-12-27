"use client";

import { useState } from "react";
import { createResident } from "@/features/residents/actions";
import { CustomFieldInputs, ResidentFields, type ResidentDefaults, type ResidentTypeOption } from "@/features/residents/form-fields";
import { PhotoField } from "@/features/residents/photo-field";
import type { FieldDef } from "@/features/residents/custom-fields";
import { ActionForm, Field, Select, SubmitButton } from "@/components/ui";
import { PAYMENT_METHODS, PAYMENT_METHOD_LABEL } from "@/lib/payment-methods";
import { formatMoney } from "@/lib/format";
import { FeeAmountFields, planRhythm, type PlanCycle } from "@/features/billing/fee-amount-fields";
import type { RuleTerms } from "@/features/billing/cycle";

type Building = { id: string; name: string };
export type FreeBed = { bed_id: string; building_id: string; floor_label: string; room_label: string; bed_label: string };
export type RentPlan = PlanCycle & { id: string; name: string; building_id: string | null };

const methods = PAYMENT_METHODS.map((m) => <option key={m} value={m}>{PAYMENT_METHOD_LABEL[m]}</option>);

/** Adds a resident and, when wanted, their bed, rent, deposit and first payment in the same save. */
export function NewResidentForm({
  slug, buildings, types, defs, freeBeds, today, currency, plans, rules, canFees, canPay, enquiryId, initialBuildingId, defaults, reservation,
}: {
  slug: string; buildings: Building[]; types: ResidentTypeOption[]; defs: FieldDef[]; freeBeds: FreeBed[]; today: string; currency: string;
  plans: RentPlan[];
  /** The billing rule of each building, by building id. */
  rules: Record<string, RuleTerms>; canFees: boolean; canPay: boolean;
  /** Set when the resident is being added from an enquiry. */
  enquiryId?: string; initialBuildingId?: string; defaults?: ResidentDefaults;
  /** Set when a reserved person has arrived: their building and bed are fixed. */
  reservation?: { id: string; bed: string; token: number };
}) {
  const [buildingId, setBuildingId] = useState(buildings.some((b) => b.id === initialBuildingId) ? (initialBuildingId as string) : (buildings[0]?.id ?? ""));
  const [typeId, setTypeId] = useState(types[0]?.id ?? "");
  const [withRent, setWithRent] = useState(false);
  const [withDeposit, setWithDeposit] = useState(false);
  const [withPayment, setWithPayment] = useState(false);
  const [planId, setPlanId] = useState("");
  const [paymentKey] = useState(() => crypto.randomUUID());   // makes a retry or double click safe
  const type = types.find((t) => t.id === typeId);
  const beds = freeBeds.filter((b) => b.building_id === buildingId);
  const buildingPlans = plans.filter((p) => p.building_id === null || p.building_id === buildingId);
  const plan = buildingPlans.find((p) => p.id === planId);
  const rule = rules[buildingId];
  const box = "space-y-3 rounded-lg border border-zinc-200 p-4";
  const tick = "flex min-h-10 items-center gap-2 text-sm font-medium text-zinc-800";

  return (
    <ActionForm action={createResident} className="space-y-4"
      hidden={{ slug, ...(enquiryId ? { enquiryId } : {}), ...(reservation ? { reservationId: reservation.id, buildingId } : {}) }}>
      {reservation ? null : (
        <Select label="Building" name="buildingId" value={buildingId} onChange={(e) => setBuildingId(e.target.value)}>
          {buildings.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </Select>
      )}

      <div onChange={(e) => {
        const t = e.target as unknown as HTMLSelectElement;
        if (t.name === "residentTypeId") setTypeId(t.value);
      }} className="space-y-3">
        <ResidentFields types={types} today={today} defaults={defaults} />
      </div>

      <PhotoField optional />

      <CustomFieldInputs defs={defs} />

      <div className="grid gap-3 sm:grid-cols-2">
        {reservation ? (
          <p className="text-sm text-zinc-700"><span className="mb-2 block font-medium">Bed</span>{reservation.bed} (reserved for them)</p>
        ) : type?.includes_stay ? (
          <Select label="Bed" optional hint={beds.length === 0 ? "No free beds in this building right now." : "You can give a bed later."} name="bedId" defaultValue="">
            <option value="">No bed yet</option>
            {beds.map((b) => (
              <option key={b.bed_id} value={b.bed_id}>{b.floor_label} · Room {b.room_label} · Bed {b.bed_label}</option>
            ))}
          </Select>
        ) : (
          <p className="text-sm text-zinc-600">This resident type does not include a bed.</p>
        )}
        <Field label="Stays until" name="stayUntil" type="date" optional min={today} />
      </div>

      {canFees && rule ? (
        <div className={box}>
          <label className={tick}><input type="checkbox" name="withRent" checked={withRent} onChange={(e) => setWithRent(e.target.checked)} /> Set the fee now</label>
          {withRent ? (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <Select label="Fee plan" name="planId" value={plan ? planId : ""} onChange={(e) => setPlanId(e.target.value)}>
                  <option value="">Custom amount</option>
                  {buildingPlans.map((p) => <option key={p.id} value={p.id}>{p.name} ({formatMoney(p.amount, currency)} {planRhythm(p, rule)})</option>)}
                </Select>
                <Field key={planId} label="Fee name" name="rentLabel" required defaultValue={plan?.name ?? "Rent"} maxLength={80} />
              </div>
              <FeeAmountFields key={plan?.id ?? "custom"} amountName="rentAmount" plan={plan} rule={rule} currency={currency} payBy />
            </>
          ) : null}
        </div>
      ) : null}

      {canPay ? (
        <div className={box}>
          <label className={tick}><input type="checkbox" name="withDeposit" checked={withDeposit} onChange={(e) => setWithDeposit(e.target.checked)} /> Security deposit received</label>
          {withDeposit ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={`Deposit (${currency})`} name="depositAmount" inputMode="decimal" required />
              <Select label="Deposit paid by" name="depositMethod" defaultValue="cash">{methods}</Select>
            </div>
          ) : null}
        </div>
      ) : null}

      {canPay ? (
        <div className={box}>
          {reservation && reservation.token > 0 ? <p className="text-sm text-zinc-700">Their token of {formatMoney(reservation.token, currency)} is added as a payment already.</p> : null}
          <label className={tick}><input type="checkbox" name="withPayment" checked={withPayment} onChange={(e) => setWithPayment(e.target.checked)} /> Payment received now</label>
          {withPayment ? (
            <>
              <input type="hidden" name="paymentKey" value={paymentKey} />
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label={`Paid (${currency})`} name="paymentAmount" inputMode="decimal" required />
                <Select label="Paid by" name="paymentMethod" defaultValue="cash">{methods}</Select>
                <Field label="Reference" name="paymentReference" optional maxLength={100} />
              </div>
              <p className="text-sm text-zinc-600">Extra money is kept as advance.</p>
            </>
          ) : null}
        </div>
      ) : null}

      <SubmitButton pendingText="Saving…">Add resident</SubmitButton>
    </ActionForm>
  );
}

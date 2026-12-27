"use client";

import { useEffect, useRef, useState } from "react";
import { ActionForm, Field, Select, SubmitButton } from "@/components/ui";
import { BedPicker } from "@/features/bookings/bed-picker";
import { describeCycle } from "@/features/billing/cycle";
import { formatMoney } from "@/lib/format";
import { changeFee, moveResident, previewFeeChange, previewMove, swapBeds, type Preview } from "./move-actions";

export type MoveFee = { id: string; label: string; amount: number; cycle_unit: string | null; cycle_every: number | null };
export type MovePlan = { id: string; name: string; amount: number; building_id: string | null; cycle_mode: string; cycle_unit: string | null; cycle_every: number | null };
export type MoveBuilding = { id: string; name: string };

/** Asks the database what the form would do, shortly after the last change, and shows the answer. */
function FeePreview({ ask, ready }: { ask: (fd: FormData) => Promise<Preview>; ready: (fd: FormData) => boolean }) {
  const anchor = useRef<HTMLDivElement>(null);
  const [answer, setAnswer] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const form = anchor.current?.closest("form");
    if (!form) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let latest = 0;   // an older answer must never replace a newer one
    const run = async () => {
      const id = ++latest;
      const fd = new FormData(form);
      if (!ready(fd)) { setAnswer(null); setBusy(false); return; }
      setBusy(true);
      const res = await ask(fd).catch((): Preview => ({ error: "Could not check the amounts. Check your internet." }));
      if (id === latest) { setAnswer(res); setBusy(false); }
    };
    const schedule = () => { clearTimeout(timer); timer = setTimeout(run, 400); };
    form.addEventListener("input", schedule);
    form.addEventListener("change", schedule);
    return () => { latest = -1; clearTimeout(timer); form.removeEventListener("input", schedule); form.removeEventListener("change", schedule); };
  }, [ask, ready]);

  return (
    <div ref={anchor} aria-live="polite">
      {answer || busy ? (
        <div className={`rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-sm text-zinc-800 ${busy ? "opacity-60" : ""}`}>
          {!answer ? "Checking…" : "error" in answer ? <p className="text-amber-800">{answer.error}</p> : answer.lines.map((l) => <p key={l}>{l}</p>)}
        </div>
      ) : null}
    </div>
  );
}

function planCycle(p: MovePlan) {
  return p.cycle_mode === "every" ? ` · ${describeCycle(p.cycle_unit, p.cycle_every)}` : "";
}

/** "Same amount / New amount / Fee plan / Stop" for one fee. */
function FeeChoice({ fee, plans, currency, allowKeep, value, onChange }: {
  fee: MoveFee; plans: MovePlan[]; currency: string; allowKeep: boolean; value: string; onChange: (v: string) => void;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <input type="hidden" name="fee" value={fee.id} />
      <Select label={`${fee.label} (now ${formatMoney(fee.amount, currency)} ${describeCycle(fee.cycle_unit, fee.cycle_every)})`} name={`action:${fee.id}`} value={value} onChange={(e) => onChange(e.target.value)}>
        {allowKeep ? <option value="keep">Same amount</option> : null}
        <option value="amount">New amount</option>
        {plans.length > 0 ? <option value="plan">Another fee plan</option> : null}
        <option value="stop">Stop this fee</option>
      </Select>
      {value === "amount" ? <Field label="New amount" name={`amount:${fee.id}`} inputMode="decimal" required /> : null}
      {value === "plan" ? (
        <Select label="Fee plan" name={`plan:${fee.id}`} defaultValue="" required>
          <option value="" disabled>Choose a plan…</option>
          {plans.map((p) => <option key={p.id} value={p.id}>{p.name} · {formatMoney(p.amount, currency)}{planCycle(p)}</option>)}
        </Select>
      ) : null}
    </div>
  );
}

function Timing({ dateLabel }: { dateLabel: string }) {
  return (
    <Select label="Change starts" name="timing" defaultValue="next">
      <option value="next">From the next period</option>
      <option value="now">{dateLabel}</option>
    </Select>
  );
}

const moveReady = (fd: FormData) => Boolean(fd.get("date")) && (!fd.has("needsBed") || Boolean(fd.get("bedId"))) && fd.has("fee") && feesFilled(fd);
function feesFilled(fd: FormData) {
  return fd.getAll("fee").every((id) => {
    const action = fd.get(`action:${id}`);
    return action === "amount" ? Boolean(fd.get(`amount:${id}`)) : action === "plan" ? Boolean(fd.get(`plan:${id}`)) : true;
  });
}

/** Move to another bed, in this building or another one, today, earlier or on a planned day, with the fees that go with it. */
export function MoveForm({ slug, residentId, buildingId, buildings, needsBed, today, currency, fees, plans, canChangeFees }: {
  slug: string; residentId: string; buildingId: string; buildings: MoveBuilding[];
  /** False for residents without accommodation: they only change building. */
  needsBed: boolean; today: string; currency: string; fees: MoveFee[]; plans: MovePlan[]; canChangeFees: boolean;
}) {
  const targets = needsBed ? buildings : buildings.filter((b) => b.id !== buildingId);
  const [target, setTarget] = useState(needsBed ? buildingId : targets[0]?.id ?? "");
  const [date, setDate] = useState(today);
  const [choice, setChoice] = useState<Record<string, string>>({});
  const available = plans.filter((p) => p.cycle_mode !== "once" && (p.building_id === null || p.building_id === target));
  const changing = canChangeFees && fees.some((f) => (choice[f.id] ?? "keep") !== "keep");

  return (
    <ActionForm action={moveResident} hidden={{ slug, residentId, currency, ...(needsBed ? { needsBed: "1" } : {}) }} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        {targets.length > 1 || !needsBed ? (
          <Select label="Building" name="buildingId" value={target} onChange={(e) => setTarget(e.target.value)}>
            {targets.map((b) => <option key={b.id} value={b.id}>{b.name}{b.id === buildingId ? " (now)" : ""}</option>)}
          </Select>
        ) : <input type="hidden" name="buildingId" value={target} />}
        <Field label="Move date" name="date" type="date" required value={date} max={needsBed ? undefined : today} onChange={(e) => setDate(e.target.value)}
          hint={date > today ? "The bed is held, and the move happens by itself on that day." : undefined} />
        {needsBed ? <BedPicker key={target} label="New bed" buildingId={target} from={date} residentId={residentId} /> : null}
      </div>
      {canChangeFees && fees.length > 0 ? (
        <div className="space-y-3 border-t border-zinc-100 pt-4">
          {fees.map((f) => (
            <FeeChoice key={`${f.id}-${target}`} fee={f} plans={available} currency={currency} allowKeep value={choice[f.id] ?? "keep"} onChange={(v) => setChoice((c) => ({ ...c, [f.id]: v }))} />
          ))}
          {changing ? <div className="grid gap-3 sm:grid-cols-2"><Timing dateLabel="From the move date" /></div> : null}
          <FeePreview ask={previewMove} ready={moveReady} />
        </div>
      ) : null}
      <Field label="Note" name="note" optional maxLength={300} />
      <SubmitButton pendingText="Moving…">{date > today ? "Plan move" : "Move"}</SubmitButton>
    </ActionForm>
  );
}

/** Change one fee without moving. */
export function ChangeFeeForm({ slug, fees, plans, today, currency }: { slug: string; fees: MoveFee[]; plans: MovePlan[]; today: string; currency: string }) {
  const [action, setAction] = useState("amount");
  const [feeId, setFeeId] = useState("");
  const fee = fees.find((f) => f.id === feeId) ?? fees[0];   // a changed fee continues under a new id
  return (
    <ActionForm action={changeFee} hidden={{ slug, currency }} className="space-y-3">
      {fees.length > 1 ? (
        <Select label="Fee" value={fee.id} onChange={(e) => setFeeId(e.target.value)}>
          {fees.map((f) => <option key={f.id} value={f.id}>{f.label} · {formatMoney(f.amount, currency)}</option>)}
        </Select>
      ) : null}
      <FeeChoice key={fee.id} fee={fee} plans={plans.filter((p) => p.cycle_mode !== "once")} currency={currency} allowKeep={false} value={action} onChange={setAction} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Date" name="date" type="date" defaultValue={today} required />
        <Timing dateLabel="From this date" />
      </div>
      <FeePreview ask={previewFeeChange} ready={feesFilled} />
      <Field label="Note" name="note" optional maxLength={300} />
      <SubmitButton pendingText="Saving…">Save change</SubmitButton>
    </ActionForm>
  );
}

/** Two residents of one building change places. */
export function SwapForm({ slug, residentId, people, today }: { slug: string; residentId: string; people: { id: string; name: string; bed: string }[]; today: string }) {
  return (
    <ActionForm action={swapBeds} hidden={{ slug, residentId }} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Select label="Swap with" name="otherId" defaultValue="" required>
          <option value="" disabled>Choose a resident…</option>
          {people.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.bed}</option>)}
        </Select>
        <Field label="Date" name="date" type="date" defaultValue={today} max={today} required />
      </div>
      <SubmitButton pendingText="Swapping…">Swap beds</SubmitButton>
    </ActionForm>
  );
}

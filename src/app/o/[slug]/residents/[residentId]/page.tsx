import { Badge, ButtonLink, Card, PageHeader, SectionTitle, th, td } from "@/components/kit";
import { Disclosure } from "@/components/disclosure";
import { cancelNotice, giveNotice } from "@/features/growth/actions";
import { Icon } from "@/components/icons";
import { reminderMessage, whatsappLink } from "@/lib/whatsapp";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { addDays, dueStatus, formatDate, formatMoney, todayIn } from "@/lib/format";
import { describeCycle, SYSTEM_DEFAULT_RULE, type RuleTerms } from "@/features/billing/cycle";
import { DUE_STATUS_LABEL, DUE_STATUS_TONE } from "@/lib/status";
import { ActionForm, Field, Select, SmallButton, SubmitButton } from "@/components/ui";
import { FileField } from "@/components/file-input";
import {
  addResidentDocument, archiveResidentDocument, checkInResident, checkOutResident, deleteResident, reactivateResident, updateResident,
} from "@/features/residents/actions";
import { addAdjustment, recordDeposit, renewAssignment, setFeeAuto, reversePayment } from "@/features/fees/actions";
import { CustomFieldInputs, ResidentFields } from "@/features/residents/form-fields";
import type { FieldDef } from "@/features/residents/custom-fields";
import { ResidentPhoto } from "@/features/residents/resident-photo";
import { Avatar } from "@/components/avatar";
import { photoSrc } from "@/lib/photos/photo-url";
import { summarizeFees } from "@/features/portal/fee-summary";
import { StaySection } from "@/features/bookings/stay-section";
import { MoveSection } from "@/features/residents/move-section";
import { ChangeFeeForm } from "@/features/residents/move-forms";
import { feeLines, moveTitle, type FeeResult } from "@/features/residents/move-text";
import { InlineDisclosure } from "@/components/disclosure";
import { AssignFeeForm, CorrectFeeForm, RecordPaymentForm } from "./resident-forms";
import { ResidentLoginPanel } from "./portal-forms";
import { createAdminClient } from "@/lib/supabase/admin";

import { WaitingPayments } from "@/features/payments/waiting-notice";

export const metadata = { title: "Resident" };

/** Shown where a detail has not been filled in. */
const NONE = "Not added";
const METHOD_LABEL: Record<string, string> = { cash: "Cash", upi: "UPI", bank_transfer: "Bank transfer", card: "Card", cheque: "Cheque", other: "Other" };

export default async function ResidentPage({
  params, searchParams,
}: { params: Promise<{ slug: string; residentId: string }>; searchParams: Promise<{ notice?: string }> }) {
  const { slug, residentId } = await params;
  const { notice } = await searchParams;
  if (!z.string().uuid().safeParse(residentId).success) notFound();
  const supabase = await createClient();
  // The resident is read while the organization loads (they do not depend on each other). One from another organization is not found.
  const [{ org, can }, residentRes, movesRes] = await Promise.all([
    getOrgContext(slug),
    supabase.from("residents").select("*").eq("id", residentId).maybeSingle(),
    supabase.from("resident_moves").select("id, kind, from_building_id, to_building_id, from_label, to_label, moved_on, fees, note").eq("resident_id", residentId).order("created_at", { ascending: false }),
  ]);
  const resident = residentRes.data;
  if (!resident || resident.organization_id !== org.id) notFound();

  const [canManage, canFeesView, canFeesManage, canPay, canWaive, canReverse] = await Promise.all([
    can("residents.manage"), can("fees.view"), can("fees.manage"), can("payments.record"), can("fees.waive"), can("payments.reverse"),
  ]);
  const today = todayIn(org.timezone);
  const active = resident.status === "active";
  const none = Promise.resolve({ data: null });
  const moves = movesRes.data ?? [];
  // Someone who came from another building has older bills and beds there. Whoever may see this resident (checked above by
  // the resident row itself) sees their whole history, also when that other building is not one of theirs.
  const history = moves.some((m) => m.kind === "building") ? createAdminClient() : supabase;

  // Two reads need an answer from another one (payment proofs need the payment ids, the login needs its profile id). Each
  // starts as soon as that one answer is back instead of waiting for the whole wave below.
  const paymentsLoad = canFeesView
    ? Promise.resolve(history.from("payments").select("id, building_id, receipt_no, amount, method, reference, paid_on, reversed_at, reverse_reason").eq("resident_id", residentId).order("paid_on", { ascending: false }).order("created_at", { ascending: false }))
    : null;
  const loadProofs = async () => {
    const ids = ((await paymentsLoad)?.data ?? []).map((p) => p.id);
    if (ids.length === 0) return [];
    const { data } = await supabase.from("attachments").select("id, entity_id, file_name").eq("organization_id", org.id).eq("entity_type", "payment").in("entity_id", ids).is("archived_at", null);
    return data ?? [];
  };
  const loadLoginProfile = async () => {
    if (!canManage) return null;
    const { data: link } = await supabase.from("resident_logins").select("profile_id").eq("resident_id", residentId).maybeSingle();
    if (!link) return null;
    return (await createAdminClient().from("profiles").select("login_id, status").eq("id", link.profile_id).maybeSingle()).data;
  };

  // One wave for everything that only needs the resident row (details, beds, documents, money, login).
  const [buildings, types, defs, staysRes, freeBedsRes, currentBedRes, docsRes, money, paymentProofs, loginProfile] = await Promise.all([
    supabase.from("buildings").select("id, name").eq("organization_id", org.id),
    supabase.from("resident_types").select("id, name, includes_stay, includes_food").eq("organization_id", org.id).order("sort_order"),
    supabase.from("custom_field_definitions").select("id, key, label, field_type, options, required").eq("organization_id", org.id).eq("entity", "resident").is("archived_at", null).order("sort_order"),
    // past and present beds with their names (an archived bed is not in bed_directory, so embed from the stay)
    history.from("stays").select("id, building_id, bed_id, start_date, end_date, beds(label, rooms(label))").eq("resident_id", residentId).order("start_date", { ascending: false }),
    canManage && active
      ? supabase.from("bed_directory").select("bed_id, floor_label, floor_order, room_label, bed_label")
          .eq("building_id", resident.building_id).eq("bed_status", "active").is("resident_id", null)
          .order("floor_order").order("room_label").order("bed_label")
      : none,
    supabase.from("bed_directory").select("bed_id, floor_label, room_label, bed_label, occupied_since").eq("resident_id", residentId).maybeSingle(),
    supabase.from("attachments").select("id, label, file_name, mime_type, size_bytes, created_at")
      .eq("organization_id", org.id).eq("entity_type", "resident_document").eq("entity_id", residentId).is("archived_at", null)
      .order("created_at", { ascending: false }),
    canFeesView
      ? Promise.all([
          history.from("due_balances").select("*").eq("resident_id", residentId).order("due_date"),
          paymentsLoad!,
          history.from("resident_balances").select("outstanding, credit, deposit_balance").eq("resident_id", residentId).single(),
          history.from("resident_fee_assignments").select("id, label, amount, cycle_unit, cycle_every, start_date, status, auto_extend_days, replaces").eq("resident_id", residentId).order("created_at", { ascending: false }),
          history.from("deposit_transactions").select("id, kind, amount, method, txn_date, note").eq("resident_id", residentId).order("txn_date", { ascending: false }),
          supabase.from("fee_plans").select("id, name, amount, building_id, cycle_mode, cycle_unit, cycle_every, service").eq("organization_id", org.id).is("archived_at", null).order("name"),
          supabase.from("billing_rules")
            .select("building_id, cycle_unit, cycle_every, period_anchor, first_period, due_basis, due_offset_days, due_day_of_month, due_month_shift, checkout_rule, auto_extend_days, initial_terms")
            .eq("organization_id", org.id).or(`building_id.is.null,building_id.eq.${resident.building_id}`),
        ])
      : Promise.resolve(null),
    loadProofs(),
    loadLoginProfile(),
  ]);
  const buildingName = new Map((buildings.data ?? []).map((b) => [b.id, b.name]));   // only the buildings this person may open
  const placeOf = (id: string | null) => buildingName.get(id ?? "") ?? "Another building";
  const homeName = buildingName.get(resident.building_id);
  const elsewhere = (id: string | null) => (id !== null && id !== resident.building_id ? placeOf(id) : null);
  const docs = docsRes.data ?? [];
  const type = (types.data ?? []).find((t) => t.id === resident.resident_type_id);
  const stays = staysRes.data ?? [];
  const freeBeds = (freeBedsRes.data ?? []) as { bed_id: string; floor_label: string; floor_order: number; room_label: string; bed_label: string }[];
  const currentBed = currentBedRes.data;
  const bedName = new Map(stays.map((s) => {
    const bed = Array.isArray(s.beds) ? s.beds[0] : s.beds;
    const room = bed && (Array.isArray(bed.rooms) ? bed.rooms[0] : bed.rooms);
    return [s.bed_id, `${elsewhere(s.building_id) ? `${elsewhere(s.building_id)} · ` : ""}Room ${room?.label ?? "?"} · Bed ${bed?.label ?? "?"}`] as const;
  }));

  // ---- money ---------------------------------------------------------------------------------------------
  const dues = money?.[0].data ?? [];
  const payments = money?.[1].data ?? [];
  const proofByPayment = new Map(paymentProofs.map((a) => [a.entity_id, a]));
  const balance = money?.[2].data ?? { outstanding: 0, credit: 0, deposit_balance: 0 };
  const assignments = money?.[3].data ?? [];
  const deposits = money?.[4].data ?? [];
  const allPlans = (money?.[5].data ?? []).map((p) => ({ ...p, amount: Number(p.amount) }));
  const plans = allPlans.filter((p) => p.building_id === null || p.building_id === resident.building_id);
  const runningFees = assignments.filter((a) => a.status === "active" && a.cycle_unit).map((a) => ({ id: a.id, label: a.label, amount: Number(a.amount), cycle_unit: a.cycle_unit, cycle_every: a.cycle_every }));
  // the billing rule that applies to this resident's building: its own, else the organization's, else the standard one
  const ruleRows = (money?.[6].data ?? []) as (RuleTerms & { building_id: string | null })[];
  const ownRule = ruleRows.find((r) => r.building_id === resident.building_id);
  const orgRule = ruleRows.find((r) => r.building_id === null);
  const ruleTerms: RuleTerms = ownRule ?? orgRule ?? SYSTEM_DEFAULT_RULE;
  const ruleSource: "building" | "organization" | "default" = ownRule ? "building" : orgRule ? "organization" : "default";
  const openDues = dues.filter((d) => Number(d.outstanding) > 0).map((d) => ({ due_id: d.due_id, label: d.label, due_date: d.due_date, outstanding: Number(d.outstanding) }));
  const outstanding = Number(balance.outstanding);
  // the same sums the resident sees in their own login
  const fees = summarizeFees(dues.map((d) => ({ due_date: d.due_date, amount: Number(d.amount), adjustment: Number(d.adjustment), paid: Number(d.paid), outstanding: Number(d.outstanding) })), today);
  const hidden = { slug, residentId };
  const photo = photoSrc(residentId, resident.photo_updated_at);
  const cur = org.currency;
  const customValues = resident.custom as Record<string, unknown>;
  const customFields = (defs.data ?? []) as FieldDef[];
  const displayCustomValue = (field: FieldDef) => {
    const value = customValues[field.key];
    if (field.field_type === "boolean") return value === true ? "Yes" : "No";
    if (field.field_type === "date" && typeof value === "string") return formatDate(value);
    if (typeof value === "string" && value.trim()) return value;
    if (typeof value === "number") return String(value);
    return NONE;
  };


  const reminderLink = canFeesView && active && outstanding > 0
    ? whatsappLink(resident.phone, reminderMessage({ residentName: resident.full_name, orgName: org.name, buildingName: homeName, amountText: formatMoney(outstanding, cur), oldestDueText: openDues[0] ? formatDate(openDues[0].due_date) : null }))
    : null;
  const noReminderNumber = canFeesView && active && outstanding > 0 && !reminderLink;
  const phoneLink = resident.phone ? <a href={`tel:${resident.phone}`} className="inline-flex min-h-10 items-center font-medium text-blue-700 hover:underline">{resident.phone}</a> : null;
  const summaryButton = "inline-flex min-h-10 cursor-pointer list-none items-center rounded-lg border border-zinc-300 bg-white px-3 text-sm font-semibold text-zinc-700 hover:border-zinc-400 hover:bg-zinc-50 [&::-webkit-details-marker]:hidden";
  const sectionLink = "inline-flex min-h-10 items-center rounded-lg border border-zinc-300 bg-white px-3 text-sm font-medium text-zinc-700 hover:border-zinc-400 hover:bg-zinc-50";
  const dlLabel = "text-sm font-medium text-zinc-600";

  return (
    <>
      <PageHeader
        back={{ href: `/o/${slug}/residents`, label: "Residents" }}
        title={<span className="flex items-center gap-4"><Avatar name={resident.full_name} src={photo} className="h-14 w-14 font-sans text-lg sm:h-16 sm:w-16" /><span className="min-w-0 break-words">{resident.full_name}</span></span>}
        subtitle={
          <span className="flex flex-wrap items-center gap-x-2">
            <span>{resident.code}</span>
            <span>{homeName}</span>
            <span>{type?.name}</span>
            {phoneLink ?? <span>No phone</span>}
            <span>Joined {formatDate(resident.join_date)}</span>
            {!active ? <span className="text-zinc-500">Left {formatDate(resident.left_on)}</span> : null}
          </span>
        }
        actions={
          <>
            {canFeesView && canPay ? <ButtonLink href="#payments">Record payment</ButtonLink> : null}
            {reminderLink ? (
              <a href={reminderLink} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-zinc-300 bg-white px-4 py-2.5 text-sm font-semibold text-zinc-800 transition-colors hover:border-zinc-400 hover:bg-zinc-50">
                <Icon name="phone" className="h-4 w-4" />Remind on WhatsApp
              </a>
            ) : null}
          </>
        }
      />
      {notice ? <p role="status" className="-mt-2 mb-6 flex items-start gap-2 text-sm text-zinc-700"><Icon name="info" className="mt-0.5 h-4 w-4 shrink-0 text-zinc-500" />{notice}</p> : null}
      {noReminderNumber ? <p className="-mt-2 mb-6 text-sm text-zinc-600">Add a mobile number to send reminders.</p> : null}

      {canFeesView ? (
        <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {([
            ["Total Fees", fees.total, false],
            ["Paid", fees.paid, false],
            ["Pending", outstanding, false],
            ["Due", fees.dueNow, fees.dueNow > 0],
            ["Advance", Number(balance.credit), false],
            ["Deposit", Number(balance.deposit_balance), false],
          ] as const).map(([label, amount, alert]) => (
            <div key={label} className="rounded-lg border border-zinc-200 bg-white px-3 py-2.5 shadow-card sm:px-4">
              <div className="text-sm text-zinc-600">{label}</div>
              <div className={`text-lg font-semibold tabular-nums ${alert ? "text-red-700" : "text-zinc-900"}`}>{formatMoney(amount, cur)}</div>
            </div>
          ))}
        </div>
      ) : null}

      {active && resident.planned_leave_on ? (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <p>
            <span className="font-semibold">Leaving on {formatDate(resident.planned_leave_on)}.</span>{" "}
            Gave notice on {formatDate(resident.notice_on)}.{resident.notice_note ? ` ${resident.notice_note}` : ""}
            {resident.planned_leave_on < today ? " The leaving date has passed: check them out when they have left." : ""}
          </p>
          {canManage ? (
            <ActionForm action={cancelNotice} hidden={{ slug, residentId }}>
              <SmallButton pendingText="Cancelling…" confirm="Cancel this notice? They will stay.">Cancel notice</SmallButton>
            </ActionForm>
          ) : null}
        </div>
      ) : null}

      <nav aria-label="On this page" className="mb-6 flex flex-wrap gap-2">
        <a href="#details" className={sectionLink}>Details</a>
        <a href="#bed" className={sectionLink}>Bed</a>
        {canManage && active ? <a href="#stay" className={sectionLink}>Stay period</a> : null}
        {canFeesView ? <a href="#money" className={sectionLink}>Money</a> : null}
        <a href="#documents" className={sectionLink}>Documents</a>
      </nav>

      {canManage && active ? (
        <div className="mb-6">
          <Disclosure title="More" hint="Notice and check out">
            <h2 className="font-display text-xl font-medium tracking-tight text-zinc-900">Notice to leave</h2>
            <p className="mt-1 text-sm leading-6 text-zinc-600">
              You are reminded 3 days before. {resident.planned_leave_on ? "Saving again changes the date." : ""}
            </p>
            <ActionForm action={giveNotice} hidden={{ slug, residentId }} className="mt-3 space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Will leave on" name="leaveOn" type="date" min={resident.join_date} defaultValue={resident.planned_leave_on ?? addDays(today, 30)} required />
                <Field label="Note" name="note" optional maxLength={300} defaultValue={resident.notice_note ?? ""} placeholder="e.g. Job moved to another city" />
              </div>
              <SubmitButton pendingText="Saving…">{resident.planned_leave_on ? "Change leaving date" : "Save notice"}</SubmitButton>
            </ActionForm>
            <h2 className="mt-8 border-t border-zinc-100 pt-6 font-display text-xl font-medium tracking-tight text-zinc-900">Check out</h2>
            <p className="mt-1 text-sm leading-6 text-zinc-600">
              Ends the stay and stops the fees. {canFeesView && outstanding > 0 ? <b className="text-red-700">Pending {formatMoney(outstanding, cur)}.</b> : null}
              {canFeesView && Number(balance.deposit_balance) > 0 ? ` Deposit of ${formatMoney(balance.deposit_balance, cur)} to refund or deduct below.` : ""}
            </p>
            <ActionForm action={checkOutResident} hidden={hidden} className="mt-3 space-y-3">
              <div className="grid gap-3 sm:grid-cols-3 sm:items-end">
                <Field
                  label="Check-out date"
                  name="date"
                  type="date"
                  min={currentBed?.occupied_since ? addDays(currentBed.occupied_since, 1) : undefined}
                  defaultValue={currentBed?.occupied_since && today <= currentBed.occupied_since ? addDays(currentBed.occupied_since, 1) : today}
                  hint={currentBed?.occupied_since ? `Must be after the check-in date (${formatDate(currentBed.occupied_since)}).` : undefined}
                  required
                />
                {canWaive ? <label className="flex min-h-12 items-center gap-2 text-sm"><input type="checkbox" name="waive" /> Waive pending fees</label> : <span />}
                {canWaive ? <Field label="Reason for waiving" optional name="reason" /> : null}
              </div>
              <SmallButton danger dialog confirm="Check this resident out? This ends their stay and fees." dialogTitle="Check out resident" dialogConfirmLabel="Check out">Check out</SmallButton>
            </ActionForm>
          </Disclosure>
        </div>
      ) : null}

      <div className="space-y-6">
        {/* ---------------- Details ---------------- */}
        <div id="details" className="scroll-mt-20"><Card>
          <SectionTitle>Details</SectionTitle>
          {canManage ? <ResidentPhoto slug={slug} residentId={residentId} name={resident.full_name} src={photo} /> : null}
          <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
            {[
              ["Resident type", type?.name ?? NONE],
              ["Building", homeName ?? NONE],
              ["Alternate phone", resident.alt_phone ?? NONE],
              ["Joining date", formatDate(resident.join_date)],
              ["Guardian or emergency contact", resident.guardian_name ?? NONE],
              ["Guardian phone", resident.guardian_phone ?? NONE],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className={dlLabel}>{label}</dt>
                <dd className="mt-1 break-words text-sm text-zinc-900">{value}</dd>
              </div>
            ))}
            <div className="sm:col-span-2 lg:col-span-3">
              <dt className={dlLabel}>Home address</dt>
              <dd className="mt-1 whitespace-pre-wrap break-words text-sm text-zinc-900">{resident.address || NONE}</dd>
            </div>
            <div className="sm:col-span-2 lg:col-span-3">
              <dt className={dlLabel}>Notes</dt>
              <dd className="mt-1 whitespace-pre-wrap break-words text-sm text-zinc-900">{resident.notes || NONE}</dd>
            </div>
            {customFields.map((field) => (
              <div key={field.id}>
                <dt className={dlLabel}>{field.label}</dt>
                <dd className="mt-1 break-words text-sm text-zinc-900">{displayCustomValue(field)}</dd>
              </div>
            ))}
          </dl>
          {canManage ? (
            <details className="mt-5 border-t border-zinc-100 pt-4">
              <summary className={summaryButton}>Edit details</summary>
              <ActionForm action={updateResident} hidden={hidden} className="mt-3 space-y-3">
                <ResidentFields
                  types={types.data ?? []}
                  today={today}
                  defaults={{
                    fullName: resident.full_name, residentTypeId: resident.resident_type_id, phone: resident.phone, altPhone: resident.alt_phone,
                    guardianName: resident.guardian_name, guardianPhone: resident.guardian_phone, address: resident.address, notes: resident.notes,
                    joinDate: resident.join_date,
                  }}
                />
                <CustomFieldInputs defs={customFields} values={customValues} />
                <SubmitButton>Save details</SubmitButton>
              </ActionForm>
            </details>
          ) : null}
        </Card></div>

        {/* ---------------- Bed and stay ---------------- */}
        <div id="bed" className="scroll-mt-20"><Card>
          <SectionTitle>Bed and stay</SectionTitle>
          {!type?.includes_stay ? (
            <p className="text-sm text-zinc-600">This resident type does not include a bed ({type?.name}).</p>
          ) : currentBed ? (
            <p className="text-sm">
              Currently in <b>{currentBed.floor_label} · Room {currentBed.room_label} · Bed {currentBed.bed_label}</b> since {formatDate(currentBed.occupied_since)}
            </p>
          ) : (
            <p className="text-sm text-zinc-600">{active ? "No bed assigned." : "Not staying."}</p>
          )}

          {canManage && active && type?.includes_stay && !currentBed ? (
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <ActionForm action={checkInResident} hidden={hidden} className="space-y-3 rounded-lg border border-zinc-200 p-4">
                <p className="text-sm font-medium text-zinc-800">Check in to a bed</p>
                <Select label="Bed" name="bedId" defaultValue="" required>
                  <option value="" disabled>Choose a free bed…</option>
                  {freeBeds.map((b) => <option key={b.bed_id} value={b.bed_id}>{b.floor_label} · Room {b.room_label} · Bed {b.bed_label}</option>)}
                </Select>
                <Field label="Check-in date" name="date" type="date" defaultValue={today} required />
                {freeBeds.length === 0 ? <p className="text-sm text-amber-800">No free beds in this building.</p> : null}
                <SubmitButton>Check in</SubmitButton>
              </ActionForm>
            </div>
          ) : null}
          {canManage && active ? (
            <MoveSection slug={slug} orgId={org.id} residentId={residentId} buildingId={resident.building_id} hasBed={Boolean(currentBed)} needsBed={Boolean(type?.includes_stay)}
              today={today} currency={cur} fees={runningFees} plans={allPlans} canChangeFees={canFeesManage && canFeesView} />
          ) : null}

          {stays.length > 0 ? (
            <div className="mt-4 overflow-x-auto rounded-lg border border-zinc-200">
              <table className="w-full text-left text-sm">
                <thead><tr><th className={th}>Bed</th><th className={th}>From</th><th className={th}>To</th></tr></thead>
                <tbody className="divide-y divide-zinc-100">
                  {stays.map((s) => (
                    <tr key={s.id}>
                      <td className={td}>{bedName.get(s.bed_id)}</td><td className={td}>{formatDate(s.start_date)}</td><td className={td}>{s.end_date ? formatDate(s.end_date) : "Now"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}

          {moves.length > 0 ? (
            <div className="mt-5 text-sm">
              <p className="mb-2 font-medium text-zinc-800">Moves and fee changes</p>
              <ul className="divide-y divide-zinc-100">
                {moves.map((m) => {
                  const fees = m.fees as unknown as FeeResult[];
                  return (
                    <li key={m.id} className="py-2">
                      <p><span className="text-zinc-600">{formatDate(m.moved_on)}</span> · {moveTitle({ ...m, from: placeOf(m.from_building_id), to: placeOf(m.to_building_id) })}</p>
                      {canFeesView && fees.length > 0 ? <p className="mt-1 text-zinc-600">{feeLines({ fees, left_over: 0 }, cur).join(" ")}</p> : null}
                      {m.note ? <p className="mt-1 text-zinc-600">{m.note}</p> : null}
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}
        </Card></div>

        {canManage && active ? (
          <StaySection slug={slug} resident={resident} today={today} currency={cur} hasBed={Boolean(type?.includes_stay)} canChangeFees={canFeesManage} />
        ) : null}

        {/* ---------------- Rent and fees ---------------- */}
        {canFeesView ? (
          <div id="money" className="scroll-mt-20"><Card>
            <SectionTitle>Rent and fees</SectionTitle>
            <div className="overflow-x-auto rounded-lg border border-zinc-200">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-zinc-200">
                  <tr>
                    <th className={th}>Fee</th>
                    <th className={`${th} hidden sm:table-cell`}>Due date</th>
                    <th className={`${th} hidden text-right sm:table-cell`}>Amount</th>
                    <th className={`${th} hidden text-right md:table-cell`}>Adjusted</th>
                    <th className={`${th} hidden text-right md:table-cell`}>Paid</th>
                    <th className={`${th} text-right`}>Balance</th>
                    <th className={`${th} hidden sm:table-cell`}>Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {dues.length === 0 ? <tr><td colSpan={7} className="px-4 py-6 text-center text-zinc-600">No fees assigned yet.</td></tr> : null}
                  {dues.map((d) => {
                    const st = dueStatus({ outstanding: d.outstanding, paid: d.paid, amount: d.amount, due_date: d.due_date }, today);
                    const adj = Number(d.adjustment);
                    const statusText = st === "overdue" || st === "partial"
                      ? <Badge tone={DUE_STATUS_TONE[st]}>{DUE_STATUS_LABEL[st]}</Badge>
                      : <span className="text-sm text-zinc-600">{st === "paid" && Number(d.paid) === 0 ? "Cancelled" : DUE_STATUS_LABEL[st]}</span>;
                    return (
                      <tr key={d.due_id} className="align-top">
                        <td className={td}>
                          <div className="font-medium text-zinc-900">{d.label}{elsewhere(d.building_id) ? <span className="font-normal text-zinc-600"> · {elsewhere(d.building_id)}</span> : null}</div>
                          <div className="mt-1 flex flex-wrap items-center gap-x-2 text-sm text-zinc-600 sm:hidden">Due {formatDate(d.due_date)} {statusText}</div>
                          <div className="mt-1 text-sm text-zinc-600 md:hidden">{formatMoney(d.amount, cur)} total, {formatMoney(d.paid, cur)} paid{adj !== 0 ? `, adjusted ${adj > 0 ? "+" : ""}${formatMoney(adj, cur)}` : ""}</div>
                          {canWaive && active ? (
                            <details className="mt-2">
                              <summary className={summaryButton}>Adjust</summary>
                              <ActionForm action={addAdjustment} hidden={{ slug, dueId: d.due_id }} className="mt-2 w-full min-w-0 space-y-3 sm:w-72">
                                <Select label="Type" name="kind" defaultValue="discount"><option value="discount">Discount</option><option value="waiver">Waive</option><option value="penalty">Late fee or penalty</option></Select>
                                <Field label="Amount" name="amount" inputMode="decimal" required />
                                <Field label="Reason" name="reason" required />
                                <SmallButton>Apply</SmallButton>
                              </ActionForm>
                            </details>
                          ) : null}
                        </td>
                        <td className={`${td} hidden sm:table-cell`}>{formatDate(d.due_date)}</td>
                        <td className={`${td} hidden text-right sm:table-cell`}>{formatMoney(d.amount, cur)}</td>
                        <td className={`${td} hidden text-right text-zinc-600 md:table-cell`}>{adj === 0 ? "-" : `${adj > 0 ? "+" : ""}${formatMoney(adj, cur)}`}</td>
                        <td className={`${td} hidden text-right md:table-cell`}>{formatMoney(d.paid, cur)}</td>
                        <td className={`${td} text-right font-medium`}>{formatMoney(d.outstanding, cur)}</td>
                        <td className={`${td} hidden sm:table-cell`}>{statusText}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {assignments.length > 0 ? (
              <div className="mt-5 text-sm">
                <p className="mb-2 font-medium text-zinc-800">How the fees are charged</p>
                <ul className="divide-y divide-zinc-100">
                  {assignments.map((a) => (
                    <li key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2">
                      <span>{a.label} · {formatMoney(a.amount, cur)}{` ${describeCycle(a.cycle_unit, a.cycle_every)}`}</span>
                      {a.status !== "active" ? <span className="text-zinc-500">Ended</span>
                        : a.cycle_unit ? <span className={a.auto_extend_days === null ? "font-medium text-amber-800" : "text-zinc-600"}>{a.auto_extend_days === null ? "Next bill is not added automatically" : "Next bill is added automatically"}</span> : null}
                      {canFeesManage && active && a.status === "active" ? (
                        <div className="flex flex-wrap items-start gap-2">
                          {a.cycle_unit ? (
                            <>
                              <ActionForm action={setFeeAuto} hidden={{ slug, assignmentId: a.id, on: a.auto_extend_days === null ? "1" : "0" }} className="space-y-2">
                                <SmallButton>{a.auto_extend_days === null ? "Add automatically" : "Stop automatic bills"}</SmallButton>
                              </ActionForm>
                              <ActionForm action={renewAssignment} hidden={{ slug, assignmentId: a.id }} className="flex flex-wrap items-center gap-2">
                                <input name="terms" type="number" min={1} max={60} defaultValue={1} aria-label="Bills to add" className="min-h-10 w-16 border px-2" />
                                <SmallButton>Add bills now</SmallButton>
                              </ActionForm>
                            </>
                          ) : null}
                          {a.replaces === null ? <InlineDisclosure label="Charged wrongly?"><CorrectFeeForm slug={slug} fee={{ id: a.id, label: a.label, amount: Number(a.amount), cycle_unit: a.cycle_unit, cycle_every: a.cycle_every }} currency={cur} /></InlineDisclosure> : null}
                        </div>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {canFeesManage && active && runningFees.length > 0 ? (
              <div className="mt-3"><InlineDisclosure label="Change a fee"><ChangeFeeForm slug={slug} fees={runningFees} plans={plans} today={today} currency={cur} /></InlineDisclosure></div>
            ) : null}

            {canFeesManage && active ? (
              <details className="mt-5 border-t border-zinc-100 pt-4 text-sm">
                <summary className={summaryButton}>Add fee</summary>
                <div className="mt-3"><AssignFeeForm slug={slug} residentId={residentId} buildingId={resident.building_id} plans={plans} today={today} rule={ruleTerms} ruleSource={ruleSource} currency={cur} /></div>
              </details>
            ) : null}
          </Card></div>
        ) : null}

        {/* ---------------- Payments ---------------- */}
        {canFeesView ? (
          <div id="payments" className="scroll-mt-20"><Card>
            <SectionTitle>Payments</SectionTitle>
            {canPay ? <WaitingPayments slug={slug} residentId={residentId} currency={cur} /> : null}
            {canPay ? (
              <div className="rounded-lg border border-zinc-200 p-4">
                <RecordPaymentForm slug={slug} residentId={residentId} openDues={openDues} today={today} currency={cur} credit={Number(balance.credit)} />
              </div>
            ) : null}
            <div className="mt-4 overflow-x-auto rounded-lg border border-zinc-200">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-zinc-200"><tr><th className={th}>Receipt</th><th className={`${th} hidden sm:table-cell`}>Date</th><th className={`${th} hidden sm:table-cell`}>Method</th><th className={`${th} text-right`}>Amount</th></tr></thead>
                <tbody className="divide-y divide-zinc-100">
                  {payments.length === 0 ? <tr><td colSpan={4} className="px-4 py-6 text-center text-zinc-600">No payments yet.</td></tr> : null}
                  {payments.map((p) => {
                    const proof = proofByPayment.get(p.id);
                    return (
                      <tr key={p.id} className="align-top">
                        <td className={td}>
                          <div className="flex flex-wrap items-center gap-x-3">
                            {buildingName.has(p.building_id)
                              ? <Link href={`/o/${slug}/receipts/${p.id}`} className="inline-flex min-h-10 items-center font-medium text-blue-700 hover:underline">{p.receipt_no}</Link>
                              : <span className="inline-flex min-h-10 items-center font-medium text-zinc-900">{p.receipt_no}</span>}
                            {elsewhere(p.building_id) ? <span className="text-zinc-600">{elsewhere(p.building_id)}</span> : null}
                            {proof ? <a href={`/o/${slug}/files/${proof.id}`} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center text-sm text-blue-700 underline">Proof</a> : null}
                            {p.reversed_at ? <span className="text-sm text-zinc-500">Reversed</span> : null}
                          </div>
                          {p.reversed_at && p.reverse_reason ? <div className="text-sm text-zinc-600">{p.reverse_reason}</div> : null}
                          <div className="mt-1 text-sm text-zinc-600 sm:hidden">{formatDate(p.paid_on)} · {METHOD_LABEL[p.method]}{p.reference ? ` · ${p.reference}` : ""}</div>
                          {canReverse && !p.reversed_at && buildingName.has(p.building_id) ? (
                            <details className="mt-2">
                              <summary className={summaryButton}>Reverse</summary>
                              <ActionForm action={reversePayment} hidden={{ slug, paymentId: p.id }} className="mt-2 w-full min-w-0 space-y-3 sm:w-72">
                                <Field label="Reason" name="reason" required />
                                <SmallButton danger dialog confirm="Reverse this payment? The money will no longer count against the dues." dialogTitle="Reverse payment" dialogConfirmLabel="Reverse">Reverse</SmallButton>
                              </ActionForm>
                            </details>
                          ) : null}
                        </td>
                        <td className={`${td} hidden sm:table-cell`}>{formatDate(p.paid_on)}</td>
                        <td className={`${td} hidden sm:table-cell`}>{METHOD_LABEL[p.method]}{p.reference ? <span className="text-sm text-zinc-600"> · {p.reference}</span> : null}</td>
                        <td className={`${td} text-right ${p.reversed_at ? "text-zinc-500 line-through" : ""}`}>{formatMoney(p.amount, cur)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card></div>
        ) : null}

        {/* ---------------- Deposit ---------------- */}
        {canFeesView ? (
          <Card>
            <SectionTitle>Security deposit</SectionTitle>
            <p className="text-sm">Held now: <b>{formatMoney(balance.deposit_balance, cur)}</b></p>
            {deposits.length > 0 ? (
              <ul className="mt-2 text-sm">
                {deposits.map((d) => (
                  <li key={d.id} className="border-t border-zinc-100 py-2">
                    {formatDate(d.txn_date)} · {d.kind === "received" ? "Received" : d.kind === "deduction" ? "Deducted" : "Refunded"} {formatMoney(d.amount, cur)}{d.note ? ` · ${d.note}` : ""}
                  </li>
                ))}
              </ul>
            ) : null}
            {canPay ? (
              <ActionForm action={recordDeposit} hidden={hidden} className="mt-3 grid gap-3 border-t border-zinc-100 pt-4 sm:grid-cols-2 lg:grid-cols-3">
                <Select label="Entry" name="kind" defaultValue="received">
                  <option value="received">Deposit received</option><option value="deduction">Deduction (damage etc.)</option><option value="refund">Refund to resident</option>
                </Select>
                <Field label="Amount" name="amount" inputMode="decimal" required />
                <Select label="Method" name="method" defaultValue="cash">{Object.entries(METHOD_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
                <Field label="Date" name="date" type="date" defaultValue={today} required />
                <Field label="Note" optional name="note" />
                <div className="flex items-end"><SubmitButton pendingText="Recording…">Record deposit entry</SubmitButton></div>
              </ActionForm>
            ) : null}
          </Card>
        ) : null}

        {/* ---------------- ID documents ---------------- */}
        <div id="documents" className="scroll-mt-20">
          <Disclosure title="ID documents" hint={docs.length > 0 ? `Show (${docs.length})` : "Show"}>
            {docs.length === 0 ? (
              <p className="text-sm text-zinc-600">No ID documents uploaded yet.</p>
            ) : (
              <ul className="divide-y divide-zinc-100 text-sm">
                {docs.map((d) => (
                  <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <div className="min-w-0">
                      <span className="font-medium">{d.label ?? "Document"}</span>
                      <span className="ml-2 break-all text-sm text-zinc-600">{d.file_name} · {Math.max(1, Math.round(d.size_bytes / 1024))} KB</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <a href={`/o/${slug}/files/${d.id}`} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center text-sm font-medium text-blue-700 underline">Open</a>
                      {canManage ? (
                        <ActionForm action={archiveResidentDocument} hidden={{ slug, residentId, attachmentId: d.id }}>
                          <SmallButton danger dialog confirm="Remove this document?" dialogTitle="Remove document" dialogConfirmLabel="Remove">Remove</SmallButton>
                        </ActionForm>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {canManage ? (
              <ActionForm action={addResidentDocument} hidden={hidden} className="mt-3 grid gap-3 border-t border-zinc-100 pt-4 sm:grid-cols-3 sm:items-end">
                <Select label="Document type" name="docType" defaultValue="Aadhaar">
                  <option value="Aadhaar">Aadhaar</option>
                  <option value="PAN">PAN</option>
                  <option value="Passport">Passport</option>
                  <option value="Driving licence">Driving licence</option>
                  <option value="College / work ID">College / work ID</option>
                  <option value="Other">Other</option>
                </Select>
                <FileField label="File" name="file" required hint="JPG, PNG, WebP or PDF (max 5 MB)" />
                <div><SubmitButton pendingText="Uploading…">Upload document</SubmitButton></div>
              </ActionForm>
            ) : null}
          </Disclosure>
        </div>

        {!active && canManage ? (
          <Card>
            <SectionTitle>Returning resident</SectionTitle>
            <ActionForm action={reactivateResident} hidden={hidden}>
              <SmallButton dialog confirm="Make this resident active again? Their history stays." dialogTitle="Make active again" dialogConfirmLabel="Make active">Make active again</SmallButton>
            </ActionForm>
          </Card>
        ) : null}

        {canManage ? (
          <Disclosure title="Delete resident" hint="Show">
            <p className="mb-3 text-sm text-zinc-700">
              For someone added by mistake. If they have fees, payments or complaints, check them out instead.
            </p>
            <ActionForm action={deleteResident} hidden={hidden}>
              <SmallButton danger dialog dialogTitle="Delete resident" dialogConfirmLabel="Delete" confirm={`Delete ${resident.full_name} completely? This cannot be undone.`}>Delete resident</SmallButton>
            </ActionForm>
          </Disclosure>
        ) : null}

        {/* ---------------- Resident portal login ---------------- */}
        {canManage ? (
          <Disclosure title="Resident login" hint="Show">
            <ResidentLoginPanel slug={slug} residentId={residentId} suggested={(resident.phone ?? "").replace(/\D/g, "").slice(-10)} active={active}
              login={loginProfile ? { loginId: loginProfile.login_id, status: loginProfile.status } : null} />
          </Disclosure>
        ) : null}
      </div>
    </>
  );
}

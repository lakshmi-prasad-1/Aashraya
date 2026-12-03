import { Badge } from "@/components/kit";
import { Icon } from "@/components/icons";
import { reminderMessage, whatsappLink } from "@/lib/whatsapp";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { addDays, dueStatus, formatDate, formatMoney, todayIn, type DueStatus } from "@/lib/format";
import { ActionForm, Field, Select, SmallButton, SubmitButton } from "@/components/ui";
import { FileField } from "@/components/file-input";
import {
  addResidentDocument, archiveResidentDocument, checkInResident, checkOutResident, reactivateResident, transferResident, updateResident,
} from "@/features/residents/actions";
import { addAdjustment, recordDeposit, renewAssignment, reversePayment } from "@/features/fees/actions";
import { CustomFieldInputs, ResidentFields } from "@/features/residents/form-fields";
import type { FieldDef } from "@/features/residents/custom-fields";
import { AssignFeeForm, RecordPaymentForm } from "./resident-forms";
import { ResidentLoginPanel } from "./portal-forms";
import { createAdminClient } from "@/lib/supabase/admin";

const STATUS_CHIP: Record<DueStatus, string> = {
  paid: "bg-green-50 text-green-800", partial: "bg-amber-50 text-amber-800",
  overdue: "bg-red-50 text-red-800", pending: "bg-zinc-100 text-zinc-700",
};
const STATUS_LABEL: Record<DueStatus, string> = { paid: "Paid", partial: "Part paid", overdue: "Overdue", pending: "Not due yet" };
const METHOD_LABEL: Record<string, string> = { cash: "Cash", upi: "UPI", bank_transfer: "Bank transfer", card: "Card", cheque: "Cheque", other: "Other" };

export default async function ResidentPage({
  params, searchParams,
}: { params: Promise<{ slug: string; residentId: string }>; searchParams: Promise<{ notice?: string }> }) {
  const { slug, residentId } = await params;
  const { notice } = await searchParams;
  if (!z.string().uuid().safeParse(residentId).success) notFound();
  const { org, can } = await getOrgContext(slug);
  const supabase = await createClient();

  const { data: resident } = await supabase.from("residents").select("*").eq("id", residentId).eq("organization_id", org.id).maybeSingle();
  if (!resident) notFound();

  const [canManage, canFeesView, canFeesManage, canPay, canWaive, canReverse] = await Promise.all([
    can("residents.manage"), can("fees.view"), can("fees.manage"), can("payments.record"), can("fees.waive"), can("payments.reverse"),
  ]);
  const today = todayIn(org.timezone);
  const active = resident.status === "active";

  const [building, types, defs, staysRes, freeBedsRes, currentBedRes, docsRes] = await Promise.all([
    supabase.from("buildings").select("id, name").eq("id", resident.building_id).single(),
    supabase.from("resident_types").select("id, name, includes_stay, includes_food").eq("organization_id", org.id).order("sort_order"),
    supabase.from("custom_field_definitions").select("id, key, label, field_type, options, required").eq("organization_id", org.id).eq("entity", "resident").is("archived_at", null).order("sort_order"),
    supabase.from("stays").select("id, bed_id, start_date, end_date").eq("resident_id", residentId).order("start_date", { ascending: false }),
    supabase.from("bed_directory").select("bed_id, floor_label, floor_order, room_label, bed_label")
      .eq("building_id", resident.building_id).eq("bed_status", "active").is("resident_id", null)
      .order("floor_order").order("room_label").order("bed_label"),
    supabase.from("bed_directory").select("bed_id, floor_label, room_label, bed_label, occupied_since").eq("resident_id", residentId).maybeSingle(),
    supabase.from("attachments").select("id, label, file_name, mime_type, size_bytes, created_at")
      .eq("organization_id", org.id).eq("entity_type", "resident_document").eq("entity_id", residentId).is("archived_at", null)
      .order("created_at", { ascending: false }),
  ]);
  const docs = docsRes.data ?? [];
  const type = (types.data ?? []).find((t) => t.id === resident.resident_type_id);
  const stays = staysRes.data ?? [];
  const freeBeds = freeBedsRes.data ?? [];
  const currentBed = currentBedRes.data;

  // names for past beds (may be archived, so not in bed_directory)
  const bedIds = [...new Set(stays.map((s) => s.bed_id))];
  const bedRows = bedIds.length ? (await supabase.from("beds").select("id, label, room_id").in("id", bedIds)).data ?? [] : [];
  const roomRows = bedRows.length ? (await supabase.from("rooms").select("id, label").in("id", [...new Set(bedRows.map((b) => b.room_id))])).data ?? [] : [];
  const roomLabel = new Map(roomRows.map((r) => [r.id, r.label]));
  const bedName = new Map(bedRows.map((b) => [b.id, `Room ${roomLabel.get(b.room_id) ?? "?"} · Bed ${b.label}`]));

  // ---- money -----------------------------------------------------------------------------------------------
  const money = canFeesView
    ? await Promise.all([
        supabase.from("due_balances").select("*").eq("resident_id", residentId).order("due_date"),
        supabase.from("payments").select("id, receipt_no, amount, method, reference, paid_on, reversed_at, reverse_reason").eq("resident_id", residentId).order("paid_on", { ascending: false }).order("created_at", { ascending: false }),
        supabase.from("resident_balances").select("outstanding, credit, deposit_balance").eq("resident_id", residentId).single(),
        supabase.from("resident_fee_assignments").select("id, label, amount, period_months, start_date, status").eq("resident_id", residentId).order("created_at", { ascending: false }),
        supabase.from("deposit_transactions").select("id, kind, amount, method, txn_date, note").eq("resident_id", residentId).order("txn_date", { ascending: false }),
        supabase.from("fee_plans").select("id, name, amount, period_months, service").eq("organization_id", org.id).is("archived_at", null).or(`building_id.is.null,building_id.eq.${resident.building_id}`).order("name"),
      ])
    : null;
  const dues = money?.[0].data ?? [];
  const payments = money?.[1].data ?? [];
  const paymentIds = payments.map((p) => p.id);
  const paymentProofsRes = canFeesView && paymentIds.length > 0
    ? await supabase
        .from("attachments")
        .select("id, entity_id, file_name")
        .eq("organization_id", org.id)
        .eq("entity_type", "payment")
        .in("entity_id", paymentIds)
        .is("archived_at", null)
    : null;
  const proofByPayment = new Map((paymentProofsRes?.data ?? []).map((a) => [a.entity_id, a]));
  const balance = money?.[2].data ?? { outstanding: 0, credit: 0, deposit_balance: 0 };
  const assignments = money?.[3].data ?? [];
  const deposits = money?.[4].data ?? [];
  const plans = (money?.[5].data ?? []).map((p) => ({ ...p, amount: Number(p.amount) }));
  const openDues = dues.filter((d) => Number(d.outstanding) > 0).map((d) => ({ due_id: d.due_id, label: d.label, due_date: d.due_date, outstanding: Number(d.outstanding) }));
  const outstanding = Number(balance.outstanding);
  const hidden = { slug, residentId };
  const cur = org.currency;
  const customValues = resident.custom as Record<string, unknown>;
  const customFields = (defs.data ?? []) as FieldDef[];
  const displayCustomValue = (field: FieldDef) => {
    const value = customValues[field.key];
    if (field.field_type === "boolean") return value === true ? "Yes" : "No";
    if (field.field_type === "date" && typeof value === "string") return formatDate(value);
    if (typeof value === "string" && value.trim()) return value;
    if (typeof value === "number") return String(value);
    return "—";
  };
  const { data: loginLink } = canManage ? await supabase.from("resident_logins").select("profile_id").eq("resident_id", residentId).maybeSingle() : { data: null };
  const loginProfile = loginLink ? (await createAdminClient().from("profiles").select("login_id, status").eq("id", loginLink.profile_id).maybeSingle()).data : null;

  return (
    <>
      <Link href={`/o/${slug}/residents`} className="mb-3 inline-flex items-center gap-1 text-sm text-zinc-500 hover:text-blue-700"><Icon name="arrowLeft" className="h-4 w-4" />Residents</Link>
      {notice ? <p className="mb-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-800"><Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0" />{notice}</p> : null}

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-start gap-4">
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-blue-50 text-lg font-semibold text-blue-700">
            {resident.full_name.split(/\s+/).filter(Boolean).slice(0, 2).map((x: string) => x[0]!.toUpperCase()).join("")}
          </span>
          <div className="min-w-0">
            <h1 className="flex flex-wrap items-center gap-x-2 gap-y-1 text-2xl font-semibold tracking-tight">
              {resident.full_name}
              <span className="text-sm font-normal text-zinc-400">{resident.code}</span>
              {!active ? <Badge>Left {formatDate(resident.left_on)}</Badge> : <Badge tone="good">Staying</Badge>}
            </h1>
            <p className="mt-1 text-sm text-zinc-600">
              {building.data?.name} · {type?.name} · {resident.phone ?? "no phone"} · joined {formatDate(resident.join_date)}
            </p>
            {canFeesView && active && outstanding > 0 ? (() => {
              const link = whatsappLink(resident.phone, reminderMessage({ residentName: resident.full_name, orgName: org.name, buildingName: building.data?.name, amountText: formatMoney(outstanding, cur), oldestDueText: openDues[0] ? formatDate(openDues[0].due_date) : null }));
              return link
                ? <a href={link} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white shadow-sm hover:bg-emerald-700"><Icon name="phone" className="h-4 w-4" />Send payment reminder on WhatsApp</a>
                : <p className="mt-2 text-xs text-zinc-400">Add a valid mobile number to send a WhatsApp reminder.</p>;
            })() : null}
          </div>
        </div>
        {canFeesView ? (
          <div className="grid w-full grid-cols-3 gap-3 text-sm sm:w-auto">
            <div className="rounded-xl border border-zinc-200 bg-white px-4 py-2.5 shadow-card"><div className="text-xs text-zinc-500">Owes</div><div className={`text-lg font-semibold ${outstanding > 0 ? "text-red-700" : ""}`}>{formatMoney(outstanding, cur)}</div></div>
            <div className="rounded-xl border border-zinc-200 bg-white px-4 py-2.5 shadow-card"><div className="text-xs text-zinc-500">Advance</div><div className="text-lg font-semibold">{formatMoney(balance.credit, cur)}</div></div>
            <div className="rounded-xl border border-zinc-200 bg-white px-4 py-2.5 shadow-card"><div className="text-xs text-zinc-500">Deposit</div><div className="text-lg font-semibold">{formatMoney(balance.deposit_balance, cur)}</div></div>
          </div>
        ) : null}
      </div>

      <section className="mt-6 rounded-2xl border border-zinc-200/90 bg-white p-5 shadow-card">
        <h2 className="font-display text-xl font-medium tracking-tight text-zinc-900">Resident details</h2>
        <dl className="mt-4 grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
          {[
            ["Resident type", type?.name ?? "—"],
            ["Building", building.data?.name ?? "—"],
            ["Phone", resident.phone ?? "—"],
            ["Alternate phone", resident.alt_phone ?? "—"],
            ["Joining date", formatDate(resident.join_date)],
            ["Guardian / emergency contact", resident.guardian_name ?? "—"],
            ["Guardian phone", resident.guardian_phone ?? "—"],
          ].map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs font-semibold uppercase tracking-wide text-zinc-500">{label}</dt>
              <dd className="mt-1 break-words text-sm text-zinc-900">{value}</dd>
            </div>
          ))}
          <div className="sm:col-span-2 lg:col-span-3">
            <dt className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Home address</dt>
            <dd className="mt-1 whitespace-pre-wrap break-words text-sm text-zinc-900">{resident.address || "—"}</dd>
          </div>
          <div className="sm:col-span-2 lg:col-span-3">
            <dt className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Notes</dt>
            <dd className="mt-1 whitespace-pre-wrap break-words text-sm text-zinc-900">{resident.notes || "—"}</dd>
          </div>
          {customFields.map((field) => (
            <div key={field.id}>
              <dt className="text-xs font-semibold uppercase tracking-wide text-zinc-500">{field.label}</dt>
              <dd className="mt-1 break-words text-sm text-zinc-900">{displayCustomValue(field)}</dd>
            </div>
          ))}
        </dl>
        {canManage ? (
          <details className="mt-5 border-t border-zinc-100 pt-4">
            <summary className="cursor-pointer text-sm font-semibold text-blue-700">Edit resident details</summary>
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
      </section>

      {/* ---------------- Stay ---------------- */}
      <section className="mt-6 rounded-xl border border-zinc-200 bg-white shadow-card p-4">
        <h2 className="text-base font-semibold">Bed and stay</h2>
        {!type?.includes_stay ? (
          <p className="mt-1 text-sm text-zinc-500">This resident type has no accommodation ({type?.name}).</p>
        ) : currentBed ? (
          <p className="mt-1 text-sm">
            Currently in <b>{currentBed.floor_label} · Room {currentBed.room_label} · Bed {currentBed.bed_label}</b> since {formatDate(currentBed.occupied_since)}
          </p>
        ) : (
          <p className="mt-1 text-sm text-zinc-500">{active ? "No bed assigned." : "Not staying."}</p>
        )}

        {canManage && active && type?.includes_stay ? (
          <div className="mt-3 grid gap-4 md:grid-cols-2">
            <ActionForm action={currentBed ? transferResident : checkInResident} hidden={hidden} className="space-y-2 rounded border border-zinc-200 p-3">
              <p className="text-sm font-medium">{currentBed ? "Move to another bed" : "Check in to a bed"}</p>
              <Select label={currentBed ? "New bed" : "Bed"} name="bedId" defaultValue="" required>
                <option value="" disabled>Choose a free bed…</option>
                {freeBeds.map((b) => <option key={b.bed_id} value={b.bed_id}>{b.floor_label} · Room {b.room_label} · Bed {b.bed_label}</option>)}
              </Select>
              <Field label={currentBed ? "Move date" : "Check-in date"} name="date" type="date" defaultValue={today} required />
              {freeBeds.length === 0 ? <p className="text-xs text-amber-700">No free beds in this building.</p> : null}
              <SubmitButton>{currentBed ? "Move" : "Check in"}</SubmitButton>
            </ActionForm>
          </div>
        ) : null}

        {stays.length > 0 ? (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase text-zinc-500"><tr><th className="py-1">Bed</th><th>From</th><th>To</th></tr></thead>
              <tbody>
                {stays.map((s) => (
                  <tr key={s.id} className="border-t border-zinc-100">
                    <td className="py-1">{bedName.get(s.bed_id)}</td><td>{formatDate(s.start_date)}</td><td>{s.end_date ? formatDate(s.end_date) : "now"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>

      {/* ---------------- Fees ---------------- */}
      {canFeesView ? (
        <section className="mt-6 rounded-xl border border-zinc-200 bg-white shadow-card p-4">
          <h2 className="text-base font-semibold">Fees and dues</h2>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-zinc-200 text-xs uppercase text-zinc-500">
                <tr><th className="py-1">Fee</th><th>Due date</th><th className="text-right">Amount</th><th className="text-right">Adjusted</th><th className="text-right">Paid</th><th className="text-right">Balance</th><th className="pl-3">Status</th></tr>
              </thead>
              <tbody>
                {dues.length === 0 ? <tr><td colSpan={7} className="py-4 text-center text-zinc-400">No fees assigned yet.</td></tr> : null}
                {dues.map((d) => {
                  const st = dueStatus({ outstanding: d.outstanding, paid: d.paid, amount: d.amount, due_date: d.due_date }, today);
                  const adj = Number(d.adjustment);
                  return (
                    <tr key={d.due_id} className="border-t border-zinc-100 align-top">
                      <td className="py-1.5">
                        {d.label}
                        {canWaive && active ? (
                          <details className="text-xs">
                            <summary className="cursor-pointer text-zinc-500">Adjust</summary>
                            <ActionForm action={addAdjustment} hidden={{ slug, dueId: d.due_id }} className="mt-1 flex flex-wrap items-end gap-2">
                              <Select name="kind" defaultValue="discount" aria-label="Type"><option value="discount">Discount</option><option value="waiver">Waive</option><option value="penalty">Late fee / penalty</option></Select>
                              <input name="amount" inputMode="decimal" placeholder="Amount" aria-label="Amount" className="w-24 rounded border border-zinc-300 px-2 py-1" />
                              <input name="reason" placeholder="Reason (required)" aria-label="Reason" className="w-44 rounded border border-zinc-300 px-2 py-1" />
                              <SmallButton>Apply</SmallButton>
                            </ActionForm>
                          </details>
                        ) : null}
                      </td>
                      <td>{formatDate(d.due_date)}</td>
                      <td className="text-right">{formatMoney(d.amount, cur)}</td>
                      <td className="text-right text-zinc-500">{adj === 0 ? "-" : `${adj > 0 ? "+" : ""}${formatMoney(adj, cur)}`}</td>
                      <td className="text-right">{formatMoney(d.paid, cur)}</td>
                      <td className="text-right font-medium">{formatMoney(d.outstanding, cur)}</td>
                      <td className="pl-3"><span className={`rounded px-2 py-0.5 text-xs ${STATUS_CHIP[st]}`}>{STATUS_LABEL[st]}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {assignments.length > 0 ? (
            <div className="mt-4 text-sm">
              <p className="mb-1 font-medium">Fee plans on this resident</p>
              <ul className="space-y-1">
                {assignments.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center gap-3">
                    <span>{a.label} · {formatMoney(a.amount, cur)}{a.period_months ? ` every ${a.period_months} mo` : " one-time"}</span>
                    <span className={`rounded px-2 py-0.5 text-xs ${a.status === "active" ? "bg-green-50 text-green-800" : "bg-zinc-100 text-zinc-600"}`}>{a.status === "active" ? "Active" : "Ended"}</span>
                    {canFeesManage && active && a.status === "active" && a.period_months ? (
                      <ActionForm action={renewAssignment} hidden={{ slug, assignmentId: a.id }} className="flex items-center gap-1">
                        <input name="terms" type="number" min={1} max={60} defaultValue={1} aria-label="Terms to add" className="w-14 rounded border border-zinc-300 px-2 py-0.5" />
                        <SmallButton>Add more terms (renew)</SmallButton>
                      </ActionForm>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {canFeesManage && active ? (
            <details className="mt-4 rounded border border-zinc-200 p-3 text-sm">
              <summary className="cursor-pointer font-medium text-blue-700">+ Assign a fee</summary>
              <div className="mt-3"><AssignFeeForm slug={slug} residentId={residentId} plans={plans} today={today} /></div>
            </details>
          ) : null}
        </section>
      ) : null}

      {/* ---------------- Payments ---------------- */}
      {canFeesView ? (
        <section className="mt-6 rounded-xl border border-zinc-200 bg-white shadow-card p-4">
          <h2 className="text-base font-semibold">Payments</h2>
          {canPay ? (
            <div className="mt-3 rounded border border-zinc-200 p-3">
              <RecordPaymentForm slug={slug} residentId={residentId} openDues={openDues} today={today} currency={cur} credit={Number(balance.credit)} />
            </div>
          ) : null}
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-zinc-200 text-xs uppercase text-zinc-500"><tr><th className="py-1">Receipt</th><th>Date</th><th>Method</th><th className="text-right">Amount</th><th /></tr></thead>
              <tbody>
                {payments.length === 0 ? <tr><td colSpan={5} className="py-4 text-center text-zinc-400">No payments yet.</td></tr> : null}
                {payments.map((p) => {
                  const proof = proofByPayment.get(p.id);
                  return (
                  <tr key={p.id} className="border-t border-zinc-100 align-top">
                    <td className="py-1.5">
                      <Link href={`/o/${slug}/receipts/${p.id}`} className="text-blue-700 hover:underline">{p.receipt_no}</Link>
                      {proof ? (
                        <a href={`/o/${slug}/files/${proof.id}`} target="_blank" rel="noreferrer" className="ml-2 text-xs text-blue-700 underline">Proof</a>
                      ) : null}
                      {p.reversed_at ? <span className="ml-2 rounded bg-red-50 px-1.5 py-0.5 text-xs text-red-700">Reversed: {p.reverse_reason}</span> : null}
                    </td>
                    <td>{formatDate(p.paid_on)}</td>
                    <td>{METHOD_LABEL[p.method]}{p.reference ? <span className="text-xs text-zinc-500"> · {p.reference}</span> : null}</td>
                    <td className={`text-right ${p.reversed_at ? "text-zinc-400 line-through" : ""}`}>{formatMoney(p.amount, cur)}</td>
                    <td className="pl-3 text-right">
                      {canReverse && !p.reversed_at ? (
                        <details className="text-xs">
                          <summary className="cursor-pointer text-zinc-500">Reverse</summary>
                          <ActionForm action={reversePayment} hidden={{ slug, paymentId: p.id }} className="mt-1 flex items-end gap-1">
                            <input name="reason" placeholder="Reason (required)" aria-label="Reason" className="w-40 rounded border border-zinc-300 px-2 py-1" />
                            <SmallButton danger confirm="Reverse this payment? The money will no longer count against the dues.">Reverse</SmallButton>
                          </ActionForm>
                        </details>
                      ) : null}
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {/* ---------------- Deposit ---------------- */}
      {canFeesView ? (
        <section className="mt-6 rounded-xl border border-zinc-200 bg-white shadow-card p-4">
          <h2 className="text-base font-semibold">Security deposit <span className="text-sm font-normal text-zinc-500">(kept separate from fees)</span></h2>
          <p className="mt-1 text-sm">Held now: <b>{formatMoney(balance.deposit_balance, cur)}</b></p>
          {deposits.length > 0 ? (
            <ul className="mt-2 text-sm">
              {deposits.map((d) => (
                <li key={d.id} className="border-t border-zinc-100 py-1">
                  {formatDate(d.txn_date)} · {d.kind === "received" ? "Received" : d.kind === "deduction" ? "Deducted" : "Refunded"} {formatMoney(d.amount, cur)}{d.note ? ` · ${d.note}` : ""}
                </li>
              ))}
            </ul>
          ) : null}
          {canPay ? (
            <ActionForm action={recordDeposit} hidden={hidden} className="mt-3 flex flex-wrap items-end gap-2 border-t border-zinc-100 pt-3">
              <Select label="Entry" name="kind" defaultValue="received">
                <option value="received">Deposit received</option><option value="deduction">Deduction (damage etc.)</option><option value="refund">Refund to resident</option>
              </Select>
              <Field label="Amount" name="amount" inputMode="decimal" required />
              <Select label="Method" name="method" defaultValue="cash">{Object.entries(METHOD_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
              <Field label="Date" name="date" type="date" defaultValue={today} required />
              <Field label="Note" name="note" />
              <SubmitButton>Record</SubmitButton>
            </ActionForm>
          ) : null}
        </section>
      ) : null}

      {/* ---------------- ID documents ---------------- */}
      <section className="mt-6 rounded-xl border border-zinc-200 bg-white shadow-card p-4">
        <h2 className="text-base font-semibold">ID documents</h2>
        {docs.length === 0 ? (
          <p className="mt-1 text-sm text-zinc-500">No ID documents uploaded yet.</p>
        ) : (
          <ul className="mt-2 divide-y divide-zinc-100 text-sm">
            {docs.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div>
                  <span className="font-medium">{d.label ?? "Document"}</span>
                  <span className="ml-2 text-xs text-zinc-500">{d.file_name} · {Math.max(1, Math.round(d.size_bytes / 1024))} KB</span>
                </div>
                <div className="flex items-center gap-3">
                  <a href={`/o/${slug}/files/${d.id}`} target="_blank" rel="noreferrer" className="text-sm text-blue-700 underline">Open</a>
                  {canManage ? (
                    <ActionForm action={archiveResidentDocument} hidden={{ slug, residentId, attachmentId: d.id }}>
                      <SmallButton danger confirm="Remove this document?">Remove</SmallButton>
                    </ActionForm>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
        {canManage ? (
          <ActionForm action={addResidentDocument} hidden={hidden} className="mt-3 grid gap-3 border-t border-zinc-100 pt-3 sm:grid-cols-3 sm:items-end">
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
      </section>

      {/* ---------------- Check-out ---------------- */}
      {canManage && active ? (
        <section className="mt-6 rounded-xl border border-zinc-200 bg-white shadow-card p-4">
          <h2 className="text-base font-semibold">Check out</h2>
          <p className="mt-1 text-sm text-zinc-600">
            Ends the stay and the fee plans, and cancels dues for periods that haven&apos;t started. {canFeesView && outstanding > 0 ? <b className="text-red-700">This resident still owes {formatMoney(outstanding, cur)}.</b> : null}
            {canFeesView && Number(balance.deposit_balance) > 0 ? ` Deposit of ${formatMoney(balance.deposit_balance, cur)} is still held. Refund or deduct it above.` : ""}
          </p>
          <ActionForm action={checkOutResident} hidden={hidden} className="mt-3 space-y-2">
            <div className="grid gap-3 sm:grid-cols-3">
              <Field
                label="Check-out date"
                name="date"
                type="date"
                min={currentBed?.occupied_since ? addDays(currentBed.occupied_since, 1) : undefined}
                defaultValue={currentBed?.occupied_since && today <= currentBed.occupied_since ? addDays(currentBed.occupied_since, 1) : today}
                hint={currentBed?.occupied_since ? `Must be after the check-in date (${formatDate(currentBed.occupied_since)}).` : undefined}
                required
              />
              {canWaive ? <label className="flex items-end gap-2 pb-2 text-sm"><input type="checkbox" name="waive" /> Waive whatever is still owed</label> : <span />}
              {canWaive ? <Field label="Reason for waiving (if ticked)" name="reason" /> : null}
            </div>
            <SmallButton danger confirm="Check this resident out? This ends their stay and fees.">Check out</SmallButton>
          </ActionForm>
        </section>
      ) : null}

      {!active && canManage ? (
        <section className="mt-6 rounded-xl border border-zinc-200 bg-white shadow-card p-4">
          <h2 className="text-base font-semibold">Returning resident?</h2>
          <ActionForm action={reactivateResident} hidden={hidden} className="mt-2">
            <SmallButton confirm="Make this resident active again? Their history stays.">Make active again</SmallButton>
          </ActionForm>
        </section>
      ) : null}

      {/* ---------------- Resident portal login ---------------- */}
      {canManage ? (
        <section className="mt-6 rounded-xl border border-zinc-200 bg-white p-4 shadow-card">
          <h2 className="text-base font-semibold">Resident login</h2>
          <p className="mt-0.5 text-sm text-zinc-500">Optional. Lets the resident sign in to see their own fees, receipts and complaints, and raise complaints. They never see anyone else&apos;s information.</p>
          <ResidentLoginPanel slug={slug} residentId={residentId} suggested={(resident.phone ?? "").replace(/\D/g, "").slice(-10)} active={active}
            login={loginProfile ? { loginId: loginProfile.login_id, status: loginProfile.status } : null} />
        </section>
      ) : null}

    </>
  );
}

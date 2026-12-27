import { redirect } from "next/navigation";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { addDays, formatDate, formatMoney, formatMonth, monthBounds, todayIn } from "@/lib/format";
import { isValidIsoDate, uuid } from "@/lib/validation";
import { parseAmount } from "@/features/fees/parse";
import { splitUtilityBill, voidUtilityBill } from "@/features/growth/actions";
import { UTILITY_KINDS, UTILITY_KIND_LABEL } from "@/features/growth/constants";
import { Card, EmptyState, PageHeader, SectionTitle, TableCard, th, td } from "@/components/kit";
import { InlineDisclosure } from "@/components/disclosure";
import { ActionForm, Field, Select, SubmitButton } from "@/components/ui";

export const metadata = { title: "Utility bills" };

type Raw = { where?: string; kind?: string; label?: string; total?: string; start?: string; end?: string; due?: string; mode?: string };

export default async function UtilitiesPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Raw> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const { org, can } = await getOrgContext(slug);
  if (!(await can("fees.view"))) redirect(`/o/${slug}`);
  const canSplit = await can("fees.manage");
  const supabase = await createClient();
  const today = todayIn(org.timezone);

  const [buildings, rooms, bills] = await Promise.all([
    supabase.from("buildings").select("id, name").eq("organization_id", org.id).is("archived_at", null).order("name"),
    supabase.from("rooms").select("id, label, building_id").eq("organization_id", org.id).is("archived_at", null).order("label"),
    supabase.from("utility_bills").select("id, building_id, room_id, kind, label, total_amount, period_start, period_end, due_on, split_mode, residents_count, created_at, voided_at, void_reason")
      .eq("organization_id", org.id).order("created_at", { ascending: false }).limit(20),
  ]);
  const buildingName = new Map((buildings.data ?? []).map((b) => [b.id, b.name]));
  const roomLabel = new Map((rooms.data ?? []).map((r) => [r.id, r.label]));

  // defaults: last calendar month, due in a week
  const lastMonthEnd = addDays(`${today.slice(0, 8)}01`, -1);
  const lastMonth = monthBounds(lastMonthEnd.slice(0, 7));
  const kind = UTILITY_KINDS.find((k) => k[0] === sp.kind)?.[0] ?? "electricity";
  const start = sp.start && isValidIsoDate(sp.start) ? sp.start : lastMonth.start;
  const end = sp.end && isValidIsoDate(sp.end) ? sp.end : lastMonth.end;
  const due = sp.due && isValidIsoDate(sp.due) ? sp.due : addDays(today, 7);
  const mode = sp.mode === "equal" ? "equal" : "by_days";
  const label = sp.label?.trim() || `${UTILITY_KIND_LABEL[kind]} ${formatMonth(start.slice(0, 7) + "-01")}`;

  // "where" is "b:<building id>" (the whole building) or "r:<room id>" (one room)
  let buildingId: string | null = null;
  let roomId: string | null = null;
  const [scope, scopeId] = (sp.where ?? "").split(":");
  if (scopeId && uuid.safeParse(scopeId).success) {
    if (scope === "b") buildingId = scopeId;
    if (scope === "r") {
      roomId = scopeId;
      buildingId = (rooms.data ?? []).find((r) => r.id === scopeId)?.building_id ?? null;
    }
  }
  const total = sp.total ? parseAmount(sp.total, true) : null;

  let preview: { resident_id: string; full_name: string; code: string; room_label: string | null; days: number; share: number }[] | null = null;
  let previewError: string | null = null;
  if (canSplit && buildingId && total) {
    if (!total.ok) previewError = total.error;
    else if (end < start) previewError = "The period must end on or after the day it starts.";
    else {
      const res = await supabase.rpc("utility_split_preview", { p_building: buildingId, p_room: roomId as string, p_start: start, p_end: end, p_total: total.value, p_mode: mode });
      if (res.error) previewError = res.error.message.replace(/^.*?: /, "");
      else preview = (res.data ?? []).map((r) => ({ ...r, share: Number(r.share) }));
    }
  }

  return (
    <>
      <PageHeader title="Utility bills" />

      {!canSplit ? <p className="mb-6 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2.5 text-sm text-zinc-700">You cannot split new bills.</p> : (
        <Card>
          <h2 className="font-display text-xl font-medium text-zinc-900">1. Enter the bill</h2>
          <form method="get" className="mt-4 space-y-3">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Select label="Split between" name="where" defaultValue={sp.where ?? ""} required>
                <option value="" disabled>Choose a building or room</option>
                {(buildings.data ?? []).map((b) => (
                  <optgroup key={b.id} label={b.name}>
                    <option value={`b:${b.id}`}>Everyone in {b.name}</option>
                    {(rooms.data ?? []).filter((r) => r.building_id === b.id).map((r) => <option key={r.id} value={`r:${r.id}`}>Room {r.label} only</option>)}
                  </optgroup>
                ))}
              </Select>
              <Select label="Kind of bill" name="kind" defaultValue={kind}>
                {UTILITY_KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </Select>
              <Field label="Bill name" name="label" defaultValue={label} maxLength={80} required />
              <Field label={`Total bill (${org.currency})`} name="total" inputMode="decimal" defaultValue={sp.total ?? ""} required />
              <Field label="Bill period starts" name="start" type="date" defaultValue={start} required />
              <Field label="Bill period ends" name="end" type="date" defaultValue={end} required />
              <Field label="Residents must pay by" name="due" type="date" defaultValue={due} required />
              <Select label="How to split" name="mode" defaultValue={mode}>
                <option value="by_days">By days stayed</option>
                <option value="equal">Equally between everyone who stayed</option>
              </Select>
            </div>
            <button type="submit" className="inline-flex min-h-11 items-center justify-center rounded-lg border border-zinc-300 bg-white px-5 text-sm font-semibold text-zinc-800 hover:bg-zinc-50">Show who pays what</button>
          </form>
        </Card>
      )}

      {previewError ? <p role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800">{previewError}</p> : null}

      {preview && total?.ok ? (
        <>
          <SectionTitle>2. Check the split</SectionTitle>
          <TableCard>
            <table className="w-full text-sm">
              <thead><tr><th className={th}>Resident</th><th className={th}>Room</th><th className={`${th} text-right`}>Days</th><th className={`${th} text-right`}>Pays</th></tr></thead>
              <tbody>
                {preview.map((r) => (
                  <tr key={r.resident_id}>
                    <td className={td}>{r.full_name} <span className="text-zinc-500">{r.code}</span></td>
                    <td className={td}>{r.room_label ?? "-"}</td>
                    <td className={`${td} text-right`}>{r.days}</td>
                    <td className={`${td} text-right font-medium`}>{formatMoney(r.share, org.currency)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-zinc-300"><td className={`${td} font-semibold`} colSpan={3}>{preview.length} {preview.length === 1 ? "resident" : "residents"}</td><td className={`${td} text-right font-semibold`}>{formatMoney(preview.reduce((s, r) => s + r.share, 0), org.currency)}</td></tr>
              </tfoot>
            </table>
          </TableCard>
          {preview.length === 0 ? (
            <div className="mt-4"><EmptyState icon="users" title="Nobody stayed there in that period" /></div>
          ) : (
            <Card className="mt-4">
              <p className="mb-3 text-sm text-zinc-700">
                This adds a due of <span className="font-semibold">{label}</span> to each of these {preview.length} residents, payable by {formatDate(due)}.
                A bill can only be split once for the same place and period. You can still waive or adjust any single due on the resident&apos;s page.
              </p>
              <ActionForm action={splitUtilityBill} className="space-y-3"
                hidden={{ slug, buildingId: buildingId as string, roomId: roomId ?? "", kind, label, total: String(total.value), periodStart: start, periodEnd: end, dueOn: due, mode }}>
                <SubmitButton pendingText="Creating dues…">Create {preview.length} dues</SubmitButton>
              </ActionForm>
            </Card>
          )}
        </>
      ) : null}

      <SectionTitle>Bills already split</SectionTitle>
      {(bills.data ?? []).length === 0 ? (
        <EmptyState icon="receipt" title="No utility bills split yet" />
      ) : (
        <TableCard>
          <table className="w-full text-sm">
            <thead><tr><th className={th}>Bill</th><th className={th}>Where</th><th className={th}>Period</th><th className={`${th} text-right`}>People</th><th className={`${th} text-right`}>Total</th></tr></thead>
            <tbody>
              {(bills.data ?? []).map((b) => (
                <tr key={b.id} className={b.voided_at ? "bg-zinc-50 text-zinc-500" : undefined}>
                  <td className={td}>
                    <span className={b.voided_at ? "line-through" : undefined}>{b.label}</span>
                    {b.voided_at ? <span className="ml-2 rounded bg-zinc-200 px-1.5 py-0.5 text-xs font-medium text-zinc-700">Cancelled</span> : null}
                    <span className="block text-xs text-zinc-500">{UTILITY_KIND_LABEL[b.kind]}, split {b.split_mode === "by_days" ? "by days" : "equally"}{b.voided_at ? `. Cancelled: ${b.void_reason}` : ""}</span>
                    {canSplit && !b.voided_at ? (
                      <InlineDisclosure label="Cancel this bill">
                        <ActionForm action={voidUtilityBill} hidden={{ slug, billId: b.id }} className="mt-2 max-w-sm space-y-2">
                          <p className="text-xs text-zinc-600">Removes the pending amount. Reverse any payments first.</p>
                          <Field label="Reason" name="reason" maxLength={200} required />
                          <SubmitButton pendingText="Cancelling…">Cancel bill</SubmitButton>
                        </ActionForm>
                      </InlineDisclosure>
                    ) : null}
                  </td>
                  <td className={td}>{buildingName.get(b.building_id) ?? "-"}{b.room_id ? ` · Room ${roomLabel.get(b.room_id) ?? ""}` : ""}</td>
                  <td className={td}>{formatDate(b.period_start)} to {formatDate(b.period_end)}</td>
                  <td className={`${td} text-right`}>{b.residents_count}</td>
                  <td className={`${td} text-right font-medium`}>{formatMoney(b.total_amount, org.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableCard>
      )}
    </>
  );
}

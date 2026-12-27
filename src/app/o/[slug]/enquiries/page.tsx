import Link from "next/link";
import { redirect } from "next/navigation";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { formatDate, formatMoney, todayIn } from "@/lib/format";
import { whatsappLink } from "@/lib/whatsapp";
import { createEnquiry, deleteEnquiry, startResidentFromEnquiry, updateEnquiry } from "@/features/growth/actions";
import { ENQUIRY_SOURCES, ENQUIRY_SOURCE_LABEL, ENQUIRY_STATUSES, ENQUIRY_STATUS_LABEL } from "@/features/growth/constants";
import { Badge, Card, EmptyState, PageHeader, StatCard, type Tone } from "@/components/kit";
import { Disclosure, InlineDisclosure } from "@/components/disclosure";
import { ActionForm, Field, Select, SmallButton, SubmitButton } from "@/components/ui";

export const metadata = { title: "Enquiries" };

const STATUS_TONE: Record<string, Tone> = { new: "warn", contacted: "neutral", visit_scheduled: "neutral", visited: "neutral", booked: "good", joined: "good", lost: "neutral" };
const OPEN = ["new", "contacted", "visit_scheduled", "visited", "booked"];
const textarea = "w-full border bg-white px-3 py-2 text-base sm:text-sm";

export default async function EnquiriesPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ status?: string }> }) {
  const { slug } = await params;
  const { status: statusParam } = await searchParams;
  const { org, can } = await getOrgContext(slug);
  if (!(await can("residents.manage"))) redirect(`/o/${slug}`);
  const supabase = await createClient();
  const today = todayIn(org.timezone);

  const filter = statusParam && (statusParam === "all" || ENQUIRY_STATUSES.some((s) => s[0] === statusParam)) ? statusParam : "open";
  let query = supabase.from("enquiries")
    .select("id, building_id, name, phone, source, status, expected_join_on, visit_on, follow_up_on, budget, token_amount, notes, lost_reason, resident_id, created_at")
    .eq("organization_id", org.id)
    .order("follow_up_on", { ascending: true, nullsFirst: false }).order("created_at", { ascending: false }).limit(200);
  if (filter === "open") query = query.in("status", OPEN);
  else if (filter !== "all") query = query.eq("status", filter);

  const [list, summaryRes, buildings] = await Promise.all([
    query,
    supabase.rpc("enquiry_summary", { p_org: org.id }),
    supabase.from("buildings").select("id, name").eq("organization_id", org.id).is("archived_at", null).order("name"),
  ]);
  if (list.error) {
    console.error("enquiries page", list.error);
    return <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800">Could not load enquiries. Please refresh.</p>;
  }
  const summary = (summaryRes.data ?? { by_status: {}, follow_ups_due: 0 }) as { by_status: Record<string, number>; follow_ups_due: number };
  const n = (s: string) => Number(summary.by_status?.[s] ?? 0);
  const building = new Map((buildings.data ?? []).map((b) => [b.id, b.name]));
  const rows = list.data ?? [];

  const chip = (value: string, label: string) => (
    <Link key={value} href={value === "open" ? `/o/${slug}/enquiries` : `/o/${slug}/enquiries?status=${value}`} prefetch={false} aria-current={filter === value ? "page" : undefined}
      className={`inline-flex min-h-10 items-center rounded-lg px-3.5 text-sm font-medium ${filter === value ? "bg-zinc-800 text-white" : "border border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-50"}`}>
      {label}
    </Link>
  );

  return (
    <>
      <PageHeader title="Enquiries" />

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="New" value={n("new")} icon="inbox" />
        <StatCard label="Visit planned or done" value={n("visit_scheduled") + n("visited")} icon="calendar" />
        <StatCard label="Booked" value={n("booked")} icon="bed" tone={n("booked") ? "good" : "default"} />
        <StatCard label="Follow-ups due" value={summary.follow_ups_due} icon="bell" tone={summary.follow_ups_due ? "bad" : "default"} note={summary.follow_ups_due ? "Today or earlier" : undefined} />
      </div>

      <div className="mb-6">
        <Disclosure title="Add an enquiry" defaultOpen={rows.length === 0}>
          <ActionForm action={createEnquiry} hidden={{ slug }} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Name" name="name" required maxLength={80} />
              <Field label="Phone" name="phone" type="tel" optional />
              <Select label="Building they want" name="buildingId" optional defaultValue="">
                <option value="">Not decided</option>
                {(buildings.data ?? []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </Select>
              <Select label="Source" name="source" defaultValue="walk_in">
                {ENQUIRY_SOURCES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </Select>
              <Field label="Follow up on" name="followUpOn" type="date" optional defaultValue={today} />
              <Field label="Wants to join on" name="expectedJoinOn" type="date" optional />
              <Field label="Budget per month" name="budget" inputMode="decimal" optional />
            </div>
            <label className="block text-sm">
              <span className="mb-2 flex gap-1.5 font-medium text-zinc-700">Notes <span className="text-xs font-normal text-zinc-500">(optional)</span></span>
              <textarea name="notes" rows={2} maxLength={1000} className={textarea} />
            </label>
            <SubmitButton pendingText="Saving…">Save enquiry</SubmitButton>
          </ActionForm>
        </Disclosure>
      </div>

      <div className="mb-4 flex flex-wrap gap-2" role="navigation" aria-label="Filter enquiries">
        {chip("open", "Open")}
        {ENQUIRY_STATUSES.map(([v, l]) => chip(v, l))}
        {chip("all", "All")}
      </div>

      {rows.length === 0 ? (
        <EmptyState icon="inbox" title="No enquiries" />
      ) : (
        <Card padded={false}>
          <ul className="divide-y divide-zinc-100">
            {rows.map((e) => {
              const overdue = e.follow_up_on && e.follow_up_on <= today && !["joined", "lost"].includes(e.status);
              const wa = whatsappLink(e.phone, `Hello ${e.name}, this is ${org.name}. Thank you for your enquiry. Are you still looking for a bed?`);
              const closed = e.status === "joined" || e.status === "lost";
              return (
                <li key={e.id} className="p-4 sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="text-base font-semibold text-zinc-900">{e.name}</span>
                        <Badge tone={STATUS_TONE[e.status] ?? "neutral"}>{ENQUIRY_STATUS_LABEL[e.status]}</Badge>
                      </p>
                      <p className="mt-1 text-sm text-zinc-600">
                        {ENQUIRY_SOURCE_LABEL[e.source]}{e.building_id ? ` · ${building.get(e.building_id) ?? "Building"}` : ""}
                        {e.phone ? <> · <a href={`tel:${e.phone.replace(/[^\d+]/g, "")}`} className="font-medium text-blue-700 underline">{e.phone}</a></> : null}
                        {wa && !closed ? <> · <a href={wa} target="_blank" rel="noreferrer" className="font-medium text-blue-700 underline">WhatsApp</a></> : null}
                      </p>
                      <p className="mt-1 text-sm text-zinc-600">
                        {e.follow_up_on && !closed ? <span className={overdue ? "font-semibold text-red-700" : ""}>Follow up {formatDate(e.follow_up_on)}{overdue ? " (due)" : ""}. </span> : null}
                        {e.visit_on ? <>Visit {formatDate(e.visit_on)}. </> : null}
                        {e.expected_join_on ? <>Wants to join {formatDate(e.expected_join_on)}. </> : null}
                        {e.budget != null ? <>Budget {formatMoney(e.budget, org.currency)}. </> : null}
                        {e.token_amount != null && Number(e.token_amount) > 0 ? <>Token {formatMoney(e.token_amount, org.currency)}. </> : null}
                      </p>
                      {e.notes ? <p className="mt-1 whitespace-pre-line text-sm text-zinc-700">{e.notes}</p> : null}
                      {e.lost_reason ? <p className="mt-1 text-sm text-zinc-600">Reason: {e.lost_reason}</p> : null}
                    </div>
                    {e.resident_id ? (
                      <Link href={`/o/${slug}/residents/${e.resident_id}`} className="inline-flex min-h-10 items-center text-sm font-semibold text-blue-700 underline">Open resident</Link>
                    ) : !closed ? (
                      <div className="flex flex-wrap gap-2">
                      <Link href={`/o/${slug}/reservations?enquiry=${e.id}`} className="inline-flex min-h-10 items-center rounded-lg border border-zinc-300 bg-white px-4 text-sm font-semibold text-zinc-800 hover:bg-zinc-50">Reserve a bed</Link>
                      <form action={startResidentFromEnquiry}>
                        <input type="hidden" name="slug" value={slug} />
                        <input type="hidden" name="enquiryId" value={e.id} />
                        <button type="submit" className="inline-flex min-h-10 items-center rounded-lg bg-blue-700 px-4 text-sm font-semibold text-white hover:bg-blue-800">Add as resident</button>
                      </form>
                      </div>
                    ) : null}
                  </div>

                  {!closed ? (
                    <div className="mt-2">
                      <InlineDisclosure label="Update">
                        <ActionForm action={updateEnquiry} hidden={{ slug, enquiryId: e.id }} className="space-y-3">
                          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                            <Select label="Status" name="status" defaultValue={e.status}>
                              {ENQUIRY_STATUSES.filter(([v]) => v !== "joined").map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                            </Select>
                            <Field label="Follow up on" name="followUpOn" type="date" optional defaultValue={e.follow_up_on ?? ""} />
                            <Field label="Visit on" name="visitOn" type="date" optional defaultValue={e.visit_on ?? ""} />
                            <Field label="Wants to join on" name="expectedJoinOn" type="date" optional defaultValue={e.expected_join_on ?? ""} />
                            <Field label="Token amount received" name="tokenAmount" inputMode="decimal" optional defaultValue={e.token_amount != null ? String(e.token_amount) : ""}
                              />
                            <Field label="If lost: why?" name="lostReason" optional defaultValue={e.lost_reason ?? ""} />
                          </div>
                          <label className="block text-sm">
                            <span className="mb-2 flex gap-1.5 font-medium text-zinc-700">Notes <span className="text-xs font-normal text-zinc-500">(optional)</span></span>
                            <textarea name="notes" rows={2} maxLength={1000} defaultValue={e.notes ?? ""} className={textarea} />
                          </label>
                          <SubmitButton pendingText="Saving…">Save</SubmitButton>
                        </ActionForm>
                      </InlineDisclosure>
                    </div>
                  ) : null}
                  {e.status !== "joined" ? (
                    <div className="mt-1">
                      <ActionForm action={deleteEnquiry} hidden={{ slug, enquiryId: e.id }}>
                        <SmallButton danger dialog dialogTitle="Delete enquiry" dialogConfirmLabel="Delete" confirm={`Delete the enquiry from ${e.name}? Use this only for a mistaken entry. To keep the record, mark it as lost instead.`}>Delete</SmallButton>
                      </ActionForm>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </Card>
      )}
      {rows.length === 200 ? <p className="mt-3 text-sm text-zinc-600">Showing the first 200. Use the filters above to narrow the list.</p> : null}
    </>
  );
}

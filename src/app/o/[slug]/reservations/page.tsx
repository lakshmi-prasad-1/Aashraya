import Link from "next/link";
import { redirect } from "next/navigation";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { formatDate, formatMoney, todayIn } from "@/lib/format";
import { uuid } from "@/lib/validation";
import { cancelReservation, moveNow, settleToken } from "@/features/bookings/actions";
import { bedLabel } from "@/features/bookings/labels";
import { ReservationForm } from "@/features/bookings/reservation-form";
import { Badge, Card, EmptyState, PageHeader, SectionTitle, type Tone } from "@/components/kit";
import { Disclosure, InlineDisclosure } from "@/components/disclosure";
import { ActionForm, Field, Select, SmallButton } from "@/components/ui";

export const metadata = { title: "Reservations" };

const STATUS: Record<string, [string, Tone]> = { converted: ["Arrived", "good"], cancelled: ["Cancelled", "neutral"], expired: ["Did not arrive", "warn"] };
const TOKEN: Record<string, string> = { held: "held", applied: "used as first payment", refunded: "given back", forfeited: "kept" };

export default async function ReservationsPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ enquiry?: string }> }) {
  const { slug } = await params;
  const { enquiry } = await searchParams;
  const { org, can } = await getOrgContext(slug);
  if (!(await can("residents.manage"))) redirect(`/o/${slug}`);
  const supabase = await createClient();
  const today = todayIn(org.timezone);
  const enquiryId = uuid.safeParse(enquiry);
  const columns = "id, kind, building_id, bed_id, person_name, phone, resident_id, from_date, to_date, hold_until, status, token_amount, token_state, note, cancel_reason, beds(label, rooms(label))";

  const [buildings, active, past, enq] = await Promise.all([
    supabase.from("buildings").select("id, name").eq("organization_id", org.id).is("archived_at", null).order("name"),
    supabase.from("bed_reservations").select(columns).eq("organization_id", org.id).eq("status", "active").order("from_date").limit(200),
    // a token still held comes first, because somebody has to decide about the money
    supabase.from("bed_reservations").select(columns).eq("organization_id", org.id).neq("status", "active").eq("kind", "new").order("resolved_at", { ascending: false }).limit(50),
    enquiryId.success
      ? supabase.from("enquiries").select("id, name, phone, building_id, expected_join_on, status").eq("id", enquiryId.data).eq("organization_id", org.id).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  if (active.error || past.error) {
    console.error("reservations failed", active.error ?? past.error);
    return <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800">Could not load reservations. Please refresh.</p>;
  }
  const list = buildings.data ?? [];
  const buildingName = new Map(list.map((b) => [b.id, b.name]));
  const from = enq.data && !["joined", "lost"].includes(enq.data.status) ? enq.data : null;
  const pastRows = [...(past.data ?? [])].sort((a, b) => Number(b.token_state === "held") - Number(a.token_state === "held"));
  const tokenChoice = (
    <Select label="Token" name="tokenAction" defaultValue="" required>
      <option value="" disabled>What happened to it?</option>
      <option value="refunded">Given back</option>
      <option value="forfeited">Kept</option>
    </Select>
  );

  return (
    <>
      <PageHeader title="Reservations" subtitle={`${active.data.length} upcoming`} />

      {list.length === 0 ? (
        <EmptyState icon="building" title="Add a building first" />
      ) : (
        <div className="mb-6">
          <Disclosure title="Reserve a bed" hint="New" defaultOpen={Boolean(from)}>
            <ReservationForm key={from?.id ?? "new"} slug={slug} buildings={list} today={today} currency={org.currency}
              prefill={from ? { enquiryId: from.id, name: from.name, phone: from.phone ?? "", buildingId: from.building_id, from: from.expected_join_on } : undefined} />
          </Disclosure>
        </div>
      )}

      {active.data.length === 0 ? <EmptyState icon="calendar" title="No upcoming reservations" /> : (
        <Card padded={false}>
          <ul className="divide-y divide-zinc-100">
            {active.data.map((r) => {
              const held = r.token_state === "held";
              const move = r.kind === "move";
              const late = r.from_date < today;
              return (
                <li key={r.id} className="p-4 sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
                    <div className="min-w-0 text-sm text-zinc-600">
                      <p className="flex flex-wrap items-center gap-x-3 text-base font-semibold text-zinc-900">
                        {r.resident_id ? <Link href={`/o/${slug}/residents/${r.resident_id}`} className="hover:underline">{r.person_name}</Link> : r.person_name}
                        {move ? <Badge tone="brand">Moving bed</Badge> : late ? <Badge tone="bad">Late</Badge> : r.from_date === today ? <Badge tone="good">Arrives today</Badge> : null}
                      </p>
                      <p className="mt-1">{buildingName.get(r.building_id) ?? "Building"} · {bedLabel(r.beds)}</p>
                      <p className="mt-1">
                        {formatDate(r.from_date)}{r.to_date ? ` to ${formatDate(r.to_date)}` : " onwards"}
                        {move ? "" : ` · held until ${formatDate(r.hold_until)}`}
                        {held ? ` · token ${formatMoney(r.token_amount, org.currency)}` : ""}
                      </p>
                      {r.phone ? <a href={`tel:${r.phone}`} className="inline-flex min-h-10 items-center font-medium text-blue-700 hover:underline">{r.phone}</a> : null}
                      {r.note && !move ? <p className="mt-1 whitespace-pre-wrap">{r.note}</p> : null}
                    </div>
                    {move ? (
                      <ActionForm action={moveNow} hidden={{ slug, reservationId: r.id }}>
                        <SmallButton dialog confirm={`Move ${r.person_name} to this bed today?`} dialogTitle="Move now" dialogConfirmLabel="Move now">Move now</SmallButton>
                      </ActionForm>
                    ) : (
                      <Link href={`/o/${slug}/residents/new?reservation=${r.id}`} className="inline-flex min-h-10 items-center rounded-lg bg-blue-700 px-4 text-sm font-semibold text-white hover:bg-blue-800">Arrived: add as resident</Link>
                    )}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-2 [&>*]:min-w-0">
                    {move ? null : (
                      <InlineDisclosure label="Change">
                        <ReservationForm slug={slug} buildings={list} today={today} currency={org.currency}
                          existing={{ id: r.id, name: r.person_name, phone: r.phone ?? "", from: r.from_date, to: r.to_date ?? "", holdUntil: r.hold_until, note: r.note ?? "", bedId: r.bed_id, buildingId: r.building_id }} />
                      </InlineDisclosure>
                    )}
                    <InlineDisclosure label="Cancel reservation">
                      <ActionForm action={cancelReservation} hidden={{ slug, reservationId: r.id }}>
                        <Field label="Reason" name="reason" required maxLength={200} />
                        {held ? tokenChoice : null}
                        <SmallButton danger>Cancel and free the bed</SmallButton>
                      </ActionForm>
                    </InlineDisclosure>
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      {pastRows.length > 0 ? (
        <>
          <SectionTitle>Past</SectionTitle>
          <Card padded={false}>
            <ul className="divide-y divide-zinc-100">
              {pastRows.map((r) => {
                const [label, tone] = STATUS[r.status] ?? [r.status, "neutral" as Tone];
                return (
                  <li key={r.id} className="p-4 text-sm text-zinc-600 sm:px-5">
                    <p className="flex flex-wrap items-center gap-x-3 font-medium text-zinc-900">
                      {r.resident_id ? <Link href={`/o/${slug}/residents/${r.resident_id}`} className="hover:underline">{r.person_name}</Link> : r.person_name}
                      <Badge tone={tone}>{label}</Badge>
                    </p>
                    <p className="mt-1">{bedLabel(r.beds)} · from {formatDate(r.from_date)}{r.cancel_reason ? ` · ${r.cancel_reason}` : ""}
                      {Number(r.token_amount) > 0 ? ` · token ${formatMoney(r.token_amount, org.currency)} ${TOKEN[r.token_state] ?? ""}` : ""}</p>
                    {r.token_state === "held" ? (
                      <ActionForm action={settleToken} hidden={{ slug, reservationId: r.id }} className="mt-3 flex max-w-md flex-wrap items-end gap-3">
                        {tokenChoice}
                        <SmallButton>Save</SmallButton>
                      </ActionForm>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </Card>
        </>
      ) : null}
    </>
  );
}

import { redirect } from "next/navigation";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import Link from "next/link";
import { formatDate, formatTimestamp } from "@/lib/format";
import { REQUEST_STATUS_TONE, toneOf } from "@/lib/status";
import { Badge, ButtonLink, Card, EmptyState, PageHeader, SectionTitle } from "@/components/kit";
import { ActionForm, Select, SubmitButton } from "@/components/ui";
import { reviewBedChangeRequest } from "@/features/residents/actions";

export const metadata = { title: "Requests" };

export default async function ResidentRequestsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { org, can } = await getOrgContext(slug);
  if (!(await can("residents.manage"))) redirect(`/o/${slug}/residents`);

  const supabase = await createClient();
  const [{ data: requests, error }, { data: renewals, error: renewalsError }] = await Promise.all([
    supabase
      .from("resident_bed_change_requests")
      .select("id, preferred_room, reason, created_at, residents(id, full_name, code)")
      .eq("organization_id", org.id)
      .eq("status", "pending")
      .order("created_at", { ascending: true })
      .limit(50),
    supabase
      .from("stay_renewals")
      .select("id, resident_id, new_until, same_bed, preferred_bed, note, created_at, residents(full_name)")
      .eq("organization_id", org.id)
      .eq("status", "pending")
      .order("created_at", { ascending: true })
      .limit(50),
  ]);
  if (renewalsError) console.error("stay requests failed", renewalsError);
  if (error) {
    console.error("room change requests failed", error);
    return <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800">Could not load room change requests. Please refresh.</p>;
  }

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title="Requests"
      />
      {renewalsError ? <p role="alert" className="mb-6 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800">Could not load requests to stay longer. Please refresh.</p> : null}
      {(renewals ?? []).length > 0 ? (
        <>
          <SectionTitle>Stay longer</SectionTitle>
          <ul className="mb-6 space-y-4">
            {(renewals ?? []).map((r) => (
              <li key={r.id}>
                <Card>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="font-semibold">{(Array.isArray(r.residents) ? r.residents[0] : r.residents)?.full_name ?? "Resident"}</p>
                      <p className="mt-1 text-sm">{r.new_until ? `Until ${formatDate(r.new_until)}` : "No end date"}, {r.same_bed ? "same bed" : `another bed${r.preferred_bed ? ` (${r.preferred_bed})` : ""}`}</p>
                      {r.note ? <p className="mt-1 whitespace-pre-wrap text-sm text-zinc-600">{r.note}</p> : null}
                      <p className="mt-1 text-sm text-zinc-600">{formatTimestamp(r.created_at, org.timezone)}</p>
                    </div>
                    <ButtonLink href={`/o/${slug}/residents/${r.resident_id}#stay`}>Review</ButtonLink>
                  </div>
                </Card>
              </li>
            ))}
          </ul>
          <SectionTitle>Room changes</SectionTitle>
        </>
      ) : null}
      {(requests ?? []).length === 0 ? (
        <EmptyState icon="bed" title="No pending requests" />
      ) : (
        <ul className="space-y-4">
          {(requests ?? []).map((request) => {
            const resident = Array.isArray(request.residents) ? request.residents[0] : request.residents;
            return (
              <li key={request.id}>
                <Card>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="font-semibold">
                        {resident ? <Link href={`/o/${slug}/residents/${resident.id}`} className="inline-flex min-h-10 items-center hover:text-blue-700 hover:underline">{resident.full_name}</Link> : "Resident"}
                        {resident?.code ? <span className="ml-2 text-sm font-normal text-zinc-600">{resident.code}</span> : null}
                      </p>
                      <p className="text-sm text-zinc-600">{formatTimestamp(request.created_at, org.timezone)}</p>
                    </div>
                    <Badge tone={toneOf(REQUEST_STATUS_TONE, "pending")}>Pending</Badge>
                  </div>
                  <p className="mt-3 text-sm font-medium">{request.preferred_room || "No room preference"}</p>
                  <p className="mt-1 whitespace-pre-wrap text-sm text-zinc-600">{request.reason}</p>
                  {resident ? <div className="mt-3"><ButtonLink href={`/o/${slug}/residents/${resident.id}#bed`}>Move them</ButtonLink></div> : null}
                  <ActionForm action={reviewBedChangeRequest} hidden={{ slug, id: request.id }} className="mt-4 grid gap-3 border-t border-zinc-100 pt-4 sm:grid-cols-[12rem_minmax(0,1fr)_auto] sm:items-end">
                    <Select label="Decision" name="status" defaultValue="approved">
                      <option value="approved">Approve</option>
                      <option value="declined">Decline</option>
                    </Select>
                    <label className="block text-sm">
                      <span className="mb-2 flex flex-wrap items-baseline gap-x-1.5 font-medium text-zinc-700">Reply to resident <span className="text-xs font-normal text-zinc-500">(optional)</span></span>
                      <textarea name="managerNote" maxLength={1000} rows={2} className="w-full border px-3.5 py-3 text-base sm:text-sm" />
                    </label>
                    <SubmitButton pendingText="Saving…">Save decision</SubmitButton>
                  </ActionForm>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

import { redirect } from "next/navigation";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { dbError } from "@/lib/db-error";
import { formatTimestamp } from "@/lib/format";
import { ActionForm, Select, SubmitButton } from "@/components/ui";
import { reviewBedChangeRequest } from "@/features/residents/actions";

export default async function ResidentRequestsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { org, can } = await getOrgContext(slug);
  if (!(await can("residents.manage"))) redirect(`/o/${slug}/residents`);

  const supabase = await createClient();
  const { data: requests, error } = await supabase
    .from("resident_bed_change_requests")
    .select("id, resident_id, preferred_room, reason, created_at")
    .eq("organization_id", org.id)
    .eq("status", "pending")
    .order("created_at", { ascending: true })
    .limit(50);
  if (error) {
    return <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800">Could not load resident requests: {dbError(error)}</p>;
  }

  const residentIds = [...new Set((requests ?? []).map((request) => request.resident_id))];
  const { data: residents, error: residentsError } = residentIds.length > 0
    ? await supabase.from("residents").select("id, full_name, code").eq("organization_id", org.id).in("id", residentIds)
    : { data: [], error: null };
  if (residentsError) {
    return <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800">Could not load resident details: {dbError(residentsError)}</p>;
  }
  const residentById = new Map((residents ?? []).map((resident) => [resident.id, resident]));

  return (
    <div className="mx-auto max-w-4xl">
      <h1 className="text-2xl font-semibold tracking-tight">Room-change requests</h1>
      <p className="mt-1 text-sm text-zinc-600">Review resident requests here. Approving a request does not move the resident; complete any bed transfer through the existing resident workflow.</p>
      {(requests ?? []).length === 0 ? (
        <p className="mt-6 rounded-xl border border-dashed border-zinc-300 bg-white p-8 text-center text-sm text-zinc-500">There are no pending room-change requests.</p>
      ) : (
        <ul className="mt-5 space-y-4">
          {(requests ?? []).map((request) => {
            const resident = residentById.get(request.resident_id);
            return (
              <li key={request.id} className="rounded-xl border border-zinc-200 bg-white p-4 shadow-card">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold">{resident?.full_name ?? "Resident"}{resident?.code ? <span className="ml-2 text-xs font-normal text-zinc-500">{resident.code}</span> : null}</p>
                    <p className="mt-1 text-xs text-zinc-500">{formatTimestamp(request.created_at)}</p>
                  </div>
                </div>
                <p className="mt-3 text-sm font-medium">{request.preferred_room || "No room preference provided"}</p>
                <p className="mt-1 whitespace-pre-wrap text-sm text-zinc-600">{request.reason}</p>
                <ActionForm action={reviewBedChangeRequest} hidden={{ slug, id: request.id }} className="mt-4 grid gap-3 border-t border-zinc-100 pt-4 sm:grid-cols-[12rem_minmax(0,1fr)_auto] sm:items-end">
                  <Select label="Decision" name="status" defaultValue="approved">
                    <option value="approved">Approve</option>
                    <option value="declined">Decline</option>
                  </Select>
                  <label className="block text-sm">
                    <span className="mb-1 block font-medium text-zinc-700">Reply to resident (optional)</span>
                    <textarea name="managerNote" maxLength={1000} rows={2} className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-base" />
                  </label>
                  <SubmitButton pendingText="Saving…">Submit review</SubmitButton>
                </ActionForm>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

import { redirect } from "next/navigation";
import { Badge, Card, PageHeader, SectionTitle } from "@/components/kit";
import { formatTimestamp } from "@/lib/format";
import { REQUEST_STATUS_TONE, toneOf } from "@/lib/status";
import { getPortal } from "@/features/portal/data";
import { MyComplaintForm } from "../complaint-form";
import { BedChangeForm } from "../bed-change-form";
import { ComplaintList } from "../parts";
import { MyStaySection } from "../stay-section";

export const metadata = { title: "Requests" };

const REQUEST_STATUS_LABEL = { pending: "Pending", approved: "Approved", declined: "Declined" } as const;

export default async function RequestsPage() {
  const p = await getPortal();
  if (!p) return null;
  if (!p.sections.complaints && !p.sections.bed_changes) redirect("/me");

  return (
    <>
      <PageHeader title="Requests" />

      {p.complaints ? (
        <>
          <SectionTitle>Complaints</SectionTitle>
          <Card><MyComplaintForm /></Card>
          {p.complaints.length > 0 ? <div className="mt-4"><ComplaintList complaints={p.complaints} /></div> : null}
        </>
      ) : null}

      {p.sections.bed_changes ? <MyStaySection /> : null}

      {p.bed_change_requests ? (
        <div id="room" className="scroll-mt-4">
          <SectionTitle>Room Change</SectionTitle>
          {p.bed_change_requests.length > 0 ? (
            <ul className="mb-4 space-y-3">
              {p.bed_change_requests.map((request) => (
                <li key={request.id} className="rounded-xl border border-zinc-200 bg-white p-4 shadow-card">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium">{request.preferred_room || "Room or bed change"}</p>
                      <p className="mt-1 whitespace-pre-wrap text-sm text-zinc-600">{request.reason}</p>
                    </div>
                    <Badge tone={toneOf(REQUEST_STATUS_TONE, request.status)}>{REQUEST_STATUS_LABEL[request.status]}</Badge>
                  </div>
                  {request.manager_note ? <p className="mt-3 border-t border-zinc-100 pt-3 text-sm text-zinc-600">Reply: {request.manager_note}</p> : null}
                  <p className="mt-2 text-sm text-zinc-600">{formatTimestamp(request.created_at)}</p>
                </li>
              ))}
            </ul>
          ) : null}
          {p.bed_change_requests.some((request) => request.status === "pending")
            ? <p className="text-sm text-zinc-600">Request pending</p>
            : <Card><BedChangeForm /></Card>}
        </div>
      ) : null}
    </>
  );
}

import { notFound } from "next/navigation";
import { z } from "zod";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { formatMoney, formatTimestamp } from "@/lib/format";
import { COMPLAINT_STATUS_LABEL, COMPLAINT_STATUS_TONE, PRIORITY_TONE } from "@/lib/status";
import { Badge, Card, PageHeader, SectionTitle } from "@/components/kit";
import { CATEGORIES } from "@/features/complaints/constants";
import { AssignForm, CommentForm, CostForm, PhotoForm, StatusForm } from "./complaint-forms";

export const metadata = { title: "Complaint" };

export default async function ComplaintPage({ params }: { params: Promise<{ slug: string; complaintId: string }> }) {
  const { slug, complaintId } = await params;
  if (!z.string().uuid().safeParse(complaintId).success) notFound();
  const supabase = await createClient();
  // The complaint is read while the organization loads (they do not depend on each other). One from another organization is not found.
  const [{ org, can }, complaintRes] = await Promise.all([getOrgContext(slug), supabase.from("complaints").select("*").eq("id", complaintId).maybeSingle()]);
  if (!(await can("complaints.manage"))) notFound();
  const c = complaintRes.data;
  if (!c || c.organization_id !== org.id) notFound();

  const [events, building, resident, staff, photos] = await Promise.all([
    supabase.from("complaint_events").select("*").eq("complaint_id", c.id).order("id"),
    supabase.from("buildings").select("name").eq("id", c.building_id).single(),
    c.resident_id ? supabase.from("residents").select("id, full_name, code, phone").eq("id", c.resident_id).maybeSingle() : Promise.resolve({ data: null }),
    // the active staff to choose from, plus whoever is assigned now (they may have left since): one read, not two
    c.assigned_staff_id
      ? supabase.from("staff").select("id, full_name, job_title, status").eq("organization_id", org.id).or(`status.eq.active,id.eq.${c.assigned_staff_id}`).order("full_name")
      : supabase.from("staff").select("id, full_name, job_title, status").eq("organization_id", org.id).eq("status", "active").order("full_name"),
    supabase.from("attachments").select("id, file_name").eq("organization_id", org.id).eq("entity_type", "complaint").eq("entity_id", c.id).is("archived_at", null),
  ]);
  const evs = events.data ?? [];
  const actorIds = [...new Set(evs.map((e) => e.actor).filter(Boolean))] as string[];
  const actors = actorIds.length ? (await supabase.from("profiles").select("id, full_name").in("id", actorIds)).data ?? [] : [];
  const actorName = new Map(actors.map((a) => [a.id, a.full_name]));
  const staffName = new Map((staff.data ?? []).map((s) => [s.id, s.full_name]));
  const cat = CATEGORIES.find(([v]) => v === c.category)?.[1] ?? c.category;

  const describe = (e: (typeof evs)[number]) => {
    switch (e.kind) {
      case "created": return "Complaint raised";
      case "status": return `Status: ${COMPLAINT_STATUS_LABEL[e.from_status ?? ""] ?? e.from_status} → ${COMPLAINT_STATUS_LABEL[e.to_status ?? ""] ?? e.to_status}`;
      case "assigned": return e.staff_id ? `Assigned to ${staffName.get(e.staff_id) ?? "a staff member"}` : "Assignment removed";
      case "cost": return `Cost set to ${formatMoney(e.amount, org.currency)}`;
      default: return "Note";
    }
  };

  return (
    <>
      <PageHeader
        back={{ href: `/o/${slug}/complaints`, label: "Complaints" }}
        title={c.title}
        subtitle={<>{c.complaint_no} · {building.data?.name} · {cat} · raised {formatTimestamp(c.created_at, org.timezone)}{c.raised_via === "resident" ? " by the resident" : ""}</>}
        actions={<>{c.priority === "high" || c.priority === "urgent" ? <Badge tone={PRIORITY_TONE[c.priority]}>{c.priority === "urgent" ? "Urgent" : "High"} priority</Badge> : null}<Badge tone={COMPLAINT_STATUS_TONE[c.status] ?? "neutral"}>{COMPLAINT_STATUS_LABEL[c.status] ?? c.status}</Badge></>}
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <SectionTitle>Details</SectionTitle>
            {c.description ? <p className="whitespace-pre-wrap text-sm text-zinc-700">{c.description}</p> : <p className="text-sm text-zinc-600">No details were added.</p>}
            <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-3">
              <div><dt className="text-sm font-medium text-zinc-600">From</dt><dd>{resident.data ? <>{resident.data.full_name} <span className="text-zinc-600">{resident.data.code}</span></> : "Common area"}</dd></div>
              <div><dt className="text-sm font-medium text-zinc-600">Assigned to</dt><dd>{c.assigned_staff_id ? staffName.get(c.assigned_staff_id) : <span className="text-zinc-600">Nobody yet</span>}</dd></div>
              <div><dt className="text-sm font-medium text-zinc-600">Cost</dt><dd>{c.cost !== null ? formatMoney(c.cost, org.currency) : <span className="text-zinc-600">Not recorded</span>}</dd></div>
            </dl>
            {(photos.data ?? []).length > 0 ? (
              <p className="mt-4 flex flex-wrap gap-3 text-sm">
                {(photos.data ?? []).map((p) => <a key={p.id} href={`/o/${slug}/files/${p.id}`} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center font-medium text-blue-700 underline">Open photo ({p.file_name})</a>)}
              </p>
            ) : null}
          </Card>

          <section aria-label="Timeline">
            <SectionTitle>Timeline</SectionTitle>
            <ol className="relative space-y-4 border-l-2 border-zinc-200 pl-5">
              {evs.map((e) => (
                <li key={e.id} className="relative">
                  <span className="absolute -left-[27px] top-1 h-3 w-3 rounded-full border-2 border-white bg-zinc-500" />
                  <div className="text-sm font-medium text-zinc-900">{describe(e)}</div>
                  {e.note ? <p className="mt-0.5 whitespace-pre-wrap text-sm text-zinc-600">{e.note}</p> : null}
                  <div className="mt-0.5 text-sm text-zinc-600">{formatTimestamp(e.created_at, org.timezone, true)} · {e.actor ? actorName.get(e.actor) ?? (c.raised_via === "resident" ? "The resident" : "Someone") : "System"}</div>
                </li>
              ))}
            </ol>
          </section>
        </div>

        <div className="space-y-4">
          <Card><SectionTitle>Status</SectionTitle><StatusForm slug={slug} complaintId={c.id} status={c.status} /></Card>
          {c.status !== "resolved" && c.status !== "closed" ? (
            <Card><SectionTitle>Assignment</SectionTitle><AssignForm slug={slug} complaintId={c.id} staff={(staff.data ?? []).filter((s) => s.status === "active").map((s) => ({ id: s.id, full_name: s.full_name, job_title: s.job_title }))} current={c.assigned_staff_id} /></Card>
          ) : null}
          {c.status !== "closed" ? <Card><SectionTitle>Cost</SectionTitle><CostForm slug={slug} complaintId={c.id} current={c.cost} /></Card> : null}
          <Card><CommentForm slug={slug} complaintId={c.id} /></Card>
          <Card><PhotoForm slug={slug} complaintId={c.id} /></Card>
        </div>
      </div>
    </>
  );
}

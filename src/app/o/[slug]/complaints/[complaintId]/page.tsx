import { notFound } from "next/navigation";
import { z } from "zod";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { formatDate, formatMoney } from "@/lib/format";
import { Badge, Card, PageHeader, SectionTitle } from "@/components/kit";
import { CATEGORIES, PRIORITY_TONE, STATUS_LABEL, STATUS_TONE } from "@/features/complaints/constants";
import { AssignForm, CommentForm, CostForm, PhotoForm, StatusForm } from "./complaint-forms";

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

export default async function ComplaintPage({ params }: { params: Promise<{ slug: string; complaintId: string }> }) {
  const { slug, complaintId } = await params;
  if (!z.string().uuid().safeParse(complaintId).success) notFound();
  const { org, can } = await getOrgContext(slug);
  if (!(await can("complaints.manage"))) notFound();
  const supabase = await createClient();

  const { data: c } = await supabase.from("complaints").select("*").eq("id", complaintId).eq("organization_id", org.id).maybeSingle();
  if (!c) notFound();

  const [events, building, resident, staff, photos] = await Promise.all([
    supabase.from("complaint_events").select("*").eq("complaint_id", c.id).order("id"),
    supabase.from("buildings").select("name").eq("id", c.building_id).single(),
    c.resident_id ? supabase.from("residents").select("id, full_name, code, phone").eq("id", c.resident_id).maybeSingle() : Promise.resolve({ data: null }),
    supabase.from("staff").select("id, full_name, job_title, status").eq("organization_id", org.id).eq("status", "active").order("full_name"),
    supabase.from("attachments").select("id, file_name").eq("organization_id", org.id).eq("entity_type", "complaint").eq("entity_id", c.id).is("archived_at", null),
  ]);
  const evs = events.data ?? [];
  const actorIds = [...new Set(evs.map((e) => e.actor).filter(Boolean))] as string[];
  const actors = actorIds.length ? (await supabase.from("profiles").select("id, full_name").in("id", actorIds)).data ?? [] : [];
  const actorName = new Map(actors.map((a) => [a.id, a.full_name]));
  const staffName = new Map((staff.data ?? []).map((s) => [s.id, s.full_name]));
  if (c.assigned_staff_id && !staffName.has(c.assigned_staff_id)) {
    const { data: s } = await supabase.from("staff").select("full_name").eq("id", c.assigned_staff_id).maybeSingle();
    if (s) staffName.set(c.assigned_staff_id, s.full_name);
  }
  const cat = CATEGORIES.find(([v]) => v === c.category)?.[1] ?? c.category;

  const describe = (e: (typeof evs)[number]) => {
    switch (e.kind) {
      case "created": return "Complaint raised";
      case "status": return `Status: ${STATUS_LABEL[e.from_status ?? ""] ?? e.from_status} → ${STATUS_LABEL[e.to_status ?? ""] ?? e.to_status}`;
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
        subtitle={<>{c.complaint_no} · {building.data?.name} · {cat} · raised {formatDate(c.created_at)}{c.raised_via === "resident" ? " by the resident" : ""}</>}
        actions={<><Badge tone={PRIORITY_TONE[c.priority]}>{c.priority[0].toUpperCase() + c.priority.slice(1)} priority</Badge><Badge tone={STATUS_TONE[c.status]}>{STATUS_LABEL[c.status]}</Badge></>}
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <h2 className="text-base font-semibold">Details</h2>
            {c.description ? <p className="mt-2 whitespace-pre-wrap text-sm text-zinc-700">{c.description}</p> : <p className="mt-2 text-sm text-zinc-400">No extra details were given.</p>}
            <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-3">
              <div><dt className="text-xs text-zinc-500">From</dt><dd>{resident.data ? <>{resident.data.full_name} <span className="text-zinc-400">{resident.data.code}</span></> : "Common area"}</dd></div>
              <div><dt className="text-xs text-zinc-500">Assigned to</dt><dd>{c.assigned_staff_id ? staffName.get(c.assigned_staff_id) : <span className="text-zinc-400">Nobody yet</span>}</dd></div>
              <div><dt className="text-xs text-zinc-500">Cost</dt><dd>{c.cost !== null ? formatMoney(c.cost, org.currency) : <span className="text-zinc-400">Not recorded</span>}</dd></div>
            </dl>
            {(photos.data ?? []).length > 0 ? (
              <p className="mt-4 flex flex-wrap gap-3 text-sm">
                {(photos.data ?? []).map((p) => <a key={p.id} href={`/o/${slug}/files/${p.id}`} target="_blank" rel="noreferrer" className="font-medium text-blue-700 underline">Open photo ({p.file_name})</a>)}
              </p>
            ) : null}
          </Card>

          <section aria-label="Timeline">
            <SectionTitle hint="Everything that happened, oldest first. Entries cannot be edited or removed.">Timeline</SectionTitle>
            <ol className="relative space-y-4 border-l-2 border-zinc-200 pl-5">
              {evs.map((e) => (
                <li key={e.id} className="relative">
                  <span className="absolute -left-[27px] top-1 h-3 w-3 rounded-full border-2 border-white bg-blue-500 ring-1 ring-blue-200" />
                  <div className="text-sm font-medium text-zinc-900">{describe(e)}</div>
                  {e.note ? <p className="mt-0.5 whitespace-pre-wrap text-sm text-zinc-600">{e.note}</p> : null}
                  <div className="mt-0.5 text-xs text-zinc-400">{when(e.created_at)} · {e.actor ? actorName.get(e.actor) ?? (c.raised_via === "resident" ? "The resident" : "Someone") : "System"}</div>
                </li>
              ))}
            </ol>
          </section>
        </div>

        <div className="space-y-4">
          <Card><h2 className="mb-3 text-base font-semibold">Status</h2><StatusForm slug={slug} complaintId={c.id} status={c.status} /></Card>
          {c.status !== "resolved" && c.status !== "closed" ? (
            <Card><h2 className="mb-3 text-base font-semibold">Assignment</h2><AssignForm slug={slug} complaintId={c.id} staff={(staff.data ?? []).map((s) => ({ id: s.id, full_name: s.full_name, job_title: s.job_title }))} current={c.assigned_staff_id} /></Card>
          ) : null}
          {c.status !== "closed" ? <Card><h2 className="mb-3 text-base font-semibold">Cost</h2><CostForm slug={slug} complaintId={c.id} current={c.cost} /></Card> : null}
          <Card><CommentForm slug={slug} complaintId={c.id} /></Card>
          <Card><PhotoForm slug={slug} complaintId={c.id} /></Card>
        </div>
      </div>
    </>
  );
}

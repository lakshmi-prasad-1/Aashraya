import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { logout } from "@/app/login/actions";
import { formatDate, formatMoney, formatTimestamp } from "@/lib/format";
import { Badge, Card, EmptyState, SectionTitle, StatCard } from "@/components/kit";
import { Icon } from "@/components/icons";
import { STATUS_LABEL, STATUS_TONE } from "@/features/complaints/constants";
import { MyComplaintForm } from "./complaint-form";
import { MyProfile } from "./profile-form";
import { BedChangeForm } from "./bed-change-form";
import { z } from "zod";

const portalSchema = z.object({
  today: z.string(),
  resident: z.object({
    organization: z.string(),
    currency: z.string(),
    fields: z.array(z.object({
      key: z.string(),
      label: z.string().nullable(),
      type: z.enum(["text", "number", "date", "boolean", "select", "textarea"]),
      value: z.union([z.string(), z.number(), z.boolean(), z.null()]),
      editable: z.boolean(),
      options: z.array(z.string()),
      required: z.boolean(),
    })),
  }),
  sections: z.object({
    fees: z.boolean().optional(),
    payments: z.boolean().optional(),
    complaints: z.boolean().optional(),
    documents: z.boolean().optional(),
    announcements: z.boolean().optional(),
    bed_changes: z.boolean().optional(),
  }),
  balance: z.object({ outstanding: z.number(), overdue: z.number(), upcoming: z.number(), credit: z.number(), deposit: z.number() }).optional(),
  dues: z.array(z.object({
    label: z.string(), due_date: z.string(), amount: z.number(), adjustment: z.number(), paid: z.number(), outstanding: z.number(),
  })).optional(),
  payments: z.array(z.object({
    receipt_no: z.string(), paid_on: z.string(), amount: z.number(), method: z.string(), reversed: z.boolean(),
  })).optional(),
  complaints: z.array(z.object({
    no: z.string(), title: z.string(), status: z.string(), category: z.string(), created_at: z.string(),
  })).optional(),
  documents: z.array(z.object({
    id: z.string(), label: z.string().nullable(), file_name: z.string(), mime_type: z.string(), size_bytes: z.number(), created_at: z.string(),
  })).optional(),
  announcements: z.array(z.object({
    id: z.string(), title: z.string(), body: z.string(), created_at: z.string(),
  })).optional(),
  bed_change_requests: z.array(z.object({
    id: z.string(), preferred_room: z.string().nullable(), reason: z.string(), status: z.enum(["pending", "approved", "declined"]),
    manager_note: z.string().nullable(), created_at: z.string(), reviewed_at: z.string().nullable(),
  })).optional(),
});
type Portal = z.infer<typeof portalSchema>;
const METHOD: Record<string, string> = { cash: "Cash", upi: "UPI", bank_transfer: "Bank transfer", card: "Card", cheque: "Cheque", other: "Other" };
const REQUEST_STATUS_TONE = { pending: "warn", approved: "good", declined: "bad" } as const;

export default async function MePage() {
  const user = await requireUser();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_portal");
  if (error || !data) {
    // not a resident account (staff/owner/admin) or the account is switched off
    if (user.isPlatformAdmin) redirect("/l0");
    redirect("/");
  }
  const parsed = portalSchema.safeParse(data);
  if (!parsed.success) throw new Error("The resident portal returned an invalid response.");
  const p: Portal = parsed.data;
  const cur = p.resident.currency;
  const fullName = p.resident.fields.find((field) => field.key === "full_name")?.value;
  const displayName = typeof fullName === "string" ? fullName : "resident";
  const building = p.resident.fields.find((field) => field.key === "building")?.value;
  // "today" comes from the database in the organization's time zone (the server clock is UTC, which is the wrong day for the first 5½ hours after midnight in India)
  const today = p.today;

  return (
    <div className="min-h-screen">
      <header className="border-b border-zinc-200/80 bg-white/90 shadow-sm shadow-zinc-900/[0.025] backdrop-blur-xl">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-blue-700 text-white shadow-sm"><Icon name="building" className="h-5 w-5" /></span>
            <div className="min-w-0 leading-tight">
              <div className="truncate text-sm font-semibold">{p.resident.organization}</div>
              <div className="truncate text-xs text-zinc-500">{typeof building === "string" ? building : "Resident portal"}</div>
            </div>
          </div>
          <form action={logout}><button className="flex min-h-10 items-center gap-1.5 rounded-xl px-3 text-sm font-medium text-zinc-600 transition-colors hover:bg-zinc-100"><Icon name="logout" className="h-4 w-4" />Sign out</button></form>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-6 sm:py-8">
        <p className="mb-2 text-xs font-bold uppercase tracking-[0.18em] text-blue-700">{p.resident.organization}</p>
        <h1 className="font-display text-3xl font-medium tracking-tight sm:text-4xl">Hello, {displayName.split(" ")[0]}</h1>

        <MyProfile fields={p.resident.fields} />

        {p.balance ? (
          <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <StatCard label="Overdue" value={formatMoney(p.balance.overdue, cur)} tone={Number(p.balance.overdue) > 0 ? "bad" : "default"} note={Number(p.balance.overdue) > 0 ? "Please pay soon" : "Nothing overdue"} />
            <StatCard label="Coming up" value={formatMoney(p.balance.upcoming, cur)} note={Number(p.balance.credit) > 0 ? `Advance paid ${formatMoney(p.balance.credit, cur)}` : "Not yet due"} />
            <StatCard label="Deposit" value={formatMoney(p.balance.deposit, cur)} />
          </div>
        ) : null}

        {p.dues ? (
          <>
            <SectionTitle hint="What has been charged to you.">Your fees</SectionTitle>
            {p.dues.length === 0 ? <EmptyState icon="receipt" title="No fees yet">Fees will appear here once the management adds them.</EmptyState> : (
              <ul className="divide-y divide-zinc-100 overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-card">
                {p.dues.map((d, i) => {
                  const owed = Number(d.outstanding);
                  const overdue = owed > 0 && d.due_date < today;
                  return (
                    <li key={i} className="flex items-center justify-between gap-3 px-4 py-3">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium">{d.label}</div>
                        <div className="text-xs text-zinc-500">Due {formatDate(d.due_date)} · {formatMoney(d.amount, cur)}{Number(d.adjustment) ? ` (adjusted ${formatMoney(d.adjustment, cur)})` : ""}</div>
                      </div>
                      {owed <= 0 ? <Badge tone="good">Paid</Badge> : <Badge tone={overdue ? "bad" : "warn"}>{overdue ? "Overdue " : "Pay "}{formatMoney(owed, cur)}</Badge>}
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        ) : null}

        {p.payments ? (
          <>
            <SectionTitle hint="Every payment the management has recorded for you.">Your payments</SectionTitle>
            {p.payments.length === 0 ? <p className="text-sm text-zinc-500">No payments recorded yet.</p> : (
              <ul className="divide-y divide-zinc-100 overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-card">
                {p.payments.map((x) => (
                  <li key={x.receipt_no} className="flex items-center justify-between gap-3 px-4 py-3">
                    <div><div className="text-sm font-medium">Receipt {x.receipt_no}</div><div className="text-xs text-zinc-500">{formatDate(x.paid_on)} · {METHOD[x.method] ?? x.method}</div></div>
                    <div className="text-right">{x.reversed ? <Badge tone="bad">Reversed</Badge> : null}<div className={`text-sm font-semibold ${x.reversed ? "text-zinc-400 line-through" : ""}`}>{formatMoney(x.amount, cur)}</div></div>
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : null}

        {p.documents ? (
          <>
            <SectionTitle hint="Files your property has shared with you.">My documents</SectionTitle>
            {p.documents.length === 0 ? <p className="text-sm text-zinc-500">No documents have been shared yet.</p> : (
              <ul className="divide-y divide-zinc-100 overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-card">
                {p.documents.map((document) => (
                  <li key={document.id} className="flex items-center justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium">{document.label || "Document"}</div>
                      <div className="truncate text-xs text-zinc-500">{document.file_name} · {formatTimestamp(document.created_at)}</div>
                    </div>
                    <a href={`/me/documents/${document.id}`} target="_blank" rel="noreferrer" className="shrink-0 text-sm font-medium text-blue-700 underline">Open</a>
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : null}

        {p.announcements ? (
          <>
            <SectionTitle hint="Updates shared by your property team.">Notices</SectionTitle>
            {p.announcements.length === 0 ? <p className="text-sm text-zinc-500">There are no new notices.</p> : (
              <ul className="space-y-3">
                {p.announcements.map((announcement) => (
                  <li key={announcement.id} className="rounded-xl border border-zinc-200 bg-white p-4 shadow-card">
                    <h2 className="text-sm font-semibold text-zinc-900">{announcement.title}</h2>
                    <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-zinc-700">{announcement.body}</p>
                    <p className="mt-3 text-xs text-zinc-400">{formatTimestamp(announcement.created_at)}</p>
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : null}

        {p.bed_change_requests ? (
          <>
            <SectionTitle hint="Ask the property team to review a room or bed move.">Room or bed change</SectionTitle>
            {p.bed_change_requests.length > 0 ? (
              <ul className="mb-4 space-y-3">
                {p.bed_change_requests.map((request) => (
                  <li key={request.id} className="rounded-xl border border-zinc-200 bg-white p-4 shadow-card">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-sm font-medium">{request.preferred_room || "Room/bed change requested"}</p>
                        <p className="mt-1 whitespace-pre-wrap text-sm text-zinc-600">{request.reason}</p>
                      </div>
                      <Badge tone={REQUEST_STATUS_TONE[request.status]}>{request.status}</Badge>
                    </div>
                    {request.manager_note ? <p className="mt-3 border-t border-zinc-100 pt-3 text-sm text-zinc-600">Property team: {request.manager_note}</p> : null}
                    <p className="mt-2 text-xs text-zinc-400">{formatTimestamp(request.created_at)}</p>
                  </li>
                ))}
              </ul>
            ) : null}
            {p.bed_change_requests.some((request) => request.status === "pending")
              ? <p className="text-sm text-zinc-500">Your request is pending. You can submit another after the property team reviews it.</p>
              : <Card><BedChangeForm /></Card>}
          </>
        ) : null}

        {p.complaints ? (
          <>
            <SectionTitle hint="Ask the property team for help or report a maintenance issue.">Help & maintenance</SectionTitle>
            <Card><MyComplaintForm /></Card>
            {p.complaints.length > 0 ? (
              <ul className="mt-4 divide-y divide-zinc-100 overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-card">
                {p.complaints.map((c) => (
                  <li key={c.no} className="flex items-center justify-between gap-3 px-4 py-3">
                    <div className="min-w-0"><div className="truncate text-sm font-medium">{c.title}</div><div className="text-xs text-zinc-500">{c.no} · {formatTimestamp(c.created_at)}</div></div>
                    <Badge tone={STATUS_TONE[c.status]}>{STATUS_LABEL[c.status]}</Badge>
                  </li>
                ))}
              </ul>
            ) : null}
          </>
        ) : null}
        <p className="mt-8 text-center text-xs text-zinc-400">You can only see your own information here.</p>
      </main>
    </div>
  );
}

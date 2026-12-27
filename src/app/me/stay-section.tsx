import { z } from "zod";
import { Badge, Card, SectionTitle } from "@/components/kit";
import { ActionForm, SmallButton } from "@/components/ui";
import { createClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/format";
import { REQUEST_STATUS_TONE, toneOf } from "@/lib/status";
import { withdrawMyRenewal } from "@/features/bookings/actions";
import { StayLongerForm } from "./stay-longer-form";

const schema = z.object({
  active: z.boolean(), stay_until: z.string().nullable(), leaving_on: z.string().nullable(),
  move: z.object({ on: z.string(), bed: z.string() }).nullable(),
  requests: z.array(z.object({ id: z.string(), status: z.string(), until: z.string().nullable(), same_bed: z.boolean(), manager_note: z.string().nullable() })),
});
const LABEL: Record<string, string> = { pending: "Pending", approved: "Approved", declined: "Declined", cancelled: "Withdrawn" };

/** The resident's own stay: until when it is agreed, and a request to stay longer. Hidden when the property turned requests off. */
export async function MyStaySection() {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_stay");
  if (error) console.error("my_stay failed", error);
  const stay = schema.safeParse(data);
  if (!stay.success || !stay.data.active) return null;
  const s = stay.data;
  const pending = s.requests.some((r) => r.status === "pending");

  return (
    <div id="stay" className="scroll-mt-4">
      <SectionTitle>Stay longer</SectionTitle>
      <p className="mb-4 text-sm text-zinc-700">
        {s.leaving_on ? `Leaving on ${formatDate(s.leaving_on)}.` : s.stay_until ? `Your stay is agreed until ${formatDate(s.stay_until)}.` : "Your stay has no end date."}
        {s.move ? ` You move to ${s.move.bed} on ${formatDate(s.move.on)}.` : ""}
      </p>
      {s.requests.length > 0 ? (
        <ul className="mb-4 space-y-3">
          {s.requests.map((r) => (
            <li key={r.id} className="rounded-xl border border-zinc-200 bg-white p-4 text-sm shadow-card">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <p className="font-medium">{r.until ? `Until ${formatDate(r.until)}` : "No end date"}, {r.same_bed ? "same bed" : "another bed"}</p>
                <Badge tone={toneOf(REQUEST_STATUS_TONE, r.status)}>{LABEL[r.status] ?? r.status}</Badge>
              </div>
              {r.manager_note ? <p className="mt-3 border-t border-zinc-100 pt-3 text-zinc-600">Reply: {r.manager_note}</p> : null}
              {r.status === "pending" ? <div className="mt-3"><ActionForm action={withdrawMyRenewal}><SmallButton>Withdraw request</SmallButton></ActionForm></div> : null}
            </li>
          ))}
        </ul>
      ) : null}
      {pending ? null : <Card><StayLongerForm /></Card>}
    </div>
  );
}

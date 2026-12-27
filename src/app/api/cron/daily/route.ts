import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

function authorized(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16) return false; // refuse to run unprotected
  const given = request.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Daily job (scheduled by Vercel Cron or a GitHub Action): sends each person their overdue-fees summary, adds the next period of fees that extend themselves, then clears old
 *  login lock-out rows and read notifications. Safe to run twice. */
export async function GET(request: Request) {
  if (!authorized(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("generate_overdue_notifications");
  if (error) return NextResponse.json({ ok: false }, { status: 500 });
  // fees set to extend themselves get their next period before it starts
  const extended = await admin.rpc("extend_fee_dues");
  // reminders for residents who are about to leave (or whose leaving date passed without a check-out)
  const exits = await admin.rpc("generate_exit_reminders");
  // beds: expire holds nobody claimed, remind about arrivals, carry out planned moves, remind about stays that are ending
  const reservations = await admin.rpc("process_reservations");
  const moves = await admin.rpc("apply_due_moves");
  const stayEnds = await admin.rpc("generate_stay_end_reminders");
  for (const [name, r] of Object.entries({ reservations, moves, stayEnds })) if (r.error) console.error(`daily job: ${name} failed`, r.error.message);
  const pruned = await admin.rpc("prune_housekeeping");
  return NextResponse.json({
    ok: true, notificationsSent: data, duesAdded: extended.error ? null : extended.data,
    exitReminders: exits.error ? null : exits.data, reservations: reservations.error ? null : reservations.data,
    movesDone: moves.error ? null : moves.data, stayEndReminders: stayEnds.error ? null : stayEnds.data, pruned: pruned.error ? null : pruned.data,
  });
}

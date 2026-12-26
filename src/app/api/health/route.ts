import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

/** Keep-alive and uptime check. Touches the database (so the free Supabase project is not paused) and reveals nothing else. */
export async function GET() {
  try {
    const { error } = await createAdminClient().from("organizations").select("id").limit(1); // one row, no count: cheap enough for a public endpoint
    if (error) throw error;
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ ok: false }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}

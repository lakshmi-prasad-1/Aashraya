import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/** The screenshot a resident sent with their own payment. The database function decides whose it is. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const notFound = () => NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!z.string().uuid().safeParse(id).success) return notFound();
  await requireUser();
  const supabase = await createClient();
  const { data: attachmentId } = await supabase.rpc("my_payment_proof", { p_id: id });
  if (!attachmentId) return notFound();
  const admin = createAdminClient();
  const { data: row } = await admin.from("attachments").select("storage_path").eq("id", attachmentId).maybeSingle();
  if (!row) return notFound();
  const { data } = await admin.storage.from("attachments").createSignedUrl(row.storage_path, 60);
  if (!data?.signedUrl) return NextResponse.json({ error: "Could not open the file." }, { status: 502 });
  return NextResponse.redirect(data.signedUrl, { status: 302, headers: { "Cache-Control": "no-store" } });
}

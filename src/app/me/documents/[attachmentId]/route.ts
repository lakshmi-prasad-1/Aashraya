import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ attachmentId: string }> },
) {
  const { attachmentId } = await params;
  if (!z.string().uuid().safeParse(attachmentId).success) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const user = await requireUser();
  const supabase = await createClient();
  const { data: login, error: loginError } = await supabase
    .from("resident_logins")
    .select("organization_id, resident_id")
    .eq("profile_id", user.id)
    .maybeSingle();
  if (loginError) return NextResponse.json({ error: "Could not verify resident access." }, { status: 500 });
  if (!login) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const { data: allowed, error: accessError } = await supabase.rpc("resident_can_read_document", {
    p_attachment: attachmentId,
  });
  if (accessError) return NextResponse.json({ error: "Could not verify document access." }, { status: 500 });
  if (allowed !== true) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const admin = createAdminClient();
  const { data: attachment, error: attachmentError } = await admin
    .from("attachments")
    .select("storage_path")
    .eq("id", attachmentId)
    .eq("organization_id", login.organization_id)
    .eq("entity_type", "resident_document")
    .eq("entity_id", login.resident_id)
    .is("archived_at", null)
    .maybeSingle();
  if (attachmentError) return NextResponse.json({ error: "Could not load the document." }, { status: 500 });
  if (!attachment) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const { data, error: storageError } = await admin.storage
    .from("attachments")
    .createSignedUrl(attachment.storage_path, 60);
  if (storageError || !data?.signedUrl) {
    return NextResponse.json({ error: "Could not open the document." }, { status: 502 });
  }

  return NextResponse.redirect(data.signedUrl, {
    status: 302,
    headers: { "Cache-Control": "no-store" },
  });
}

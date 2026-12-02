import { NextResponse } from "next/server";
import { z } from "zod";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { getAttachmentSignedUrl } from "@/lib/storage/attachments";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string; attachmentId: string }> },
) {
  const { slug, attachmentId } = await params;
  if (!z.string().uuid().safeParse(attachmentId).success) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const { org } = await getOrgContext(slug);
  const supabase = await createClient();
  const signedUrl = await getAttachmentSignedUrl(supabase, org.id, attachmentId, 60);
  if (!signedUrl) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  return NextResponse.redirect(signedUrl, {
    status: 302,
    headers: { "Cache-Control": "no-store" },
  });
}

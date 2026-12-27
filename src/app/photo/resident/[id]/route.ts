import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { readPhoto } from "@/lib/photos/resident-photo";

export const dynamic = "force-dynamic";

const none = (status: number) => new Response(null, { status, headers: { "Cache-Control": "no-store" } });

/** A resident's photo, for staff who may see that resident (the database's own rule decides). Kept by the browser for a day. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return none(404);
  if (!(await getCurrentUser())) return none(401);
  const supabase = await createClient();
  const { data } = await supabase.from("residents").select("photo_updated_at").eq("id", id).maybeSingle();
  if (!data?.photo_updated_at) return none(404);
  const image = await readPhoto(id);
  if (!image) return none(404);
  return new Response(new Uint8Array(image), {
    headers: { "Content-Type": "image/webp", "Cache-Control": "private, max-age=86400", "Content-Security-Policy": "default-src 'none'" },
  });
}

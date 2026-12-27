import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { readLogo } from "@/lib/branding/logo";

export const dynamic = "force-dynamic";

const gone = () => new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });

/**
 * An organization's or building's logo, for people who belong to it: staff and managers (the database rules decide which
 * organizations and buildings they may see) and residents (their own organization and building).
 * The address carries a version (`?v=`), so a given address never changes and the browser may keep it for a year.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ kind: string; id: string }> }) {
  const { kind, id } = await params;
  if ((kind !== "org" && kind !== "building") || !z.string().uuid().safeParse(id).success) return gone();
  if (!(await getCurrentUser())) return new Response(null, { status: 401, headers: { "Cache-Control": "no-store" } });

  const supabase = await createClient();
  // Staff: the row is visible to them (row-level security). Residents cannot read those tables, so they are checked by their own function.
  const own = kind === "org"
    ? await supabase.from("organizations").select("id").eq("id", id).maybeSingle()
    : await supabase.from("buildings").select("id").eq("id", id).maybeSingle();
  let allowed = Boolean(own.data);
  if (!allowed) {
    const { data } = await supabase.rpc("my_branding");
    const mine = data as { org_id?: string; building_id?: string } | null;
    allowed = kind === "org" ? mine?.org_id === id : mine?.building_id === id;
  }
  if (!allowed) return gone();

  const png = await readLogo(kind, id);
  if (!png) return gone();
  return new Response(new Uint8Array(png), {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "private, max-age=31536000, immutable",
      "Content-Security-Policy": "default-src 'none'",
    },
  });
}

import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { readQr } from "@/features/payments/qr";

export const dynamic = "force-dynamic";

const gone = () => new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });

/** A payment method's QR picture, only for people who may see that method (the database decides). `?download` saves it, to scan from the gallery. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return gone();
  if (!(await getCurrentUser())) return new Response(null, { status: 401, headers: { "Cache-Control": "no-store" } });
  const supabase = await createClient();
  const { data: version } = await supabase.rpc("payment_qr_version", { p_account: id });
  const jpg = version ? await readQr(version) : null;
  if (!jpg) return gone();
  return new Response(new Uint8Array(jpg), {
    headers: {
      "Content-Type": "image/jpeg",
      "Cache-Control": "private, no-store", // access can be taken away, and a wrong QR means money to the wrong place
      "Content-Security-Policy": "default-src 'none'",
      ...(new URL(request.url).searchParams.has("download") ? { "Content-Disposition": 'attachment; filename="payment-qr.jpg"' } : {}),
    },
  });
}

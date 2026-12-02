import { getOrgContext } from "@/lib/auth/org-context";
import { notFound } from "next/navigation";
import { TEMPLATE_CSV } from "@/features/residents/import";

export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { can } = await getOrgContext(slug);
  if (!(await can("residents.manage"))) notFound();
  return new Response("\uFEFF" + TEMPLATE_CSV, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="residents-template.csv"',
      "Cache-Control": "no-store",
    },
  });
}

import { notFound } from "next/navigation";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { toCsv } from "@/lib/csv";
import { todayIn } from "@/lib/format";
import { findReport, TOO_MANY_ROWS } from "@/features/reports/reports";
import { readReportParams } from "@/features/reports/params";

export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { org, can } = await getOrgContext(slug);
  if (!(await can("reports.view"))) notFound();

  const url = new URL(request.url);
  const report = findReport(url.searchParams.get("report") ?? "");
  if (!report) notFound();
  if (report.needs && !(await can(report.needs))) notFound();

  const supabase = await createClient();
  const { data: buildings } = await supabase.from("buildings").select("id").eq("organization_id", org.id);
  const today = todayIn(org.timezone);
  const p = readReportParams(
    { building: url.searchParams.get("building") ?? undefined, from: url.searchParams.get("from") ?? undefined, to: url.searchParams.get("to") ?? undefined },
    today,
    (buildings ?? []).map((b) => b.id),
  );

  let result;
  try {
    result = await report.run({ supabase, orgId: org.id, building: p.building, from: p.from, to: p.to, today });
  } catch (e) {
    const message = e instanceof Error ? e.message : "unknown error";
    console.error(`report export failed (${report.key}):`, message);
    if (message === TOO_MANY_ROWS) return new Response(TOO_MANY_ROWS, { status: 422 });
    return new Response("Could not build this report. Please try again.", { status: 500 });
  }
  const name = report.usesRange ? `${slug}-${report.key}-${p.from}_to_${p.to}.csv` : `${slug}-${report.key}-${today}.csv`;
  return new Response(toCsv(result.columns, result.rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
}

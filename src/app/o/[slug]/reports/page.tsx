import Link from "next/link";
import { redirect } from "next/navigation";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { formatDate, todayIn } from "@/lib/format";
import { REPORTS } from "@/features/reports/reports";
import { readReportParams, type RawReportParams } from "@/features/reports/params";
import { PageHeader } from "@/components/kit";

const PREVIEW_ROWS = 100;

function fmt(cell: unknown) {
  if (cell === null || cell === undefined) return "";
  if (typeof cell === "string" && /^\d{4}-\d{2}-\d{2}$/.test(cell)) return formatDate(cell);
  return String(cell);
}

export default async function ReportsPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<RawReportParams>;
}) {
  const { slug } = await params;
  const sp = await searchParams;
  const { org, can } = await getOrgContext(slug);
  if (!(await can("reports.view"))) redirect(`/o/${slug}`);

  const [fees, staff] = await Promise.all([can("fees.view"), can("staff.view")]);
  const allowed = REPORTS.filter((r) => !r.needs || (r.needs === "fees.view" ? fees : staff));

  const supabase = await createClient();
  const { data: buildings } = await supabase.from("buildings").select("id, name").eq("organization_id", org.id).is("archived_at", null).order("name");
  const today = todayIn(org.timezone);
  const p = readReportParams(sp, today, (buildings ?? []).map((b) => b.id));

  const selected = allowed.find((r) => r.key === sp.report) ?? null;
  let result: Awaited<ReturnType<NonNullable<typeof selected>["run"]>> | null = null;
  let failed = false;
  if (selected) {
    try {
      result = await selected.run({ supabase, orgId: org.id, building: p.building, from: p.from, to: p.to, today });
    } catch {
      failed = true;
    }
  }
  const query = (key: string) => {
    const q = new URLSearchParams({ report: key, from: p.from, to: p.to });
    if (p.building) q.set("building", p.building);
    return q.toString();
  };

  return (
    <>
      <PageHeader title="Reports" subtitle="Pick a report, check it on screen, then download it as a spreadsheet (CSV opens in Excel and Google Sheets)." />

      <form className="mb-6 flex flex-wrap items-end gap-3 rounded-2xl border border-zinc-200/90 bg-white p-4 shadow-card sm:p-5">
        {selected ? <input type="hidden" name="report" value={selected.key} /> : null}
        <label className="block"><span className="mb-2 block text-xs font-semibold text-zinc-600">From</span>
          <input type="date" name="from" defaultValue={p.from} className="border bg-white px-3 py-2.5" /></label>
        <label className="block"><span className="mb-2 block text-xs font-semibold text-zinc-600">To</span>
          <input type="date" name="to" defaultValue={p.to} className="border bg-white px-3 py-2.5" /></label>
        <label className="block"><span className="mb-2 block text-xs font-semibold text-zinc-600">Building</span>
          <select name="building" defaultValue={p.building ?? ""} className="border bg-white px-3 py-2.5">
            <option value="">All buildings</option>
            {(buildings ?? []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select></label>
        <button className="min-h-11 rounded-xl border border-zinc-300 bg-white px-4 py-2.5 text-sm font-semibold text-zinc-800 shadow-sm hover:border-zinc-400 hover:bg-zinc-50">Apply filters</button>
      </form>

      <ul className="mt-4 grid gap-3 sm:grid-cols-2">
        {allowed.map((r) => (
          <li key={r.key} className={`rounded-2xl border bg-white p-5 shadow-card transition-all duration-200 hover:-translate-y-px hover:shadow-pop ${selected?.key === r.key ? "border-blue-400 ring-2 ring-blue-100" : "border-zinc-200/90"}`}>
            <div className="font-display text-lg font-medium text-zinc-900">{r.title}</div>
            <p className="mt-1 text-sm leading-6 text-zinc-500">{r.description}{r.usesRange ? "" : " (shows the situation today; the dates above do not apply)"}</p>
            <div className="mt-4 flex flex-wrap gap-2 text-sm">
              <Link href={`/o/${slug}/reports?${query(r.key)}`} className="inline-flex min-h-10 items-center rounded-xl bg-blue-50 px-3.5 font-semibold text-blue-800 transition-colors hover:bg-blue-100">View report</Link>
              <a href={`/o/${slug}/reports/export?${query(r.key)}`} className="inline-flex min-h-10 items-center rounded-xl border border-zinc-200 px-3.5 font-semibold text-zinc-700 transition-colors hover:bg-zinc-50">Download CSV</a>
            </div>
          </li>
        ))}
      </ul>

      {selected ? (
        <section className="mt-6" aria-label={selected.title}>
          <h2 className="font-display text-2xl font-medium tracking-tight">{selected.title}</h2>
          {failed ? (
            <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">Could not build this report. Please try again.</p>
          ) : result ? (
            <>
              {result.note ? <p className="mt-1 text-sm text-zinc-600">{result.note}</p> : null}
              {result.rows.length === 0 ? (
                <p className="mt-3 rounded-lg bg-zinc-100 px-3 py-2 text-sm text-zinc-600">Nothing to show for these filters.</p>
              ) : (
                <div className="mt-4 overflow-x-auto rounded-2xl border border-zinc-200/90 bg-white shadow-card">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-zinc-200 bg-zinc-50 text-xs uppercase text-zinc-500">
                      <tr>{result.columns.map((c) => <th scope="col" key={c} className="whitespace-nowrap px-3 py-3">{c}</th>)}</tr>
                    </thead>
                    <tbody>
                      {result.rows.slice(0, PREVIEW_ROWS).map((row, i) => (
                        <tr key={i} className="border-b border-zinc-100">
                          {row.map((cell, j) => <td key={j} className="whitespace-nowrap px-3 py-1.5">{fmt(cell)}</td>)}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {result.rows.length > PREVIEW_ROWS ? (
                <p className="mt-2 text-xs text-zinc-500">Showing the first {PREVIEW_ROWS} of {result.rows.length} rows. The download has all of them.</p>
              ) : null}
            </>
          ) : null}
        </section>
      ) : null}
    </>
  );
}

import { redirect } from "next/navigation";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { formatDate, todayIn } from "@/lib/format";
import { REPORTS } from "@/features/reports/reports";
import { readReportParams, type RawReportParams } from "@/features/reports/params";
import { ButtonLink, Card, PageHeader, SectionTitle, th, td } from "@/components/kit";

const PREVIEW_ROWS = 50;

export const metadata = { title: "Reports" };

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

  const filterInput = "min-h-12 w-full border bg-white px-3.5 py-3 text-base sm:text-sm";

  return (
    <>
      <PageHeader title="Reports" subtitle="Pick a report. Download it for Excel." />

      <Card className="mb-6">
        <form className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_auto] lg:items-end">
          {selected ? <input type="hidden" name="report" value={selected.key} /> : null}
          <label className="block text-sm"><span className="mb-2 block font-medium text-zinc-700">From</span>
            <input type="date" name="from" defaultValue={p.from} className={filterInput} /></label>
          <label className="block text-sm"><span className="mb-2 block font-medium text-zinc-700">To</span>
            <input type="date" name="to" defaultValue={p.to} className={filterInput} /></label>
          <label className="block text-sm"><span className="mb-2 block font-medium text-zinc-700">Building</span>
            <select name="building" defaultValue={p.building ?? ""} className={filterInput}>
              <option value="">All buildings</option>
              {(buildings ?? []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select></label>
          <button className="inline-flex min-h-11 items-center justify-center rounded-lg border border-zinc-300 bg-white px-5 py-2.5 text-sm font-semibold text-zinc-800 hover:border-zinc-400 hover:bg-zinc-50">Show</button>
        </form>
      </Card>

      <ul className="grid gap-3 sm:grid-cols-2">
        {allowed.map((r) => (
          <li key={r.key}>
            <Card className={`h-full ${selected?.key === r.key ? "ring-2 ring-blue-700" : ""}`}>
              <h2 className="font-display text-lg font-medium text-zinc-900">{r.title}</h2>
              <p className="mt-1 text-sm leading-6 text-zinc-600">{r.description}{r.usesRange ? "" : " Shows today's position. Dates do not apply."}</p>
              <div className="mt-4 flex flex-wrap gap-2">
                <ButtonLink href={`/o/${slug}/reports?${query(r.key)}`} variant="secondary">View</ButtonLink>
                <a href={`/o/${slug}/reports/export?${query(r.key)}`} className="inline-flex min-h-11 items-center justify-center rounded-lg border border-zinc-300 bg-white px-4 py-2.5 text-sm font-semibold text-zinc-800 hover:border-zinc-400 hover:bg-zinc-50">Download CSV</a>
              </div>
            </Card>
          </li>
        ))}
      </ul>

      {selected ? (
        <section className="mt-8" aria-label={selected.title}>
          <SectionTitle hint={result?.note}>{selected.title}</SectionTitle>
          {failed ? (
            <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800">Could not build this report. Please try again.</p>
          ) : result ? (
            <>
              {result.rows.length === 0 ? (
                <p className="rounded-lg bg-zinc-100 px-3 py-2.5 text-sm text-zinc-600">Nothing to show for these filters.</p>
              ) : (
                <>
                  {/* Phones: one card per row, so nothing scrolls sideways. */}
                  <ul className="space-y-3 sm:hidden">
                    {result.rows.slice(0, PREVIEW_ROWS).map((row, i) => (
                      <li key={i} className="rounded-xl border border-zinc-200 bg-white p-4 shadow-card">
                        <p className="break-words font-medium text-zinc-900">{fmt(row[0]) || "-"}</p>
                        <dl className="mt-2 space-y-1 text-sm">
                          {row.slice(1).map((cell, j) => (
                            <div key={j} className="flex justify-between gap-3">
                              <dt className="text-zinc-600">{result.columns[j + 1]}</dt>
                              <dd className="break-words text-right text-zinc-900">{fmt(cell) || "-"}</dd>
                            </div>
                          ))}
                        </dl>
                      </li>
                    ))}
                  </ul>
                  <div className="hidden overflow-x-auto rounded-xl border border-zinc-200 bg-white shadow-card sm:block">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-zinc-200">
                        <tr>{result.columns.map((c) => <th scope="col" key={c} className={`${th} whitespace-nowrap`}>{c}</th>)}</tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-100">
                        {result.rows.slice(0, PREVIEW_ROWS).map((row, i) => (
                          <tr key={i}>
                            {row.map((cell, j) => <td key={j} className={`${td} whitespace-nowrap`}>{fmt(cell)}</td>)}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
              {result.rows.length > PREVIEW_ROWS ? (
                <p className="mt-2 text-sm text-zinc-600">Showing the first {PREVIEW_ROWS} of {result.rows.length} rows. The download has all of them.</p>
              ) : null}
            </>
          ) : null}
        </section>
      ) : null}
    </>
  );
}

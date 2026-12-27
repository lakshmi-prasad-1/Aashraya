import Link from "next/link";
import { redirect } from "next/navigation";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { addDays, formatDate, formatMoney, todayIn } from "@/lib/format";
import { parsePageNumber, parsePageSize, ROW_PAGE_SIZES } from "@/lib/pagination";
import { ButtonLink, EmptyState, PageHeader, Pagination, TableCard, th } from "@/components/kit";
import { Icon } from "@/components/icons";
import { Avatar } from "@/components/avatar";
import { photoSrc } from "@/lib/photos/photo-url";

export const metadata = { title: "Residents" };

export default async function ResidentsPage({
  params, searchParams,
}: { params: Promise<{ slug: string }>; searchParams: Promise<{ building?: string; status?: string; q?: string; page?: string; pageSize?: string }> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const { org, can } = await getOrgContext(slug);
  const [canManage, canSeeFees] = await Promise.all([can("residents.manage"), can("fees.view")]);
  const supabase = await createClient();

  const status = sp.status === "left" ? "left" : sp.status === "all" ? "all" : "active";
  const q = (sp.q ?? "").replace(/\s+/g, " ").trim().slice(0, 100);
  const buildingFilter = /^[0-9a-f-]{36}$/.test(sp.building ?? "") ? sp.building! : "";
  const page = parsePageNumber(sp.page);
  const pageSize = parsePageSize(sp.pageSize);

  const href = (over: { status?: string; page?: number; pageSize?: number } = {}) => {
    const p = new URLSearchParams();
    const nextStatus = over.status ?? status;
    const nextPageSize = over.pageSize ?? pageSize;
    if (nextStatus !== "active") p.set("status", nextStatus);
    if (buildingFilter) p.set("building", buildingFilter);
    if (q) p.set("q", q);
    if (nextPageSize !== 20) p.set("pageSize", String(nextPageSize));
    if ((over.page ?? 1) > 1) p.set("page", String(over.page));
    return `/o/${slug}/residents${p.size ? `?${p}` : ""}`;
  };
  const searchPage = (offset: number) => supabase.rpc("search_residents", {
    p_org: org.id, p_query: q, p_building: (buildingFilter || null) as string, p_status: status,
    p_limit: pageSize, p_offset: offset, p_today: todayIn(org.timezone),
  });

  const [searchRes, buildings, types, leaving, counts] = await Promise.all([
    searchPage((page - 1) * pageSize),
    supabase.from("buildings").select("id, name").eq("organization_id", org.id).is("archived_at", null).order("name"),
    supabase.from("resident_types").select("id, name, includes_stay, includes_food").eq("organization_id", org.id),
    // people who have given notice, or whose agreed stay ends within 30 days (only on the first page of the default view, where it is useful)
    page === 1 && status === "active" && !q
      ? supabase.from("residents").select("id, full_name, code, planned_leave_on, stay_until")
          .eq("organization_id", org.id).eq("status", "active").or(`planned_leave_on.not.is.null,stay_until.lte.${addDays(todayIn(org.timezone), 30)}`)
          .order("planned_leave_on").limit(8)
      : Promise.resolve({ data: null }),
    // one small grouped count (a few rows), for the "staying now" strip under the title
    supabase.rpc("resident_type_counts", { p_org: org.id, p_building: (buildingFilter || null) as string }),
  ]);
  const rows = searchRes.data ?? [];
  if (searchRes.error) console.error("residents list failed", searchRes.error);
  if (!searchRes.error && page > 1 && rows.length === 0) {
    const firstPage = await searchPage(0);
    if (firstPage.error) {
      console.error("residents list (first page) failed", firstPage.error);
      return <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800">Could not load residents. Please refresh.</p>;
    }
    const total = Number(firstPage.data?.[0]?.total_count ?? 0);
    const lastPage = Math.max(1, Math.ceil(total / pageSize));
    redirect(href({ page: Math.min(page, lastPage) }));
  }
  const total = Number(rows[0]?.total_count ?? 0);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const buildingName = new Map((buildings.data ?? []).map((b) => [b.id, b.name]));
  const typeName = new Map((types.data ?? []).map((t) => [t.id, t.name]));

  // Group the resident types into three plain categories and add up the people in each.
  const typeFlags = new Map((types.data ?? []).map((t) => [t.id, t]));
  const present = { both: 0, stay: 0, food: 0 };
  for (const c of counts.data ?? []) {
    const t = c.resident_type_id ? typeFlags.get(c.resident_type_id) : undefined;
    const n = Number(c.n);
    if (!t || t.includes_stay) present[t?.includes_food ? "both" : "stay"] += n;
    else present.food += n;
  }
  const presentAll = present.both + present.stay + present.food;
  const scopeName = buildingFilter ? (buildingName.get(buildingFilter) ?? "This building") : "All buildings";

  const tab = (value: string, label: string) => (
    <Link href={href({ status: value })} aria-current={status === value ? "page" : undefined} prefetch={false}
      className={`inline-flex min-h-10 items-center rounded-lg px-3 text-sm font-medium transition-colors ${status === value ? "bg-white text-blue-700 shadow-sm" : "text-zinc-600 hover:text-zinc-900"}`}>{label}</Link>
  );
  const phoneLink = (phone: string | null, className: string) => (phone ? <a href={`tel:${phone}`} className={className}>{phone}</a> : null);

  return (
    <>
      <PageHeader
        title="Residents"
        subtitle={`${total} ${status === "all" ? "in total" : status === "left" ? "who have left" : "currently staying"}${q ? ` matching "${q}"` : ""}`}
        actions={canManage ? (
          <>
            <ButtonLink href={`/o/${slug}/residents/import`} variant="secondary" icon="upload">Import from CSV</ButtonLink>
            <ButtonLink href={`/o/${slug}/residents/new`} icon="plus">Add resident</ButtonLink>
          </>
        ) : null}
      />

      {!counts.error ? (
        <section aria-label={`Staying now in ${scopeName}`} className="mb-5">
          <p className="mb-2 text-xs font-medium uppercase tracking-wide text-zinc-500">Staying now · {scopeName}</p>
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {([
              ["Total", presentAll],
              ["Stay + Food", present.both],
              ["Stay only", present.stay],
              ["Food only", present.food],
            ] as const).map(([label, n]) => (
              <div key={label} className="rounded-xl border border-zinc-200 bg-white px-4 py-2.5">
                <dt className="text-xs text-zinc-600">{label}</dt>
                <dd className="text-xl font-semibold tabular-nums text-zinc-900">{n}</dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}

      {(leaving.data ?? []).length > 0 ? (
        <section aria-label="Leaving soon or stay ending" className="mb-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
          <h2 className="text-sm font-semibold text-amber-900">Leaving soon or stay ending</h2>
          <ul className="mt-1 divide-y divide-amber-100 text-sm">
            {(leaving.data ?? []).map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-x-4 py-1.5">
                <Link href={`/o/${slug}/residents/${r.id}`} className="font-medium text-zinc-900 underline-offset-2 hover:underline">{r.full_name} <span className="font-normal text-zinc-600">{r.code}</span></Link>
                {r.planned_leave_on ? (
                  <span className={r.planned_leave_on < todayIn(org.timezone) ? "font-semibold text-red-700" : "text-amber-900"}>
                    {r.planned_leave_on < todayIn(org.timezone) ? "Was due to leave " : "Leaves "}{formatDate(r.planned_leave_on)}
                  </span>
                ) : (
                  <Link href={`/o/${slug}/residents/${r.id}#stay`} className="text-amber-900 underline underline-offset-2">Stay {r.stay_until! <= todayIn(org.timezone) ? "ended" : "ends"} {formatDate(r.stay_until)}: extend</Link>
                )}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <form className="mb-4 flex flex-wrap items-center gap-2">
        {status !== "active" ? <input type="hidden" name="status" value={status} /> : null}
        <div className="relative w-full sm:w-96">
          <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
          <input name="q" defaultValue={q} aria-label="Search residents" placeholder="Search" className="min-h-11 w-full border bg-white py-2.5 pl-9 pr-3 text-base sm:text-sm" />
        </div>
        <select name="building" defaultValue={buildingFilter} aria-label="Building" className="min-h-11 border bg-white px-2.5 py-2.5 text-base sm:text-sm">
          <option value="">All buildings</option>
          {(buildings.data ?? []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
        <button type="submit" className="min-h-11 rounded-lg border border-zinc-300 bg-white px-4 py-2.5 text-sm font-semibold hover:bg-zinc-50">Show</button>
        <label className="flex min-h-11 items-center gap-2 rounded-lg border border-zinc-200 bg-white px-3 text-sm text-zinc-600">
          Per page
          <select name="pageSize" defaultValue={String(pageSize)} aria-label="Residents per page" className="min-h-10 border-0 bg-transparent py-1 pl-1 pr-6 text-sm font-semibold text-zinc-800 shadow-none focus:ring-0">
            {ROW_PAGE_SIZES.map((size) => <option key={size} value={size}>{size}</option>)}
          </select>
        </label>
        <div className="flex gap-1 rounded-lg bg-zinc-100 p-1 sm:ml-auto" role="group" aria-label="Resident status">{tab("active", "Current")}{tab("left", "Left")}{tab("all", "All")}</div>
      </form>

      {searchRes.error ? (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800">Could not load residents. Please refresh.</p>
      ) : rows.length === 0 ? (
        <EmptyState icon="users" title="No residents found" action={canManage && !q ? { label: "Add resident", href: `/o/${slug}/residents/new` } : undefined} />
      ) : (
        <TableCard>
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-200">
              <tr>
                <th className={th}>Resident</th>
                <th className={th}>Building and bed</th>
                <th className={`${th} hidden md:table-cell`}>Type</th>
                <th className={`${th} hidden sm:table-cell`}>Phone</th>
                {canSeeFees ? <th className={`${th} text-right`}>Overdue</th> : null}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {rows.map((r) => {
                const overdue = Number(r.overdue ?? 0);
                const upcoming = Number(r.upcoming ?? 0);
                return (
                  <tr key={r.id} className="hover:bg-zinc-50">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <Avatar name={r.full_name} src={photoSrc(r.id, r.photo_updated_at)} />
                        <div className="min-w-0">
                          <Link href={`/o/${slug}/residents/${r.id}`} prefetch={false} className="inline-flex min-h-10 items-center font-medium text-zinc-900 hover:text-blue-700 hover:underline sm:min-h-0">{r.full_name}</Link>
                          <div className="flex flex-wrap items-center gap-x-2 text-xs text-zinc-600">
                            <span>{r.code}</span>
                            {r.status === "left" ? <span className="text-zinc-500">Left</span> : null}
                          </div>
                          {phoneLink(r.phone, "mt-0.5 inline-flex min-h-10 items-center text-sm font-medium text-blue-700 hover:underline sm:hidden")}
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="text-zinc-800">{buildingName.get(r.building_id)}</div>
                      <div className="text-xs text-zinc-600">{r.room_label ? `Room ${r.room_label} · Bed ${r.bed_label}` : r.status === "active" ? "No bed" : ""}</div>
                    </td>
                    <td className="hidden px-4 py-3 text-zinc-600 md:table-cell">{typeName.get(r.resident_type_id)}</td>
                    <td className="hidden px-4 py-3 sm:table-cell">{phoneLink(r.phone, "text-zinc-700 hover:text-blue-700 hover:underline") ?? <span className="text-zinc-500">No phone</span>}</td>
                    {canSeeFees ? (
                      <td className="px-4 py-3 text-right">
                        {overdue > 0 ? <span className="font-semibold text-red-700">{formatMoney(overdue, org.currency)}</span> : <span className="text-zinc-500">–</span>}
                        {upcoming > 0 ? <div className="mt-0.5 text-xs text-zinc-600">{formatMoney(upcoming, org.currency)} upcoming</div> : null}
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableCard>
      )}

      <Pagination
        currentPage={page}
        totalPages={pages}
        totalItems={total}
        pageSize={pageSize}
        hrefForPage={(nextPage) => href({ page: nextPage })}
        label="residents"
      />
    </>
  );
}

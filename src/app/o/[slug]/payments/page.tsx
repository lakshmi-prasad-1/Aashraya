import Link from "next/link";
import { redirect } from "next/navigation";
import { z } from "zod";
import { ButtonLink, EmptyState, PageHeader, Pagination } from "@/components/kit";
import { getOrgContext } from "@/lib/auth/org-context";
import { formatMoney } from "@/lib/format";
import { parsePageNumber } from "@/lib/pagination";
import { createClient } from "@/lib/supabase/server";
import { getSubmissions } from "@/features/payments/data";
import { ReviewList } from "./review-list";

export const metadata = { title: "Payments to check" };

const SIZE = 20;
const TABS = [["pending", "Waiting"], ["approved", "Approved"], ["rejected", "Rejected"]] as const;
const EMPTY = { pending: "Nothing to check", approved: "Nothing approved yet", rejected: "Nothing rejected" };

export default async function PaymentsToCheck({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ status?: string; building?: string; resident?: string; page?: string }> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const { org, can } = await getOrgContext(slug);
  if (!(await can("payments.record"))) redirect(`/o/${slug}`);
  const status = TABS.find(([k]) => k === sp.status)?.[0] ?? "pending";
  const id = (v?: string) => (z.string().uuid().safeParse(v).success ? v : undefined);
  const building = id(sp.building), resident = id(sp.resident), page = parsePageNumber(sp.page);
  const supabase = await createClient();
  const [data, buildings, canMethods] = await Promise.all([
    getSubmissions(org.id, { status, building, resident, limit: SIZE, offset: (page - 1) * SIZE }),
    supabase.from("buildings").select("id, name").eq("organization_id", org.id).is("archived_at", null).order("name"),
    can("payment_methods.manage"),
  ]);
  const href = (o: { status?: string; building?: string; page?: number }) => {
    const u = new URLSearchParams();
    const s = o.status ?? status, b = o.building === undefined ? building : o.building;
    if (s !== "pending") u.set("status", s);
    if (b) u.set("building", b);
    if (resident) u.set("resident", resident);
    if (o.page) u.set("page", String(o.page));
    return `/o/${slug}/payments${u.size ? `?${u}` : ""}`;
  };
  // the last one on the last page was just decided: go to the page that still has something
  const total = data.counts[status];
  if (page > 1 && data.rows.length === 0) redirect(href({}));
  const tab = (on: boolean) => `inline-flex min-h-10 items-center gap-1.5 whitespace-nowrap rounded-lg border px-3 text-sm font-semibold ${on ? "border-blue-700 bg-blue-700 text-white" : "border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-50"}`;

  return (
    <>
      <PageHeader title="Payments to check" subtitle="Residents sent these. They count only after you approve them."
        actions={canMethods ? <ButtonLink href={`/o/${slug}/payment-methods`} variant="secondary">Payment methods</ButtonLink> : undefined} />
      <nav aria-label="Status" className="flex flex-wrap gap-2">
        {TABS.map(([k, label]) => <Link key={k} href={href({ status: k })} aria-current={status === k ? "page" : undefined} className={tab(status === k)}>{label} <span className="font-normal">{data.counts[k]}</span></Link>)}
      </nav>
      {(buildings.data ?? []).length > 1 ? (
        <nav aria-label="Building" className="mt-3 flex gap-2 overflow-x-auto pb-1">
          <Link href={href({ building: "" })} aria-current={!building ? "page" : undefined} className={tab(!building)}>All buildings</Link>
          {(buildings.data ?? []).map((b) => <Link key={b.id} href={href({ building: b.id })} aria-current={building === b.id ? "page" : undefined} className={tab(building === b.id)}>{b.name}</Link>)}
        </nav>
      ) : null}
      {resident ? <p className="mt-3 text-sm text-zinc-600">Showing one resident. <Link href={`/o/${slug}/payments`} className="font-medium text-blue-700 underline">Show everyone</Link></p> : null}
      {status === "pending" && data.counts.pending > 0 ? <p className="mt-4 text-sm text-zinc-600">{formatMoney(data.counts.pending_amount, org.currency)} waiting. Not counted as paid yet.</p> : null}
      <div className="mt-5">
        {/* always mounted, so the result of deciding the last one stays on screen */}
        <ReviewList key={`${status}:${building ?? ""}`} rows={data.rows} slug={slug} currency={org.currency} timezone={org.timezone} />
        {data.rows.length === 0 ? <EmptyState icon="checkCircle" title={EMPTY[status]} /> : null}
      </div>
      <Pagination currentPage={page} totalPages={Math.ceil(total / SIZE)} totalItems={total} pageSize={SIZE} hrefForPage={(n) => href({ page: n })} label="payments" />
    </>
  );
}

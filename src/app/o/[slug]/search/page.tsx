import Link from "next/link";
import type { ReactNode } from "react";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { formatDate, formatMoney, todayIn } from "@/lib/format";
import { Badge, Card, EmptyState, PageHeader } from "@/components/kit";
import { Icon } from "@/components/icons";
import { STATUS_LABEL, STATUS_TONE } from "@/features/complaints/constants";

const PER_GROUP = 8;

/** Characters that mean something inside a PostgREST filter or a LIKE pattern are turned into spaces. */
const plain = (s: string) => s.replace(/[%_,()*\\"'`;]/g, " ").replace(/\s+/g, " ").trim();

function Group({ title, count, href, children }: { title: string; count?: number; href?: string; children: ReactNode }) {
  return (
    <section className="mb-6">
      <div className="mb-2 flex items-baseline justify-between">
        <h2 className="text-base font-semibold">{title}{count !== undefined ? <span className="ml-2 text-sm font-normal text-zinc-400">{count}</span> : null}</h2>
        {href ? <Link href={href} className="text-sm font-medium text-blue-700 hover:underline">See all →</Link> : null}
      </div>
      <ul className="divide-y divide-zinc-100 overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-card">{children}</ul>
    </section>
  );
}
const row = "flex items-center justify-between gap-3 px-4 py-3 hover:bg-zinc-50";

export default async function SearchPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ q?: string }> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const { org, can } = await getOrgContext(slug);
  const q = (sp.q ?? "").replace(/\s+/g, " ").trim().slice(0, 100);
  const term = plain(q);
  const base = `/o/${slug}`;

  if (term.length < 2) {
    return (
      <>
        <PageHeader title="Search" subtitle="Find a resident, complaint, staff member, receipt, expense or building." />
        <SearchBox slug={slug} q={q} />
        <EmptyState icon="search" title="What are you looking for?">
          Type at least two letters. For residents you can use a name, a phone number (any format), a room number, a guardian&apos;s name or a code like R0012. Try <b>ravi 101</b>.
        </EmptyState>
      </>
    );
  }

  const [canFees, canStaff, canComplaints, canExpenses, canReports] = await Promise.all([
    can("fees.view"), can("staff.view"), can("complaints.manage"), can("expenses.manage"), can("reports.view"),
  ]);
  const supabase = await createClient();
  const like = `%${term}%`;

  const [residents, complaints, staff, receipts, expenses, buildings] = await Promise.all([
    supabase.rpc("search_residents", { p_org: org.id, p_query: term, p_building: null as unknown as string, p_status: "all", p_limit: PER_GROUP, p_offset: 0, p_today: todayIn(org.timezone) }),
    canComplaints
      ? supabase.from("complaints").select("id, complaint_no, title, status").eq("organization_id", org.id).or(`title.ilike.${like},complaint_no.ilike.${like},description.ilike.${like}`).order("created_at", { ascending: false }).limit(PER_GROUP)
      : Promise.resolve({ data: [] as { id: string; complaint_no: string; title: string; status: string }[] }),
    canStaff
      ? supabase.from("staff").select("id, full_name, job_title, phone").eq("organization_id", org.id).or(`full_name.ilike.${like},phone.ilike.${like},job_title.ilike.${like}`).limit(PER_GROUP)
      : Promise.resolve({ data: [] as { id: string; full_name: string; job_title: string; phone: string | null }[] }),
    canFees
      ? supabase.from("payments").select("id, receipt_no, amount, paid_on, reference, resident_id, reversed_at").eq("organization_id", org.id).or(`receipt_no.ilike.${like},reference.ilike.${like}`).order("paid_on", { ascending: false }).limit(PER_GROUP)
      : Promise.resolve({ data: [] as { id: string; receipt_no: string; amount: number; paid_on: string; reference: string | null; resident_id: string; reversed_at: string | null }[] }),
    canExpenses || canReports
      ? supabase.from("expenses").select("id, title, vendor, amount, expense_date, voided_at").eq("organization_id", org.id).or(`title.ilike.${like},vendor.ilike.${like}`).order("expense_date", { ascending: false }).limit(PER_GROUP)
      : Promise.resolve({ data: [] as { id: string; title: string; vendor: string | null; amount: number; expense_date: string; voided_at: string | null }[] }),
    supabase.from("buildings").select("id, name, address, code").eq("organization_id", org.id).is("archived_at", null).or(`name.ilike.${like},address.ilike.${like},code.ilike.${like}`).limit(PER_GROUP),
  ]);

  const res = residents.data ?? [];
  const resTotal = Number(res[0]?.total_count ?? 0);
  const payRows = receipts.data ?? [];
  const payResidents = payRows.length
    ? (await supabase.from("residents").select("id, full_name").in("id", payRows.map((p) => p.resident_id))).data ?? []
    : [];
  const payName = new Map(payResidents.map((r) => [r.id, r.full_name]));
  const total = res.length + (complaints.data?.length ?? 0) + (staff.data?.length ?? 0) + payRows.length + (expenses.data?.length ?? 0) + (buildings.data?.length ?? 0);

  return (
    <>
      <PageHeader title="Search" subtitle={`${total ? "Results" : "No results"} for “${q}”`} />
      <SearchBox slug={slug} q={q} />
      {total === 0 ? (
        <EmptyState icon="search" title="Nothing found">Try fewer words, or just a phone number or room number.</EmptyState>
      ) : null}

      {res.length > 0 ? (
        <Group title="Residents" count={resTotal} href={resTotal > res.length ? `${base}/residents?status=all&q=${encodeURIComponent(q)}` : undefined}>
          {res.map((r) => (
            <li key={r.id}>
              <Link href={`${base}/residents/${r.id}`} className={row}>
                <span className="min-w-0">
                  <span className="block truncate font-medium text-zinc-900">{r.full_name} <span className="text-xs font-normal text-zinc-400">{r.code}</span></span>
                  <span className="block truncate text-xs text-zinc-500">{[r.room_label ? `Room ${r.room_label} · Bed ${r.bed_label}` : "No bed", r.phone].filter(Boolean).join(" · ")}</span>
                </span>
                <span className="flex items-center gap-2">
                  {r.status === "left" ? <Badge>Left</Badge> : null}
                  {Number(r.overdue ?? 0) > 0 ? <Badge tone="bad">{formatMoney(r.overdue, org.currency)} overdue</Badge> : null}
                  <Icon name="chevron" className="h-4 w-4 text-zinc-300" />
                </span>
              </Link>
            </li>
          ))}
        </Group>
      ) : null}

      {(complaints.data ?? []).length > 0 ? (
        <Group title="Complaints" href={`${base}/complaints?status=all`}>
          {(complaints.data ?? []).map((c) => (
            <li key={c.id}><Link href={`${base}/complaints/${c.id}`} className={row}>
              <span className="min-w-0"><span className="block truncate font-medium">{c.title}</span><span className="text-xs text-zinc-500">{c.complaint_no}</span></span>
              <Badge tone={STATUS_TONE[c.status]}>{STATUS_LABEL[c.status]}</Badge>
            </Link></li>
          ))}
        </Group>
      ) : null}

      {payRows.length > 0 ? (
        <Group title="Receipts and payments">
          {payRows.map((p) => (
            <li key={p.id}><Link href={`${base}/receipts/${p.id}`} className={row}>
              <span className="min-w-0"><span className="block truncate font-medium">{p.receipt_no} · {payName.get(p.resident_id) ?? "Resident"}</span><span className="text-xs text-zinc-500">{formatDate(p.paid_on)}{p.reference ? ` · ${p.reference}` : ""}</span></span>
              <span className="flex items-center gap-2">{p.reversed_at ? <Badge tone="bad">Reversed</Badge> : null}<span className="font-medium">{formatMoney(p.amount, org.currency)}</span></span>
            </Link></li>
          ))}
        </Group>
      ) : null}

      {(staff.data ?? []).length > 0 ? (
        <Group title="Staff">
          {(staff.data ?? []).map((s) => (
            <li key={s.id}><Link href={`${base}/staff/${s.id}`} className={row}>
              <span className="min-w-0"><span className="block truncate font-medium">{s.full_name}</span><span className="text-xs text-zinc-500">{[s.job_title, s.phone].filter(Boolean).join(" · ")}</span></span>
              <Icon name="chevron" className="h-4 w-4 text-zinc-300" />
            </Link></li>
          ))}
        </Group>
      ) : null}

      {(expenses.data ?? []).length > 0 ? (
        <Group title="Expenses" href={`${base}/expenses`}>
          {(expenses.data ?? []).map((e) => (
            <li key={e.id}><Link href={`${base}/expenses?month=${e.expense_date.slice(0, 7)}`} className={row}>
              <span className="min-w-0"><span className="block truncate font-medium">{e.title}</span><span className="text-xs text-zinc-500">{formatDate(e.expense_date)}{e.vendor ? ` · ${e.vendor}` : ""}</span></span>
              <span className="flex items-center gap-2">{e.voided_at ? <Badge>Voided</Badge> : null}<span className="font-medium">{formatMoney(e.amount, org.currency)}</span></span>
            </Link></li>
          ))}
        </Group>
      ) : null}

      {(buildings.data ?? []).length > 0 ? (
        <Group title="Buildings">
          {(buildings.data ?? []).map((b) => (
            <li key={b.id}><Link href={`${base}/buildings/${b.id}`} className={row}>
              <span className="min-w-0"><span className="block truncate font-medium">{b.name}</span><span className="truncate text-xs text-zinc-500">{[b.code, b.address].filter(Boolean).join(" · ")}</span></span>
              <Icon name="chevron" className="h-4 w-4 text-zinc-300" />
            </Link></li>
          ))}
        </Group>
      ) : null}
      <Card className="border-zinc-100 bg-zinc-50 shadow-none"><p className="text-xs text-zinc-500">You only see results from buildings and areas you have access to.</p></Card>
    </>
  );
}

function SearchBox({ slug, q }: { slug: string; q: string }) {
  return (
    <form action={`/o/${slug}/search`} className="relative mb-6 max-w-xl">
      <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
      <input name="q" defaultValue={q} autoFocus aria-label="Search everything" placeholder="Search residents, rooms, phones, complaints, receipts…" className="w-full border bg-white py-3 pl-9 pr-3 text-base shadow-sm" />
    </form>
  );
}

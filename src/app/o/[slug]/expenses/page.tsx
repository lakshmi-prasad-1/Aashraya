import Link from "next/link";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { ActionForm, Field, Select, SmallButton, SubmitButton } from "@/components/ui";
import { FileField } from "@/components/file-input";
import { Card, EmptyState, PageHeader, Pagination, SectionTitle, StatCard, TableCard, th, td } from "@/components/kit";
import { formatDate, formatMoney, formatMonth, monthBounds, parseMonth, todayIn } from "@/lib/format";
import { parsePageNumber } from "@/lib/pagination";
import {
  addExpenseCategory,
  addRecurringExpense,
  archiveExpenseCategory,
  createMonthlyRecurring,
  recordExpense,
  toggleRecurringExpense,
  voidExpense,
} from "@/features/expenses/actions";

export const metadata = { title: "Expenses" };

const PAGE_SIZE = 50;

const METHOD_LABEL: Record<string, string> = {
  cash: "Cash", upi: "UPI", bank_transfer: "Bank transfer", card: "Card", cheque: "Cheque", other: "Other",
};

/** Makes typed text safe inside a PostgREST `or(...)` ilike filter: `%`, `_` and `\` lose their wildcard meaning and the characters that split the filter are dropped. */
function ilikeTerm(raw: string): string {
  return raw.replace(/[,()"*]/g, " ").replace(/[\\%_]/g, (c) => `\\${c}`).replace(/\s+/g, " ").trim();
}

type CategoryEmbed = { name: string } | { name: string }[] | null;
const categoryNameOf = (embed: CategoryEmbed): string => (Array.isArray(embed) ? embed[0]?.name : embed?.name) ?? "Category";

type SpendingSummary = { salaries_included: boolean; spending: { expenses: number; salaries: number; advances: number; total: number } };

export default async function ExpensesPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ month?: string; building?: string; category?: string; q?: string; page?: string }>;
}) {
  const { slug } = await params;
  const sp = await searchParams;
  const { org, can } = await getOrgContext(slug);
  const [canManage, canReports, canStaff] = await Promise.all([
    can("expenses.manage"),
    can("reports.view"),
    can("staff.view"),
  ]);
  if (!canManage && !canReports) redirect(`/o/${slug}`);

  const today = todayIn(org.timezone);
  const month = parseMonth(sp.month, today.slice(0, 7));
  const monthName = formatMonth(month);
  const { start, end } = monthBounds(month);
  const buildingUuid = z.string().uuid().safeParse(sp.building);
  const buildingFilter = sp.building === "org" ? "org" : buildingUuid.success ? buildingUuid.data : "";
  const categoryUuid = z.string().uuid().safeParse(sp.category);
  const categoryFilter = categoryUuid.success ? categoryUuid.data : "";
  const q = (sp.q ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  const term = ilikeTerm(q);
  const page = parsePageNumber(sp.page);

  // Month totals come from the database. They need the reports permission and cannot describe "organization-wide only".
  const totalsFromDb = canReports && buildingFilter !== "org";

  const supabase = await createClient();
  const [categoriesRes, buildingsRes, expensesRes, recurringRes, summaryRes] = await Promise.all([
    supabase.from("expense_categories").select("id, name").eq("organization_id", org.id).is("archived_at", null).order("sort_order").order("name"),
    supabase.from("buildings").select("id, name").eq("organization_id", org.id).is("archived_at", null).order("name"),
    (() => {
      let query = supabase
        .from("expenses")
        .select("id, title, vendor, amount, expense_date, method, reference, building_id, category_id, voided_at, void_reason, expense_categories(name)", { count: "exact" })
        .eq("organization_id", org.id)
        .gte("expense_date", start)
        .lte("expense_date", end)
        .order("expense_date", { ascending: false })
        .order("created_at", { ascending: false })
        .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
      if (buildingFilter === "org") query = query.is("building_id", null);
      else if (buildingFilter) query = query.eq("building_id", buildingFilter);
      if (categoryFilter) query = query.eq("category_id", categoryFilter);
      if (term) query = query.or(`title.ilike.%${term}%,vendor.ilike.%${term}%`);
      return query;
    })(),
    supabase.from("recurring_expenses").select("id, title, amount, building_id, day_of_month, every_months, active, expense_categories(name)").eq("organization_id", org.id).order("day_of_month").order("title"),
    totalsFromDb
      ? supabase.rpc("dashboard_summary", { p_org: org.id, p_building: (buildingFilter || null) as string, p_from: start, p_to: end, p_today: today })
      : Promise.resolve(null),
  ]);

  if (expensesRes.error) console.error("expenses list failed", expensesRes.error);
  if (summaryRes?.error) console.error("dashboard_summary failed on expenses", summaryRes.error);

  const categories = categoriesRes.data ?? [];
  const buildings = buildingsRes.data ?? [];
  const expenses = expensesRes.data ?? [];
  const recurring = recurringRes.data ?? [];
  const totalItems = expensesRes.count ?? expenses.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / PAGE_SIZE));
  const buildingName = new Map(buildings.map((b) => [b.id, b.name]));
  const totals = summaryRes?.data ? (summaryRes.data as unknown as SpendingSummary) : null;

  const expenseIds = expenses.map((e) => e.id);
  const billsRes = expenseIds.length > 0
    ? await supabase
        .from("attachments")
        .select("id, entity_id, file_name")
        .eq("organization_id", org.id)
        .eq("entity_type", "expense")
        .in("entity_id", expenseIds)
        .is("archived_at", null)
    : { data: [] };
  const billByExpense = new Map((billsRes.data ?? []).map((a) => [a.entity_id, a]));

  const pageHref = (nextPage: number) => {
    const qs = new URLSearchParams({ month });
    if (buildingFilter) qs.set("building", buildingFilter);
    if (categoryFilter) qs.set("category", categoryFilter);
    if (q) qs.set("q", q);
    if (nextPage > 1) qs.set("page", String(nextPage));
    return `/o/${slug}/expenses?${qs.toString()}`;
  };
  const filtered = Boolean(buildingFilter || categoryFilter || q);
  const filterControl = "min-h-12 w-full border bg-white px-3.5 py-3 text-base sm:text-sm";

  return (
    <>
      <PageHeader title="Expenses" subtitle={`Bills and monthly costs for ${monthName}`} />

      <Card className="mb-6">
        <form className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[auto_1fr_1fr_1.2fr_auto] lg:items-end">
          <label className="block text-sm">
            <span className="mb-2 block font-medium text-zinc-700">Month</span>
            <input name="month" type="month" defaultValue={month} className={filterControl} />
          </label>
          <label className="block text-sm">
            <span className="mb-2 block font-medium text-zinc-700">Building</span>
            <select name="building" defaultValue={buildingFilter} className={filterControl}>
              <option value="">All buildings and organization-wide</option>
              <option value="org">Organization-wide only</option>
              {buildings.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </label>
          <label className="block text-sm">
            <span className="mb-2 block font-medium text-zinc-700">Category</span>
            <select name="category" defaultValue={categoryFilter} className={filterControl}>
              <option value="">All categories</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <label className="block text-sm">
            <span className="mb-2 block font-medium text-zinc-700">Description or vendor</span>
            <input name="q" type="search" defaultValue={q} maxLength={80} placeholder="e.g. electricity" className={filterControl} />
          </label>
          <button className="inline-flex min-h-12 items-center justify-center rounded-lg border border-zinc-300 bg-white px-5 text-sm font-semibold text-zinc-800 hover:border-zinc-400 hover:bg-zinc-50 sm:col-span-2 lg:col-span-1">Show</button>
        </form>
        {filtered ? (
          <p className="mt-3 text-sm">
            <Link href={`/o/${slug}/expenses?month=${month}`} className="inline-flex min-h-10 items-center font-semibold text-blue-700 hover:underline">Clear filters</Link>
          </p>
        ) : null}
      </Card>

      {totals ? (
        <div className="grid gap-3 sm:grid-cols-3">
          <StatCard label={`Expenses in ${monthName}`} value={formatMoney(Number(totals.spending.expenses), org.currency)} />
          <StatCard
            label="Salaries and advances"
            value={totals.salaries_included ? formatMoney(Number(totals.spending.salaries) + Number(totals.spending.advances), org.currency) : "Whole PG only"}
            note={
              <>
                Salaries paid in{" "}
                {canStaff ? <Link href={`/o/${slug}/staff`} className="font-medium text-blue-700 underline">Staff</Link> : "Staff"} are added here.
              </>
            }
          />
          <StatCard label="Total spent" value={formatMoney(Number(totals.spending.total), org.currency)} />
        </div>
      ) : null}

      {canManage ? (
        <>
          <SectionTitle>Record an expense</SectionTitle>
          <Card>
            <ActionForm action={recordExpense} hidden={{ slug, orgId: org.id }} className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <Select label="Category" name="categoryId" defaultValue={categories[0]?.id ?? ""} required>
                  {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select>
                <Select label="Building" name="buildingId" defaultValue="">
                  <option value="">Organization-wide</option>
                  {buildings.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </Select>
                <Field label="Description" name="title" required placeholder="e.g. BESCOM electricity bill" />
                <Field label="Amount" name="amount" inputMode="decimal" required />
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <Field label="Date" name="expenseDate" type="date" defaultValue={today} required />
                <Field label="Vendor" name="vendor" optional />
                <Select label="Paid by" name="method" defaultValue="upi">
                  {Object.entries(METHOD_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </Select>
                <Field label="Reference" name="reference" optional />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Note" name="note" optional />
                <FileField label="Bill or receipt (optional)" name="bill" />
              </div>
              <SubmitButton pendingText="Saving…">Record expense</SubmitButton>
            </ActionForm>
          </Card>
        </>
      ) : null}

      <SectionTitle hint="Expenses cannot be edited. Void a mistake with a reason and add the correct one.">{`Expenses in ${monthName}`}</SectionTitle>
      {expensesRes.error ? (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800">Could not load expenses. Please refresh.</p>
      ) : expenses.length === 0 ? (
        <EmptyState icon="receipt" title={filtered ? "No expenses match" : `No expenses in ${monthName}`}>
          {filtered ? "Try a different category or search, or clear the filters." : "Expenses you add will be listed here."}
        </EmptyState>
      ) : (
        <>
          <TableCard>
            <table className="w-full text-left text-sm">
              <thead className="border-b border-zinc-200">
                <tr>
                  <th className={`${th} hidden sm:table-cell`}>Date</th>
                  <th className={th}>Description</th>
                  <th className={`${th} hidden sm:table-cell`}>Category</th>
                  <th className={`${th} hidden md:table-cell`}>Building</th>
                  <th className={`${th} hidden md:table-cell`}>Paid by</th>
                  <th className={`${th} text-right`}>Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {expenses.map((e) => {
                  const bill = billByExpense.get(e.id);
                  const where = e.building_id ? buildingName.get(e.building_id) ?? "Building" : "Organization-wide";
                  const category = categoryNameOf(e.expense_categories as CategoryEmbed);
                  return (
                    <tr key={e.id} className="align-top">
                      <td className={`${td} hidden whitespace-nowrap sm:table-cell`}>{formatDate(e.expense_date)}</td>
                      <td className={td}>
                        <div className={e.voided_at ? "text-zinc-500 line-through" : "font-medium text-zinc-900"}>{e.title}</div>
                        {e.vendor ? <div className="text-sm text-zinc-600">{e.vendor}</div> : null}
                        {/* Phones show the columns that are hidden above, under the description. */}
                        <div className="text-sm text-zinc-600 sm:hidden">
                          {formatDate(e.expense_date)} · {category}
                          <br />
                          {where} · {METHOD_LABEL[e.method] ?? e.method}
                        </div>
                        {bill ? (
                          <a href={`/o/${slug}/files/${bill.id}`} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center text-sm font-medium text-blue-700 underline">
                            Open bill
                          </a>
                        ) : null}
                        {e.voided_at ? <div className="text-sm font-medium text-zinc-600">Voided: {e.void_reason}</div> : null}
                        {canManage && !e.voided_at ? (
                          <details className="text-sm">
                            <summary className="inline-flex min-h-10 cursor-pointer items-center font-medium text-zinc-700">Void</summary>
                            <ActionForm action={voidExpense} hidden={{ slug, expenseId: e.id }} className="flex flex-wrap items-end gap-2 pb-2">
                              <input name="reason" placeholder="Reason" aria-label="Reason for voiding" className="min-h-10 w-full max-w-64 border px-3 text-base sm:text-sm" />
                              <SmallButton danger dialog confirm="Void this expense? It will be removed from totals." dialogTitle="Void expense" dialogConfirmLabel="Void expense">Void</SmallButton>
                            </ActionForm>
                          </details>
                        ) : null}
                      </td>
                      <td className={`${td} hidden sm:table-cell`}>{category}</td>
                      <td className={`${td} hidden md:table-cell`}>{where}</td>
                      <td className={`${td} hidden md:table-cell`}>
                        {METHOD_LABEL[e.method] ?? e.method}
                        {e.reference ? <span className="block text-sm text-zinc-600">{e.reference}</span> : null}
                      </td>
                      <td className={`${td} whitespace-nowrap text-right font-medium tabular-nums ${e.voided_at ? "text-zinc-500 line-through" : ""}`}>
                        {formatMoney(e.amount, org.currency)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableCard>
          <Pagination currentPage={Math.min(page, totalPages)} totalPages={totalPages} totalItems={totalItems} pageSize={PAGE_SIZE} hrefForPage={pageHref} label="expenses" />
        </>
      )}

      {/* ---------------- Recurring expenses ---------------- */}
      <SectionTitle hint="Fixed monthly bills such as rent, internet and cleaning. Add them once, then create each month's entries in one tap.">Monthly costs</SectionTitle>
      <Card>
        {canManage && recurring.some((r) => r.active) ? (
          <ActionForm action={createMonthlyRecurring} hidden={{ slug, orgId: org.id, month }} className="mb-3 flex flex-wrap items-center gap-2">
            <SubmitButton pendingText="Adding…">{`Add all for ${monthName}`}</SubmitButton>
          </ActionForm>
        ) : null}

        {recurring.length === 0 ? (
          <p className="text-sm text-zinc-600">No monthly costs added yet.</p>
        ) : (
          <ul className="divide-y divide-zinc-100 text-sm">
            {recurring.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div className="min-w-0">
                  <span className={`font-medium ${r.active ? "text-zinc-900" : "text-zinc-500 line-through"}`}>{r.title}</span>
                  <span className="ml-2 text-zinc-700">{formatMoney(r.amount, org.currency)}</span>
                  <span className="block text-zinc-600">
                    {categoryNameOf(r.expense_categories as CategoryEmbed)} · {r.building_id ? buildingName.get(r.building_id) : "Organization-wide"} · day {r.day_of_month}{r.every_months > 1 ? `, every ${r.every_months} months` : ", monthly"}
                  </span>
                </div>
                {canManage ? (
                  <ActionForm action={toggleRecurringExpense} hidden={{ slug, id: r.id, active: r.active ? "false" : "true" }}>
                    <SmallButton>{r.active ? "Pause" : "Resume"}</SmallButton>
                  </ActionForm>
                ) : null}
              </li>
            ))}
          </ul>
        )}

        {canManage ? (
          <ActionForm action={addRecurringExpense} hidden={{ slug, orgId: org.id }} className="mt-4 space-y-3 border-t border-zinc-100 pt-4">
            <p className="text-sm font-medium text-zinc-800">Add a monthly cost</p>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Select label="Category" name="categoryId" defaultValue={categories[0]?.id ?? ""} required>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
              <Select label="Building" name="buildingId" defaultValue="">
                <option value="">Organization-wide</option>
                {buildings.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </Select>
              <Field label="Description" name="title" required placeholder="e.g. Building rent" />
              <Field label="Amount" name="amount" inputMode="decimal" required />
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="Day of the month" name="dayOfMonth" type="number" min={1} max={31} defaultValue={1} required hint="31 means the last day in short months." />
              <Field label="Repeats every (months)" name="everyMonths" type="number" min={1} max={24} defaultValue={1} hint="1 = monthly, 3 = quarterly, 12 = yearly." />
              <Field label="Starting from" name="startMonth" type="month" defaultValue={month} hint="The first month it applies to." />
              <Select label="Paid by" name="method" defaultValue="bank_transfer">
                {Object.entries(METHOD_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </Select>
              <Field label="Vendor" name="vendor" optional />
              <Field label="Notes" name="notes" optional />
            </div>
            <SubmitButton pendingText="Saving…">Add monthly cost</SubmitButton>
          </ActionForm>
        ) : null}
      </Card>

      {/* ---------------- Categories ---------------- */}
      <div className="mt-6">
        <Card>
          <details>
            <summary className="flex min-h-10 cursor-pointer items-center font-medium text-zinc-900">Expense categories ({categories.length})</summary>
            <ul className="mt-3 divide-y divide-zinc-100 text-sm">
              {categories.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-3 py-1.5">
                  <span>{c.name}</span>
                  {canManage ? (
                    <ActionForm action={archiveExpenseCategory} hidden={{ slug, orgId: org.id, id: c.id }}>
                      <SmallButton danger dialog confirm={`Remove category "${c.name}"? Existing expenses keep it.`} dialogTitle="Remove category" dialogConfirmLabel="Remove">Remove</SmallButton>
                    </ActionForm>
                  ) : null}
                </li>
              ))}
            </ul>
            {canManage ? (
              <ActionForm action={addExpenseCategory} hidden={{ slug, orgId: org.id }} className="mt-3 flex flex-wrap items-end gap-2 border-t border-zinc-100 pt-3">
                <Field label="New category" name="name" required placeholder="e.g. Generator diesel" />
                <SubmitButton>Add category</SubmitButton>
              </ActionForm>
            ) : null}
          </details>
        </Card>
      </div>
    </>
  );
}

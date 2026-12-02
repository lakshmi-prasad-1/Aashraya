import Link from "next/link";
import { redirect } from "next/navigation";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { ActionForm, Field, Select, SmallButton, SubmitButton } from "@/components/ui";
import { FileField } from "@/components/file-input";
import { formatDate, formatMoney, todayIn } from "@/lib/format";
import {
  addExpenseCategory,
  addRecurringExpense,
  archiveExpenseCategory,
  createMonthlyRecurring,
  recordExpense,
  toggleRecurringExpense,
  voidExpense,
} from "@/features/expenses/actions";

const METHOD_LABEL: Record<string, string> = {
  cash: "Cash", upi: "UPI", bank_transfer: "Bank transfer", card: "Card", cheque: "Cheque", other: "Other",
};

function monthBounds(ym: string) {
  const [y, m] = ym.split("-").map(Number);
  const start = `${ym}-01`;
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const end = `${ym}-${String(lastDay).padStart(2, "0")}`;
  return { start, end };
}

export default async function ExpensesPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ month?: string; building?: string }>;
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
  const month = /^\d{4}-\d{2}$/.test(sp.month ?? "") ? sp.month! : today.slice(0, 7);
  const { start, end } = monthBounds(month);
  const buildingFilter = sp.building ?? "";

  const supabase = await createClient();
  const [categoriesRes, buildingsRes, expensesRes, recurringRes, salariesRes, advancesRes] = await Promise.all([
    supabase.from("expense_categories").select("id, name").eq("organization_id", org.id).is("archived_at", null).order("sort_order").order("name"),
    supabase.from("buildings").select("id, name").eq("organization_id", org.id).is("archived_at", null).order("name"),
    (() => {
      let q = supabase
        .from("expenses")
        .select("*")
        .eq("organization_id", org.id)
        .gte("expense_date", start)
        .lte("expense_date", end)
        .order("expense_date", { ascending: false })
        .order("created_at", { ascending: false });
      if (buildingFilter === "org") q = q.is("building_id", null);
      else if (buildingFilter) q = q.eq("building_id", buildingFilter);
      return q;
    })(),
    supabase.from("recurring_expenses").select("*").eq("organization_id", org.id).order("day_of_month").order("title"),
    canStaff && !buildingFilter
      ? supabase.from("salary_payments").select("net_amount").eq("organization_id", org.id).is("reversed_at", null).gte("paid_on", start).lte("paid_on", end)
      : Promise.resolve({ data: [] }),
    canStaff && !buildingFilter
      ? supabase.from("staff_advances").select("amount").eq("organization_id", org.id).eq("kind", "given").gte("txn_date", start).lte("txn_date", end)
      : Promise.resolve({ data: [] }),
  ]);

  const categories = categoriesRes.data ?? [];
  const buildings = buildingsRes.data ?? [];
  const expenses = expensesRes.data ?? [];
  const recurring = recurringRes.data ?? [];

  const catName = new Map(categories.map((c) => [c.id, c.name]));
  const buildingName = new Map(buildings.map((b) => [b.id, b.name]));

  // Load any missing archived category names referenced by historical expenses
  const missingCatIds = [...new Set(expenses.map((e) => e.category_id).filter((id) => !catName.has(id)))];
  if (missingCatIds.length > 0) {
    const { data: archivedCats } = await supabase.from("expense_categories").select("id, name").in("id", missingCatIds);
    for (const c of archivedCats ?? []) catName.set(c.id, c.name);
  }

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

  const directTotal = expenses.filter((e) => !e.voided_at).reduce((s, e) => s + Number(e.amount), 0);
  const salariesTotal = (salariesRes.data ?? []).reduce((s, p) => s + Number(p.net_amount), 0);
  const advancesTotal = (advancesRes.data ?? []).reduce((s, a) => s + Number(a.amount), 0);
  const combinedTotal = directTotal + salariesTotal + advancesTotal;

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Expenses</h1>
          <p className="text-sm text-zinc-500">Bills, recurring costs, and automatic payroll totals for {month}.</p>
        </div>
        <form className="flex flex-wrap items-center gap-2 text-sm">
          <input name="month" type="month" defaultValue={month} aria-label="Month" className="rounded-md border border-zinc-300 bg-white px-2.5 py-1.5" />
          <select name="building" defaultValue={buildingFilter} aria-label="Building" className="rounded-md border border-zinc-300 bg-white px-2.5 py-1.5">
            <option value="">All buildings + org-wide</option>
            <option value="org">Organization-wide only</option>
            {buildings.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
          <button className="rounded-md border border-zinc-300 bg-white px-3 py-1.5 hover:bg-zinc-50">Filter</button>
        </form>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <div className="rounded-lg border border-zinc-200 bg-white p-4">
          <div className="text-xs uppercase text-zinc-500">Direct expenses ({month})</div>
          <div className="mt-1 text-xl font-semibold">{formatMoney(directTotal, org.currency)}</div>
        </div>
        <div className="rounded-lg border border-zinc-200 bg-white p-4">
          <div className="text-xs uppercase text-zinc-500">Staff salaries &amp; advances ({month})</div>
          <div className="mt-1 text-xl font-semibold">
            {buildingFilter ? "All-org only" : formatMoney(salariesTotal + advancesTotal, org.currency)}
          </div>
          <p className="mt-0.5 text-xs text-zinc-500">
            Counted automatically from{" "}
            {canStaff ? <Link href={`/o/${slug}/staff`} className="text-blue-700 underline">Staff payroll</Link> : "Staff payroll"}
          </p>
        </div>
        <div className="rounded-lg border border-zinc-200 bg-white p-4">
          <div className="text-xs uppercase text-zinc-500">Total spent ({month})</div>
          <div className="mt-1 text-xl font-semibold">{formatMoney(combinedTotal, org.currency)}</div>
        </div>
      </div>

      {canManage ? (
        <section className="mt-6 rounded-lg border border-zinc-200 bg-white p-4">
          <h2 className="mb-3 font-medium">Record an expense</h2>
          <ActionForm action={recordExpense} hidden={{ slug, orgId: org.id }} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-4">
              <Select label="Category" name="categoryId" defaultValue={categories[0]?.id ?? ""} required>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
              <Select label="Building" name="buildingId" defaultValue="">
                <option value="">Organization-wide</option>
                {buildings.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </Select>
              <Field label="Description" name="title" required placeholder="e.g. BESCOM electricity bill" />
              <Field label={`Amount (${org.currency})`} name="amount" inputMode="decimal" required />
            </div>
            <div className="grid gap-3 sm:grid-cols-4">
              <Field label="Date" name="expenseDate" type="date" defaultValue={today} required />
              <Field label="Vendor (optional)" name="vendor" />
              <Select label="Method" name="method" defaultValue="upi">
                {Object.entries(METHOD_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </Select>
              <Field label="Reference (optional)" name="reference" />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Note (optional)" name="note" />
              <FileField label="Bill / receipt upload (optional)" name="bill" />
            </div>
            <SubmitButton pendingText="Saving…">Record expense</SubmitButton>
          </ActionForm>
        </section>
      ) : null}

      <section className="mt-6 rounded-lg border border-zinc-200 bg-white p-4">
        <h2 className="font-medium">Expense entries ({month})</h2>
        <p className="mt-0.5 text-xs text-zinc-500">Expenses cannot be edited after entry. Void a mistake with a reason and enter the correct one.</p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-200 text-xs uppercase text-zinc-500">
              <tr>
                <th className="py-1.5">Date</th>
                <th>Description</th>
                <th>Category</th>
                <th>Building</th>
                <th>Method</th>
                <th className="text-right">Amount</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {expenses.length === 0 ? (
                <tr><td colSpan={7} className="py-6 text-center text-zinc-400">No direct expenses recorded for {month}.</td></tr>
              ) : null}
              {expenses.map((e) => {
                const bill = billByExpense.get(e.id);
                return (
                  <tr key={e.id} className="border-t border-zinc-100 align-top">
                    <td className="py-2">{formatDate(e.expense_date)}</td>
                    <td className="py-2">
                      <div className={e.voided_at ? "text-zinc-400 line-through" : "font-medium"}>{e.title}</div>
                      {e.vendor ? <div className="text-xs text-zinc-500">{e.vendor}</div> : null}
                      {bill ? (
                        <a href={`/o/${slug}/files/${bill.id}`} target="_blank" rel="noreferrer" className="text-xs text-blue-700 underline">
                          Open bill
                        </a>
                      ) : null}
                      {e.voided_at ? (
                        <span className="ml-2 rounded bg-red-50 px-1.5 py-0.5 text-xs text-red-700">Voided: {e.void_reason}</span>
                      ) : null}
                    </td>
                    <td className="py-2">{catName.get(e.category_id) ?? "Category"}</td>
                    <td className="py-2">{e.building_id ? buildingName.get(e.building_id) ?? "Building" : "Org-wide"}</td>
                    <td className="py-2">
                      {METHOD_LABEL[e.method]}
                      {e.reference ? <span className="text-xs text-zinc-500"> · {e.reference}</span> : null}
                    </td>
                    <td className={`py-2 text-right font-medium ${e.voided_at ? "text-zinc-400 line-through" : ""}`}>
                      {formatMoney(e.amount, org.currency)}
                    </td>
                    <td className="py-2 pl-3 text-right">
                      {canManage && !e.voided_at ? (
                        <details className="text-xs">
                          <summary className="cursor-pointer text-zinc-500">Void</summary>
                          <ActionForm action={voidExpense} hidden={{ slug, expenseId: e.id }} className="mt-1 flex items-end gap-1">
                            <input name="reason" placeholder="Reason (required)" aria-label="Reason" className="w-40 rounded border border-zinc-300 px-2 py-1" />
                            <SmallButton danger confirm="Void this expense? It will be removed from totals.">Void</SmallButton>
                          </ActionForm>
                        </details>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* ---------------- Recurring expenses ---------------- */}
      <section className="mt-6 rounded-lg border border-zinc-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-medium">Recurring expenses</h2>
            <p className="text-xs text-zinc-500">Monthly fixed bills (rent, internet, cleaning contracts) ready to generate each month.</p>
          </div>
          {canManage && recurring.some((r) => r.active) ? (
            <ActionForm action={createMonthlyRecurring} hidden={{ slug, orgId: org.id, month }} className="flex flex-wrap items-center gap-2">
              <SubmitButton pendingText="Creating…">Create this month&apos;s ({month})</SubmitButton>
            </ActionForm>
          ) : null}
        </div>

        {recurring.length === 0 ? (
          <p className="mt-2 text-sm text-zinc-400">No recurring expenses configured yet.</p>
        ) : (
          <ul className="mt-3 divide-y divide-zinc-100 text-sm">
            {recurring.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div>
                  <span className={`font-medium ${r.active ? "" : "text-zinc-400 line-through"}`}>{r.title}</span>
                  <span className="ml-2 text-zinc-600">{formatMoney(r.amount, org.currency)}</span>
                  <span className="ml-2 text-xs text-zinc-500">
                    {catName.get(r.category_id)} · {r.building_id ? buildingName.get(r.building_id) : "Org-wide"} · Day {r.day_of_month}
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
          <ActionForm action={addRecurringExpense} hidden={{ slug, orgId: org.id }} className="mt-4 space-y-3 border-t border-zinc-100 pt-3">
            <p className="text-sm font-medium">Add recurring expense</p>
            <div className="grid gap-3 sm:grid-cols-4">
              <Select label="Category" name="categoryId" defaultValue={categories[0]?.id ?? ""} required>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
              <Select label="Building" name="buildingId" defaultValue="">
                <option value="">Organization-wide</option>
                {buildings.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </Select>
              <Field label="Description" name="title" required placeholder="e.g. Building rent" />
              <Field label={`Amount (${org.currency})`} name="amount" inputMode="decimal" required />
            </div>
            <div className="grid gap-3 sm:grid-cols-4">
              <Field label="Day of month (1-28)" name="dayOfMonth" type="number" min={1} max={28} defaultValue={1} required />
              <Select label="Method" name="method" defaultValue="bank_transfer">
                {Object.entries(METHOD_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </Select>
              <Field label="Vendor (optional)" name="vendor" />
              <Field label="Notes (optional)" name="notes" />
            </div>
            <SubmitButton pendingText="Saving…">Add recurring template</SubmitButton>
          </ActionForm>
        ) : null}
      </section>

      {/* ---------------- Categories ---------------- */}
      <section className="mt-6 rounded-lg border border-zinc-200 bg-white p-4">
        <details>
          <summary className="cursor-pointer font-medium">Expense categories ({categories.length})</summary>
          <ul className="mt-3 divide-y divide-zinc-100 text-sm">
            {categories.map((c) => (
              <li key={c.id} className="flex items-center justify-between py-1.5">
                <span>{c.name}</span>
                {canManage ? (
                  <ActionForm action={archiveExpenseCategory} hidden={{ slug, orgId: org.id, id: c.id }}>
                    <SmallButton danger confirm={`Remove category "${c.name}"? Existing expenses keep it.`}>Remove</SmallButton>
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
      </section>
    </>
  );
}

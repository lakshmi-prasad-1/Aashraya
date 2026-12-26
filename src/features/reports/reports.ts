import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import type { CsvCell } from "@/lib/csv";
import { PAYMENT_METHOD_LABEL as METHOD } from "../../lib/payment-methods";

type Db = SupabaseClient<Database>;

export type ReportContext = {
  supabase: Db;
  orgId: string;
  building: string | null;
  from: string;
  to: string;
  today: string;
};

export type ReportResult = { columns: string[]; rows: CsvCell[][]; note?: string };

export type ReportDef = {
  key: string;
  title: string;
  description: string;
  /** Extra permission needed besides reports.view. Row level security enforces it too; this just hides the report. */
  needs?: "fees.view" | "staff.view";
  usesRange: boolean;
  run: (ctx: ReportContext) => Promise<ReportResult>;
};

const PAGE = 1000;
const MAX_ROWS = 20000;

export const TOO_MANY_ROWS = "This report has more than 20,000 rows; narrow the dates or building";

/**
 * Reads every row of a query, page by page (the API returns at most 1000 at once).
 * Throws instead of silently cutting the report off when there are more than `max` rows.
 */
export async function all<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
  max = MAX_ROWS,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (out.length > max) throw new Error(TOO_MANY_ROWS);
    if ((data?.length ?? 0) < PAGE) break;
  }
  return out;
}

const num = (v: unknown) => Number(v ?? 0);
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

/** Building names, and the residents (limited to the chosen building) in one fetch; reports reuse it for names and details. */
async function lookups(ctx: ReportContext, orderBy: "id" | "code" = "id") {
  const [b, residents] = await Promise.all([
    ctx.supabase.from("buildings").select("id, name").eq("organization_id", ctx.orgId),
    all((f, t) => {
      let q = ctx.supabase
        .from("residents")
        .select("id, code, full_name, phone, building_id, resident_type_id, status, join_date, left_on, archived_at")
        .eq("organization_id", ctx.orgId);
      if (ctx.building) q = q.eq("building_id", ctx.building);
      return (orderBy === "code" ? q.order("code").order("id") : q.order("id")).range(f, t);
    }),
  ]);
  return {
    building: new Map((b.data ?? []).map((x) => [x.id, x.name])),
    resident: new Map(residents.map((x) => [x.id, x])),
    residents,
  };
}

export const REPORTS: ReportDef[] = [
  {
    key: "profit",
    title: "Profit by building",
    description: "Money collected minus money spent, for each building. Salaries and costs that belong to no one building are on one shared line (owners only).",
    usesRange: true,
    run: async (ctx) => {
      const { data, error } = await ctx.supabase.rpc("profit_by_building", { p_org: ctx.orgId, p_from: ctx.from, p_to: ctx.to });
      if (error) throw new Error(error.message);
      const lines = (data ?? []).filter((r) => !ctx.building || r.building_id === ctx.building);
      const rows: CsvCell[][] = lines.map((r) => [r.building_name, num(r.collected), num(r.spent), num(r.net)]);
      const sum = (i: number) => Math.round(rows.reduce((s, r) => s + Number(r[i]), 0) * 100) / 100;
      if (rows.length > 1) rows.push(["Total", sum(1), sum(2), sum(3)]);
      return { columns: ["Building", "Collected", "Spent", "Net"], rows, note: "Cash basis: payments received minus expenses and salaries paid in these dates. Deposits are not income." };
    },
  },
  {
    key: "occupancy",
    title: "Occupancy and vacancy",
    description: "Every bed with its status and who is in it today.",
    usesRange: false,
    async run(ctx) {
      const { building } = await lookups(ctx);
      const rows = await all((f, t) => {
        let q = ctx.supabase.from("bed_directory").select("building_id, floor_label, room_label, bed_label, bed_status, resident_id, resident_name, occupied_since").eq("organization_id", ctx.orgId);
        if (ctx.building) q = q.eq("building_id", ctx.building);
        return q.order("building_id").order("floor_order").order("room_label").order("bed_label").order("bed_id").range(f, t);
      });
      const vacant = rows.filter((r) => r.bed_status === "active" && !r.resident_id).length;
      return {
        columns: ["Building", "Floor", "Room", "Bed", "Bed status", "Resident", "In bed since"],
        rows: rows.map((r) => [building.get(r.building_id ?? "") ?? "", r.floor_label, r.room_label, r.bed_label, r.bed_status,
          r.resident_name ?? (r.bed_status === "active" ? "Vacant" : ""), r.occupied_since]),
        note: `${rows.length} beds, ${rows.filter((r) => r.resident_id).length} occupied, ${vacant} vacant`,
      };
    },
  },
  {
    key: "residents",
    title: "Resident list",
    description: "All residents with contact details, bed, and what they owe.",
    usesRange: false,
    async run(ctx) {
      const [{ building, residents }, types, beds, bals] = await Promise.all([
        lookups(ctx, "code"),
        ctx.supabase.from("resident_types").select("id, name").eq("organization_id", ctx.orgId),
        all((f, t) => ctx.supabase.from("bed_directory").select("resident_id, room_label, bed_label").eq("organization_id", ctx.orgId).not("resident_id", "is", null).order("bed_id").range(f, t)),
        all((f, t) => ctx.supabase.from("resident_balances").select("resident_id, outstanding, credit, deposit_balance").eq("organization_id", ctx.orgId).order("resident_id").range(f, t)),
      ]);
      const rows = residents.filter((r) => !r.archived_at);
      const typeName = new Map((types.data ?? []).map((x) => [x.id, x.name]));
      const bed = new Map(beds.map((x) => [x.resident_id, `${x.room_label}-${x.bed_label}`]));
      const bal = new Map(bals.map((x) => [x.resident_id, x]));
      return {
        columns: ["Code", "Name", "Phone", "Building", "Type", "Bed", "Status", "Joined", "Left", "Outstanding", "Advance credit", "Deposit held"],
        rows: rows.map((r) => [r.code, r.full_name, r.phone, building.get(r.building_id) ?? "", typeName.get(r.resident_type_id) ?? "",
          bed.get(r.id) ?? "", r.status, r.join_date, r.left_on, bal.get(r.id)?.outstanding ?? 0, bal.get(r.id)?.credit ?? 0, bal.get(r.id)?.deposit_balance ?? 0]),
        note: `${rows.length} residents`,
      };
    },
  },
  {
    key: "dues",
    title: "Unpaid dues and ageing",
    description: "Every unpaid due as of today, oldest first, with days overdue.",
    needs: "fees.view",
    usesRange: false,
    async run(ctx) {
      const { building, resident } = await lookups(ctx);
      const rows = await all((f, t) => {
        let q = ctx.supabase.from("due_balances").select("resident_id, building_id, label, due_date, amount, adjustment, paid, outstanding, due_id").eq("organization_id", ctx.orgId).gt("outstanding", 0);
        if (ctx.building) q = q.eq("building_id", ctx.building);
        return q.order("due_date").order("due_id").range(f, t);
      });
      const total = rows.reduce((s, r) => s + num(r.outstanding), 0);
      return {
        columns: ["Resident code", "Resident", "Phone", "Building", "Item", "Due date", "Amount", "Adjustments", "Paid", "Outstanding", "Days overdue"],
        rows: rows.map((r) => {
          const p = resident.get(r.resident_id ?? "");
          return [p?.code, p?.full_name, p?.phone, building.get(r.building_id ?? "") ?? "", r.label, r.due_date, r.amount, r.adjustment, r.paid, r.outstanding,
            r.due_date && r.due_date < ctx.today ? daysBetween(r.due_date, ctx.today) : 0];
        }),
        note: `${rows.length} unpaid dues, total outstanding ${total.toFixed(2)}`,
      };
    },
  },
  {
    key: "collections",
    title: "Collections",
    description: "Every payment received in the period, by day and method. Reversed payments are listed but marked.",
    needs: "fees.view",
    usesRange: true,
    async run(ctx) {
      const { building, resident } = await lookups(ctx);
      const rows = await all((f, t) => {
        let q = ctx.supabase.from("payments").select("receipt_no, paid_on, resident_id, building_id, method, reference, amount, reversed_at, reverse_reason").eq("organization_id", ctx.orgId).gte("paid_on", ctx.from).lte("paid_on", ctx.to);
        if (ctx.building) q = q.eq("building_id", ctx.building);
        return q.order("paid_on").order("receipt_no").range(f, t);
      });
      const live = rows.filter((r) => !r.reversed_at);
      const total = live.reduce((s, r) => s + num(r.amount), 0);
      const byMethod = new Map<string, number>();
      for (const r of live) byMethod.set(r.method, (byMethod.get(r.method) ?? 0) + num(r.amount));
      const split = [...byMethod].map(([m, v]) => `${METHOD[m] ?? m} ${v.toFixed(2)}`).join(", ");
      return {
        columns: ["Receipt no.", "Date", "Resident code", "Resident", "Building", "Method", "Reference", "Amount", "Status"],
        rows: rows.map((r) => {
          const p = resident.get(r.resident_id);
          return [r.receipt_no, r.paid_on, p?.code, p?.full_name, building.get(r.building_id) ?? "", METHOD[r.method] ?? r.method, r.reference,
            r.amount, r.reversed_at ? `Reversed: ${r.reverse_reason}` : "Received"];
        }),
        note: `${live.length} payments received, total ${total.toFixed(2)}${split ? ` (${split})` : ""}. Reversed payments are not counted.`,
      };
    },
  },
  {
    key: "expenses",
    title: "Expenses and spending",
    description: "Expenses, salaries paid and advances given in the period (salaries and advances only when all buildings are selected).",
    usesRange: true,
    async run(ctx) {
      const { building } = await lookups(ctx);
      const rows = await all((f, t) => {
        let q = ctx.supabase.from("spending_entries").select("spent_on, source, category, label, counterparty, method, building_id, amount").eq("organization_id", ctx.orgId).gte("spent_on", ctx.from).lte("spent_on", ctx.to);
        if (ctx.building) q = q.eq("building_id", ctx.building);
        return q.order("spent_on").order("id").range(f, t);
      });
      const total = rows.reduce((s, r) => s + num(r.amount), 0);
      const byCat = new Map<string, number>();
      for (const r of rows) byCat.set(r.category ?? "", (byCat.get(r.category ?? "") ?? 0) + num(r.amount));
      const split = [...byCat].sort((a, b) => b[1] - a[1]).map(([c, v]) => `${c} ${v.toFixed(2)}`).join(", ");
      return {
        columns: ["Date", "Type", "Category", "Description", "Paid to", "Method", "Building", "Amount"],
        rows: rows.map((r) => [r.spent_on, r.source === "expense" ? "Expense" : r.source === "salary" ? "Salary" : "Advance", r.category, r.label, r.counterparty,
          METHOD[r.method ?? ""] ?? r.method, r.building_id ? building.get(r.building_id) ?? "" : "Whole organization", r.amount]),
        note: `${rows.length} entries, total ${total.toFixed(2)}${split ? `. By category: ${split}` : ""}. Voided expenses and reversed salaries are not counted.`,
      };
    },
  },
  {
    key: "payroll",
    title: "Payroll",
    description: "Salaries paid by month, with advance recovery and net pay.",
    needs: "staff.view",
    usesRange: true,
    async run(ctx) {
      const [staff, rows] = await Promise.all([
        all((f, t) => ctx.supabase.from("staff").select("id, full_name, job_title").eq("organization_id", ctx.orgId).order("id").range(f, t)),
        all((f, t) => ctx.supabase.from("salary_payments").select("paid_on, salary_month, staff_id, gross_amount, deductions, advance_recovered, net_amount, method, reference, reversed_at, reverse_reason").eq("organization_id", ctx.orgId).gte("paid_on", ctx.from).lte("paid_on", ctx.to).order("paid_on").order("id").range(f, t)),
      ]);
      const who = new Map(staff.map((s) => [s.id, s]));
      const live = rows.filter((r) => !r.reversed_at);
      return {
        columns: ["Paid on", "Salary month", "Staff", "Job title", "Gross", "Deductions", "Advance recovered", "Net paid", "Method", "Reference", "Status"],
        rows: rows.map((r) => [r.paid_on, r.salary_month.slice(0, 7), who.get(r.staff_id)?.full_name, who.get(r.staff_id)?.job_title, r.gross_amount, r.deductions,
          r.advance_recovered, r.net_amount, METHOD[r.method] ?? r.method, r.reference, r.reversed_at ? `Reversed: ${r.reverse_reason}` : "Paid"]),
        note: `${live.length} salaries paid, net total ${live.reduce((s, r) => s + num(r.net_amount), 0).toFixed(2)}. Building filter does not apply (staff belong to the organization).`,
      };
    },
  },
  {
    key: "deposits",
    title: "Deposits held",
    description: "Security deposit balance for every resident who has one.",
    needs: "fees.view",
    usesRange: false,
    async run(ctx) {
      const { building, resident } = await lookups(ctx);
      const rows = await all((f, t) => {
        let q = ctx.supabase.from("resident_balances").select("resident_id, building_id, deposit_balance").eq("organization_id", ctx.orgId).neq("deposit_balance", 0);
        if (ctx.building) q = q.eq("building_id", ctx.building);
        return q.order("resident_id").range(f, t);
      });
      const total = rows.reduce((s, r) => s + num(r.deposit_balance), 0);
      return {
        columns: ["Resident code", "Resident", "Phone", "Building", "Deposit held"],
        rows: rows.map((r) => { const p = resident.get(r.resident_id ?? ""); return [p?.code, p?.full_name, p?.phone, building.get(r.building_id ?? "") ?? "", r.deposit_balance]; }),
        note: `${rows.length} residents, total held ${total.toFixed(2)}. This money is refundable and is never counted as income.`,
      };
    },
  },
  {
    key: "repairs",
    title: "Inventory needing attention",
    description: "Items marked needs repair, damaged or missing.",
    usesRange: false,
    async run(ctx) {
      const [{ building }, types, floors, rooms, areas, beds, items] = await Promise.all([
        lookups(ctx),
        all((f, t) => ctx.supabase.from("catalog_items").select("id, name").eq("organization_id", ctx.orgId).order("id").range(f, t)),
        all((f, t) => ctx.supabase.from("floors").select("id, label").eq("organization_id", ctx.orgId).order("id").range(f, t)),
        all((f, t) => ctx.supabase.from("rooms").select("id, label").eq("organization_id", ctx.orgId).order("id").range(f, t)),
        all((f, t) => ctx.supabase.from("areas").select("id, name").eq("organization_id", ctx.orgId).order("id").range(f, t)),
        all((f, t) => ctx.supabase.from("beds").select("id, label, room_id").eq("organization_id", ctx.orgId).order("id").range(f, t)),
        all((f, t) => {
          let q = ctx.supabase.from("inventory_items").select("building_id, bed_id, room_id, area_id, floor_id, item_type_id, quantity, condition, notes").eq("organization_id", ctx.orgId).is("archived_at", null).in("condition", ["needs_repair", "damaged", "missing"]);
          if (ctx.building) q = q.eq("building_id", ctx.building);
          return q.order("building_id").order("id").range(f, t);
        }),
      ]);
      const type = new Map(types.map((x) => [x.id, x.name]));
      const floor = new Map(floors.map((x) => [x.id, x.label]));
      const room = new Map(rooms.map((x) => [x.id, x.label]));
      const area = new Map(areas.map((x) => [x.id, x.name]));
      const bed = new Map(beds.map((x) => [x.id, `${room.get(x.room_id) ?? ""} bed ${x.label}`]));
      const where = (i: (typeof items)[number]) =>
        i.bed_id ? bed.get(i.bed_id) : i.room_id ? `Room ${room.get(i.room_id)}` : i.area_id ? area.get(i.area_id) : i.floor_id ? `Floor ${floor.get(i.floor_id)}` : "Whole building";
      return {
        columns: ["Building", "Location", "Item", "Quantity", "Condition", "Notes"],
        rows: items.map((i) => [building.get(i.building_id) ?? "", where(i), type.get(i.item_type_id) ?? "", i.quantity, i.condition.replace("_", " "), i.notes]),
        note: `${items.length} items need attention`,
      };
    },
  },
];

export function findReport(key: string) {
  return REPORTS.find((r) => r.key === key);
}

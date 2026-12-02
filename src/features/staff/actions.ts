"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { dbError } from "@/lib/db-error";
import { parseAmount } from "@/features/fees/parse";
import type { FormState } from "@/app/login/actions";

const uuid = z.string().uuid();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a valid date").refine((d) => !Number.isNaN(Date.parse(d)), "Enter a valid date");
const monthSchema = z.string().regex(/^\d{4}-\d{2}$/, "Choose a valid month");
const METHODS = ["cash", "upi", "bank_transfer", "card", "cheque", "other"] as const;
const phone = z
  .string().trim().max(20).optional()
  .refine((v) => !v || /^[0-9+\-\s()]{6,20}$/.test(v), "Phone numbers can only have digits, +, - and spaces")
  .transform((v) => v || null);

function refresh(slug: string) {
  revalidatePath(`/o/${slug}/staff`, "layout");
  revalidatePath(`/o/${slug}/expenses`, "layout");
}

function parseNonNegMoney(raw: FormDataEntryValue | null, fallback = 0): { ok: true; value: number } | { ok: false; error: string } {
  const s = String(raw ?? "").trim();
  if (!s) return { ok: true, value: fallback };
  const n = Number(s);
  if (!Number.isFinite(n) || n < 0 || Math.round(n * 100) !== n * 100) {
    return { ok: false, error: "Enter a valid amount (0 or more, up to 2 decimals)" };
  }
  return { ok: true, value: n };
}

export async function createStaff(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = String(formData.get("slug"));
  const parsed = z
    .object({
      orgId: uuid,
      fullName: z.string().trim().min(1, "Enter the staff member's name").max(100),
      jobTitle: z.string().trim().min(1, "Enter a job title").max(80),
      phone,
      joiningDate: date,
      buildingIds: z.array(uuid),
      profileId: z.string().optional().transform((v) => (v && uuid.safeParse(v).success ? v : null)),
      notes: z.string().trim().max(500).optional(),
    })
    .safeParse({
      orgId: formData.get("orgId"),
      fullName: formData.get("fullName"),
      jobTitle: formData.get("jobTitle"),
      phone: formData.get("phone") ?? "",
      joiningDate: formData.get("joiningDate"),
      buildingIds: formData.getAll("buildingIds"),
      profileId: String(formData.get("profileId") ?? ""),
      notes: String(formData.get("notes") ?? ""),
    });
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const salary = parseNonNegMoney(formData.get("monthlySalary"));
  if (!salary.ok) return { error: salary.error };

  const supabase = await createClient();
  const { error } = await supabase.rpc("create_staff", {
    p_org: parsed.data.orgId,
    p_full_name: parsed.data.fullName,
    p_phone: parsed.data.phone ?? "",
    p_job_title: parsed.data.jobTitle,
    p_joining_date: parsed.data.joiningDate,
    p_monthly_salary: salary.value,
    p_building_ids: parsed.data.buildingIds,
    p_profile_id: parsed.data.profileId ?? undefined,
    p_notes: parsed.data.notes ?? undefined,
  });
  if (error) return { error: dbError(error) };

  refresh(slug);
  return { success: "Staff member added" };
}

export async function updateStaffProfile(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = String(formData.get("slug"));
  const parsed = z
    .object({
      staffId: uuid,
      fullName: z.string().trim().min(1, "Enter the staff member's name").max(100),
      jobTitle: z.string().trim().min(1, "Enter a job title").max(80),
      phone,
      joiningDate: date,
      leavingDate: z.string().optional().transform((v) => (v && date.safeParse(v).success ? v : null)),
      status: z.enum(["active", "left"]),
      buildingIds: z.array(uuid),
      notes: z.string().trim().max(500).optional(),
    })
    .safeParse({
      staffId: formData.get("staffId"),
      fullName: formData.get("fullName"),
      jobTitle: formData.get("jobTitle"),
      phone: formData.get("phone") ?? "",
      joiningDate: formData.get("joiningDate"),
      leavingDate: String(formData.get("leavingDate") ?? ""),
      status: formData.get("status"),
      buildingIds: formData.getAll("buildingIds"),
      notes: String(formData.get("notes") ?? ""),
    });
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const supabase = await createClient();
  const { error } = await supabase.rpc("update_staff_profile", {
    p_staff: parsed.data.staffId,
    p_full_name: parsed.data.fullName,
    p_phone: parsed.data.phone ?? "",
    p_job_title: parsed.data.jobTitle,
    p_joining_date: parsed.data.joiningDate,
    p_leaving_date: (parsed.data.leavingDate ?? null) as string,
    p_status: parsed.data.status,
    p_building_ids: parsed.data.buildingIds,
    p_notes: parsed.data.notes ?? undefined,
  });
  if (error) return { error: dbError(error) };

  refresh(slug);
  return { success: "Staff details saved" };
}

export async function addPayRate(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = String(formData.get("slug"));
  const staffId = uuid.safeParse(formData.get("staffId"));
  const effectiveFrom = date.safeParse(formData.get("effectiveFrom"));
  const salary = parseNonNegMoney(formData.get("monthlySalary"), -1);
  if (!staffId.success) return { error: "Invalid staff member" };
  if (!effectiveFrom.success) return { error: "Enter a valid effective date" };
  if (!salary.ok || salary.value < 0) return { error: "Enter a valid monthly salary" };

  const supabase = await createClient();
  const { error } = await supabase.rpc("add_staff_pay_rate", {
    p_staff: staffId.data,
    p_monthly_salary: salary.value,
    p_effective_from: effectiveFrom.data,
    p_note: String(formData.get("note") ?? "").slice(0, 200),
  });
  if (error) return { error: dbError(error) };

  refresh(slug);
  return { success: "New pay rate saved (past salaries remain unchanged)" };
}

export async function recordStaffAdvance(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = String(formData.get("slug"));
  const staffId = uuid.safeParse(formData.get("staffId"));
  const kind = z.enum(["given", "recovery", "adjustment"]).safeParse(formData.get("kind"));
  const amount = parseAmount(formData.get("amount"), true);
  const method = z.enum(METHODS).safeParse(formData.get("method"));
  const txnDate = date.safeParse(formData.get("date"));
  if (!staffId.success || !kind.success) return { error: "Invalid request" };
  if (!amount.ok) return { error: amount.error };
  if (!method.success) return { error: "Choose a payment method" };
  if (!txnDate.success) return { error: "Enter a valid date" };

  const supabase = await createClient();
  const { error } = await supabase.rpc("record_staff_advance", {
    p_staff: staffId.data,
    p_kind: kind.data,
    p_amount: amount.value,
    p_method: method.data,
    p_reference: String(formData.get("reference") ?? "").slice(0, 100),
    p_date: txnDate.data,
    p_note: String(formData.get("note") ?? "").slice(0, 300),
  });
  if (error) return { error: dbError(error) };

  refresh(slug);
  return { success: kind.data === "given" ? "Advance recorded" : "Advance balance updated" };
}

export async function paySalary(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = String(formData.get("slug"));
  const staffId = uuid.safeParse(formData.get("staffId"));
  const month = monthSchema.safeParse(formData.get("month"));
  const method = z.enum(METHODS).safeParse(formData.get("method"));
  const paidOn = date.safeParse(formData.get("paidOn"));
  const gross = parseNonNegMoney(formData.get("gross"), -1);
  const deductions = parseNonNegMoney(formData.get("deductions"), 0);
  const advanceRecovered = parseNonNegMoney(formData.get("advanceRecovered"), 0);

  if (!staffId.success) return { error: "Invalid staff member" };
  if (!month.success) return { error: "Choose a salary month" };
  if (!method.success) return { error: "Choose a payment method" };
  if (!paidOn.success) return { error: "Enter a valid payment date" };
  if (!gross.ok || gross.value < 0) return { error: "Enter a valid gross amount" };
  if (!deductions.ok) return { error: deductions.error };
  if (!advanceRecovered.ok) return { error: advanceRecovered.error };

  const supabase = await createClient();
  const { error } = await supabase.rpc("pay_salary", {
    p_staff: staffId.data,
    p_month: `${month.data}-01`,
    p_gross: gross.value,
    p_deductions: deductions.value,
    p_advance_recovered: advanceRecovered.value,
    p_method: method.data,
    p_reference: String(formData.get("reference") ?? "").slice(0, 100),
    p_paid_on: paidOn.data,
    p_note: String(formData.get("note") ?? "").slice(0, 300),
  });
  if (error) return { error: dbError(error) };

  refresh(slug);
  return { success: "Salary recorded" };
}

export async function payMonthSalaries(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = String(formData.get("slug"));
  const orgId = uuid.safeParse(formData.get("orgId"));
  const month = monthSchema.safeParse(formData.get("month"));
  const method = z.enum(METHODS).safeParse(formData.get("method"));
  const paidOn = date.safeParse(formData.get("paidOn"));
  const staffIds = z.array(uuid).safeParse(formData.getAll("staffIds"));

  if (!orgId.success) return { error: "Invalid organization" };
  if (!month.success) return { error: "Choose a salary month" };
  if (!method.success) return { error: "Choose a payment method" };
  if (!paidOn.success) return { error: "Enter a valid payment date" };
  if (!staffIds.success || staffIds.data.length === 0) return { error: "Tick at least one staff member to pay" };

  const items: {
    staff_id: string;
    gross: number;
    deductions: number;
    advance_recovered: number;
    reference: string;
    note: string;
  }[] = [];

  for (const id of [...new Set(staffIds.data)]) {
    const gross = parseNonNegMoney(formData.get(`gross_${id}`), -1);
    const ded = parseNonNegMoney(formData.get(`deductions_${id}`), 0);
    const rec = parseNonNegMoney(formData.get(`advanceRecovered_${id}`), 0);
    if (!gross.ok || gross.value < 0) return { error: "Every selected staff member needs a valid gross salary" };
    if (!ded.ok) return { error: ded.error };
    if (!rec.ok) return { error: rec.error };
    items.push({
      staff_id: id,
      gross: gross.value,
      deductions: ded.value,
      advance_recovered: rec.value,
      reference: String(formData.get(`reference_${id}`) ?? "").slice(0, 100),
      note: "",
    });
  }

  const supabase = await createClient();
  const { data: count, error } = await supabase.rpc("pay_month_salaries", {
    p_org: orgId.data,
    p_month: `${month.data}-01`,
    p_method: method.data,
    p_paid_on: paidOn.data,
    p_items: items,
  });
  if (error) return { error: dbError(error) };

  refresh(slug);
  return { success: `Paid ${count ?? items.length} salary payment(s) for ${month.data}` };
}

export async function reverseSalary(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = String(formData.get("slug"));
  const salaryId = uuid.safeParse(formData.get("salaryId"));
  const reason = z.string().trim().min(1, "Give a reason for reversing").max(300).safeParse(formData.get("reason"));
  if (!salaryId.success) return { error: "Invalid salary payment" };
  if (!reason.success) return { error: reason.error.issues[0].message };

  const supabase = await createClient();
  const { error } = await supabase.rpc("reverse_salary", {
    p_salary: salaryId.data,
    p_reason: reason.data,
  });
  if (error) return { error: dbError(error) };

  refresh(slug);
  return { success: "Salary payment reversed (totals and advance balance updated)" };
}

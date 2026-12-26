"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { dbError } from "@/lib/db-error";
import { parseAmount } from "@/features/fees/parse";
import { saveAttachment } from "@/lib/storage/attachments";
import { validateUploadedFile } from "@/lib/storage/validation";
import { PAYMENT_METHODS } from "@/lib/payment-methods";
import { isoDate, uuid } from "@/lib/validation";
import type { FormState } from "@/app/login/actions";

const monthSchema = z.string().regex(/^\d{4}-\d{2}$/, "Choose a valid month");

function refresh(slug: string) {
  revalidatePath(`/o/${slug}/expenses`, "layout");
}

export async function addExpenseCategory(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = String(formData.get("slug"));
  const orgId = uuid.safeParse(formData.get("orgId"));
  const name = z.string().trim().min(1, "Enter a category name").max(50).safeParse(formData.get("name"));
  if (!orgId.success) return { error: "Invalid organization" };
  if (!name.success) return { error: name.error.issues[0].message };

  const supabase = await createClient();
  const { error } = await supabase.from("expense_categories").insert({
    organization_id: orgId.data,
    name: name.data,
    sort_order: 50,
  });
  if (error) return { error: dbError(error) };

  refresh(slug);
  return { success: "Category added" };
}

export async function archiveExpenseCategory(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = String(formData.get("slug"));
  const id = uuid.safeParse(formData.get("id"));
  const orgId = uuid.safeParse(formData.get("orgId"));
  if (!id.success || !orgId.success) return { error: "Invalid request" };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("expense_categories")
    .update({ archived_at: new Date().toISOString() })
    .eq("id", id.data)
    .eq("organization_id", orgId.data)
    .select("id");
  if (error) return { error: dbError(error) };
  if (!data?.length) return { error: "Not found, or you don't have permission." };

  refresh(slug);
  return { success: "Category removed (existing expenses keep it)" };
}

export async function recordExpense(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = String(formData.get("slug"));
  const orgId = uuid.safeParse(formData.get("orgId"));
  const categoryId = uuid.safeParse(formData.get("categoryId"));
  const buildingRaw = String(formData.get("buildingId") ?? "");
  const buildingId = buildingRaw ? uuid.safeParse(buildingRaw) : null;
  const title = z.string().trim().min(1, "Enter a description").max(160).safeParse(formData.get("title"));
  const amount = parseAmount(formData.get("amount"), true);
  const expenseDate = isoDate.safeParse(formData.get("expenseDate"));
  const method = z.enum(PAYMENT_METHODS).safeParse(formData.get("method"));

  if (!orgId.success || !categoryId.success) return { error: "Choose a valid category" };
  if (buildingId && !buildingId.success) return { error: "Invalid building" };
  if (!title.success) return { error: title.error.issues[0].message };
  if (!amount.ok) return { error: amount.error };
  if (!expenseDate.success) return { error: "Enter a valid date" };
  if (!method.success) return { error: "Choose a payment method" };

  const billCheck = await validateUploadedFile(formData.get("bill"));
  if (billCheck && !billCheck.ok) return { error: billCheck.error };

  const resolvedBuildingId = buildingId?.success ? buildingId.data : null;
  const supabase = await createClient();
  const { data: expenseId, error } = await supabase.rpc("record_expense", {
    p_org: orgId.data,
    p_building: (resolvedBuildingId ?? null) as string,
    p_category: categoryId.data,
    p_title: title.data,
    p_amount: amount.value,
    p_date: expenseDate.data,
    p_vendor: String(formData.get("vendor") ?? "").slice(0, 100),
    p_method: method.data,
    p_reference: String(formData.get("reference") ?? "").slice(0, 100),
    p_note: String(formData.get("note") ?? "").slice(0, 300),
  });
  if (error || !expenseId) return { error: error ? dbError(error) : "Could not record expense" };

  if (billCheck?.ok) {
    const saved = await saveAttachment({
      supabase,
      orgId: orgId.data,
      buildingId: resolvedBuildingId,
      entityType: "expense",
      entityId: expenseId,
      label: "Expense bill",
      file: billCheck,
    });
    if (!saved.ok) {
      refresh(slug);
      return { success: `Expense recorded (bill upload failed: ${saved.error})` };
    }
  }

  refresh(slug);
  return { success: "Expense recorded" };
}

export async function voidExpense(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = String(formData.get("slug"));
  const expenseId = uuid.safeParse(formData.get("expenseId"));
  const reason = z.string().trim().min(1, "Give a reason for voiding").max(300).safeParse(formData.get("reason"));
  if (!expenseId.success) return { error: "Invalid expense" };
  if (!reason.success) return { error: reason.error.issues[0].message };

  const supabase = await createClient();
  const { error } = await supabase.rpc("void_expense", { p_expense: expenseId.data, p_reason: reason.data });
  if (error) return { error: dbError(error) };

  refresh(slug);
  return { success: "Expense voided" };
}

export async function addRecurringExpense(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = String(formData.get("slug"));
  const orgId = uuid.safeParse(formData.get("orgId"));
  const categoryId = uuid.safeParse(formData.get("categoryId"));
  const buildingRaw = String(formData.get("buildingId") ?? "");
  const buildingId = buildingRaw ? uuid.safeParse(buildingRaw) : null;
  const title = z.string().trim().min(1, "Enter a description").max(160).safeParse(formData.get("title"));
  const amount = parseAmount(formData.get("amount"), true);
  const method = z.enum(PAYMENT_METHODS).safeParse(formData.get("method"));
  const day = z.coerce.number().int().min(1).max(31).safeParse(formData.get("dayOfMonth"));
  const every = z.coerce.number().int().min(1).max(24).safeParse(formData.get("everyMonths") || 1);
  const startMonth = monthSchema.safeParse(formData.get("startMonth") || new Date().toISOString().slice(0, 7));

  if (!orgId.success || !categoryId.success) return { error: "Choose a valid category" };
  if (buildingId && !buildingId.success) return { error: "Invalid building" };
  if (!title.success) return { error: title.error.issues[0].message };
  if (!amount.ok) return { error: amount.error };
  if (!method.success) return { error: "Choose a payment method" };
  if (!day.success) return { error: "Day of month must be between 1 and 31 (31 means the last day in short months)" };
  if (!every.success) return { error: "Repeat every 1 to 24 months" };
  if (!startMonth.success) return { error: "Choose the month it starts" };

  const supabase = await createClient();
  const { error } = await supabase.from("recurring_expenses").insert({
    organization_id: orgId.data,
    building_id: buildingId?.success ? buildingId.data : null,
    category_id: categoryId.data,
    title: title.data,
    amount: amount.value,
    vendor: String(formData.get("vendor") ?? "").trim().slice(0, 100) || null,
    method: method.data,
    day_of_month: day.data,
    every_months: every.data,
    start_month: `${startMonth.data}-01`,
    notes: String(formData.get("notes") ?? "").trim().slice(0, 300) || null,
  });
  if (error) return { error: dbError(error) };

  refresh(slug);
  return { success: "Recurring expense added" };
}

export async function toggleRecurringExpense(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = String(formData.get("slug"));
  const id = uuid.safeParse(formData.get("id"));
  const active = formData.get("active") === "true";
  if (!id.success) return { error: "Invalid recurring expense" };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("recurring_expenses")
    .update({ active })
    .eq("id", id.data)
    .select("id");
  if (error) return { error: dbError(error) };
  if (!data?.length) return { error: "Not found, or you don't have permission." };

  refresh(slug);
  return { success: active ? "Recurring expense resumed" : "Recurring expense paused" };
}

export async function createMonthlyRecurring(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = String(formData.get("slug"));
  const orgId = uuid.safeParse(formData.get("orgId"));
  const month = monthSchema.safeParse(formData.get("month"));
  if (!orgId.success || !month.success) return { error: "Choose a valid month" };

  const supabase = await createClient();
  const { data: count, error } = await supabase.rpc("create_monthly_recurring_expenses", {
    p_org: orgId.data,
    p_month: `${month.data}-01`,
  });
  if (error) return { error: dbError(error) };

  refresh(slug);
  const n = count ?? 0;
  return {
    success: n > 0
      ? `Created ${n} recurring expense(s) for ${month.data}`
      : `All active recurring expenses for ${month.data} are already created`,
  };
}

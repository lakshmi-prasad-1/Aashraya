"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { dbError } from "@/lib/db-error";
import { isoDate } from "@/lib/validation";
import type { FormState } from "@/app/login/actions";
import { readAdvanced, readCycle, toOptions, toRuleRow, type CycleUnit } from "./cycle";

async function orgFor(slug: string) {
  const supabase = await createClient();
  const { data: org } = await supabase.from("organizations").select("id, timezone").eq("slug", slug).maybeSingle();
  return { supabase, org };
}

const scope = z.string().uuid().nullable();

/** Saves the billing rule of the organization (no building) or of one building. A building with its own rule ignores the organization's. */
export async function saveBillingRule(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = String(formData.get("slug"));
  const buildingId = scope.safeParse(formData.get("buildingId") || null);
  if (!buildingId.success) return { error: "Invalid building" };
  const get = (k: string) => (formData.get(k) as string | null);

  const cycle = readCycle((k) => (k === "cycle" ? "every" : get(k)), false);
  if (!cycle.ok) return { error: cycle.error };
  if (cycle.cycle !== "every") return { error: "Choose how often rent repeats" };
  const advanced = readAdvanced(get);
  if (!advanced.ok) return { error: advanced.error };
  const terms = z.coerce.number().int().min(1, "Terms must be at least 1").max(60, "At most 60 terms").safeParse(get("terms") || 1);
  if (!terms.success) return { error: terms.error.issues[0].message };

  const { supabase, org } = await orgFor(slug);
  if (!org) return { error: "Organization not found" };
  const row = toRuleRow({ unit: cycle.unit as CycleUnit, every: cycle.every }, advanced.value, terms.data);

  let q = supabase.from("billing_rules").select("id").eq("organization_id", org.id);
  q = buildingId.data ? q.eq("building_id", buildingId.data) : q.is("building_id", null);
  const { data: existing } = await q.maybeSingle();
  const { error } = existing
    ? await supabase.from("billing_rules").update(row).eq("id", existing.id)
    : await supabase.from("billing_rules").insert({ ...row, organization_id: org.id, building_id: buildingId.data });
  if (error) return { error: dbError(error) };
  revalidatePath(`/o/${slug}`, "layout");
  return { success: buildingId.data ? "Rule saved for this building. New fees use it." : "Rule saved. Buildings without their own rule use it." };
}

/** Removes a building's own rule, so it follows the organization rule again. Fees already assigned keep their terms. */
export async function removeBuildingBillingRule(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = String(formData.get("slug"));
  const buildingId = z.string().uuid().safeParse(formData.get("buildingId"));
  if (!buildingId.success) return { error: "Invalid building" };
  const { supabase, org } = await orgFor(slug);
  if (!org) return { error: "Organization not found" };
  const { data, error } = await supabase.from("billing_rules").delete().eq("organization_id", org.id).eq("building_id", buildingId.data).select("id");
  if (error) return { error: dbError(error) };
  if (!data?.length) return { error: "This building has no rule of its own." };
  revalidatePath(`/o/${slug}`, "layout");
  return { success: "This building now follows the organization rule. Fees already assigned keep their terms." };
}

export type PreviewRow = { term: number; start: string; end: string | null; due: string; amount: number; part: boolean };

/**
 * What the current form values would produce, without saving anything. The dates come from the same database function the
 * real fee uses, so the preview can never disagree with the result.
 * `fields` uses the form field names; `advanced` false sends only the cycle (the rule decides the rest).
 */
export async function previewBilling(input: {
  slug: string; buildingId: string | null; planId: string | null; startDate: string; amount: number | null;
  fields: Record<string, string>; advanced: boolean; terms?: number;
}): Promise<{ rows: PreviewRow[] } | { error: string }> {
  await requireUser();
  const start = isoDate.safeParse(input.startDate);
  if (!start.success) return { error: "Choose a start date to see the dates" };
  const get = (k: string) => input.fields[k];
  const cycle = readCycle(get, true);
  if (!cycle.ok) return { error: cycle.error };
  let advanced = null;
  if (input.advanced) {
    const a = readAdvanced(get);
    if (!a.ok) return { error: a.error };
    advanced = a.value;
  }
  const { supabase, org } = await orgFor(input.slug);
  if (!org) return { error: "Organization not found" };
  const planId = z.string().uuid().nullable().safeParse(input.planId);
  const buildingId = scope.safeParse(input.buildingId);
  if (!planId.success || !buildingId.success) return { error: "Invalid request" };
  const { data, error } = await supabase.rpc("preview_billing", {
    p_org: org.id, p_building: buildingId.data as string, p_start: start.data, p_amount: (input.amount ?? 1000),
    p_options: toOptions(cycle, advanced) as never, p_terms: Math.min(Math.max(input.terms ?? 4, 1), 12), p_plan: planId.data as string,
  });
  if (error) return { error: dbError(error) };
  return {
    rows: (data ?? []).map((r) => ({ term: r.term_no, start: r.period_start, end: r.period_end, due: r.due_date, amount: Number(r.amount), part: r.part })),
  };
}

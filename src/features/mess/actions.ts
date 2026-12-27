"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { dbError } from "@/lib/db-error";
import { isoDate, uuid } from "@/lib/validation";
import type { FormState } from "@/app/login/actions";

// Every rule (who may edit, limits, dates) is enforced by the database functions; these actions only read the form.
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const text = (formData: FormData, key: string) => String(formData.get(key) ?? "").replace(/\r\n/g, "\n").trim();

function refresh(slug: string) {
  revalidatePath(`/o/${slug}`, "layout");
  revalidatePath("/me", "layout");
}

async function call(formData: FormData, success: string, run: (s: Awaited<ReturnType<typeof createClient>>) => PromiseLike<{ error: { code?: string; message?: string } | null }>): Promise<FormState> {
  await requireUser();
  const { error } = await run(await createClient());
  if (error) return { error: dbError(error) };
  refresh(String(formData.get("slug")));
  return { success };
}

/** Creates the shared menu, or gives one building its own (a copy of the shared one to start from). */
export async function startMessMenu(_prev: FormState, formData: FormData): Promise<FormState> {
  const org = uuid.safeParse(formData.get("orgId"));
  const building = uuid.nullable().safeParse(formData.get("buildingId") || null);
  if (!org.success || !building.success) return { error: "Invalid request. Refresh the page." };
  return call(formData, building.data ? "This building now has its own menu." : "Menu created.",
    (s) => s.rpc("start_mess_menu", { p_org: org.data, p_building: building.data ?? undefined }));
}

export async function removeBuildingMessMenu(_prev: FormState, formData: FormData): Promise<FormState> {
  const building = uuid.safeParse(formData.get("buildingId"));
  if (!building.success) return { error: "Invalid building" };
  return call(formData, "This building uses the shared menu again.", (s) => s.rpc("remove_building_mess_menu", { p_building: building.data }));
}

export async function saveMessSlot(_prev: FormState, formData: FormData): Promise<FormState> {
  const menu = uuid.safeParse(formData.get("menuId"));
  const slot = uuid.nullable().safeParse(formData.get("slotId") || null);
  const starts = time.safeParse(formData.get("starts"));
  const ends = time.safeParse(formData.get("ends"));
  if (!menu.success || !slot.success) return { error: "Invalid request. Refresh the page." };
  if (!starts.success || !ends.success) return { error: "Enter the start and end time" };
  return call(formData, slot.data ? "Meal saved." : "Meal added. Now add its food in the weekly menu.",
    (s) => s.rpc("save_mess_slot", { p_menu: menu.data, p_slot: slot.data as string, p_name: text(formData, "name"), p_starts: starts.data, p_ends: ends.data }));
}

export async function deleteMessSlot(_prev: FormState, formData: FormData): Promise<FormState> {
  const slot = uuid.safeParse(formData.get("slotId"));
  if (!slot.success) return { error: "Invalid meal" };
  return call(formData, "Meal removed.", (s) => s.rpc("delete_mess_slot", { p_slot: slot.data }));
}

/** One weekday of the usual menu, optionally saved to other weekdays at the same time. */
export async function saveMessDay(_prev: FormState, formData: FormData): Promise<FormState> {
  const menu = uuid.safeParse(formData.get("menuId"));
  const slots = z.array(uuid).max(12).safeParse(formData.getAll("slotIds"));
  const days = z.array(z.coerce.number().int().min(1).max(7)).min(1).safeParse(formData.getAll("weekdays"));
  if (!menu.success || !slots.success || !days.success) return { error: "Invalid request. Refresh the page." };
  const entries = slots.data.map((slot) => ({ slot, items: text(formData, `items_${slot}`), closed: formData.get(`closed_${slot}`) === "on" }));
  const unique = [...new Set(days.data)];
  return call(formData, unique.length > 1 ? `Saved for ${unique.length} days.` : "Saved.",
    (s) => s.rpc("save_mess_day", { p_menu: menu.data, p_weekdays: unique, p_entries: entries }));
}

/** A change for one date. Food or times left as they usually are do not count as a change. */
export async function saveMessChange(_prev: FormState, formData: FormData): Promise<FormState> {
  const slot = uuid.safeParse(formData.get("slotId"));
  const building = uuid.nullable().safeParse(formData.get("buildingId") || null);
  const date = isoDate.safeParse(formData.get("date"));
  const starts = time.safeParse(formData.get("starts"));
  const ends = time.safeParse(formData.get("ends"));
  if (!slot.success || !building.success || !date.success) return { error: "Invalid request. Refresh the page." };
  if (!starts.success || !ends.success) return { error: "Enter the start and end time" };
  const items = text(formData, "items");
  const sameFood = items === text(formData, "usualItems") && formData.get("usualClosed") !== "1";
  const sameTime = starts.data === formData.get("usualStarts") && ends.data === formData.get("usualEnds");
  return call(formData, "Saved. Residents see it now.", (s) => s.rpc("save_mess_change", {
    p_slot: slot.data, p_building: building.data as string, p_date: date.data,
    p_items: sameFood ? "" : items, p_closed: formData.get("closed") === "on",
    p_starts: (sameTime ? null : starts.data) as string, p_ends: (sameTime ? null : ends.data) as string, p_note: text(formData, "note"),
  }));
}

export async function removeMessChange(_prev: FormState, formData: FormData): Promise<FormState> {
  const change = uuid.safeParse(formData.get("changeId"));
  if (!change.success) return { error: "Invalid change" };
  return call(formData, "Back to the usual menu.", (s) => s.rpc("remove_mess_change", { p_change: change.data }));
}

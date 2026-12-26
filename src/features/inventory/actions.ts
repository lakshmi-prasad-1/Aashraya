"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { dbError } from "@/lib/db-error";
import type { FormState } from "@/app/login/actions";
import { uuid } from "@/lib/validation";

const CONDITIONS = ["good", "working", "needs_repair", "damaged", "missing"] as const;

const addSchema = z.object({
  buildingId: uuid,
  location: z.string().regex(/^(building|(floor|room|area):[0-9a-f-]{36})$/, "Choose where the item is"),
  itemName: z.string().trim().min(1, "Enter the item name").max(60),
  quantity: z.coerce.number().int().min(0, "Quantity can't be negative").max(100000),
  condition: z.enum(CONDITIONS),
  notes: z.string().trim().max(300).optional().transform((v) => v || null),
  serialNo: z.string().trim().max(60).optional().transform((v) => v || null),
  warrantyUntil: z.string().optional().transform((v) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null)),
});

export async function addInventoryItem(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = String(formData.get("slug"));
  const parsed = addSchema.safeParse({
    buildingId: formData.get("buildingId"),
    location: formData.get("location"),
    itemName: formData.get("itemName"),
    quantity: formData.get("quantity"),
    condition: formData.get("condition"),
    notes: formData.get("notes") ?? "",
    serialNo: formData.get("serialNo") ?? "",
    warrantyUntil: formData.get("warrantyUntil") ?? "",
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const v = parsed.data;

  const supabase = await createClient();
  const { data: building } = await supabase.from("buildings").select("id, organization_id").eq("id", v.buildingId).maybeSingle();
  if (!building) return { error: "Building not found" };

  // find the item type in the owner's catalogue, or add it
  const { data: existing } = await supabase
    .from("catalog_items").select("id")
    .eq("organization_id", building.organization_id).eq("kind", "item_type").is("archived_at", null)
    .ilike("name", v.itemName.replace(/[%_]/g, (m) => `\\${m}`)).maybeSingle();
  let typeId = existing?.id as string | undefined;
  if (!typeId) {
    const { data: created, error } = await supabase
      .from("catalog_items").insert({ organization_id: building.organization_id, kind: "item_type", name: v.itemName })
      .select("id").single();
    if (error || !created) return { error: "That item type isn't in your list yet, and you can't add new types. Ask an owner or manager." };
    typeId = created.id;
  }

  const [kind, id] = v.location.split(":");
  const { error } = await supabase.from("inventory_items").insert({
    organization_id: building.organization_id,
    building_id: building.id,
    floor_id: kind === "floor" ? id : null,
    room_id: kind === "room" ? id : null,
    area_id: kind === "area" ? id : null,
    item_type_id: typeId,
    quantity: v.quantity,
    condition: v.condition,
    notes: v.notes,
    serial_no: v.serialNo,
    warranty_until: v.warrantyUntil,
  });
  if (error) return { error: dbError(error) };

  revalidatePath(`/o/${slug}/buildings/${v.buildingId}/inventory`);
  return { success: "Item added" };
}

export async function updateInventoryItem(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = String(formData.get("slug"));
  const parsed = z
    .object({ itemId: uuid, buildingId: uuid, quantity: z.coerce.number().int().min(0).max(100000), condition: z.enum(CONDITIONS) })
    .safeParse({ itemId: formData.get("itemId"), buildingId: formData.get("buildingId"), quantity: formData.get("quantity"), condition: formData.get("condition") });
  if (!parsed.success) return { error: "Check the quantity and condition" };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("inventory_items").update({ quantity: parsed.data.quantity, condition: parsed.data.condition })
    .eq("id", parsed.data.itemId).is("archived_at", null).select("id");
  if (error) return { error: dbError(error) };
  if (!data?.length) return { error: "Not found, or you don't have permission." };
  revalidatePath(`/o/${slug}/buildings/${parsed.data.buildingId}/inventory`);
  return { success: "Saved" };
}

export async function archiveInventoryItem(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const slug = String(formData.get("slug"));
  const itemId = uuid.safeParse(formData.get("itemId"));
  const buildingId = uuid.safeParse(formData.get("buildingId"));
  if (!itemId.success || !buildingId.success) return { error: "Invalid item" };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("inventory_items").update({ archived_at: new Date().toISOString() })
    .eq("id", itemId.data).is("archived_at", null).select("id");
  if (error) return { error: dbError(error) };
  if (!data?.length) return { error: "Not found, or you don't have permission." };
  revalidatePath(`/o/${slug}/buildings/${buildingId.data}/inventory`);
  return { success: "Removed (history kept)" };
}

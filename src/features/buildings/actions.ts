"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import type { FormState } from "@/app/login/actions";
import { dbError } from "@/lib/db-error";
import { uuid } from "@/lib/validation";
import { findDuplicate, layoutSchema, nextBedLabels, nextRoomLabels, LIMITS, type BedStyle } from "./layout";

const name = z.string().trim().min(1, "Name can't be empty").max(LIMITS.label, `Name can be at most ${LIMITS.label} characters`);
const optionalText = z.string().trim().max(300).optional().transform((v) => v || null);
const bedStyle = z.enum(["letters", "numbers"]).default("letters");

async function ctx() {
  await requireUser();
  return createClient();
}

function done(slug: string): FormState {
  revalidatePath(`/o/${slug}`, "layout");
  return { success: "Saved" };
}

// ---------------------------------------------------------------------------------------------------------------
// Create a building from the rough-layout wizard (one database transaction)
// ---------------------------------------------------------------------------------------------------------------
export async function createBuilding(_prev: FormState, formData: FormData): Promise<FormState> {
  const supabase = await ctx();

  const slugParsed = z.string().min(1).safeParse(formData.get("slug"));
  if (!slugParsed.success) return { error: "Invalid request" };
  const slug = slugParsed.data;
  const meta = z
    .object({ name, code: z.string().trim().max(20).optional(), address: optionalText })
    .safeParse({ name: formData.get("name"), code: formData.get("code") ?? "", address: formData.get("address") ?? "" });
  if (!meta.success) return { error: meta.error.issues[0].message };

  let rawLayout: unknown;
  try {
    rawLayout = JSON.parse(String(formData.get("layout") ?? "{}"));
  } catch {
    return { error: "The layout could not be read. Please try again." };
  }
  const layout = layoutSchema.safeParse(rawLayout);
  if (!layout.success) return { error: layout.error.issues[0].message };
  const dup = findDuplicate(layout.data);
  if (dup) return { error: dup };

  const { data: org } = await supabase.from("organizations").select("id").eq("slug", slug).maybeSingle();
  if (!org) return { error: "Organization not found" };

  const { data: buildingId, error } = await supabase.rpc("create_building_with_layout", {
    p_org: org.id,
    p_name: meta.data.name,
    p_code: meta.data.code ?? "",
    p_address: meta.data.address ?? "",
    p_layout: layout.data,
  });
  if (error || !buildingId) {
    // The only unique name at building level is the building's own name.
    if (error?.code === "23505" && /buildings_org_name_key/.test(error.message)) {
      return { error: "You already have a building with that name." };
    }
    return { error: error ? dbError(error) : "Could not create the building" };
  }

  revalidatePath(`/o/${slug}`, "layout");
  redirect(`/o/${slug}/buildings/${buildingId}`);
}

// ---------------------------------------------------------------------------------------------------------------
// Building
// ---------------------------------------------------------------------------------------------------------------
export async function updateBuilding(_prev: FormState, formData: FormData): Promise<FormState> {
  const supabase = await ctx();
  const slug = String(formData.get("slug"));
  const id = uuid.safeParse(formData.get("buildingId"));
  const meta = z
    .object({ name, code: z.string().trim().max(20).optional(), address: optionalText, notes: optionalText })
    .safeParse({ name: formData.get("name"), code: formData.get("code") ?? "", address: formData.get("address") ?? "", notes: formData.get("notes") ?? "" });
  if (!id.success) return { error: "Invalid building" };
  if (!meta.success) return { error: meta.error.issues[0].message };

  const { data, error } = await supabase
    .from("buildings")
    .update({ name: meta.data.name, code: meta.data.code || null, address: meta.data.address, notes: meta.data.notes })
    .eq("id", id.data)
    .select("id");
  if (error) return { error: dbError(error) };
  if (!data?.length) return { error: "Not found, or you don't have permission." };
  return done(slug);
}

export async function archiveBuilding(_prev: FormState, formData: FormData): Promise<FormState> {
  const supabase = await ctx();
  const slug = String(formData.get("slug"));
  const id = uuid.safeParse(formData.get("buildingId"));
  if (!id.success) return { error: "Invalid building" };

  // One database call archives the beds, rooms, areas, floors and the building together, or none of them. It refuses
  // while residents are still staying there, so a building can never be removed from under people who live in it.
  const { error } = await supabase.rpc("archive_building", { p_building: id.data });
  if (error) return { error: error.code === "23503" ? "This building is already archived." : dbError(error) };
  revalidatePath(`/o/${slug}`, "layout");
  redirect(`/o/${slug}`);
}

// ---------------------------------------------------------------------------------------------------------------
// Floors
// ---------------------------------------------------------------------------------------------------------------
export async function addFloor(_prev: FormState, formData: FormData): Promise<FormState> {
  const supabase = await ctx();
  const slug = String(formData.get("slug"));
  const buildingId = uuid.safeParse(formData.get("buildingId"));
  const label = name.safeParse(formData.get("label"));
  if (!buildingId.success) return { error: "Invalid building" };
  if (!label.success) return { error: label.error.issues[0].message };

  const { error } = await supabase.rpc("add_layout_to_building", {
    p_building: buildingId.data,
    p_layout: { floors: [{ label: label.data, rooms: [] }] },
  });
  if (error) return { error: dbError(error) };
  return done(slug);
}

export async function renameFloor(_prev: FormState, formData: FormData): Promise<FormState> {
  const supabase = await ctx();
  const slug = String(formData.get("slug"));
  const id = uuid.safeParse(formData.get("floorId"));
  const label = name.safeParse(formData.get("label"));
  if (!id.success) return { error: "Invalid floor" };
  if (!label.success) return { error: label.error.issues[0].message };

  const { data, error } = await supabase.from("floors").update({ label: label.data }).eq("id", id.data).select("id");
  if (error) return { error: dbError(error) };
  if (!data?.length) return { error: "Not found, or you don't have permission." };
  return done(slug);
}

export async function archiveFloor(_prev: FormState, formData: FormData): Promise<FormState> {
  return archive("floors", formData);
}

// ---------------------------------------------------------------------------------------------------------------
// Rooms
// ---------------------------------------------------------------------------------------------------------------
const roomsInput = z.object({
  floorId: uuid,
  count: z.coerce.number().int().min(1, "Add at least 1 room").max(50, "Add at most 50 rooms at a time"),
  beds: z.coerce.number().int().min(0).max(LIMITS.bedsPerRoom),
  categoryId: z.string().uuid().nullable(),
  bedStyle,
});

export async function addRooms(_prev: FormState, formData: FormData): Promise<FormState> {
  const supabase = await ctx();
  const slug = String(formData.get("slug"));
  const parsed = roomsInput.safeParse({
    floorId: formData.get("floorId"),
    count: formData.get("count"),
    beds: formData.get("beds"),
    categoryId: formData.get("categoryId") || null,
    bedStyle: formData.get("bedStyle") || "letters",
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { floorId, count, beds, categoryId } = parsed.data;

  // Continue the numbering of whatever already exists on this floor.
  const { data: floor } = await supabase.from("floors").select("id, building_id, sort_order").eq("id", floorId).maybeSingle();
  if (!floor) return { error: "Floor not found" };
  const { data: floorsInBuilding } = await supabase
    .from("floors").select("id").eq("building_id", floor.building_id).is("archived_at", null).order("sort_order");
  const floorIndex = Math.max(0, (floorsInBuilding ?? []).findIndex((f) => f.id === floorId));
  const { data: existing } = await supabase
    .from("rooms").select("label").eq("building_id", floor.building_id).is("archived_at", null);

  const labels = nextRoomLabels((existing ?? []).map((r) => r.label), floorIndex, count);
  const bedLabelList = nextBedLabels([], beds, parsed.data.bedStyle as BedStyle);

  const { error } = await supabase.rpc("add_rooms_to_floor", {
    p_floor: floorId,
    p_rooms: labels.map((label) => ({ label, category_id: categoryId, beds: bedLabelList })),
  });
  if (error) return { error: dbError(error) };
  return done(slug);
}

export async function updateRoom(_prev: FormState, formData: FormData): Promise<FormState> {
  const supabase = await ctx();
  const slug = String(formData.get("slug"));
  const id = uuid.safeParse(formData.get("roomId"));
  const label = name.safeParse(formData.get("label"));
  const categoryId = z.string().uuid().nullable().safeParse(formData.get("categoryId") || null);
  if (!id.success) return { error: "Invalid room" };
  if (!label.success) return { error: label.error.issues[0].message };
  if (!categoryId.success) return { error: "Invalid category" };

  const { data, error } = await supabase
    .from("rooms").update({ label: label.data, category_id: categoryId.data }).eq("id", id.data).select("id");
  if (error) return { error: dbError(error) };
  if (!data?.length) return { error: "Not found, or you don't have permission." };
  return done(slug);
}

export async function archiveRoom(_prev: FormState, formData: FormData): Promise<FormState> {
  return archive("rooms", formData);
}

// ---------------------------------------------------------------------------------------------------------------
// Beds
// ---------------------------------------------------------------------------------------------------------------
export async function addBeds(_prev: FormState, formData: FormData): Promise<FormState> {
  const supabase = await ctx();
  const slug = String(formData.get("slug"));
  const parsed = z
    .object({ roomId: uuid, count: z.coerce.number().int().min(1).max(20, "Add at most 20 beds at a time"), bedStyle })
    .safeParse({ roomId: formData.get("roomId"), count: formData.get("count"), bedStyle: formData.get("bedStyle") || "letters" });
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const { data: room } = await supabase
    .from("rooms").select("id, organization_id, building_id").eq("id", parsed.data.roomId).maybeSingle();
  if (!room) return { error: "Room not found" };
  const { data: existing } = await supabase
    .from("beds").select("label").eq("room_id", room.id).is("archived_at", null);
  if ((existing?.length ?? 0) + parsed.data.count > LIMITS.bedsPerRoom) {
    return { error: `A room can have at most ${LIMITS.bedsPerRoom} beds` };
  }

  const labels = nextBedLabels((existing ?? []).map((b) => b.label), parsed.data.count, parsed.data.bedStyle);
  const { error } = await supabase.from("beds").insert(
    labels.map((label) => ({ organization_id: room.organization_id, building_id: room.building_id, room_id: room.id, label })),
  );
  if (error) return { error: dbError(error) };
  return done(slug);
}

export async function updateBed(_prev: FormState, formData: FormData): Promise<FormState> {
  const supabase = await ctx();
  const slug = String(formData.get("slug"));
  const parsed = z
    .object({ bedId: uuid, label: name, status: z.enum(["active", "maintenance", "blocked"]) })
    .safeParse({ bedId: formData.get("bedId"), label: formData.get("label"), status: formData.get("status") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const { data, error } = await supabase
    .from("beds").update({ label: parsed.data.label, status: parsed.data.status }).eq("id", parsed.data.bedId).select("id");
  if (error) return { error: dbError(error) };
  if (!data?.length) return { error: "Not found, or you don't have permission." };
  return done(slug);
}

export async function archiveBed(_prev: FormState, formData: FormData): Promise<FormState> {
  return archive("beds", formData);
}

// ---------------------------------------------------------------------------------------------------------------
// Areas (washroom, kitchen, dining hall ...)
// ---------------------------------------------------------------------------------------------------------------
export async function addArea(_prev: FormState, formData: FormData): Promise<FormState> {
  const supabase = await ctx();
  const slug = String(formData.get("slug"));
  const parsed = z
    .object({
      buildingId: uuid,
      floorId: z.string().uuid().nullable(),
      name,
      areaTypeId: z.string().uuid().nullable(),
    })
    .safeParse({
      buildingId: formData.get("buildingId"),
      floorId: formData.get("floorId") || null,
      name: formData.get("name"),
      areaTypeId: formData.get("areaTypeId") || null,
    });
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const { data: building } = await supabase
    .from("buildings").select("id, organization_id").eq("id", parsed.data.buildingId).maybeSingle();
  if (!building) return { error: "Building not found" };

  const { error } = await supabase.from("areas").insert({
    organization_id: building.organization_id,
    building_id: building.id,
    floor_id: parsed.data.floorId,
    name: parsed.data.name,
    area_type_id: parsed.data.areaTypeId,
  });
  if (error) return { error: dbError(error) };
  return done(slug);
}

export async function archiveArea(_prev: FormState, formData: FormData): Promise<FormState> {
  return archive("areas", formData);
}

// ---------------------------------------------------------------------------------------------------------------
async function archive(table: "floors" | "rooms" | "beds" | "areas", formData: FormData): Promise<FormState> {
  const supabase = await ctx();
  const slug = String(formData.get("slug"));
  const id = uuid.safeParse(formData.get("id"));
  if (!id.success) return { error: "Invalid item" };

  const { data, error } = await supabase
    .from(table)
    .update({ archived_at: new Date().toISOString() })
    .eq("id", id.data)
    .is("archived_at", null)
    .select("id");
  if (error) return { error: dbError(error) };
  if (!data?.length) return { error: "Not found, or you don't have permission." };
  return done(slug);
}

import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import {
  addArea, addBeds, addFloor, addRooms, archiveArea, archiveBed, archiveBuilding, archiveFloor, archiveRoom,
  renameFloor, updateBed, updateBuilding, updateRoom,
} from "@/features/buildings/actions";
import { ActionForm, Field, Select, SmallButton, SubmitButton } from "@/components/ui";

const STATUS_STYLE: Record<string, string> = {
  active: "border-green-300 bg-green-50 text-green-800",
  maintenance: "border-amber-300 bg-amber-50 text-amber-800",
  blocked: "border-red-300 bg-red-50 text-red-800",
};

export default async function BuildingPage({ params }: { params: Promise<{ slug: string; buildingId: string }> }) {
  const { slug, buildingId } = await params;
  if (!z.string().uuid().safeParse(buildingId).success) notFound();
  const { org, can } = await getOrgContext(slug);
  const canManage = await can("buildings.manage");
  const supabase = await createClient();

  const { data: building } = await supabase
    .from("buildings").select("*").eq("id", buildingId).eq("organization_id", org.id).is("archived_at", null).maybeSingle();
  if (!building) notFound();

  const [floorsRes, roomsRes, bedsRes, areasRes, catsRes, occupancyRes] = await Promise.all([
    supabase.from("floors").select("id, label, sort_order").eq("building_id", buildingId).is("archived_at", null).order("sort_order"),
    supabase.from("rooms").select("id, floor_id, label, category_id").eq("building_id", buildingId).is("archived_at", null).order("label"),
    supabase.from("beds").select("id, room_id, label, status").eq("building_id", buildingId).is("archived_at", null).order("label"),
    supabase.from("areas").select("id, floor_id, name, area_type_id").eq("building_id", buildingId).is("archived_at", null).order("name"),
    supabase.from("catalog_items").select("id, kind, name").eq("organization_id", org.id).is("archived_at", null).order("sort_order"),
    supabase.from("bed_directory").select("bed_id, resident_id, resident_name").eq("building_id", buildingId).not("resident_id", "is", null),
  ]);
  const occupant = new Map((occupancyRes.data ?? []).map((o) => [o.bed_id, o]));

  const floors = floorsRes.data ?? [];
  const rooms = roomsRes.data ?? [];
  const beds = bedsRes.data ?? [];
  const areas = areasRes.data ?? [];
  const categories = (catsRes.data ?? []).filter((c) => c.kind === "room_category");
  const areaTypes = (catsRes.data ?? []).filter((c) => c.kind === "area_type");
  const catName = new Map((catsRes.data ?? []).map((c) => [c.id, c.name]));

  const hidden = { slug };
  const usableBeds = beds.filter((b) => b.status === "active").length;

  return (
    <>
      <Link href={`/o/${slug}`} className="text-sm text-blue-700 hover:underline">← All buildings</Link>
      <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{building.name} {building.code ? <span className="text-base text-zinc-500">({building.code})</span> : null}</h1>
          {building.address ? <p className="text-sm text-zinc-500">{building.address}</p> : null}
          <p className="mt-1 text-sm text-zinc-700">
            <b>{floors.length}</b> floors · <b>{rooms.length}</b> rooms · <b>{beds.length}</b> beds ({usableBeds} usable)
          </p>
          <Link href={`/o/${slug}/buildings/${buildingId}/inventory`} className="mt-1 inline-block text-sm text-blue-700 hover:underline">
            Inventory (fans, lights, furniture …) →
          </Link>
        </div>
        {canManage ? (
          <details className="rounded-xl border border-zinc-200 bg-white shadow-card p-3 text-sm">
            <summary className="cursor-pointer font-medium">Edit building</summary>
            <ActionForm action={updateBuilding} hidden={{ slug, buildingId }} className="mt-3 w-72 space-y-3">
              <Field label="Name" name="name" defaultValue={building.name} required />
              <Field label="Code" name="code" defaultValue={building.code ?? ""} />
              <Field label="Address" name="address" defaultValue={building.address ?? ""} />
              <Field label="Notes" name="notes" defaultValue={building.notes ?? ""} />
              <SubmitButton>Save</SubmitButton>
            </ActionForm>
            <ActionForm action={archiveBuilding} hidden={{ slug, buildingId }} className="mt-3 border-t pt-3">
              <SmallButton danger confirm={`Archive "${building.name}"? You must archive all its floors first.`}>Archive building</SmallButton>
            </ActionForm>
          </details>
        ) : null}
      </div>

      <div className="mt-6 space-y-5">
        {floors.length === 0 ? (
          <p className="rounded-lg border border-dashed border-zinc-300 bg-white p-6 text-center text-sm text-zinc-500">No floors yet.</p>
        ) : null}

        {floors.map((floor) => {
          const floorRooms = rooms.filter((r) => r.floor_id === floor.id);
          const floorAreas = areas.filter((a) => a.floor_id === floor.id);
          const floorBeds = floorRooms.reduce((n, r) => n + beds.filter((b) => b.room_id === r.id).length, 0);
          return (
            <section key={floor.id} className="rounded-xl border border-zinc-200 bg-white shadow-card p-4">
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="text-lg font-medium">{floor.label}</h2>
                <span className="text-sm text-zinc-500">{floorRooms.length} rooms · {floorBeds} beds</span>
                {canManage ? (
                  <details className="ml-auto text-sm">
                    <summary className="cursor-pointer text-zinc-600">Edit floor</summary>
                    <div className="mt-2 space-y-2 rounded border border-zinc-200 p-3">
                      <ActionForm action={renameFloor} hidden={{ ...hidden, floorId: floor.id }} className="flex items-end gap-2">
                        <Field label="Floor name" name="label" defaultValue={floor.label} required />
                        <SubmitButton>Rename</SubmitButton>
                      </ActionForm>
                      <ActionForm action={archiveFloor} hidden={{ ...hidden, id: floor.id }}>
                        <SmallButton danger confirm={`Archive "${floor.label}"? Its rooms must be archived first.`}>Archive floor</SmallButton>
                      </ActionForm>
                    </div>
                  </details>
                ) : null}
              </div>

              <div className="mt-3 grid gap-3 md:grid-cols-2">
                {floorRooms.map((room) => {
                  const roomBeds = beds.filter((b) => b.room_id === room.id);
                  return (
                    <div key={room.id} className="rounded border border-zinc-200 p-3">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <span className="font-medium">Room {room.label}</span>
                          <span className="ml-2 text-xs text-zinc-500">
                            {room.category_id ? catName.get(room.category_id) : "No type"} · {roomBeds.length} beds
                          </span>
                        </div>
                        {canManage ? (
                          <details className="relative text-xs">
                            <summary className="cursor-pointer text-zinc-600">Edit</summary>
                            <div className="absolute z-10 mt-1 w-64 space-y-2 rounded border border-zinc-300 bg-white p-3 shadow">
                              <ActionForm action={updateRoom} hidden={{ ...hidden, roomId: room.id }}>
                                <Field label="Room name" name="label" defaultValue={room.label} required />
                                <Select label="Type" name="categoryId" defaultValue={room.category_id ?? ""}>
                                  <option value="">No type</option>
                                  {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                                </Select>
                                <SubmitButton>Save</SubmitButton>
                              </ActionForm>
                              <ActionForm action={archiveRoom} hidden={{ ...hidden, id: room.id }}>
                                <SmallButton danger confirm={`Archive room ${room.label}? Its beds must be archived first.`}>Archive room</SmallButton>
                              </ActionForm>
                            </div>
                          </details>
                        ) : null}
                      </div>

                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {roomBeds.length === 0 ? <span className="text-xs text-zinc-400">No beds</span> : null}
                        {roomBeds.map((bed) => (
                          <details key={bed.id} className="relative">
                            <summary className={`cursor-pointer list-none rounded border px-2 py-0.5 text-xs ${STATUS_STYLE[bed.status] ?? ""}`}>
                              {bed.label}{bed.status !== "active" ? ` · ${bed.status}` : ""}
                              {occupant.get(bed.id) ? <b className="ml-1 text-blue-800">· {occupant.get(bed.id)!.resident_name}</b> : null}
                            </summary>
                            {canManage ? (
                              <div className="absolute z-10 mt-1 w-56 space-y-2 rounded border border-zinc-300 bg-white p-3 text-sm shadow">
                                <ActionForm action={updateBed} hidden={{ ...hidden, bedId: bed.id }}>
                                  <Field label="Bed name" name="label" defaultValue={bed.label} required />
                                  <Select label="Status" name="status" defaultValue={bed.status}>
                                    <option value="active">Active</option>
                                    <option value="maintenance">Under maintenance</option>
                                    <option value="blocked">Blocked</option>
                                  </Select>
                                  <SubmitButton>Save</SubmitButton>
                                </ActionForm>
                                <ActionForm action={archiveBed} hidden={{ ...hidden, id: bed.id }}>
                                  <SmallButton danger confirm={`Remove bed ${bed.label}?`}>Remove bed</SmallButton>
                                </ActionForm>
                              </div>
                            ) : null}
                          </details>
                        ))}
                        {canManage ? (
                          <ActionForm action={addBeds} hidden={{ ...hidden, roomId: room.id, count: "1" }} className="inline">
                            <SmallButton>+ bed</SmallButton>
                          </ActionForm>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>

              {floorAreas.length > 0 ? (
                <div className="mt-3 flex flex-wrap gap-2 text-sm">
                  {floorAreas.map((a) => (
                    <span key={a.id} className="inline-flex items-center gap-1 rounded-full bg-zinc-100 px-3 py-1">
                      {a.name}{a.area_type_id ? <span className="text-xs text-zinc-500">({catName.get(a.area_type_id)})</span> : null}
                      {canManage ? (
                        <ActionForm action={archiveArea} hidden={{ ...hidden, id: a.id }} className="inline">
                          <SmallButton confirm={`Remove ${a.name}?`}>✕</SmallButton>
                        </ActionForm>
                      ) : null}
                    </span>
                  ))}
                </div>
              ) : null}

              {canManage ? (
                <details className="mt-3 text-sm">
                  <summary className="cursor-pointer text-blue-700">+ Add rooms or an area to this floor</summary>
                  <div className="mt-2 grid gap-4 md:grid-cols-2">
                    <ActionForm action={addRooms} hidden={{ ...hidden, floorId: floor.id }} className="space-y-2 rounded border border-zinc-200 p-3">
                      <p className="font-medium">Add rooms</p>
                      <div className="grid grid-cols-2 gap-2">
                        <Field label="How many rooms" name="count" type="number" min={1} max={50} defaultValue={1} required />
                        <Field label="Beds in each" name="beds" type="number" min={0} max={100} defaultValue={2} required />
                      </div>
                      <Select label="Room type" name="categoryId" defaultValue="">
                        <option value="">No type</option>
                        {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                      </Select>
                      <SubmitButton>Add rooms</SubmitButton>
                    </ActionForm>
                    <ActionForm action={addArea} hidden={{ ...hidden, buildingId, floorId: floor.id }} className="space-y-2 rounded border border-zinc-200 p-3">
                      <p className="font-medium">Add an area (washroom, kitchen …)</p>
                      <Field label="Name" name="name" required placeholder="e.g. Washroom 1" />
                      <Select label="Type" name="areaTypeId" defaultValue="">
                        <option value="">No type</option>
                        {areaTypes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                      </Select>
                      <SubmitButton>Add area</SubmitButton>
                    </ActionForm>
                  </div>
                </details>
              ) : null}
            </section>
          );
        })}

        <section className="rounded-xl border border-zinc-200 bg-white shadow-card p-4">
          <h2 className="text-base font-semibold">Building-wide areas</h2>
          <div className="mt-2 flex flex-wrap gap-2 text-sm">
            {areas.filter((a) => a.floor_id === null).length === 0 ? <span className="text-zinc-400">None yet (kitchen, dining hall, parking …)</span> : null}
            {areas.filter((a) => a.floor_id === null).map((a) => (
              <span key={a.id} className="inline-flex items-center gap-1 rounded-full bg-zinc-100 px-3 py-1">
                {a.name}{a.area_type_id ? <span className="text-xs text-zinc-500">({catName.get(a.area_type_id)})</span> : null}
                {canManage ? (
                  <ActionForm action={archiveArea} hidden={{ ...hidden, id: a.id }} className="inline">
                    <SmallButton confirm={`Remove ${a.name}?`}>✕</SmallButton>
                  </ActionForm>
                ) : null}
              </span>
            ))}
          </div>
          {canManage ? (
            <ActionForm action={addArea} hidden={{ ...hidden, buildingId }} className="mt-3 flex flex-wrap items-end gap-2">
              <Field label="Name" name="name" required placeholder="e.g. Dining hall" />
              <Select label="Type" name="areaTypeId" defaultValue="">
                <option value="">No type</option>
                {areaTypes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
              <SubmitButton>Add area</SubmitButton>
            </ActionForm>
          ) : null}
        </section>

        {canManage ? (
          <section className="rounded-xl border border-zinc-200 bg-white shadow-card p-4">
            <h2 className="mb-2 text-base font-semibold">Add a floor</h2>
            <ActionForm action={addFloor} hidden={{ ...hidden, buildingId }} className="flex flex-wrap items-end gap-2">
              <Field label="Floor name" name="label" required placeholder="e.g. Terrace, Basement, Block B 1st floor" />
              <SubmitButton>Add floor</SubmitButton>
            </ActionForm>
          </section>
        ) : null}
      </div>
    </>
  );
}

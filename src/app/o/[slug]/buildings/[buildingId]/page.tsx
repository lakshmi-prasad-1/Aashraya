import { notFound } from "next/navigation";
import { z } from "zod";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import {
  addArea, addBeds, addFloor, addRooms, archiveArea, archiveBed, archiveBuilding, archiveFloor, archiveRoom,
  renameFloor, updateBed, updateBuilding, updateRoom,
} from "@/features/buildings/actions";
import { ActionForm, Field, Select, SmallButton, SubmitButton } from "@/components/ui";
import { ButtonLink, Card, EmptyState, PageHeader } from "@/components/kit";
import { Disclosure } from "@/components/disclosure";
import { BED_STATE_LABEL, BED_STATE_TONE } from "@/lib/status";

export const metadata = { title: "Building" };

/** The API returns at most 1000 rows per request, so lists that can be longer are read in pages of this size. */
const CHUNK = 1000;
/** From this many floors on, each floor starts collapsed so a large building stays easy to scroll. */
const COLLAPSE_AFTER = 3;

/** Reads every row of a query by walking `.range()` pages. Pass a function that builds the query for one page. */
async function allRows<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<{ rows: T[]; failed: boolean }> {
  const rows: T[] = [];
  for (let from = 0; ; from += CHUNK) {
    const { data, error } = await page(from, from + CHUNK - 1);
    if (error) {
      console.error("building page: could not read a page of rows", error);
      return { rows, failed: true };
    }
    rows.push(...(data ?? []));
    if ((data?.length ?? 0) < CHUNK) return { rows, failed: false };
  }
}

const collator = new Intl.Collator("en", { numeric: true });
const byLabel = <T extends { label: string }>(a: T, b: T) => collator.compare(a.label, b.label);

/** Solid = someone is in the bed, outline = free, dashed = not usable. The second line of text says it too, so colour is never the only signal. */
const TILE_BY_TONE: Record<string, string> = {
  brand: "border-zinc-800 bg-zinc-800 text-white",
  neutral: "border-zinc-300 bg-white text-zinc-800",
  warn: "border-dashed border-amber-500 bg-amber-50 text-amber-900",
};

type RoomRow = { id: string; floor_id: string; label: string; category_id: string | null };
type BedRow = { bed_id: string; room_id: string; floor_id: string; bed_label: string; bed_status: string; resident_name: string | null };

export default async function BuildingPage({ params }: { params: Promise<{ slug: string; buildingId: string }> }) {
  const { slug, buildingId } = await params;
  if (!z.string().uuid().safeParse(buildingId).success) notFound();
  const { org, can } = await getOrgContext(slug);
  const canManage = await can("buildings.manage");
  const supabase = await createClient();

  const [buildingRes, statsRes, occRes, floorsRes, areasRes, catsRes, roomsAll, bedsAll] = await Promise.all([
    supabase.from("buildings").select("id, name, code, address, notes").eq("id", buildingId).eq("organization_id", org.id).is("archived_at", null).maybeSingle(),
    supabase.from("building_stats").select("floors, rooms, beds, usable_beds").eq("building_id", buildingId).maybeSingle(),
    supabase.from("building_occupancy").select("occupied_beds").eq("building_id", buildingId).maybeSingle(),
    supabase.from("floors").select("id, label, sort_order").eq("building_id", buildingId).is("archived_at", null).order("sort_order"),
    supabase.from("areas").select("id, floor_id, name, area_type_id").eq("building_id", buildingId).is("archived_at", null).order("name"),
    supabase.from("catalog_items").select("id, kind, name").eq("organization_id", org.id).is("archived_at", null).order("sort_order"),
    allRows<RoomRow>((from, to) => supabase.from("rooms").select("id, floor_id, label, category_id").eq("building_id", buildingId).is("archived_at", null).order("id").range(from, to)),
    // bed_directory already carries the room, the floor and who sleeps in the bed, so one list covers beds and residents.
    allRows<BedRow>((from, to) => supabase.from("bed_directory").select("bed_id, room_id, floor_id, bed_label, bed_status, resident_name").eq("building_id", buildingId).order("bed_id").range(from, to)),
  ]);
  const building = buildingRes.data;
  if (!building) notFound();

  const floors = floorsRes.data ?? [];
  const areas = areasRes.data ?? [];
  const categories = (catsRes.data ?? []).filter((c) => c.kind === "room_category");
  const areaTypes = (catsRes.data ?? []).filter((c) => c.kind === "area_type");
  const catName = new Map((catsRes.data ?? []).map((c) => [c.id, c.name]));
  const loadFailed = roomsAll.failed || bedsAll.failed || Boolean(floorsRes.error) || Boolean(areasRes.error);
  if (floorsRes.error || areasRes.error) console.error("building page: could not load floors or areas", floorsRes.error ?? areasRes.error);

  const roomsByFloor = new Map<string, (RoomRow & { beds: BedRow[] })[]>();
  const roomById = new Map<string, RoomRow & { beds: BedRow[] }>();
  for (const r of [...roomsAll.rows].sort(byLabel)) {
    const room = { ...r, beds: [] as BedRow[] };
    roomById.set(r.id, room);
    roomsByFloor.set(r.floor_id, [...(roomsByFloor.get(r.floor_id) ?? []), room]);
  }
  for (const b of [...bedsAll.rows].sort((a, b) => collator.compare(a.bed_label, b.bed_label))) roomById.get(b.room_id)?.beds.push(b);

  const hidden = { slug };
  const stats = statsRes.data;
  const summary = [
    `${stats?.floors ?? floors.length} floors`,
    `${stats?.rooms ?? roomsAll.rows.length} rooms`,
    `${stats?.beds ?? bedsAll.rows.length} beds (${stats?.usable_beds ?? 0} usable)`,
    `${Number(occRes.data?.occupied_beds ?? 0)} occupied`,
  ].join(" · ");

  function renderFloorBody(floor: (typeof floors)[number]) {
    const floorRooms = roomsByFloor.get(floor.id) ?? [];
    const floorAreas = areas.filter((a) => a.floor_id === floor.id);
    return (
      <>
        {canManage ? (
          <details className="mb-4 text-sm">
            <summary className="inline-flex min-h-10 items-center font-medium text-blue-700">Edit floor</summary>
            <div className="mt-2 space-y-3 rounded-lg border border-zinc-200 p-3 sm:max-w-md">
              <ActionForm action={renameFloor} hidden={{ ...hidden, floorId: floor.id }} className="space-y-2">
                <Field label="Floor name" name="label" defaultValue={floor.label} required />
                <SubmitButton>Rename</SubmitButton>
              </ActionForm>
              <ActionForm action={archiveFloor} hidden={{ ...hidden, id: floor.id }}>
                <SmallButton danger confirm={`Archive "${floor.label}"? Its rooms must be archived first.`}>Archive floor</SmallButton>
              </ActionForm>
            </div>
          </details>
        ) : null}

        {floorRooms.length === 0 ? <p className="text-sm text-zinc-600">No rooms on this floor yet.</p> : null}
        <div className="grid gap-3 md:grid-cols-2">
          {floorRooms.map((room) => (
            <div key={room.id} className="rounded-lg border border-zinc-200 p-3">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <span className="font-medium text-zinc-900">Room {room.label}</span>
                <span className="text-sm text-zinc-600">{room.category_id ? catName.get(room.category_id) : "No type"} · {room.beds.length} {room.beds.length === 1 ? "bed" : "beds"}</span>
              </div>

              <div className="mt-3 flex flex-wrap items-start gap-2">
                {room.beds.length === 0 ? <span className="text-sm text-zinc-600">No beds</span> : null}
                {room.beds.map((bed) => {
                  const state = bed.resident_name ? "occupied" : bed.bed_status === "active" ? "vacant" : bed.bed_status;
                  const tone = BED_STATE_TONE[state] ?? "neutral";
                  const tile = `flex min-h-12 w-fit min-w-20 max-w-44 flex-col justify-center rounded-lg border px-3 py-1.5 text-left ${TILE_BY_TONE[tone] ?? TILE_BY_TONE.neutral} ${state === "blocked" ? "border-dashed" : ""}`;
                  const text = (
                    <>
                      <span className="text-sm font-semibold leading-tight">{bed.bed_label}</span>
                      <span className="truncate text-xs leading-tight">{bed.resident_name ?? BED_STATE_LABEL[state] ?? state}</span>
                    </>
                  );
                  if (!canManage) return <div key={bed.bed_id} className={tile}>{text}</div>;
                  return (
                    <details key={bed.bed_id} className="open:basis-full">
                      <summary className={`${tile} list-none [&::-webkit-details-marker]:hidden`}>{text}</summary>
                      <div className="mt-2 space-y-3 rounded-lg border border-zinc-200 bg-white p-3 text-sm sm:max-w-xs">
                        <ActionForm action={updateBed} hidden={{ ...hidden, bedId: bed.bed_id }}>
                          <Field label="Bed name" name="label" defaultValue={bed.bed_label} required />
                          <Select label="Status" name="status" defaultValue={bed.bed_status}>
                            <option value="active">Active</option>
                            <option value="maintenance">Under maintenance</option>
                            <option value="blocked">Blocked</option>
                          </Select>
                          <SubmitButton>Save</SubmitButton>
                        </ActionForm>
                        <ActionForm action={archiveBed} hidden={{ ...hidden, id: bed.bed_id }}>
                          <SmallButton danger confirm={`Remove bed ${bed.bed_label}?`}>Remove bed</SmallButton>
                        </ActionForm>
                      </div>
                    </details>
                  );
                })}
                {canManage ? (
                  <ActionForm action={addBeds} hidden={{ ...hidden, roomId: room.id, count: "1" }} className="inline">
                    <SmallButton>Add bed</SmallButton>
                  </ActionForm>
                ) : null}
              </div>

              {canManage ? (
                <details className="mt-2 text-sm">
                  <summary className="inline-flex min-h-10 items-center font-medium text-blue-700">Edit room</summary>
                  <div className="mt-1 space-y-3 rounded-lg border border-zinc-200 p-3 sm:max-w-xs">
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
          ))}
        </div>

        {floorAreas.length > 0 ? renderAreaList(floorAreas) : null}

        {canManage ? (
          <details className="mt-4 text-sm">
            <summary className="inline-flex min-h-10 items-center font-medium text-blue-700">Add rooms or an area to this floor</summary>
            <div className="mt-2 grid gap-4 md:grid-cols-2">
              <ActionForm action={addRooms} hidden={{ ...hidden, floorId: floor.id }} className="space-y-3 rounded-lg border border-zinc-200 p-3">
                <p className="font-medium text-zinc-900">Add rooms</p>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="How many rooms" name="count" type="number" min={1} max={50} defaultValue={1} required />
                  <Field label="Beds in each" name="beds" type="number" min={0} max={100} defaultValue={2} required />
                </div>
                <Select label="Room type" name="categoryId" defaultValue="">
                  <option value="">No type</option>
                  {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select>
                <SubmitButton>Add rooms</SubmitButton>
              </ActionForm>
              <ActionForm action={addArea} hidden={{ ...hidden, buildingId, floorId: floor.id }} className="space-y-3 rounded-lg border border-zinc-200 p-3">
                <p className="font-medium text-zinc-900">Add an area (washroom, kitchen)</p>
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
      </>
    );
  }

  function renderAreaList(items: typeof areas) {
    return (
      <ul className="mt-4 flex flex-wrap gap-2 text-sm">
        {items.map((a) => (
          <li key={a.id} className="flex min-h-10 items-center gap-2 rounded-lg border border-zinc-200 bg-zinc-50 pl-3">
            <span className="font-medium text-zinc-800">{a.name}</span>
            {a.area_type_id ? <span className="text-zinc-600">{catName.get(a.area_type_id)}</span> : null}
            {canManage ? (
              <ActionForm action={archiveArea} hidden={{ ...hidden, id: a.id }} className="inline">
                <SmallButton confirm={`Remove ${a.name}?`}>Remove<span className="sr-only"> {a.name}</span></SmallButton>
              </ActionForm>
            ) : <span className="pr-3" />}
          </li>
        ))}
      </ul>
    );
  }

  const roomCount = (floorId: string) => (roomsByFloor.get(floorId) ?? []).length;
  const bedCount = (floorId: string) => (roomsByFloor.get(floorId) ?? []).reduce((n, r) => n + r.beds.length, 0);
  const floorTitle = (f: (typeof floors)[number]) => `${f.label} · ${roomCount(f.id)} rooms · ${bedCount(f.id)} beds`;
  const wideAreas = areas.filter((a) => a.floor_id === null);

  return (
    <>
      <PageHeader
        back={{ href: `/o/${slug}`, label: "All buildings" }}
        title={building.name}
        subtitle={
          <>
            {[building.code, building.address].filter(Boolean).join(" · ") ? <span className="block">{[building.code, building.address].filter(Boolean).join(" · ")}</span> : null}
            <span className="block text-sm text-zinc-700">{summary}</span>
          </>
        }
        actions={<ButtonLink href={`/o/${slug}/buildings/${buildingId}/inventory`} variant="secondary">Inventory</ButtonLink>}
      />

      {loadFailed ? (
        <p role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800">Could not load all of this building. Please refresh.</p>
      ) : null}

      {canManage ? (
        <div className="mb-6">
          <Disclosure title="Edit building">
            <ActionForm action={updateBuilding} hidden={{ slug, buildingId }} className="max-w-md space-y-3">
              <Field label="Name" name="name" defaultValue={building.name} required />
              <Field label="Code" name="code" defaultValue={building.code ?? ""} optional />
              <Field label="Address" name="address" defaultValue={building.address ?? ""} optional />
              <Field label="Notes" name="notes" defaultValue={building.notes ?? ""} optional />
              <SubmitButton>Save</SubmitButton>
            </ActionForm>
            <ActionForm action={archiveBuilding} hidden={{ slug, buildingId }} className="mt-4 border-t border-zinc-100 pt-4">
              <SmallButton danger confirm={`Archive "${building.name}"? You must archive all its floors first.`}>Archive building</SmallButton>
            </ActionForm>
          </Disclosure>
        </div>
      ) : null}

      <div className="space-y-4">
        {floors.length === 0 ? <EmptyState icon="building" title="No floors yet">{canManage ? "Add a floor below, then add rooms to it." : "Ask the owner to add floors."}</EmptyState> : null}

        {floors.map((floor) =>
          floors.length > COLLAPSE_AFTER ? (
            <Disclosure key={floor.id} title={floorTitle(floor)}>
              {renderFloorBody(floor)}
            </Disclosure>
          ) : (
            <Card key={floor.id}>
              <h2 className="font-display text-xl font-medium text-zinc-900">{floor.label}</h2>
              <p className="mb-4 mt-1 text-sm text-zinc-600">{roomCount(floor.id)} rooms · {bedCount(floor.id)} beds</p>
              {renderFloorBody(floor)}
            </Card>
          ),
        )}

        <Card>
          <h2 className="font-display text-xl font-medium text-zinc-900">Building-wide areas</h2>
          {wideAreas.length === 0 ? <p className="mt-2 text-sm text-zinc-600">None yet. For example a kitchen, dining hall or parking.</p> : renderAreaList(wideAreas)}
          {canManage ? (
            <ActionForm action={addArea} hidden={{ ...hidden, buildingId }} className="mt-4 grid max-w-xl gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
              <Field label="Name" name="name" required placeholder="e.g. Dining hall" />
              <Select label="Type" name="areaTypeId" defaultValue="">
                <option value="">No type</option>
                {areaTypes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
              <SubmitButton>Add area</SubmitButton>
            </ActionForm>
          ) : null}
        </Card>

        {canManage ? (
          <Card>
            <h2 className="mb-3 font-display text-xl font-medium text-zinc-900">Add a floor</h2>
            <ActionForm action={addFloor} hidden={{ ...hidden, buildingId }} className="grid max-w-xl gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
              <Field label="Floor name" name="label" required placeholder="e.g. Terrace, Basement, Block B 1st floor" />
              <SubmitButton>Add floor</SubmitButton>
            </ActionForm>
          </Card>
        ) : null}
      </div>
    </>
  );
}

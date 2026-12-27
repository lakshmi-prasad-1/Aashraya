import { notFound } from "next/navigation";
import { z } from "zod";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { archiveBuilding, updateBuilding } from "@/features/buildings/actions";
import { AddBedButton, EditButton, FloorSection, LayoutEditor } from "@/features/buildings/layout-editor";
import type { BedStyle } from "@/features/buildings/layout";
import { ActionForm, Field, SmallButton, SubmitButton } from "@/components/ui";
import { ButtonLink, Card, EmptyState, PageHeader } from "@/components/kit";
import { Disclosure } from "@/components/disclosure";
import { Icon } from "@/components/icons";
import { LogoMark } from "@/components/logo-mark";
import { LogoSettings } from "@/features/branding/logo-settings";
import { logoSrc } from "@/lib/branding/logo-url";
import { formatDate } from "@/lib/format";
import { BED_STATE_LABEL } from "@/lib/status";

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

/** Solid = someone is in the bed, white = free, amber = under maintenance, grey = blocked. The text says it too, so colour is never the only signal. */
const TILE: Record<string, string> = {
  occupied: "border-zinc-800 bg-zinc-800 text-white",
  vacant: "border-zinc-300 bg-white text-zinc-800",
  maintenance: "border-amber-400 bg-amber-50 text-amber-900",
  blocked: "border-zinc-200 bg-zinc-100 text-zinc-600",
};
const TILE_HOVER: Record<string, string> = {
  occupied: "hover:bg-zinc-900",
  vacant: "hover:border-blue-600 hover:bg-blue-50",
  maintenance: "hover:border-amber-600",
  blocked: "hover:border-zinc-400",
};
const quietButton = "inline-flex min-h-11 shrink-0 items-center rounded-lg px-3 text-sm font-semibold text-blue-700 hover:bg-blue-50";
const dashedButton = "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-dashed border-zinc-300 px-4 text-sm font-semibold text-zinc-600 hover:border-blue-600 hover:bg-blue-50 hover:text-blue-700";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const bedState = (b: BedRow) => (b.resident_name ? "occupied" : b.bed_status === "active" ? "vacant" : b.bed_status);
/** "4 beds · 2 occupied · 1 vacant · 1 not in use" (zero counts after the first are left out). */
function bedSummary(beds: BedRow[]): string {
  const count = (state: string) => beds.filter((b) => bedState(b) === state).length;
  const occupied = count("occupied"), vacant = count("vacant"), other = beds.length - occupied - vacant;
  return [plural(beds.length, "bed"), occupied ? `${occupied} occupied` : "", vacant ? `${vacant} vacant` : "", other ? `${other} not in use` : ""].filter(Boolean).join(" · ");
}
/** New beds follow the names already in use: numbers after 1, 2, 3 and letters after A, B, C. */
const styleOf = (beds: BedRow[]): BedStyle => (beds.length > 0 && beds.every((b) => /^\d+$/.test(b.bed_label.trim())) ? "numbers" : "letters");

type RoomRow = { id: string; floor_id: string; label: string; category_id: string | null };
type BedRow = { bed_id: string; room_id: string; floor_id: string; bed_label: string; bed_status: string; resident_id: string | null; resident_name: string | null };

export default async function BuildingPage({ params }: { params: Promise<{ slug: string; buildingId: string }> }) {
  const { slug, buildingId } = await params;
  if (!z.string().uuid().safeParse(buildingId).success) notFound();
  const { org, can } = await getOrgContext(slug);
  const canManage = await can("buildings.manage");
  const supabase = await createClient();

  const [buildingRes, statsRes, occRes, floorsRes, areasRes, catsRes, roomsAll, bedsAll, heldRes] = await Promise.all([
    supabase.from("buildings").select("id, name, code, address, notes, logo_updated_at").eq("id", buildingId).eq("organization_id", org.id).is("archived_at", null).maybeSingle(),
    supabase.from("building_stats").select("floors, rooms, beds, usable_beds").eq("building_id", buildingId).maybeSingle(),
    supabase.from("building_occupancy").select("occupied_beds").eq("building_id", buildingId).maybeSingle(),
    supabase.from("floors").select("id, label, sort_order").eq("building_id", buildingId).is("archived_at", null).order("sort_order"),
    supabase.from("areas").select("id, floor_id, name, area_type_id").eq("building_id", buildingId).is("archived_at", null).order("name"),
    supabase.from("catalog_items").select("id, kind, name, bed_limit").eq("organization_id", org.id).is("archived_at", null).order("sort_order"),
    allRows<RoomRow>((from, to) => supabase.from("rooms").select("id, floor_id, label, category_id").eq("building_id", buildingId).is("archived_at", null).order("id").range(from, to)),
    // bed_directory already carries the room, the floor and who sleeps in the bed, so one list covers beds and residents.
    allRows<BedRow>((from, to) => supabase.from("bed_directory").select("bed_id, room_id, floor_id, bed_label, bed_status, resident_id, resident_name").eq("building_id", buildingId).order("bed_id").range(from, to)),
    supabase.from("bed_reservations").select("bed_id, from_date").eq("building_id", buildingId).eq("status", "active").order("from_date", { ascending: false }),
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

  // the earliest reservation of each bed (later rows overwrite, and the list runs from latest to earliest)
  const reservedFrom = new Map((heldRes.data ?? []).map((h) => [h.bed_id, h.from_date]));
  const stats = statsRes.data;
  const summary = [
    `${stats?.floors ?? floors.length} floors`,
    `${stats?.rooms ?? roomsAll.rows.length} rooms`,
    `${stats?.beds ?? bedsAll.rows.length} beds (${stats?.usable_beds ?? 0} usable)`,
    `${Number(occRes.data?.occupied_beds ?? 0)} occupied`,
  ].join(" · ");

  const bedsOn = (floorId: string) => (roomsByFloor.get(floorId) ?? []).flatMap((r) => r.beds);

  function renderBed(bed: BedRow, roomLabel: string) {
    const state = bedState(bed);
    const reserved = reservedFrom.get(bed.bed_id) ?? null;
    const stateText = bed.resident_name ?? BED_STATE_LABEL[state] ?? state;
    const tile = `relative flex h-16 w-full min-w-0 flex-col justify-center rounded-lg border px-2.5 text-left ${TILE[state] ?? TILE.blocked}`;
    const text = (
      <>
        <span className="truncate text-sm font-semibold leading-tight">{bed.bed_label}</span>
        {reserved && state === "vacant" ? null : <span className="truncate text-xs leading-snug">{stateText}</span>}
        {reserved ? <span className={`text-xs leading-tight ${state === "vacant" ? "line-clamp-2" : "truncate"}`}>{state === "vacant" ? "Reserved" : "Next"} {formatDate(reserved).slice(0, -5)}</span> : null}
        {state === "maintenance" || state === "blocked" ? <Icon name={state === "blocked" ? "lock" : "tool"} className="absolute right-2 top-2 h-3.5 w-3.5" /> : null}
      </>
    );
    return (
      <li key={bed.bed_id} className="min-w-0">
        {canManage ? (
          <EditButton
            target={{ kind: "bed", id: bed.bed_id, label: bed.bed_label, room: roomLabel, status: bed.bed_status, resident: bed.resident_name ? { id: bed.resident_id, name: bed.resident_name } : null, reservedFrom: reserved }}
            label={`Bed ${bed.bed_label}, ${stateText}${reserved ? `, reserved from ${formatDate(reserved)}` : ""}`}
            className={`${tile} ${TILE_HOVER[state] ?? TILE_HOVER.blocked}`}
          >
            {text}
          </EditButton>
        ) : <div className={tile}>{text}</div>}
      </li>
    );
  }

  function renderFloorBody(floor: (typeof floors)[number]) {
    const floorRooms = roomsByFloor.get(floor.id) ?? [];
    const floorAreas = areas.filter((a) => a.floor_id === floor.id);
    return (
      <>
        {floorRooms.length === 0 ? <p className="text-sm text-zinc-600">No rooms on this floor yet.</p> : null}
        <div className="grid gap-3 md:grid-cols-2">
          {floorRooms.map((room) => {
            const type = room.category_id ? catName.get(room.category_id) : null;
            const limit = categories.find((c) => c.id === room.category_id)?.bed_limit ?? null;
            const full = limit !== null && room.beds.length >= limit;
            return (
              <section key={room.id} aria-label={`Room ${room.label}`} className="min-w-0 rounded-lg border border-zinc-200 p-3 sm:p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="break-words font-medium text-zinc-900">Room {room.label}{type ? <span className="font-normal text-zinc-600"> · {type}</span> : null}</h3>
                    <p className="mt-0.5 text-sm text-zinc-600">{bedSummary(room.beds)}</p>
                  </div>
                  {canManage ? <EditButton target={{ kind: "room", id: room.id, label: room.label, categoryId: room.category_id, beds: room.beds.length }} label={`Edit room ${room.label}`} className={`${quietButton} -mr-2 -mt-2`}>Edit</EditButton> : null}
                </div>
                <ul className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))] gap-2">
                  {room.beds.map((bed) => renderBed(bed, room.label))}
                  {canManage && !full ? <li className="min-w-0"><AddBedButton roomId={room.id} room={room.label} bedStyle={styleOf(room.beds)} /></li> : null}
                </ul>
              </section>
            );
          })}
        </div>

        {floorAreas.length > 0 ? renderAreaList(floorAreas) : null}

        {canManage ? (
          <div className="mt-4 flex flex-wrap gap-2">
            <EditButton target={{ kind: "add-rooms", floorId: floor.id, floor: floor.label, bedStyle: styleOf(bedsOn(floor.id)) }} className={dashedButton}><Icon name="plus" className="h-4 w-4" />Add rooms</EditButton>
            <EditButton target={{ kind: "add-area", floorId: floor.id, floor: floor.label }} className={dashedButton}><Icon name="plus" className="h-4 w-4" />Add area</EditButton>
          </div>
        ) : null}
      </>
    );
  }

  function renderAreaList(items: typeof areas) {
    const chip = "inline-flex min-h-11 max-w-full items-center gap-2 rounded-lg border border-zinc-200 bg-zinc-50 px-3 text-left text-sm";
    return (
      <ul className="mt-4 flex flex-wrap gap-2">
        {items.map((a) => {
          const type = a.area_type_id ? catName.get(a.area_type_id) ?? null : null;
          const text = <><span className="truncate font-medium text-zinc-800">{a.name}</span>{type && type !== a.name ? <span className="truncate text-zinc-600">{type}</span> : null}</>;
          return (
            <li key={a.id} className="max-w-full">
              {canManage ? <EditButton target={{ kind: "area", id: a.id, label: a.name, type }} className={`${chip} hover:border-zinc-400`}>{text}</EditButton> : <span className={chip}>{text}</span>}
            </li>
          );
        })}
      </ul>
    );
  }

  const wideAreas = areas.filter((a) => a.floor_id === null);
  const buildingLogo = logoSrc("building", building.id, building.logo_updated_at);

  return (
    <>
      <PageHeader
        back={{ href: `/o/${slug}`, label: "All buildings" }}
        title={buildingLogo ? <span className="flex items-center gap-3"><LogoMark src={buildingLogo} className="h-11 w-11 sm:h-12 sm:w-12" />{building.name}</span> : building.name}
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
            <div className="mb-5 border-b border-zinc-100 pb-5">
              <h3 className="mb-1 text-sm font-semibold text-zinc-900">Building logo</h3>
              <p className="mb-3 text-sm text-zinc-600">Shown on this building&apos;s receipts and to its residents. Without one, the organization logo is used.</p>
              <LogoSettings slug={slug} kind="building" buildingId={buildingId} currentSrc={buildingLogo} what="building" />
            </div>
            <ActionForm action={updateBuilding} hidden={{ slug, buildingId }} className="max-w-md space-y-3">
              <Field label="Name" name="name" defaultValue={building.name} required />
              <Field label="Code" name="code" defaultValue={building.code ?? ""} optional />
              <Field label="Address" name="address" defaultValue={building.address ?? ""} optional />
              <Field label="Notes" name="notes" defaultValue={building.notes ?? ""} optional />
              <SubmitButton>Save</SubmitButton>
            </ActionForm>
            <ActionForm action={archiveBuilding} hidden={{ slug, buildingId }} className="mt-4 border-t border-zinc-100 pt-4">
              <SmallButton danger dialog dialogTitle="Archive building" dialogConfirmLabel="Archive" confirm={`Archive "${building.name}" with all its floors, rooms and beds? This is not possible while residents are still staying here. Past residents and their records are kept.`}>Archive building</SmallButton>
            </ActionForm>
          </Disclosure>
        </div>
      ) : null}

      <LayoutEditor slug={slug} buildingId={buildingId} roomTypes={categories.map((c) => ({ id: c.id, name: c.name, bedLimit: c.bed_limit }))} areaTypes={areaTypes.map((c) => ({ id: c.id, name: c.name }))}>
        <div className="space-y-4">
          {floors.length === 0 ? <EmptyState icon="building" title="No floors yet" /> : null}

          {floors.map((floor) => (
            <FloorSection
              key={floor.id}
              title={floor.label}
              summary={`${plural((roomsByFloor.get(floor.id) ?? []).length, "room")} · ${bedSummary(bedsOn(floor.id))}`}
              defaultOpen={floors.length <= COLLAPSE_AFTER}
              action={canManage ? <EditButton target={{ kind: "floor", id: floor.id, label: floor.label, rooms: (roomsByFloor.get(floor.id) ?? []).length }} label={`Edit ${floor.label}`} className={quietButton}>Edit</EditButton> : null}
            >
              {renderFloorBody(floor)}
            </FloorSection>
          ))}

          {canManage ? <EditButton target={{ kind: "add-floor" }} className={`${dashedButton} min-h-14 w-full`}><Icon name="plus" className="h-4 w-4" />Add floor</EditButton> : null}

          {canManage || wideAreas.length > 0 ? (
            <Card>
              <h2 className="font-display text-xl font-medium text-zinc-900">Building-wide areas</h2>
              {wideAreas.length === 0 ? <p className="mt-1 text-sm text-zinc-600">None yet</p> : renderAreaList(wideAreas)}
              {canManage ? <div className="mt-4"><EditButton target={{ kind: "add-area", floorId: null, floor: null }} className={dashedButton}><Icon name="plus" className="h-4 w-4" />Add area</EditButton></div> : null}
            </Card>
          ) : null}
        </div>
      </LayoutEditor>
    </>
  );
}

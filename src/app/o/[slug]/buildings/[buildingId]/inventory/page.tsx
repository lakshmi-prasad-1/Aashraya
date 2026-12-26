import { notFound } from "next/navigation";
import { z } from "zod";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { addInventoryItem, archiveInventoryItem, updateInventoryItem } from "@/features/inventory/actions";
import { ActionForm, Field, Select, SmallButton, SubmitButton } from "@/components/ui";
import { Badge, Card, EmptyState, PageHeader, type Tone } from "@/components/kit";
import { formatDate, formatTimestamp } from "@/lib/format";

export const metadata = { title: "Inventory" };

const CONDITION_LABEL: Record<string, string> = {
  good: "Good", working: "Working", needs_repair: "Needs repair", damaged: "Damaged", missing: "Missing",
};
// Green is for done or paid only, so a healthy item is plain neutral text.
const CONDITION_TONE: Record<string, Tone> = {
  good: "neutral", working: "neutral", needs_repair: "warn", damaged: "bad", missing: "bad",
};
const EVENT_LABEL: Record<string, string> = {
  added: "Added", quantity_changed: "Quantity changed", condition_changed: "Condition changed", moved: "Moved", removed: "Removed",
};

const smallControl = "min-h-10 rounded-lg border border-zinc-300 bg-white px-2 text-sm";

export default async function InventoryPage({ params }: { params: Promise<{ slug: string; buildingId: string }> }) {
  const { slug, buildingId } = await params;
  if (!z.string().uuid().safeParse(buildingId).success) notFound();
  const { org, can } = await getOrgContext(slug);
  const canManage = await can("inventory.manage");
  const supabase = await createClient();

  const [buildingRes, items, floors, rooms, areas, types, events] = await Promise.all([
    supabase.from("buildings").select("id, name").eq("id", buildingId).eq("organization_id", org.id).is("archived_at", null).maybeSingle(),
    supabase.from("inventory_items")
      .select("id, item_type_id, floor_id, room_id, area_id, bed_id, quantity, condition, serial_no, warranty_until, notes")
      .eq("building_id", buildingId).is("archived_at", null).order("created_at").limit(1000),
    supabase.from("floors").select("id, label, sort_order").eq("building_id", buildingId).is("archived_at", null).order("sort_order"),
    supabase.from("rooms").select("id, label, floor_id").eq("building_id", buildingId).is("archived_at", null).order("label").limit(1000),
    supabase.from("areas").select("id, name").eq("building_id", buildingId).is("archived_at", null).order("name"),
    supabase.from("catalog_items").select("id, name").eq("organization_id", org.id).eq("kind", "item_type").is("archived_at", null).order("sort_order"),
    supabase.from("inventory_events").select("item_id, event_type, quantity_before, quantity_after, condition_before, condition_after, created_at")
      .eq("building_id", buildingId).order("id", { ascending: false }).limit(300),
  ]);
  const building = buildingRes.data;
  if (!building) notFound();
  if (items.error) console.error("inventory page: could not load items", items.error);

  const typeName = new Map((types.data ?? []).map((t) => [t.id, t.name]));
  const floorName = new Map((floors.data ?? []).map((f) => [f.id, f.label]));
  const roomName = new Map((rooms.data ?? []).map((r) => [r.id, `Room ${r.label}`]));
  const areaName = new Map((areas.data ?? []).map((a) => [a.id, a.name]));

  const locationOf = (i: { floor_id: string | null; room_id: string | null; area_id: string | null; bed_id: string | null }) => {
    if (i.room_id) return roomName.get(i.room_id) ?? "Room";
    if (i.floor_id) return `${floorName.get(i.floor_id) ?? "Floor"} (whole floor)`;
    if (i.area_id) return areaName.get(i.area_id) ?? "Area";
    if (i.bed_id) return "A bed";
    return "Whole building";
  };

  // group by location label
  const groups = new Map<string, NonNullable<typeof items.data>>();
  for (const it of items.data ?? []) {
    const key = locationOf(it);
    groups.set(key, [...(groups.get(key) ?? []), it]);
  }
  const eventsByItem = new Map<string, NonNullable<typeof events.data>>();
  for (const e of events.data ?? []) eventsByItem.set(e.item_id, [...(eventsByItem.get(e.item_id) ?? []), e]);

  const lines = (items.data ?? []).length;
  const totalQty = (items.data ?? []).reduce((s, i) => s + i.quantity, 0);
  const needsAttention = (items.data ?? []).filter((i) => ["needs_repair", "damaged", "missing"].includes(i.condition)).length;

  return (
    <>
      <PageHeader
        back={{ href: `/o/${slug}/buildings/${buildingId}`, label: building.name }}
        title="Inventory"
        subtitle={`${lines} item ${lines === 1 ? "line" : "lines"} · ${totalQty} units · ${needsAttention} need attention`}
      />

      {canManage ? (
        <Card className="mb-6">
          <h2 className="mb-3 font-display text-xl font-medium text-zinc-900">Add an item</h2>
          <ActionForm action={addInventoryItem} hidden={{ slug, buildingId }} className="space-y-3">
            <div className="grid gap-3 md:grid-cols-3">
              <div>
                <Field label="Item" name="itemName" list="item-types" required placeholder="e.g. Ceiling fan" hint="Pick from the list or type a new one." />
                <datalist id="item-types">{(types.data ?? []).map((t) => <option key={t.id} value={t.name} />)}</datalist>
              </div>
              <Select label="Where is it?" name="location" defaultValue="building">
                <option value="building">Whole building</option>
                <optgroup label="Floors">
                  {(floors.data ?? []).map((f) => <option key={f.id} value={`floor:${f.id}`}>{f.label} (whole floor)</option>)}
                </optgroup>
                <optgroup label="Rooms">
                  {(rooms.data ?? []).map((r) => <option key={r.id} value={`room:${r.id}`}>Room {r.label} · {floorName.get(r.floor_id)}</option>)}
                </optgroup>
                <optgroup label="Areas (washroom, kitchen)">
                  {(areas.data ?? []).map((a) => <option key={a.id} value={`area:${a.id}`}>{a.name}</option>)}
                </optgroup>
              </Select>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Quantity" name="quantity" type="number" min={0} defaultValue={1} required />
                <Select label="Condition" name="condition" defaultValue="good">
                  {Object.entries(CONDITION_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </Select>
              </div>
            </div>
            <details className="text-sm">
              <summary className="inline-flex min-h-10 items-center font-medium text-blue-700">More details</summary>
              <div className="mt-2 grid gap-3 md:grid-cols-3">
                <Field label="Serial or asset number" name="serialNo" optional />
                <Field label="Warranty until" name="warrantyUntil" type="date" optional />
                <Field label="Notes" name="notes" optional />
              </div>
            </details>
            <SubmitButton pendingText="Adding…">Add item</SubmitButton>
          </ActionForm>
        </Card>
      ) : null}

      <div className="space-y-4">
        {items.error ? (
          <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800">Could not load the inventory. Please refresh.</p>
        ) : groups.size === 0 ? (
          <EmptyState icon="info" title="No inventory yet">{canManage ? "Add fans, lights, beds and other items above." : "Nothing has been recorded for this building."}</EmptyState>
        ) : null}
        {[...groups.entries()].map(([location, list]) => (
          <Card key={location}>
            <h2 className="mb-2 font-display text-xl font-medium text-zinc-900">{location}</h2>
            <ul className="divide-y divide-zinc-100">
              {list.map((it) => {
                const history = eventsByItem.get(it.id) ?? [];
                return (
                  <li key={it.id} className="py-3">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                      <span className="min-w-40 font-medium text-zinc-900">{typeName.get(it.item_type_id) ?? "Item"}</span>
                      <span className="text-sm text-zinc-700">Qty {it.quantity}</span>
                      <Badge tone={CONDITION_TONE[it.condition] ?? "neutral"}>{CONDITION_LABEL[it.condition] ?? it.condition}</Badge>
                      {it.serial_no ? <span className="text-sm text-zinc-600">#{it.serial_no}</span> : null}
                      {it.warranty_until ? <span className="text-sm text-zinc-600">Warranty until {formatDate(it.warranty_until)}</span> : null}
                      {canManage ? (
                        <ActionForm action={updateInventoryItem} hidden={{ slug, buildingId, itemId: it.id }} className="flex flex-wrap items-center gap-2 sm:ml-auto">
                          <input name="quantity" type="number" min={0} defaultValue={it.quantity} aria-label="Quantity" className={`${smallControl} w-20`} />
                          <select name="condition" defaultValue={it.condition} aria-label="Condition" className={smallControl}>
                            {Object.entries(CONDITION_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                          </select>
                          <SmallButton>Save</SmallButton>
                        </ActionForm>
                      ) : null}
                    </div>
                    {it.notes ? <p className="mt-1 text-sm text-zinc-600">{it.notes}</p> : null}
                    <details className="mt-1 text-sm text-zinc-600">
                      <summary className="inline-flex min-h-10 items-center font-medium">History ({history.length})</summary>
                      <ul className="mt-1 space-y-1">
                        {history.map((e, idx) => (
                          <li key={idx}>
                            {formatTimestamp(e.created_at, org.timezone)} · {EVENT_LABEL[e.event_type] ?? e.event_type}
                            {e.event_type === "quantity_changed" ? `: ${e.quantity_before} to ${e.quantity_after}` : ""}
                            {e.event_type === "condition_changed" ? `: ${CONDITION_LABEL[e.condition_before ?? ""]} to ${CONDITION_LABEL[e.condition_after ?? ""]}` : ""}
                          </li>
                        ))}
                      </ul>
                      {canManage ? (
                        <ActionForm action={archiveInventoryItem} hidden={{ slug, buildingId, itemId: it.id }} className="mt-2">
                          <SmallButton danger confirm="Remove this item line? The history is kept.">Remove item</SmallButton>
                        </ActionForm>
                      ) : null}
                    </details>
                  </li>
                );
              })}
            </ul>
          </Card>
        ))}
      </div>
    </>
  );
}

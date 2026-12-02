import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { addInventoryItem, archiveInventoryItem, updateInventoryItem } from "@/features/inventory/actions";
import { ActionForm, Field, Select, SmallButton, SubmitButton } from "@/components/ui";
import { formatDate, formatTimestamp } from "@/lib/format";

const CONDITION_LABEL: Record<string, string> = {
  good: "Good", working: "Working", needs_repair: "Needs repair", damaged: "Damaged", missing: "Missing",
};
const CONDITION_STYLE: Record<string, string> = {
  good: "bg-green-50 text-green-800", working: "bg-green-50 text-green-800",
  needs_repair: "bg-amber-50 text-amber-800", damaged: "bg-red-50 text-red-800", missing: "bg-red-50 text-red-800",
};
const EVENT_LABEL: Record<string, string> = {
  added: "Added", quantity_changed: "Quantity changed", condition_changed: "Condition changed", moved: "Moved", removed: "Removed",
};

export default async function InventoryPage({ params }: { params: Promise<{ slug: string; buildingId: string }> }) {
  const { slug, buildingId } = await params;
  if (!z.string().uuid().safeParse(buildingId).success) notFound();
  const { org, can } = await getOrgContext(slug);
  const canManage = await can("inventory.manage");
  const supabase = await createClient();

  const { data: building } = await supabase
    .from("buildings").select("id, name").eq("id", buildingId).eq("organization_id", org.id).is("archived_at", null).maybeSingle();
  if (!building) notFound();

  const [items, floors, rooms, areas, types, events] = await Promise.all([
    supabase.from("inventory_items").select("*").eq("building_id", buildingId).is("archived_at", null).order("created_at"),
    supabase.from("floors").select("id, label, sort_order").eq("building_id", buildingId).is("archived_at", null).order("sort_order"),
    supabase.from("rooms").select("id, label, floor_id").eq("building_id", buildingId).is("archived_at", null).order("label"),
    supabase.from("areas").select("id, name").eq("building_id", buildingId).is("archived_at", null).order("name"),
    supabase.from("catalog_items").select("id, name").eq("organization_id", org.id).eq("kind", "item_type").is("archived_at", null).order("sort_order"),
    supabase.from("inventory_events").select("item_id, event_type, quantity_before, quantity_after, condition_before, condition_after, created_at")
      .eq("building_id", buildingId).order("id", { ascending: false }).limit(300),
  ]);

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

  const totalQty = (items.data ?? []).reduce((s, i) => s + i.quantity, 0);
  const needsAttention = (items.data ?? []).filter((i) => ["needs_repair", "damaged", "missing"].includes(i.condition)).length;

  return (
    <>
      <Link href={`/o/${slug}/buildings/${buildingId}`} className="text-sm text-blue-700 hover:underline">← {building.name}</Link>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight">Inventory: {building.name}</h1>
      <p className="mt-1 text-sm text-zinc-600">
        {(items.data ?? []).length} item lines · {totalQty} units · <b className={needsAttention ? "text-amber-700" : ""}>{needsAttention}</b> need attention
      </p>

      {canManage ? (
        <section className="mt-6 rounded-xl border border-zinc-200 bg-white shadow-card p-4">
          <h2 className="mb-3 font-medium">Add an item</h2>
          <ActionForm action={addInventoryItem} hidden={{ slug, buildingId }} className="space-y-3">
            <div className="grid gap-3 md:grid-cols-3">
              <div>
                <Field label="Item (pick or type a new one)" name="itemName" list="item-types" required placeholder="e.g. Ceiling fan" />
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
                <optgroup label="Areas (washroom, kitchen …)">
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
              <summary className="cursor-pointer text-zinc-600">More details (optional)</summary>
              <div className="mt-2 grid gap-3 md:grid-cols-3">
                <Field label="Serial / asset number" name="serialNo" />
                <Field label="Warranty until" name="warrantyUntil" type="date" />
                <Field label="Notes" name="notes" />
              </div>
            </details>
            <SubmitButton pendingText="Adding…">Add item</SubmitButton>
          </ActionForm>
        </section>
      ) : null}

      <div className="mt-6 space-y-4">
        {groups.size === 0 ? (
          <p className="rounded-lg border border-dashed border-zinc-300 bg-white p-6 text-center text-sm text-zinc-500">No inventory recorded yet.</p>
        ) : null}
        {[...groups.entries()].map(([location, list]) => (
          <section key={location} className="rounded-xl border border-zinc-200 bg-white shadow-card p-4">
            <h2 className="mb-2 text-base font-semibold">{location}</h2>
            <ul className="divide-y divide-zinc-100">
              {list.map((it) => {
                const history = eventsByItem.get(it.id) ?? [];
                return (
                  <li key={it.id} className="py-2">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="min-w-40 font-medium">{typeName.get(it.item_type_id) ?? "Item"}</span>
                      <span className="text-sm text-zinc-700">× {it.quantity}</span>
                      <span className={`rounded px-2 py-0.5 text-xs ${CONDITION_STYLE[it.condition]}`}>{CONDITION_LABEL[it.condition]}</span>
                      {it.serial_no ? <span className="text-xs text-zinc-500">#{it.serial_no}</span> : null}
                      {it.warranty_until ? <span className="text-xs text-zinc-500">warranty to {formatDate(it.warranty_until)}</span> : null}
                      {canManage ? (
                        <ActionForm action={updateInventoryItem} hidden={{ slug, buildingId, itemId: it.id }} className="ml-auto flex flex-wrap items-center gap-2">
                          <input name="quantity" type="number" min={0} defaultValue={it.quantity} aria-label="Quantity" className="w-20 rounded border border-zinc-300 px-2 py-1 text-sm" />
                          <select name="condition" defaultValue={it.condition} aria-label="Condition" className="rounded border border-zinc-300 px-2 py-1 text-sm">
                            {Object.entries(CONDITION_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                          </select>
                          <SmallButton>Update</SmallButton>
                        </ActionForm>
                      ) : null}
                    </div>
                    {it.notes ? <p className="text-xs text-zinc-500">{it.notes}</p> : null}
                    <details className="mt-1 text-xs text-zinc-500">
                      <summary className="cursor-pointer">History ({history.length})</summary>
                      <ul className="mt-1 space-y-0.5">
                        {history.map((e, idx) => (
                          <li key={idx}>
                            {formatTimestamp(e.created_at, org.timezone)} · {EVENT_LABEL[e.event_type]}
                            {e.event_type === "quantity_changed" ? `: ${e.quantity_before} → ${e.quantity_after}` : ""}
                            {e.event_type === "condition_changed" ? `: ${CONDITION_LABEL[e.condition_before ?? ""]} → ${CONDITION_LABEL[e.condition_after ?? ""]}` : ""}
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
          </section>
        ))}
      </div>
    </>
  );
}

"use client";

import { useMemo, useRef, useState } from "react";
import { createBuilding } from "@/features/buildings/actions";
import {
  bedLabels,
  defaultRoomLabel,
  findDuplicate,
  floorNameFor,
  layoutSchema,
  layoutTotals,
  LIMITS,
  type BedStyle,
  type Layout,
} from "@/features/buildings/layout";
import { Field, FormMessage, PendingProvider, Select, SubmitButton, useActionForm } from "@/components/ui";
import { Card } from "@/components/kit";

type DraftRoom = { key: number; label: string; beds: number; categoryId: string };
type DraftFloor = { key: number; label: string; rooms: DraftRoom[] };
type Category = { id: string; name: string; bed_limit: number | null };

const smallInput = "min-h-10 rounded-lg border border-zinc-300 bg-white px-2 text-sm";
const smallButton = "inline-flex min-h-10 items-center justify-center rounded-lg border border-zinc-300 bg-white px-3 text-sm font-semibold text-zinc-700 hover:border-zinc-400 hover:bg-zinc-50";
const dangerButton = "inline-flex min-h-10 items-center justify-center rounded-lg border border-red-200 bg-white px-3 text-sm font-semibold text-red-700 hover:bg-red-50";

export function BuildingWizard({ slug, categories }: { slug: string; categories: Category[] }) {
  const { state, pending, formProps } = useActionForm(createBuilding);
  const nextKey = useRef(1);
  const key = () => nextKey.current++;

  const [floors, setFloors] = useState<DraftFloor[]>([]);
  const [bedStyle, setBedStyle] = useState<BedStyle>("letters");
  const [clientError, setClientError] = useState<string | null>(null);

  // quick-start inputs
  const [qFloors, setQFloors] = useState(3);
  const [qRooms, setQRooms] = useState(8);
  const [qBeds, setQBeds] = useState(3);

  const layout: Layout = useMemo(
    () => ({
      floors: floors.map((f) => ({
        label: f.label,
        rooms: f.rooms.map((r) => ({
          label: r.label,
          category_id: r.categoryId || null,
          beds: bedLabels(r.beds, bedStyle),
        })),
      })),
    }),
    [floors, bedStyle],
  );
  const totals = layoutTotals(layout);
  /** The most beds a room of this type can have. */
  const bedLimit = (categoryId: string) => categories.find((c) => c.id === categoryId)?.bed_limit ?? LIMITS.bedsPerRoom;

  function generate() {
    if (floors.length > 0 && !window.confirm("Replace the current layout with a new starting layout?")) return;
    const f = Math.min(Math.max(qFloors, 0), LIMITS.floors);
    const r = Math.min(Math.max(qRooms, 0), LIMITS.roomsPerFloor);
    const b = Math.min(Math.max(qBeds, 0), LIMITS.bedsPerRoom);
    setFloors(
      Array.from({ length: f }, (_, i) => ({
        key: key(),
        label: floorNameFor(i),
        rooms: Array.from({ length: r }, (_, n) => ({ key: key(), label: defaultRoomLabel(i, n + 1), beds: b, categoryId: "" })),
      })),
    );
  }

  const updateFloor = (fk: number, patch: Partial<DraftFloor>) =>
    setFloors((fs) => fs.map((f) => (f.key === fk ? { ...f, ...patch } : f)));
  const updateRoom = (fk: number, rk: number, patch: Partial<DraftRoom>) =>
    setFloors((fs) =>
      fs.map((f) => (f.key === fk ? { ...f, rooms: f.rooms.map((r) => (r.key === rk ? { ...r, ...patch } : r)) } : f)),
    );

  function addRooms(fk: number, count: number) {
    setFloors((fs) =>
      fs.map((f, fi) => {
        if (f.key !== fk) return f;
        const used = new Set(fs.flatMap((x) => x.rooms.map((r) => r.label.toLowerCase())));
        const last = f.rooms.at(-1);
        const rooms = [...f.rooms];
        let n = f.rooms.length + 1;
        while (rooms.length - f.rooms.length < count) {
          const label = defaultRoomLabel(fi, n++);
          if (used.has(label.toLowerCase())) continue;
          used.add(label.toLowerCase());
          rooms.push({ key: key(), label, beds: last?.beds ?? 2, categoryId: last?.categoryId ?? "" });
        }
        return { ...f, rooms };
      }),
    );
  }

  function addFloor() {
    setFloors((fs) => {
      let i = fs.length;
      let label = floorNameFor(i);
      while (fs.some((f) => f.label.toLowerCase() === label.toLowerCase())) label = floorNameFor(++i);
      return [...fs, { key: key(), label, rooms: [] }];
    });
  }

  function duplicateFloor(fk: number) {
    setFloors((fs) => {
      const src = fs.find((f) => f.key === fk);
      if (!src) return fs;
      const index = fs.length;
      let i = index;
      let label = floorNameFor(i);
      while (fs.some((f) => f.label.toLowerCase() === label.toLowerCase())) label = floorNameFor(++i);
      const rooms = src.rooms.map((r, n) => ({ ...r, key: key(), label: defaultRoomLabel(index, n + 1) }));
      return [...fs, { key: key(), label, rooms }];
    });
  }

  function validateBeforeSubmit(e: React.FormEvent<HTMLFormElement>) {
    const parsed = layoutSchema.safeParse(layout);
    const problem = !parsed.success ? parsed.error.issues[0].message : findDuplicate(layout);
    if (problem) {
      e.preventDefault();
      setClientError(problem);
    } else if (layout.floors.length === 0 && !window.confirm("Add the building with no floors yet? You can add them later.")) {
      e.preventDefault();
    } else {
      setClientError(null);
      formProps.onSubmit(e); // submits through the shared handler (keeps the layout if the server rejects it)
    }
  }

  return (
    <PendingProvider pending={pending}>
    <form {...formProps} onSubmit={validateBeforeSubmit} className="space-y-8">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="layout" value={JSON.stringify(layout)} />

      <Card className="space-y-3">
        <h2 className="font-display text-xl font-medium text-zinc-900">1. Building details</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="sm:col-span-2"><Field label="Building name" name="name" required maxLength={LIMITS.label} /></div>
          <Field label="Short code" name="code" maxLength={20} optional />
        </div>
        <Field label="Address" name="address" optional />
      </Card>

      <Card className="space-y-3">
        <h2 className="font-display text-xl font-medium text-zinc-900">2. Quick start <span className="font-sans text-sm font-normal text-zinc-500">(optional)</span></h2>
        <p className="text-sm text-zinc-600">
          Fill a starting layout.
        </p>
        <div className="flex flex-wrap items-end gap-3">
          <NumberBox label="Floors" value={qFloors} onChange={setQFloors} />
          <NumberBox label="Rooms per floor" value={qRooms} onChange={setQRooms} />
          <NumberBox label="Beds per room" value={qBeds} onChange={setQBeds} />
          <div className="w-40">
            <Select label="Bed names" value={bedStyle} onChange={(e) => setBedStyle(e.target.value as BedStyle)}>
              <option value="letters">A, B, C…</option>
              <option value="numbers">1, 2, 3…</option>
            </Select>
          </div>
          <button type="button" onClick={generate} className={smallButton}>
            Generate layout
          </button>
        </div>
      </Card>

      <section className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-xl font-medium text-zinc-900">3. Review and adjust</h2>
          <button type="button" onClick={addFloor} className={smallButton}>
            Add floor
          </button>
        </div>

        {floors.length === 0 ? (
          <p className="rounded-xl border border-dashed border-zinc-300 bg-white p-6 text-center text-sm text-zinc-600">
            No floors yet
          </p>
        ) : null}

        {floors.map((f, fi) => (
          <Card key={f.key}>
            <div className="flex flex-wrap items-center gap-2">
              <input
                aria-label="Floor name"
                value={f.label}
                onChange={(e) => updateFloor(f.key, { label: e.target.value })}
                className={`${smallInput} w-full font-medium sm:w-44`}
              />
              <span className="text-sm text-zinc-600">
                {f.rooms.length} rooms · {f.rooms.reduce((s, r) => s + r.beds, 0)} beds
              </span>
              <div className="flex w-full flex-wrap gap-2 sm:ml-auto sm:w-auto">
                <button type="button" onClick={() => addRooms(f.key, 1)} className={smallButton}>Add room</button>
                <button type="button" onClick={() => addRooms(f.key, 5)} className={smallButton}>Add 5 rooms</button>
                <button type="button" onClick={() => duplicateFloor(f.key)} className={smallButton}>Duplicate floor</button>
                <button
                  type="button"
                  onClick={() => window.confirm(`Remove "${f.label}" from the layout?`) && setFloors((fs) => fs.filter((x) => x.key !== f.key))}
                  className={dangerButton}
                >
                  Remove
                </button>
              </div>
            </div>

            <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {f.rooms.map((r) => (
                <div key={r.key} className="flex flex-wrap items-center gap-2 rounded-lg border border-zinc-200 p-2">
                  <input
                    aria-label="Room name"
                    value={r.label}
                    onChange={(e) => updateRoom(f.key, r.key, { label: e.target.value })}
                    className={`${smallInput} w-20`}
                  />
                  <input
                    aria-label="Number of beds"
                    type="number"
                    min={0}
                    max={bedLimit(r.categoryId)}
                    value={r.beds}
                    onChange={(e) => updateRoom(f.key, r.key, { beds: Math.min(bedLimit(r.categoryId), Math.max(0, Number(e.target.value) || 0)) })}
                    className={`${smallInput} w-20`}
                  />
                  <span className="text-sm text-zinc-600">beds</span>
                  {categories.length > 0 ? (
                    <select
                      aria-label="Room type"
                      value={r.categoryId}
                      onChange={(e) => updateRoom(f.key, r.key, { categoryId: e.target.value, beds: categories.find((c) => c.id === e.target.value)?.bed_limit ?? r.beds })}
                      className={`${smallInput} min-w-32 flex-1`}
                    >
                      <option value="">Type…</option>
                      {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  ) : <span className="flex-1" />}
                  <button
                    type="button"
                    aria-label={`Remove room ${r.label}`}
                    onClick={() => updateFloor(f.key, { rooms: f.rooms.filter((x) => x.key !== r.key) })}
                    className={dangerButton}
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
            {fi === 0 && f.rooms.length === 0 ? <p className="mt-2 text-sm text-zinc-600">No rooms on this floor yet.</p> : null}
          </Card>
        ))}
      </section>

      <div className="sticky bottom-0 -mx-4 flex flex-wrap items-center justify-between gap-3 border-t border-zinc-200 bg-white px-4 py-3">
        <p className="text-sm text-zinc-700">
          <b>{totals.floors}</b> floors · <b>{totals.rooms}</b> rooms · <b>{totals.beds}</b> beds
        </p>
        <div className="flex flex-col items-end gap-2">
          {clientError ? <p role="alert" className="text-sm text-red-700">{clientError}</p> : null}
          <FormMessage state={state} />
          <SubmitButton pendingText="Adding building…">Add building</SubmitButton>
        </div>
      </div>
    </form>
    </PendingProvider>
  );
}

function NumberBox({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) {
  return (
    <label className="block text-sm">
      <span className="mb-2 block font-medium text-zinc-700">{label}</span>
      <input
        type="number"
        min={0}
        value={value}
        onChange={(e) => onChange(Math.max(0, Number(e.target.value) || 0))}
        className="w-28 border bg-white px-3 py-2 text-base"
      />
    </label>
  );
}

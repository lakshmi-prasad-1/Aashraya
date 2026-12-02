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

type DraftRoom = { key: number; label: string; beds: number; categoryId: string };
type DraftFloor = { key: number; label: string; rooms: DraftRoom[] };
type Category = { id: string; name: string };

const smallInput = "rounded border border-zinc-300 bg-white px-2 py-1 text-sm outline-none focus:border-zinc-900";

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
    } else if (layout.floors.length === 0 && !window.confirm("Create the building with no floors yet? You can add them later.")) {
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

      <section className="space-y-3 rounded-xl border border-zinc-200 bg-white shadow-card p-4">
        <h2 className="text-base font-semibold">1. Building details</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="sm:col-span-2"><Field label="Building name" name="name" required maxLength={LIMITS.label} /></div>
          <Field label="Short code (optional)" name="code" maxLength={20} />
        </div>
        <Field label="Address / location (optional)" name="address" />
      </section>

      <section className="space-y-3 rounded-xl border border-zinc-200 bg-white shadow-card p-4">
        <h2 className="text-base font-semibold">2. Quick start (optional)</h2>
        <p className="text-sm text-zinc-600">
          Enter rough numbers to generate a starting grid. Nothing here is fixed. You can change any floor, room or bed below.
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
          <button type="button" onClick={generate} className="rounded-lg border border-zinc-900 px-4 py-2 text-sm font-medium hover:bg-zinc-100">
            Generate layout
          </button>
        </div>
      </section>

      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">3. Review and adjust</h2>
          <button type="button" onClick={addFloor} className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm hover:bg-zinc-50">
            + Add floor
          </button>
        </div>

        {floors.length === 0 ? (
          <p className="rounded-lg border border-dashed border-zinc-300 bg-white p-6 text-center text-sm text-zinc-500">
            No floors yet. Use Quick start above or click &ldquo;Add floor&rdquo;.
          </p>
        ) : null}

        {floors.map((f, fi) => (
          <div key={f.key} className="rounded-xl border border-zinc-200 bg-white shadow-card p-4">
            <div className="flex flex-wrap items-center gap-2">
              <input
                aria-label="Floor name"
                value={f.label}
                onChange={(e) => updateFloor(f.key, { label: e.target.value })}
                className={`${smallInput} w-44 font-medium`}
              />
              <span className="text-sm text-zinc-500">
                {f.rooms.length} rooms · {f.rooms.reduce((s, r) => s + r.beds, 0)} beds
              </span>
              <div className="ml-auto flex gap-2 text-sm">
                <button type="button" onClick={() => addRooms(f.key, 1)} className="rounded border border-zinc-300 px-2 py-1 hover:bg-zinc-50">+ Room</button>
                <button type="button" onClick={() => addRooms(f.key, 5)} className="rounded border border-zinc-300 px-2 py-1 hover:bg-zinc-50">+ 5 rooms</button>
                <button type="button" onClick={() => duplicateFloor(f.key)} className="rounded border border-zinc-300 px-2 py-1 hover:bg-zinc-50">Duplicate floor</button>
                <button
                  type="button"
                  onClick={() => window.confirm(`Remove "${f.label}" from the layout?`) && setFloors((fs) => fs.filter((x) => x.key !== f.key))}
                  className="rounded border border-red-300 px-2 py-1 text-red-700 hover:bg-red-50"
                >
                  Remove
                </button>
              </div>
            </div>

            <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {f.rooms.map((r) => (
                <div key={r.key} className="flex items-center gap-1 rounded border border-zinc-200 p-2">
                  <input
                    aria-label="Room name"
                    value={r.label}
                    onChange={(e) => updateRoom(f.key, r.key, { label: e.target.value })}
                    className={`${smallInput} w-16`}
                  />
                  <input
                    aria-label="Number of beds"
                    type="number"
                    min={0}
                    max={LIMITS.bedsPerRoom}
                    value={r.beds}
                    onChange={(e) => updateRoom(f.key, r.key, { beds: Math.min(LIMITS.bedsPerRoom, Math.max(0, Number(e.target.value) || 0)) })}
                    className={`${smallInput} w-14`}
                  />
                  <span className="text-xs text-zinc-500">beds</span>
                  {categories.length > 0 ? (
                    <select
                      aria-label="Room type"
                      value={r.categoryId}
                      onChange={(e) => updateRoom(f.key, r.key, { categoryId: e.target.value })}
                      className={`${smallInput} min-w-0 flex-1`}
                    >
                      <option value="">Type…</option>
                      {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  ) : <span className="flex-1" />}
                  <button
                    type="button"
                    aria-label={`Remove room ${r.label}`}
                    onClick={() => updateFloor(f.key, { rooms: f.rooms.filter((x) => x.key !== r.key) })}
                    className="px-1 text-zinc-400 hover:text-red-600"
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
            {fi === 0 && f.rooms.length === 0 ? <p className="mt-2 text-sm text-zinc-500">No rooms on this floor yet.</p> : null}
          </div>
        ))}
      </section>

      <div className="sticky bottom-0 -mx-4 flex flex-wrap items-center justify-between gap-3 border-t border-zinc-200 bg-white/95 px-4 py-3 backdrop-blur">
        <p className="text-sm text-zinc-700">
          <b>{totals.floors}</b> floors · <b>{totals.rooms}</b> rooms · <b>{totals.beds}</b> beds
        </p>
        <div className="flex flex-col items-end gap-2">
          {clientError ? <p role="alert" className="text-sm text-red-700">{clientError}</p> : null}
          <FormMessage state={state} />
          <SubmitButton pendingText="Creating building…">Create building</SubmitButton>
        </div>
      </div>
    </form>
    </PendingProvider>
  );
}

function NumberBox({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block font-medium text-zinc-700">{label}</span>
      <input
        type="number"
        min={0}
        value={value}
        onChange={(e) => onChange(Math.max(0, Number(e.target.value) || 0))}
        className="w-28 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-base"
      />
    </label>
  );
}

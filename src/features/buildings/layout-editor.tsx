"use client";

import Link from "next/link";
import { createContext, useContext, useEffect, useId, useState, useTransition } from "react";
import type { FormEvent, ReactNode } from "react";
import type { FormState } from "@/app/login/actions";
import { ConfirmDialog } from "@/components/dialog";
import { Icon } from "@/components/icons";
import { Sheet } from "@/components/sheet";
import { Field, FormMessage, PendingProvider, Select, Spinner, SubmitButton } from "@/components/ui";
import { formatDate } from "@/lib/format";
import {
  addArea, addBeds, addFloor, addRooms, archiveArea, archiveBed, archiveFloor, archiveRoom, renameFloor, updateBed, updateRoom,
} from "./actions";
import { LIMITS, type BedStyle } from "./layout";

type Option = { id: string; name: string };
/** `bedLimit`: the most beds a room of this type can have; null = no limit. */
type RoomType = Option & { bedLimit: number | null };

/** What the edit panel is showing. One panel serves the whole building, however many beds it has. */
export type EditTarget =
  | { kind: "bed"; id: string; label: string; room: string; status: string; resident: { id: string | null; name: string } | null; reservedFrom: string | null }
  | { kind: "room"; id: string; label: string; categoryId: string | null; beds: number }
  | { kind: "floor"; id: string; label: string; rooms: number }
  | { kind: "area"; id: string; label: string; type: string | null }
  | { kind: "add-rooms"; floorId: string; floor: string; bedStyle: BedStyle }
  | { kind: "add-area"; floorId: string | null; floor: string | null }
  | { kind: "add-floor" };

type Action = (prev: FormState, formData: FormData) => Promise<FormState>;
type Toast = { text: string; bad: boolean };

const EditorContext = createContext<{ slug: string; edit: (target: EditTarget) => void; notify: (toast: Toast) => void } | null>(null);

function useEditor() {
  const editor = useContext(EditorContext);
  if (!editor) throw new Error("Building edit buttons must be inside <LayoutEditor>");
  return editor;
}

export function LayoutEditor({ slug, buildingId, roomTypes, areaTypes, children }: { slug: string; buildingId: string; roomTypes: RoomType[]; areaTypes: Option[]; children: ReactNode }) {
  const [target, setTarget] = useState<EditTarget | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), toast.bad ? 8000 : 3500);
    return () => clearTimeout(timer);
  }, [toast]);

  const edit = (next: EditTarget) => {
    setError(null);
    setToast(null);
    setTarget(next);
  };

  /** Runs an action; on success the panel closes with a short message, on an error it stays open with everything typed. */
  const run = (action: Action, formData: FormData, saved: string) => {
    if (pending) return;
    setError(null);
    formData.set("slug", slug);
    start(async () => {
      const result = await action(undefined, formData);
      if (result?.error) {
        setError(result.error);
        return;
      }
      setTarget(null);
      setToast({ text: saved, bad: false });
    });
  };

  const { title, subtitle } = target ? heading(target) : { title: "", subtitle: null };

  return (
    <EditorContext.Provider value={{ slug, edit, notify: setToast }}>
      {children}
      <Sheet open={target !== null} title={title} subtitle={subtitle} onClose={() => { if (!pending) setTarget(null); }}>
        {target ? (
          <PendingProvider pending={pending}>
            {error ? <div className="mb-4"><FormMessage state={{ error }} /></div> : null}
            <Editor target={target} slug={slug} buildingId={buildingId} roomTypes={roomTypes} areaTypes={areaTypes} pending={pending} run={run} />
          </PendingProvider>
        ) : null}
      </Sheet>
      <div role="status" className="pointer-events-none fixed left-4 right-20 z-50 bottom-[calc(5rem+env(safe-area-inset-bottom))] lg:bottom-6 lg:left-[17rem] lg:right-0 lg:text-center print:hidden">
        {toast ? (
          <span className={`inline-flex items-center gap-2 rounded-lg px-4 py-3 text-sm font-medium text-white shadow-card ${toast.bad ? "bg-red-700" : "bg-zinc-900"}`}>
            <Icon name={toast.bad ? "alert" : "check"} className="h-4 w-4 shrink-0" />{toast.text}
          </span>
        ) : null}
      </div>
    </EditorContext.Provider>
  );
}

function heading(t: EditTarget): { title: string; subtitle: string | null } {
  switch (t.kind) {
    case "bed": return { title: `Bed ${t.label}`, subtitle: `Room ${t.room}` };
    case "room": return { title: `Room ${t.label}`, subtitle: null };
    case "floor": return { title: t.label, subtitle: null };
    case "area": return { title: t.label, subtitle: t.type };
    case "add-rooms": return { title: "Add rooms", subtitle: t.floor };
    case "add-area": return { title: "Add an area", subtitle: t.floor ?? "Whole building" };
    case "add-floor": return { title: "Add a floor", subtitle: null };
  }
}

type EditorProps = { target: EditTarget; slug: string; buildingId: string; roomTypes: RoomType[]; areaTypes: Option[]; pending: boolean; run: (action: Action, formData: FormData, saved: string) => void };

function Editor({ target: t, slug, buildingId, roomTypes, areaTypes, pending, run }: EditorProps) {
  const submit = (action: Action, extra: Record<string, string>, saved: string) => (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    for (const [key, value] of Object.entries(extra)) formData.set(key, value);
    run(action, formData, saved);
  };
  const remove = (action: Action, id: string, saved: string) => () => {
    const formData = new FormData();
    formData.set("id", id);
    run(action, formData, saved);
  };

  switch (t.kind) {
    case "bed":
      return (
        <form onSubmit={submit(updateBed, { bedId: t.id, ...(t.resident ? { status: t.status } : {}) }, "Bed saved")} className="space-y-4">
          {t.resident ? (
            <div className="flex min-h-12 items-center justify-between gap-3 rounded-lg bg-zinc-50 px-3.5 text-sm">
              <span className="min-w-0 truncate font-medium text-zinc-900">{t.resident.name}</span>
              {t.resident.id ? <Link href={`/o/${slug}/residents/${t.resident.id}`} className="inline-flex min-h-11 shrink-0 items-center font-semibold text-blue-700 hover:underline">View resident</Link> : null}
            </div>
          ) : null}
          {t.reservedFrom ? <p className="text-sm text-zinc-700">Reserved from {formatDate(t.reservedFrom)}</p> : null}
          <Field label="Bed name" name="label" defaultValue={t.label} required maxLength={LIMITS.label} autoComplete="off" />
          <Select label="Status" name="status" defaultValue={t.status} disabled={Boolean(t.resident)}>
            <option value="active">Active</option>
            <option value="maintenance">Under maintenance</option>
            <option value="blocked">Blocked</option>
          </Select>
          <Actions
            pending={pending}
            blocked={t.resident ? `Move ${t.resident.name} to another bed before changing the status or removing this bed.` : null}
            remove={{ label: "Remove bed", confirm: `Remove bed ${t.label} from room ${t.room}? Past stays are kept.`, confirmLabel: "Remove", run: remove(archiveBed, t.id, "Bed removed") }}
          />
        </form>
      );
    case "room":
      return (
        <form onSubmit={submit(updateRoom, { roomId: t.id }, "Room saved")} className="space-y-4">
          <Field label="Room name" name="label" defaultValue={t.label} required maxLength={LIMITS.label} autoComplete="off" />
          <RoomTypeSelect options={roomTypes} value={t.categoryId} beds={t.beds} />
          <Actions
            pending={pending}
            blocked={t.beds > 0 ? "To archive this room, remove its beds first." : null}
            remove={{ label: "Archive room", confirm: `Archive room ${t.label}?`, confirmLabel: "Archive", run: remove(archiveRoom, t.id, "Room archived") }}
          />
        </form>
      );
    case "floor":
      return (
        <form onSubmit={submit(renameFloor, { floorId: t.id }, "Floor saved")} className="space-y-4">
          <Field label="Floor name" name="label" defaultValue={t.label} required maxLength={LIMITS.label} autoComplete="off" />
          <Actions
            pending={pending}
            blocked={t.rooms > 0 ? "To archive this floor, archive its rooms first." : null}
            remove={{ label: "Archive floor", confirm: `Archive "${t.label}"?`, confirmLabel: "Archive", run: remove(archiveFloor, t.id, "Floor archived") }}
          />
        </form>
      );
    case "area":
      return <Actions pending={pending} save={false} remove={{ label: "Remove area", confirm: `Remove ${t.label}?`, confirmLabel: "Remove", run: remove(archiveArea, t.id, "Area removed") }} />;
    case "add-rooms":
      return (
        <form onSubmit={submit(addRooms, { floorId: t.floorId, bedStyle: t.bedStyle }, "Rooms added")} className="space-y-4">
          <NewRoomFields roomTypes={roomTypes} />
          <SubmitButton>Add rooms</SubmitButton>
        </form>
      );
    case "add-area":
      return (
        <form onSubmit={submit(addArea, { buildingId, floorId: t.floorId ?? "" }, "Area added")} className="space-y-4">
          <Field label="Name" name="name" required maxLength={LIMITS.label} autoComplete="off" placeholder={t.floorId ? "e.g. Washroom 1" : "e.g. Dining hall"} />
          <TypeSelect name="areaTypeId" options={areaTypes} value={null} />
          <SubmitButton>Add area</SubmitButton>
        </form>
      );
    case "add-floor":
      return (
        <form onSubmit={submit(addFloor, { buildingId }, "Floor added")} className="space-y-4">
          <Field label="Floor name" name="label" required maxLength={LIMITS.label} autoComplete="off" placeholder="e.g. 2nd floor, Terrace" />
          <SubmitButton>Add floor</SubmitButton>
        </form>
      );
  }
}

/** Room types that are too small for the beds already in the room cannot be chosen, and the reason is shown. */
function RoomTypeSelect({ options, value, beds }: { options: RoomType[]; value: string | null; beds: number }) {
  const tooSmall = (o: RoomType) => o.bedLimit !== null && o.bedLimit < beds;
  const current = options.find((o) => o.id === value);
  const full = current?.bedLimit != null && beds >= current.bedLimit;
  const hint = full
    ? "This room is full. To add a bed, choose a bigger type."
    : options.some(tooSmall) ? `This room has ${beds} beds. For a smaller type, remove beds first.` : undefined;
  return (
    <Select label="Type" name="categoryId" defaultValue={value ?? ""} hint={hint}>
      <option value="">No type</option>
      {options.map((o) => <option key={o.id} value={o.id} disabled={tooSmall(o) && o.id !== value}>{o.name}</option>)}
    </Select>
  );
}

/** Type first: it fills in the number of beds and sets the most that can be typed. */
function NewRoomFields({ roomTypes }: { roomTypes: RoomType[] }) {
  const [typeId, setTypeId] = useState("");
  const [beds, setBeds] = useState("2");
  const limit = roomTypes.find((o) => o.id === typeId)?.bedLimit ?? null;
  return (
    <>
      <Select label="Type" name="categoryId" value={typeId} onChange={(e) => {
        setTypeId(e.target.value);
        const next = roomTypes.find((o) => o.id === e.target.value)?.bedLimit;
        if (next) setBeds(String(next));
      }}>
        <option value="">No type</option>
        {roomTypes.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
      </Select>
      <div className="grid grid-cols-2 gap-3">
        <Field label="How many rooms" name="count" type="number" inputMode="numeric" min={1} max={50} defaultValue={1} required />
        <Field label="Beds in each" name="beds" type="number" inputMode="numeric" min={0} max={limit ?? LIMITS.bedsPerRoom} value={beds} onChange={(e) => setBeds(e.target.value)} required />
      </div>
    </>
  );
}

function TypeSelect({ name, options, value }: { name: string; options: Option[]; value: string | null }) {
  return (
    <Select label="Type" name={name} defaultValue={value ?? ""}>
      <option value="">No type</option>
      {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
    </Select>
  );
}

/** Save on the left, a quiet Remove on the right that always asks first. When removing is not possible, says why instead. */
function Actions({ pending, save = true, blocked, remove }: { pending: boolean; save?: boolean; blocked?: string | null; remove: { label: string; confirm: string; confirmLabel: string; run: () => void } }) {
  const [asking, setAsking] = useState(false);
  return (
    <>
      {blocked ? <p className="text-sm text-zinc-600">{blocked}</p> : null}
      <div className="flex items-center justify-between gap-3 pt-1">
        {save ? <SubmitButton>Save</SubmitButton> : null}
        {blocked ? null : (
          <button type="button" disabled={pending} onClick={() => setAsking(true)} className={`inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-60 ${save ? "-mr-3" : "-ml-3"}`}>
            {remove.label}
          </button>
        )}
      </div>
      <ConfirmDialog open={asking} title={remove.label} body={remove.confirm} confirmLabel={remove.confirmLabel} danger onCancel={() => setAsking(false)} onConfirm={() => { setAsking(false); remove.run(); }} />
    </>
  );
}

/** Any button that opens the edit panel. */
export function EditButton({ target, className, label, children }: { target: EditTarget; className: string; label?: string; children: ReactNode }) {
  const { edit } = useEditor();
  return <button type="button" aria-haspopup="dialog" aria-label={label} onClick={() => edit(target)} className={className}>{children}</button>;
}

/** The last tile of a bed grid. One tap adds one bed, named after the ones already there. */
export function AddBedButton({ roomId, room, bedStyle }: { roomId: string; room: string; bedStyle: BedStyle }) {
  const { slug, notify } = useEditor();
  const [pending, start] = useTransition();
  const add = () => {
    const formData = new FormData();
    for (const [key, value] of Object.entries({ slug, roomId, count: "1", bedStyle })) formData.set(key, value);
    start(async () => {
      const result = await addBeds(undefined, formData);
      notify(result?.error ? { text: result.error, bad: true } : { text: `Bed added to room ${room}`, bad: false });
    });
  };
  return (
    <button type="button" onClick={add} disabled={pending} aria-busy={pending} aria-label={`Add bed to room ${room}`}
      className="flex h-16 w-full items-center justify-center gap-1 rounded-lg border border-dashed border-zinc-300 px-2 text-xs font-semibold text-zinc-600 hover:border-blue-600 hover:bg-blue-50 hover:text-blue-700 disabled:opacity-70">
      {pending ? <Spinner /> : <><Icon name="plus" className="h-4 w-4 shrink-0" />Add bed</>}
    </button>
  );
}

/** One floor: name and numbers always visible, rooms below. Opens and closes on tap and keeps its state when the page refreshes. */
export function FloorSection({ title, summary, defaultOpen, action, children }: { title: string; summary: string; defaultOpen: boolean; action?: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  const contentId = useId();
  return (
    <section className="rounded-xl border border-zinc-200 bg-white shadow-card">
      <div className="flex items-center gap-1 pr-2 sm:pr-4">
        <h2 className="min-w-0 flex-1">
          <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls={contentId} className="flex min-h-16 w-full items-center gap-3 py-3 pl-4 pr-2 text-left sm:pl-6">
            <Icon name="chevron" className={`h-4 w-4 shrink-0 text-zinc-500 transition-transform duration-200 ${open ? "rotate-90" : ""}`} />
            <span className="min-w-0">
              <span className="block break-words font-display text-xl font-medium text-zinc-900">{title}</span>
              <span className="mt-0.5 block font-sans text-sm font-normal text-zinc-600">{summary}</span>
            </span>
          </button>
        </h2>
        {action}
      </div>
      <div id={contentId} hidden={!open} className="border-t border-zinc-100 p-3 sm:p-6">{open ? children : null}</div>
    </section>
  );
}

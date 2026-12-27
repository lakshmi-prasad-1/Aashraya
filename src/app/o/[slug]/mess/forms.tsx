import { ActionForm, Field, SmallButton, SubmitButton } from "@/components/ui";
import { deleteMessSlot, removeMessChange, saveMessChange, saveMessDay, saveMessSlot } from "@/features/mess/actions";
import { WEEKDAYS, type Meal, type MessDay } from "@/features/mess/menu";

const area = "w-full border bg-white px-3.5 py-3 text-base sm:text-sm";
const check = "flex min-h-10 items-center gap-2 text-sm text-zinc-700";

/** Other food, another time, not served, or a note, for one date. Starts from what is set for that date now. */
export function ChangeForm({ slug, buildingId, date, meal: m }: { slug: string; buildingId: string | null; date: string; meal: Meal }) {
  return (
    <ActionForm action={saveMessChange} className="space-y-3" hidden={{
      slug, slotId: m.slot, buildingId: buildingId ?? "", date,
      usualItems: m.usual_items ?? "", usualClosed: m.usual_closed ? "1" : "", usualStarts: m.usual_starts, usualEnds: m.usual_ends,
    }}>
      <label className="block text-sm">
        <span className="mb-2 block font-medium text-zinc-700">Food on this day</span>
        <textarea name="items" rows={2} maxLength={500} defaultValue={m.items ?? m.usual_items ?? ""} className={area} />
      </label>
      <label className={check}><input type="checkbox" name="closed" defaultChecked={m.closed} className="h-4 w-4 accent-blue-700" />Not served on this day</label>
      <div className="grid grid-cols-2 gap-3 sm:max-w-sm">
        <Field label="From" name="starts" type="time" defaultValue={m.starts} required />
        <Field label="To" name="ends" type="time" defaultValue={m.ends} required />
      </div>
      <Field label="Note for residents" name="note" optional maxLength={200} defaultValue={m.note ?? ""} placeholder="No gas supply today" />
      <SubmitButton>Save change</SubmitButton>
    </ActionForm>
  );
}

/** Always mounted, so its message stays on screen after the change itself is gone. */
export function UndoChange({ slug, meal: m, show }: { slug: string; meal: Meal; show: boolean }) {
  return (
    <ActionForm action={removeMessChange} hidden={{ slug, changeId: m.change ?? "" }} className="space-y-2">
      {show ? <SmallButton pendingText="Undoing…">Use the usual menu</SmallButton> : null}
    </ActionForm>
  );
}

/** The usual food of one weekday, for every meal, with the option to save the same food to other weekdays. */
export function WeekdayForm({ slug, menuId, day }: { slug: string; menuId: string; day: MessDay }) {
  return (
    <ActionForm action={saveMessDay} hidden={{ slug, menuId, weekdays: String(day.weekday) }} className="space-y-5">
      {day.meals.map((m) => (
        <div key={m.slot}>
          <input type="hidden" name="slotIds" value={m.slot} />
          <label className="block text-sm">
            <span className="mb-2 block font-medium text-zinc-700">{m.name}</span>
            <textarea name={`items_${m.slot}`} rows={2} maxLength={500} defaultValue={m.usual_items ?? ""} className={area} />
          </label>
          <label className={check}><input type="checkbox" name={`closed_${m.slot}`} defaultChecked={m.usual_closed} className="h-4 w-4 accent-blue-700" />Not served on {WEEKDAYS[day.weekday - 1]}s</label>
        </div>
      ))}
      <fieldset className="border-t border-zinc-100 pt-4">
        <legend className="sr-only">Copy to other days</legend>
        <p className="mb-1 text-sm font-medium text-zinc-700">Use the same food on <span className="text-xs font-normal text-zinc-500">(replaces what is set on those days)</span></p>
        <div className="flex flex-wrap gap-x-4">
          {WEEKDAYS.map((name, i) => i + 1 === day.weekday ? null : (
            <label key={name} className={check}><input type="checkbox" name="weekdays" value={i + 1} className="h-4 w-4 accent-blue-700" />{name}</label>
          ))}
        </div>
      </fieldset>
      <SubmitButton>Save {WEEKDAYS[day.weekday - 1]}</SubmitButton>
    </ActionForm>
  );
}

/** Name and time of a meal. Without `meal` it adds a new one. */
export function SlotForm({ slug, menuId, meal: m }: { slug: string; menuId: string; meal?: Meal }) {
  return (
    <div className="space-y-2">
      <ActionForm action={saveMessSlot} hidden={{ slug, menuId, slotId: m?.slot ?? "" }} className="space-y-3">
        <div className="grid grid-cols-2 items-end gap-3 sm:grid-cols-[minmax(0,1fr)_9rem_9rem_auto]">
          <div className="col-span-2 sm:col-span-1"><Field label="Meal" name="name" defaultValue={m?.name ?? ""} required maxLength={40} /></div>
          <Field label="From" name="starts" type="time" defaultValue={m?.usual_starts ?? ""} required />
          <Field label="To" name="ends" type="time" defaultValue={m?.usual_ends ?? ""} required />
          <SubmitButton>{m ? "Save" : "Add meal"}</SubmitButton>
        </div>
      </ActionForm>
      {m ? (
        <ActionForm action={deleteMessSlot} hidden={{ slug, slotId: m.slot }}>
          <SmallButton danger dialog dialogTitle={`Remove ${m.name}`} dialogConfirmLabel="Remove"
            confirm={`Remove ${m.name} from this menu? Its weekly food and any changes for coming days are removed too.`}>Remove</SmallButton>
        </ActionForm>
      ) : null}
    </div>
  );
}

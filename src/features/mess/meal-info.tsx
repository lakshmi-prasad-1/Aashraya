import { Badge } from "@/components/kit";
import { timeRange, type Meal, type MealState } from "./menu";

/**
 * One meal as everyone sees it: name, time, food, and, when it differs from the usual menu, what changed and what it
 * would normally have been. Used by the residents' pages and the management page, so both always read the same.
 */
export function MealInfo({ meal: m, state, showMissing = true }: { meal: Meal; state?: MealState; showMissing?: boolean }) {
  const usualFood = m.usual_closed ? "not served" : m.usual_items;
  const tellUsual = m.food_changed && usualFood && usualFood !== m.items;
  return (
    <div>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h4 className="text-sm font-semibold text-zinc-900">{m.name}</h4>
        <span className="text-sm tabular-nums text-zinc-600">{timeRange(m.starts, m.ends)}</span>
        {state === "now" ? <Badge tone="brand">Serving now</Badge> : state === "next" ? <Badge>Next</Badge> : state === "over" && !m.closed ? <Badge>Finished</Badge> : null}
        {/* red only when it was called off for this day; a meal that is never served on this weekday is not news */}
        {m.closed ? <Badge tone={m.food_changed && !m.usual_closed ? "bad" : "neutral"}>Not served</Badge> : null}
        {m.change ? <Badge tone="warn">{m.food_changed ? "Changed" : m.time_changed ? "Time changed" : "Note"}</Badge> : null}
      </div>
      {m.closed ? null : m.items ? <p className="mt-1 whitespace-pre-line break-words text-sm leading-6 text-zinc-800">{m.items}</p>
        : showMissing ? <p className="mt-1 text-sm text-zinc-500">Not added yet</p> : null}
      {m.note ? <p className="mt-1 break-words text-sm text-zinc-700">{m.note}</p> : null}
      {tellUsual ? <p className="mt-1 whitespace-pre-line break-words text-xs text-zinc-600">Usually: {usualFood}</p> : null}
      {m.time_changed ? <p className="mt-1 text-xs text-zinc-600">Usual time: {timeRange(m.usual_starts, m.usual_ends)}</p> : null}
    </div>
  );
}

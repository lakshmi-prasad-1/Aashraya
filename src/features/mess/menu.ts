import { z } from "zod";

/** 1 = Monday ... 7 = Sunday, the way the database numbers them. */
export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;

const mealSchema = z.object({
  slot: z.string(), name: z.string(), starts: z.string(), ends: z.string(),
  /** What is served on this date (the change if there is one, else the usual food). Null = not added yet, or not served. */
  items: z.string().nullable(), closed: z.boolean(), note: z.string().nullable(),
  change: z.string().nullable(), change_shared: z.boolean(), food_changed: z.boolean(), time_changed: z.boolean(),
  usual_items: z.string().nullable(), usual_closed: z.boolean(), usual_starts: z.string(), usual_ends: z.string(),
});
export type Meal = z.infer<typeof mealSchema>;

const messSchema = z.object({
  menu_id: z.string().nullable(), own: z.boolean().nullable(), today: z.string(), now: z.string(),
  days: z.array(z.object({ date: z.string(), weekday: z.number(), meals: z.array(mealSchema) })),
});
export type Mess = z.infer<typeof messSchema>;
export type MessDay = Mess["days"][number];

/** Reads what the database functions mess_days() and my_mess() return. Null when there is nothing to show. */
export function parseMess(data: unknown): Mess | null {
  const parsed = messSchema.safeParse(data);
  return parsed.success ? parsed.data : null;
}

/** "07:30" -> "7:30 AM". */
export function clock(time: string): string {
  const [h, m] = time.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}
export const timeRange = (starts: string, ends: string) => `${clock(starts)} to ${clock(ends)}`;

export type MealState = "now" | "next" | "over" | "later";

/** Where each of today's meals stands at `now` ("HH:MM"). A meal that ends after midnight counts as running until then. */
export function mealStates(meals: Pick<Meal, "slot" | "starts" | "ends" | "closed">[], now: string): Map<string, MealState> {
  const states = new Map<string, MealState>();
  let nextFound = false;
  for (const m of meals) {
    const running = m.ends > m.starts ? now >= m.starts && now < m.ends : now >= m.starts;
    if (now < m.starts) {
      const isNext = !m.closed && !nextFound;
      if (isNext) nextFound = true;
      states.set(m.slot, isNext ? "next" : "later");
    } else states.set(m.slot, running && !m.closed ? "now" : "over");
  }
  return states;
}

/** "Today", "Tomorrow", or the weekday, with the date. `date` and `today` are YYYY-MM-DD. */
export function dayTitle(day: Pick<MessDay, "date" | "weekday">, today: string): string {
  const gap = Math.round((Date.parse(day.date) - Date.parse(today)) / 86400000);
  return gap === 0 ? "Today" : gap === 1 ? "Tomorrow" : WEEKDAYS[day.weekday - 1];
}

/** Meals of a day that differ from the usual menu, for the "changed" notes. */
export const changedMeals = (day: MessDay | undefined) => (day?.meals ?? []).filter((m) => m.change !== null);

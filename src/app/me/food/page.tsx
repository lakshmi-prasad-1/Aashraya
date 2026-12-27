import { redirect } from "next/navigation";
import { Card, PageHeader } from "@/components/kit";
import { formatDate } from "@/lib/format";
import { dayTitle, mealStates } from "@/features/mess/menu";
import { MealInfo } from "@/features/mess/meal-info";
import { getMyMess } from "@/features/portal/mess";

export const metadata = { title: "Food" };

export default async function FoodPage() {
  const mess = await getMyMess();
  if (!mess) redirect("/me");

  return (
    <>
      <PageHeader title="Food" />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        {mess.days.map((day) => {
          const today = day.date === mess.today;
          const states = today ? mealStates(day.meals, mess.now) : null;
          return (
            <Card key={day.date} className={today ? "lg:col-span-2" : ""}>
              <h2 className="flex flex-wrap items-baseline gap-x-2 font-display text-xl font-medium text-zinc-900">
                {dayTitle(day, mess.today)}<span className="font-sans text-sm text-zinc-600">{formatDate(day.date)}</span>
              </h2>
              <ul className="mt-3 divide-y divide-zinc-100">
                {day.meals.map((m) => <li key={m.slot} className="py-3 first:pt-0 last:pb-0"><MealInfo meal={m} state={states?.get(m.slot)} /></li>)}
              </ul>
            </Card>
          );
        })}
      </div>
    </>
  );
}

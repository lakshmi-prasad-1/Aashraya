import Link from "next/link";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { addDays, formatDate, todayIn } from "@/lib/format";
import { isValidIsoDate } from "@/lib/validation";
import { Card, EmptyState, PageHeader, SectionTitle } from "@/components/kit";
import { Disclosure, InlineDisclosure } from "@/components/disclosure";
import { ActionForm, SmallButton, SubmitButton } from "@/components/ui";
import { removeBuildingMessMenu, startMessMenu } from "@/features/mess/actions";
import { MealInfo } from "@/features/mess/meal-info";
import { dayTitle, mealStates, parseMess, WEEKDAYS } from "@/features/mess/menu";
import { ChangeForm, SlotForm, UndoChange, WeekdayForm } from "./forms";

export const metadata = { title: "Mess menu" };

const MAX_AHEAD = 84; // a change can be set 90 days ahead; the last page of 7 days still fits
const loadError = <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800">Could not load the menu. Please refresh.</p>;

export default async function MessPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ building?: string; from?: string }> }) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const { org, can } = await getOrgContext(slug);
  const supabase = await createClient();
  const today = todayIn(org.timezone);
  const from = sp.from && isValidIsoDate(sp.from) && sp.from > today && sp.from <= addDays(today, MAX_AHEAD) ? sp.from : today;
  const days = (building: string | null) => supabase.rpc("mess_days", { p_org: org.id, p_building: building as string, p_from: from, p_days: 7 });

  // The list is already limited to the buildings this person may see. The shared menu is read alongside; most people need it.
  const [buildingsRes, menusRes, sharedEdit, sharedDays, manage] = await Promise.all([
    supabase.from("buildings").select("id, name").eq("organization_id", org.id).is("archived_at", null).order("name"),
    supabase.from("mess_menus").select("building_id").eq("organization_id", org.id),
    supabase.rpc("can_edit_mess", { p_org: org.id, p_building: null as unknown as string }),
    days(null),
    can("mess.manage"),
  ]);
  if (buildingsRes.error || menusRes.error) {
    console.error("mess page: could not load", buildingsRes.error ?? menusRes.error);
    return loadError;
  }
  const buildings = buildingsRes.data ?? [];
  const owns = new Set((menusRes.data ?? []).map((m) => m.building_id).filter(Boolean));
  const sharedExists = (menusRes.data ?? []).some((m) => m.building_id === null);
  const canEditShared = sharedEdit.data === true;

  // Someone who cannot edit the shared menu starts on their own building, where they can.
  const picked = buildings.find((b) => b.id === sp.building) ?? (canEditShared || sp.building === "all" ? null : buildings[0] ?? null);
  const daysRes = picked ? await days(picked.id) : sharedDays;
  const mess = parseMess(daysRes.data);
  if (!mess) {
    console.error("mess page: could not load the days", daysRes.error);
    return loadError;
  }

  const own = mess.own === true;
  const canEdit = picked ? manage : canEditShared;                 // changes for a day
  const canEditMenu = canEdit && (picked ? own : sharedExists);    // the weekly menu and meal times
  const hasMeals = mess.days[0].meals.length > 0;
  const week = [...mess.days].sort((a, b) => a.weekday - b.weekday);
  const meals = [...mess.days[0].meals].sort((a, b) => a.usual_starts.localeCompare(b.usual_starts));
  const href = (building: string | null, start = from) => {
    const q = new URLSearchParams();
    q.set("building", building ?? "all");
    if (start > today) q.set("from", start);
    return `/o/${slug}/mess?${q}`;
  };
  const pick = (id: string | null, label: string, note?: string) => {
    const active = (picked?.id ?? null) === id;
    return (
      <Link key={id ?? "all"} href={href(id)} aria-current={active ? "page" : undefined}
        className={`inline-flex min-h-11 items-center gap-2 rounded-lg border px-3.5 text-sm font-medium transition-colors ${active ? "border-blue-700 bg-blue-50 text-blue-800" : "border-zinc-300 bg-white text-zinc-700 hover:border-zinc-400"}`}>
        {label}{note ? <span className="text-xs font-normal text-zinc-600">{note}</span> : null}
      </Link>
    );
  };
  const pager = "inline-flex min-h-10 items-center rounded-lg border border-zinc-300 bg-white px-3 text-sm font-semibold text-zinc-700 hover:border-zinc-400";

  return (
    <>
      <PageHeader title="Mess menu" />

      {buildings.length > 1 || owns.size > 0 || (picked && canEditShared) ? (
        <nav aria-label="Whose menu" className="mb-6 flex flex-wrap gap-2">
          {pick(null, "Shared menu")}
          {buildings.map((b) => pick(b.id, b.name, owns.has(b.id) ? "Own menu" : undefined))}
        </nav>
      ) : null}

      {!mess.menu_id ? (
        <EmptyState icon="food" title="No menu yet" action={canEdit || canEditShared ? (
          <ActionForm action={startMessMenu} hidden={{ slug, orgId: org.id, buildingId: canEditShared ? "" : picked?.id ?? "" }}><SubmitButton pendingText="Creating…">Create the menu</SubmitButton></ActionForm>
        ) : undefined}>
          {canEdit || canEditShared ? "It starts with Breakfast, Lunch, Snacks and Dinner. You can change the meals and times after." : "The owner or manager has not added one."}
        </EmptyState>
      ) : (
        <>
          {picked ? (
            <Card className="mb-6">
              <p className="text-sm text-zinc-700">
                {own ? `${picked.name} has its own menu. Changes to the shared menu do not affect it.`
                  : `${picked.name} uses the shared menu. A change you make here for a day is only for this building.`}
              </p>
              {canEdit ? (
                <div className="mt-3">
                  {own && sharedExists ? (
                    <ActionForm key="remove" action={removeBuildingMessMenu} hidden={{ slug, buildingId: picked.id }}>
                      <SmallButton danger dialog dialogTitle="Use the shared menu" dialogConfirmLabel="Use the shared menu"
                        confirm={`${picked.name} goes back to the shared menu. Its own meals, weekly food and changes are deleted.`}>Use the shared menu</SmallButton>
                    </ActionForm>
                  ) : !own ? (
                    <ActionForm key="start" action={startMessMenu} hidden={{ slug, orgId: org.id, buildingId: picked.id }}>
                      <SmallButton pendingText="Copying…">Give this building its own menu</SmallButton>
                    </ActionForm>
                  ) : null}
                </div>
              ) : null}
            </Card>
          ) : null}

          {canEditMenu && hasMeals ? (
            <p className="mb-6 flex flex-wrap gap-x-5 text-sm font-medium">
              <a href="#weekly" className="inline-flex min-h-10 items-center text-blue-700 underline">Weekly menu</a>
              <a href="#meals" className="inline-flex min-h-10 items-center text-blue-700 underline">Meals and timings</a>
            </p>
          ) : null}

          {!hasMeals ? <EmptyState icon="food" title="No meals">{canEditMenu ? "Add a meal below. Until then residents do not see a food page." : "No food is served here."}</EmptyState> : (
            <>
              <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
                <SectionTitle hint={canEdit ? "Food not available or something special? Change it for that day only. The weekly menu stays as it is." : undefined}>
                  {from === today ? "Next 7 days" : `From ${formatDate(from)}`}
                </SectionTitle>
                <div className="flex gap-2">
                  {from > today ? <Link href={href(picked?.id ?? null, addDays(from, -7))} className={pager}>Earlier</Link> : null}
                  {addDays(from, 7) <= addDays(today, MAX_AHEAD) ? <Link href={href(picked?.id ?? null, addDays(from, 7))} className={pager}>Later</Link> : null}
                </div>
              </div>
              <div className="grid items-start gap-4 xl:grid-cols-2">
                {mess.days.map((day) => {
                  const states = day.date === mess.today ? mealStates(day.meals, mess.now) : null;
                  return (
                    <Card key={day.date}>
                      <h3 className="flex flex-wrap items-baseline gap-x-2 font-display text-lg font-medium text-zinc-900">
                        {dayTitle(day, mess.today)}<span className="font-sans text-sm text-zinc-600">{formatDate(day.date)}</span>
                      </h3>
                      <ul className="mt-3 divide-y divide-zinc-100">
                        {day.meals.map((m) => {
                          // a change set on the shared menu can be overridden here, but only undone where it was set
                          const mine = m.change !== null && (picked ? !m.change_shared : m.change_shared);
                          return (
                            <li key={m.slot} className="py-2.5">
                              <MealInfo meal={m} state={states?.get(m.slot)} />
                              {m.change && picked && m.change_shared ? <p className="mt-1 text-xs text-zinc-600">Set on the shared menu</p> : null}
                              {canEdit ? (
                                <div className="-ml-2 mt-1">
                                  <InlineDisclosure label={mine ? "Edit change" : "Change for this day"}><ChangeForm slug={slug} buildingId={picked?.id ?? null} date={day.date} meal={m} /></InlineDisclosure>
                                  <div className="ml-2"><UndoChange slug={slug} meal={m} show={mine} /></div>
                                </div>
                              ) : null}
                            </li>
                          );
                        })}
                      </ul>
                    </Card>
                  );
                })}
              </div>
            </>
          )}

          {canEditMenu && hasMeals ? (
            <>
              <div id="weekly" className="scroll-mt-20 pt-8"><SectionTitle hint="What is usually served. It repeats every week until you change it.">Weekly menu</SectionTitle></div>
              <div className="space-y-3">
                {week.map((day) => {
                  const set = day.meals.filter((m) => m.usual_items || m.usual_closed).length;
                  return (
                    <Disclosure key={day.weekday} title={WEEKDAYS[day.weekday - 1]} hint={set === day.meals.length ? "Edit" : `${set} of ${day.meals.length} added`}>
                      <WeekdayForm slug={slug} menuId={mess.menu_id!} day={day} />
                    </Disclosure>
                  );
                })}
              </div>
            </>
          ) : null}

          {canEditMenu ? (
            <>
              <div id="meals" className="scroll-mt-20 pt-8"><SectionTitle hint="Any names and any times. A meal can end after midnight.">Meals and timings</SectionTitle></div>
              <Card>
                <ul className="divide-y divide-zinc-100">
                  {meals.map((m) => <li key={m.slot} className="py-4 first:pt-0"><SlotForm slug={slug} menuId={mess.menu_id!} meal={m} /></li>)}
                </ul>
                <div className="border-t border-zinc-100 pt-4">
                  <h3 className="mb-3 text-sm font-semibold text-zinc-900">Add a meal</h3>
                  <SlotForm slug={slug} menuId={mess.menu_id!} />
                </div>
              </Card>
            </>
          ) : null}
        </>
      )}
    </>
  );
}

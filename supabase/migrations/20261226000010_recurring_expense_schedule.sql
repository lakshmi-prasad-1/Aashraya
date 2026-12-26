-- Recurring expenses are not always "every month on a day from 1 to 28": insurance is yearly, water may be every 2 months,
-- rent for the building may be due on the 31st. Each one now has its own schedule.
alter table public.recurring_expenses drop constraint recurring_expenses_day_of_month_check;
alter table public.recurring_expenses add constraint recurring_expenses_day_of_month_check check (day_of_month between 1 and 31);
alter table public.recurring_expenses
  add column every_months integer not null default 1 check (every_months between 1 and 24),
  add column start_month date not null default '2000-01-01';          -- existing ones apply to every month, as before

create or replace function public.create_monthly_recurring_expenses(p_org uuid, p_month date)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_month date := date_trunc('month', coalesce(p_month, current_date))::date;
  v_last integer := extract(day from ((v_month + interval '1 month')::date - 1))::integer;
  rec record;
  v_created integer := 0;
  v_gap integer;
begin
  if not public.has_permission(p_org, 'expenses.manage') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;

  for rec in
    select * from public.recurring_expenses r
    where r.organization_id = p_org
      and r.active = true
      and (r.building_id is null or public.can_access_building(r.building_id))
    order by r.day_of_month, r.title
  loop
    -- months since it started; it applies to this month only if that is a whole number of "every N months"
    v_gap := (extract(year from v_month)::int - extract(year from rec.start_month)::int) * 12
             + extract(month from v_month)::int - extract(month from rec.start_month)::int;
    continue when v_gap < 0 or v_gap % rec.every_months <> 0;

    if not exists (
      select 1 from public.expenses e
      where e.recurring_id = rec.id and e.recurring_month = v_month and e.voided_at is null
    ) then
      insert into public.expenses (
        organization_id, building_id, category_id, recurring_id, recurring_month,
        title, amount, expense_date, vendor, method, note
      )
      values (
        rec.organization_id, rec.building_id, rec.category_id, rec.id, v_month,
        rec.title, rec.amount,
        (v_month + (least(rec.day_of_month, v_last) - 1))::date,       -- the 31st becomes the last day of a short month
        rec.vendor, rec.method,
        coalesce(rec.notes, 'Recurring expense for ' || to_char(v_month, 'Mon YYYY'))
      );
      v_created := v_created + 1;
    end if;
  end loop;

  return v_created;
end $$;

-- The Expenses page shows four spending totals for a month. It used to get them from dashboard_summary(), which also works
-- out beds, rent billed, overdue ages, deposits and a six-month chart (about 145 ms in the database) and throws all of that
-- away. This returns only the spending part, with the same permission checks and the same figures.
create or replace function public.spending_summary(p_org uuid, p_building uuid, p_from date, p_to date)
returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare
  v_exp numeric := 0;
  v_sal numeric := 0;
  v_adv numeric := 0;
begin
  if not public.has_permission(p_org, 'reports.view') then
    raise exception 'You do not have permission to view reports' using errcode = '42501';
  end if;
  if p_building is not null then
    if not exists (select 1 from public.buildings b where b.id = p_building and b.organization_id = p_org)
       or not public.can_access_building(p_building) then
      raise exception 'You do not have access to this building' using errcode = '42501';
    end if;
  end if;
  if p_from is null or p_to is null or p_from > p_to then
    raise exception 'Choose a valid date range' using errcode = '22023';
  end if;

  select
    coalesce(sum(s.amount) filter (where s.source = 'expense'), 0),
    coalesce(sum(s.amount) filter (where s.source = 'salary'), 0),
    coalesce(sum(s.amount) filter (where s.source = 'staff_advance'), 0)
    into v_exp, v_sal, v_adv
  from public.spending_entries s
  where s.organization_id = p_org
    and s.spent_on between p_from and p_to
    and (p_building is null or s.building_id = p_building);

  return jsonb_build_object(
    'salaries_included', p_building is null and public.has_permission(p_org, 'staff.view'),
    'spending', jsonb_build_object('expenses', v_exp, 'salaries', v_sal, 'advances', v_adv, 'total', v_exp + v_sal + v_adv)
  );
end $$;

revoke execute on function public.spending_summary(uuid, uuid, date, date) from public, anon;
grant execute on function public.spending_summary(uuid, uuid, date, date) to authenticated;

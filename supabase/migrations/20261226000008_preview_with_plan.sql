-- The preview can now take a fee plan, so it shows the plan's own cycle (every 3 months, one time) the same way a real fee would.
drop function if exists public.preview_billing(uuid, uuid, date, numeric, jsonb, integer);
create or replace function public.preview_billing(
  p_org uuid, p_building uuid, p_start date, p_amount numeric, p_options jsonb default '{}'::jsonb, p_terms integer default 4,
  p_plan uuid default null)
returns table (term_no integer, period_start date, period_end date, due_date date, amount numeric, part boolean)
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb; k integer := 0; n integer := 0; t record;
begin
  if not (public.has_permission(p_org, 'fees.view') or public.has_permission(p_org, 'fees.manage')) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_building is not null and not public.can_access_building(p_building) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  v := public._resolve_terms(p_org, p_building, p_plan, coalesce(p_options, '{}'::jsonb));
  while n < least(greatest(coalesce(p_terms, 4), 1), 24) and k < 200 loop
    select * into t from public._term_row(v ->> 'cycle_unit', (v ->> 'cycle_every')::integer, v ->> 'period_anchor', v ->> 'first_period',
                                          v ->> 'due_basis', (v ->> 'due_offset_days')::integer, (v ->> 'due_day_of_month')::integer,
                                          (v ->> 'due_month_shift')::integer, p_start, coalesce(p_amount, 1000), k);
    if not t.skip then
      term_no := k; period_start := t.ps; period_end := t.pe; due_date := t.due; amount := t.amt; part := t.part;
      return next; n := n + 1;
    end if;
    k := k + 1;
    exit when v ->> 'cycle_unit' is null;
  end loop;
end $$;
revoke execute on function public.preview_billing(uuid, uuid, date, numeric, jsonb, integer, uuid) from public, anon;
grant execute on function public.preview_billing(uuid, uuid, date, numeric, jsonb, integer, uuid) to authenticated;

-- Phase 7: dashboard numbers.
-- One read-only function. It runs as the CALLER (security invoker), so row level security decides what each
-- person's numbers include: a manager with two buildings gets totals for those two buildings only.
-- Nothing is stored; every figure is computed from the immutable ledger rows.
--
-- Definitions (also shown on the dashboard):
--   billed      = fee dues with a due date in the period, plus penalties, minus discounts and waivers
--   collected   = payments received (not reversed) with a payment date in the period. Deposits are NOT included.
--   outstanding = unpaid part of dues up to today (overdue) and later (upcoming), regardless of the period
--   spending    = expenses (not voided) + salaries paid (not reversed, net of advance recovery) + advances given
--   net cash    = collected - spending
-- Salaries and staff advances belong to the organization, not one building, so they are left out when a single
-- building is selected.

create or replace function public.dashboard_summary(
  p_org uuid, p_building uuid, p_from date, p_to date, p_today date
) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare
  v_fees boolean;
  v_staff boolean;
  v_salaries_included boolean;
  v_beds jsonb;
  v_residents integer;
  v_billed numeric := 0;
  v_collected numeric := 0;
  v_over_total numeric := 0;
  v_over_30 numeric := 0;
  v_over_60 numeric := 0;
  v_over_61 numeric := 0;
  v_over_people integer := 0;
  v_upcoming numeric := 0;
  v_exp numeric := 0;
  v_sal numeric := 0;
  v_adv numeric := 0;
  v_deposits numeric := 0;
  v_series jsonb;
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

  v_fees := public.has_permission(p_org, 'fees.view');
  v_staff := public.has_permission(p_org, 'staff.view');
  v_salaries_included := p_building is null and v_staff;

  -- Beds (state today)
  select jsonb_build_object(
      'total', count(*),
      'occupied', count(*) filter (where d.bed_status = 'active' and d.resident_id is not null),
      'vacant', count(*) filter (where d.bed_status = 'active' and d.resident_id is null),
      'unavailable', count(*) filter (where d.bed_status <> 'active'))
    into v_beds
  from public.bed_directory d
  where d.organization_id = p_org and (p_building is null or d.building_id = p_building);

  select count(*) into v_residents
  from public.residents r
  where r.organization_id = p_org and r.status = 'active' and r.archived_at is null
    and (p_building is null or r.building_id = p_building);

  if v_fees then
    select coalesce(sum(b.amount + b.adjustment), 0) into v_billed
    from public.due_balances b
    where b.organization_id = p_org and (p_building is null or b.building_id = p_building)
      and b.due_date between p_from and p_to;

    select coalesce(sum(p.amount), 0) into v_collected
    from public.payments p
    where p.organization_id = p_org and (p_building is null or p.building_id = p_building)
      and p.reversed_at is null and p.paid_on between p_from and p_to;

    select
      coalesce(sum(b.outstanding) filter (where b.due_date < p_today), 0),
      coalesce(sum(b.outstanding) filter (where b.due_date < p_today and p_today - b.due_date <= 30), 0),
      coalesce(sum(b.outstanding) filter (where b.due_date < p_today and p_today - b.due_date between 31 and 60), 0),
      coalesce(sum(b.outstanding) filter (where b.due_date < p_today and p_today - b.due_date > 60), 0),
      count(distinct b.resident_id) filter (where b.due_date < p_today),
      coalesce(sum(b.outstanding) filter (where b.due_date >= p_today), 0)
      into v_over_total, v_over_30, v_over_60, v_over_61, v_over_people, v_upcoming
    from public.due_balances b
    where b.organization_id = p_org and (p_building is null or b.building_id = p_building)
      and b.outstanding > 0;

    select coalesce(sum(rb.deposit_balance), 0) into v_deposits
    from public.resident_balances rb
    where rb.organization_id = p_org and (p_building is null or rb.building_id = p_building);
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

  -- Last six months (cash basis), ending with the month of p_today
  select coalesce(jsonb_agg(jsonb_build_object('month', to_char(m.d, 'YYYY-MM'), 'collected', m.collected, 'spent', m.spent)
                            order by m.d), '[]'::jsonb)
    into v_series
  from (
    select gs.d::date as d,
      case when v_fees then (
        select coalesce(sum(p.amount), 0) from public.payments p
        where p.organization_id = p_org and (p_building is null or p.building_id = p_building)
          and p.reversed_at is null
          and p.paid_on >= gs.d::date and p.paid_on < (gs.d + interval '1 month')::date) else 0 end as collected,
      (select coalesce(sum(s.amount), 0) from public.spending_entries s
        where s.organization_id = p_org and (p_building is null or s.building_id = p_building)
          and s.spent_on >= gs.d::date and s.spent_on < (gs.d + interval '1 month')::date) as spent
    from generate_series(date_trunc('month', p_today) - interval '5 months', date_trunc('month', p_today), interval '1 month') as gs(d)
  ) m;

  return jsonb_build_object(
    'fees_visible', v_fees,
    'salaries_included', v_salaries_included,
    'beds', v_beds,
    'active_residents', v_residents,
    'billed', v_billed,
    'collected', v_collected,
    'overdue', jsonb_build_object('total', v_over_total, 'd0_30', v_over_30, 'd31_60', v_over_60, 'd61_plus', v_over_61, 'residents', v_over_people),
    'upcoming', v_upcoming,
    'outstanding', v_over_total + v_upcoming,
    'spending', jsonb_build_object('expenses', v_exp, 'salaries', v_sal, 'advances', v_adv, 'total', v_exp + v_sal + v_adv),
    'net_cash', v_collected - (v_exp + v_sal + v_adv),
    'deposits_held', v_deposits,
    'series', v_series
  );
end $$;

revoke execute on function public.dashboard_summary(uuid, uuid, date, date, date) from public, anon;
grant execute on function public.dashboard_summary(uuid, uuid, date, date, date) to authenticated;

-- Changing a fee a second time before the first change had started counted its periods from the beginning again, so the
-- period that was running got billed twice. Only the calculation of the first period (v_k) is different from 20261227000040.
create or replace function public._change_fee(p_assignment uuid, p_building uuid, p_on date, p_timing text, p_change jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  a public.resident_fee_assignments;
  plan public.fee_plans;
  t record; d record;
  v_action text := coalesce(p_change ->> 'action', 'keep');
  v_today date;
  v_amount numeric; v_label text; v_plan uuid; v_service text;
  v_terms jsonb; v_fresh boolean := false;
  v_k integer; v_n integer := 0; v_out numeric; v_new uuid; v_start date;
  v_from date; v_days integer; v_left integer; v_rate numeric; v_diff numeric; v_take numeric;
  v_credit numeric := 0; v_rest numeric := 0; v_extra numeric := 0; v_guard integer := 0;
begin
  select * into a from public.resident_fee_assignments where id = p_assignment for update;
  if not found or a.status <> 'active' or a.cycle_unit is null then
    raise exception 'Choose an active repeating fee' using errcode = '23514';
  end if;
  if v_action not in ('keep', 'amount', 'plan', 'stop') then raise exception 'Choose what happens to %', a.label using errcode = '23514'; end if;
  if p_timing not in ('next', 'now') then raise exception 'Choose when the new amount starts' using errcode = '23514'; end if;
  v_today := public._org_today(a.organization_id);
  v_amount := a.amount; v_label := a.label; v_plan := a.plan_id; v_service := a.service;

  if v_action = 'amount' then
    v_amount := (p_change ->> 'amount')::numeric;
  elsif v_action = 'plan' then
    select * into plan from public.fee_plans
     where id = nullif(p_change ->> 'plan', '')::uuid and organization_id = a.organization_id and archived_at is null and (building_id is null or building_id = p_building);
    if not found then raise exception 'That fee plan is not available in this building' using errcode = '23514'; end if;
    v_amount := coalesce(nullif(p_change ->> 'amount', '')::numeric, plan.amount);
    v_label := plan.name; v_plan := plan.id; v_service := plan.service;
    v_terms := public._resolve_terms(a.organization_id, p_building, plan.id, '{}'::jsonb);
    if v_terms ->> 'cycle_unit' is null then raise exception 'That plan is a one-time charge. Choose a repeating plan.' using errcode = '23514'; end if;
    -- a plan with another rhythm (weekly instead of monthly) cannot continue the old periods: it starts its own
    v_fresh := (v_terms ->> 'cycle_unit', (v_terms ->> 'cycle_every')::integer) is distinct from (a.cycle_unit, a.cycle_every);
  end if;
  if v_action <> 'stop' and (v_amount is null or v_amount <= 0 or v_amount <> round(v_amount, 2)) then
    raise exception 'Enter an amount above 0 with at most 2 decimals' using errcode = '23514';
  end if;

  if v_action <> 'stop' and a.building_id = p_building and not v_fresh and v_amount = a.amount and v_plan is not distinct from a.plan_id then
    return null;                                                                  -- nothing changes
  end if;

  -- The first period that can carry the new amount: periods that began before the change, or that a payment or an
  -- adjustment already touched, stay as they are.
  -- (A fee that continues an earlier one begins at a later period number, so its own first period is the lowest possible.)
  select coalesce(max(f.term_no) + 1, (select min(g.term_no) from public.fee_dues g where g.assignment_id = a.id), 0) into v_k from public.fee_dues f
   where f.assignment_id = a.id
     and (f.period_start < p_on
          or exists (select 1 from public.payment_allocations pa join public.payments p on p.id = pa.payment_id
                      where pa.due_id = f.id and p.reversed_at is null)
          or exists (select 1 from public.fee_adjustments x where x.due_id = f.id));

  -- cancel the periods that will be charged again at the new amount
  for d in select f.id from public.fee_dues f where f.assignment_id = a.id and f.term_no >= v_k loop
    v_n := v_n + 1;
    v_out := public._due_outstanding(d.id);
    if v_out > 0 then
      insert into public.fee_adjustments (organization_id, building_id, resident_id, due_id, kind, amount, reason)
        values (a.organization_id, a.building_id, a.resident_id, d.id, 'waiver', v_out,
                case when v_action = 'stop' then 'Cancelled: this fee was stopped'
                     when v_amount <> a.amount then 'Replaced: rent changed from ' || a.amount || ' to ' || v_amount
                     else 'Replaced: the fee continues in the new place' end);
    end if;
  end loop;

  -- Periods before the change that were never billed: the ones still running or ahead are billed at the old amount
  -- (otherwise the new amount would start too early). Periods that are completely over are left alone.
  if v_n = 0 then
    loop
      v_guard := v_guard + 1;
      exit when v_guard > 200;
      select * into t from public._term_row(a.cycle_unit, a.cycle_every, a.period_anchor, a.first_period, a.due_basis, a.due_offset_days,
                                            a.due_day_of_month, a.due_month_shift, a.start_date, a.amount, v_k);
      exit when t.ps >= p_on;
      if not t.skip and t.pe >= v_today then perform public._generate_dues(a.id, 1, v_k); end if;
      v_k := v_k + 1;
    end loop;
  end if;

  -- The remaining days of periods that stay as billed: also those of the fee this one replaced, if they are still running.
  if p_timing = 'now' then
    for d in
      with recursive chain as (
        select x.id, x.replaces, x.amount, x.cycle_unit, x.cycle_every, coalesce(x.rate_from, x.start_date) as rate_from, 0 as depth
          from public.resident_fee_assignments x where x.id = a.id
        union all
        select x.id, x.replaces, x.amount, x.cycle_unit, x.cycle_every, coalesce(x.rate_from, x.start_date), c.depth + 1
          from chain c join public.resident_fee_assignments x on x.id = c.replaces where c.depth < 20
      )
      select f.id, f.period_start as ps, f.period_end as pe, f.amount, c.amount as own_rate,
             (select r.amount from chain r where r.rate_from <= greatest(p_on, f.period_start) order by r.depth limit 1) as rate,
             greatest(f.amount - coalesce((select sum(x.amount) from public.fee_adjustments x where x.due_id = f.id and x.kind in ('discount', 'waiver')
                                              and x.reason not like 'Fee change:%'), 0), 0) as charged
        from chain c join public.fee_dues f on f.assignment_id = c.id
       where f.period_end >= p_on and c.cycle_unit = a.cycle_unit and c.cycle_every = a.cycle_every
         and not (c.id = a.id and f.term_no >= v_k)
       order by f.period_start
    loop
      continue when d.charged <= 0;
      v_from := greatest(p_on, d.ps);
      v_days := d.pe - d.ps + 1;
      v_left := d.pe - v_from + 1;
      v_rate := coalesce(d.rate, d.own_rate);                                     -- the amount per full period in force now
      v_diff := round(d.charged / d.own_rate
                      * (case when v_action = 'stop' or v_fresh then -v_rate else v_amount - v_rate end) * v_left / v_days, 2);
      if v_diff > 0 then
        v_new := public._one_time_fee(a.organization_id, p_building, a.resident_id,
                   left(v_label, 60) || ' - difference ' || to_char(v_from, 'DD Mon') || ' to ' || to_char(d.pe, 'DD Mon YYYY'), v_diff, v_from);
        update public.resident_fee_assignments set status = 'ended', ended_on = v_from where id = v_new;   -- a single charge, not a running fee
        v_extra := v_extra + v_diff;
      elsif v_diff < 0 then
        v_diff := -v_diff;
        v_credit := v_credit + v_diff;
        v_take := least(v_diff, greatest(public._due_outstanding(d.id), 0));      -- not paid yet: simply charge less
        if v_take > 0 then
          insert into public.fee_adjustments (organization_id, building_id, resident_id, due_id, kind, amount, reason)
            select f.organization_id, f.building_id, f.resident_id, f.id, 'discount', v_take, 'Fee change: ' || v_left || ' of ' || v_days || ' days at the new amount'
              from public.fee_dues f where f.id = d.id;
        end if;
        v_rest := v_rest + v_diff - v_take;                                       -- these days were already paid: the caller gives it back
      end if;
    end loop;
  end if;

  if v_action = 'stop' then
    update public.resident_fee_assignments set status = 'ended', ended_on = p_on where id = a.id;
    return jsonb_build_object('assignment', a.id, 'label', a.label, 'action', 'stop', 'old_amount', a.amount, 'extra', 0, 'credit', v_credit, 'rest', v_rest);
  end if;

  if v_fresh then
    select greatest(p_on, coalesce(max(f.period_end) + 1, p_on)) into v_start from public.fee_dues f
     where f.assignment_id = a.id and f.term_no < v_k and p_timing = 'next';
    insert into public.resident_fee_assignments
        (organization_id, building_id, resident_id, plan_id, label, service, amount, start_date, cycle_unit, cycle_every, period_anchor, first_period,
         due_basis, due_offset_days, due_day_of_month, due_month_shift, checkout_rule, auto_extend_days, rate_from, replaces)
      values (a.organization_id, p_building, a.resident_id, v_plan, v_label, v_service, v_amount, v_start,
              v_terms ->> 'cycle_unit', (v_terms ->> 'cycle_every')::integer, v_terms ->> 'period_anchor', v_terms ->> 'first_period',
              v_terms ->> 'due_basis', (v_terms ->> 'due_offset_days')::integer, (v_terms ->> 'due_day_of_month')::integer,
              (v_terms ->> 'due_month_shift')::integer, v_terms ->> 'checkout_rule', (v_terms ->> 'auto_extend_days')::integer, v_start,
              case when p_timing = 'next' then a.id end)
      returning id into v_new;
    perform public._generate_dues(v_new, (v_terms ->> 'terms')::integer, 0);
  else
    -- a plan that only exists in the old building is not carried along
    if v_action in ('keep', 'amount') and v_plan is not null
       and not exists (select 1 from public.fee_plans f where f.id = v_plan and (f.building_id is null or f.building_id = p_building)) then
      v_plan := null;
    end if;
    insert into public.resident_fee_assignments
        (organization_id, building_id, resident_id, plan_id, label, service, amount, start_date, cycle_unit, cycle_every, period_anchor,
         first_period, due_basis, due_offset_days, due_day_of_month, due_month_shift, checkout_rule, auto_extend_days, replaces)
      values (a.organization_id, p_building, a.resident_id, v_plan, v_label, v_service, v_amount, a.start_date, a.cycle_unit, a.cycle_every,
              a.period_anchor, a.first_period, a.due_basis, a.due_offset_days, a.due_day_of_month, a.due_month_shift, a.checkout_rule, a.auto_extend_days, a.id)
      returning id into v_new;
    perform public._generate_dues(v_new, greatest(v_n, 1), v_k);
  end if;
  select min(f.period_start) into v_start from public.fee_dues f where f.assignment_id = v_new;
  update public.resident_fee_assignments set rate_from = case when p_timing = 'now' then least(p_on, v_start) else v_start end where id = v_new;
  update public.resident_fee_assignments set status = 'ended', ended_on = case when p_timing = 'now' then p_on else v_start end where id = a.id;
  return jsonb_build_object('assignment', v_new, 'label', v_label, 'action', v_action, 'old_amount', a.amount, 'new_amount', v_amount,
                            'cycle_unit', coalesce(v_terms ->> 'cycle_unit', a.cycle_unit), 'cycle_every', coalesce((v_terms ->> 'cycle_every')::integer, a.cycle_every),
                            'from', v_start, 'extra', v_extra, 'credit', v_credit, 'rest', v_rest);
end $$;

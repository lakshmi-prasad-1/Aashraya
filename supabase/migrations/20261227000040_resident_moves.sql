-- Moving residents: to another room, to another building of the same organization, swapping two beds, and changing a
-- fee with or without a move. See docs/MOVES.md for the cases and the reasons.
--
--   * One person keeps one record. The resident's building changes; every old stay, due, payment and receipt keeps the
--     building it happened in, so each building's income stays right.
--   * Money rows are never edited. A change in the middle of a period adds one "difference" charge (dearer room) or gives
--     a credit (cheaper room) for the remaining days. Periods paid ahead are handled the same way.
--   * A move can be planned for a later day, together with its fee change. The daily job carries it out.

-- ===========================================================================
-- 1. History rows no longer have to be in the resident's CURRENT building
-- ===========================================================================
do $$
declare t text;
begin
  foreach t in array array['stays', 'resident_fee_assignments', 'fee_dues', 'fee_adjustments', 'payments', 'deposit_transactions',
                           'complaints', 'resident_logins', 'resident_bed_change_requests', 'stay_renewals'] loop
    execute format('alter table public.%I drop constraint %I', t, t || '_resident_id_building_id_fkey');
    execute format('alter table public.%I add constraint %I foreign key (organization_id, resident_id) references public.residents (organization_id, id) on delete cascade',
                   t, t || '_resident_fkey');
  end loop;
end $$;
-- money received in the new building can pay a due of the old one (and an advance from the old building a new due)
alter table public.payment_allocations drop constraint payment_allocations_due_id_building_id_fkey;
alter table public.payment_allocations add constraint payment_allocations_due_fkey
  foreign key (organization_id, due_id) references public.fee_dues (organization_id, id) on delete cascade;

-- The building of a resident only changes through move_resident (it sets this marker for its own transaction).
create or replace function public.residents_before_write()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.code is null then
      new.code := 'R' || lpad(public.next_sequence(new.organization_id, 'resident')::text, 4, '0');
    end if;
  else
    if new.organization_id <> old.organization_id
       or (new.building_id <> old.building_id and coalesce(current_setting('app.moving_resident', true), '') <> old.id::text) then
      raise exception 'A resident cannot be moved to another building this way' using errcode = '23514';
    end if;
    new.code := old.code;
  end if;
  return new;
end $$;

-- ===========================================================================
-- 2. What happened: one row per move, swap or fee change
-- ===========================================================================
create table public.resident_moves (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  resident_id uuid not null,
  kind text not null check (kind in ('bed', 'building', 'swap', 'fee')),
  from_building_id uuid not null,
  to_building_id uuid not null,
  from_label text,                      -- bed names as they were then (rooms can be renamed later)
  to_label text,
  moved_on date not null,
  fees jsonb not null default '[]'::jsonb,
  note text check (note is null or length(note) <= 300),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  foreign key (organization_id, resident_id) references public.residents (organization_id, id) on delete cascade,
  foreign key (organization_id, from_building_id) references public.buildings (organization_id, id) on delete cascade,
  foreign key (organization_id, to_building_id) references public.buildings (organization_id, id) on delete cascade
);
create index resident_moves_resident_idx on public.resident_moves (resident_id, created_at desc);
create index resident_moves_building_idx on public.resident_moves (organization_id, from_building_id) where kind = 'building';
create trigger audit_resident_moves after insert on public.resident_moves for each row execute function public.log_audit();
alter table public.resident_moves enable row level security;
create policy resident_moves_select on public.resident_moves for select to authenticated using (
  (select public._is_platform_admin())
  or (organization_id in (select public._perm_orgs('residents.manage'))
      and (from_building_id in (select public._building_ids()) or to_building_id in (select public._building_ids()))));
revoke all on public.resident_moves from anon, authenticated;
grant select on public.resident_moves to authenticated;

-- a planned move remembers the fee change that goes with it
alter table public.bed_reservations add column move_plan jsonb;
-- which fee a changed fee continues, and the day its amount counts from (two changes in one period need both)
alter table public.resident_fee_assignments
  add column replaces uuid references public.resident_fee_assignments (id) on delete set null,
  add column rate_from date;

-- ===========================================================================
-- 3. Balances for managers who may only see some of the buildings
-- ===========================================================================
-- Rows stay visible by building, so totals per building never mix. But a due of my building may have been paid in another
-- one, and a resident who moved here may still owe the old building. These two functions give the full figures for people
-- who moved; everyone else is calculated exactly as before.
create or replace function public._moved_due_paid()
returns table (due_id uuid, paid numeric) language sql stable security definer set search_path = '' as $$
  select d.id, sum(pa.amount)
    from (select distinct m.resident_id from public.resident_moves m where m.kind = 'building') mv
    join public.fee_dues d on d.resident_id = mv.resident_id
    join public.payment_allocations pa on pa.due_id = d.id
    join public.payments p on p.id = pa.payment_id and p.reversed_at is null
   where d.building_id in (select public._building_ids()) and d.organization_id in (select public._perm_orgs('fees.view'))
   group by d.id;
$$;

create or replace view public.due_balances with (security_invoker = true) as
select d.id as due_id, d.organization_id, d.building_id, d.resident_id, d.assignment_id, d.label, d.period_start, d.period_end, d.due_date, d.amount,
       coalesce(adj.net, 0::numeric) as adjustment,
       coalesce(mv.paid, pay.paid, 0::numeric) as paid,
       d.amount + coalesce(adj.net, 0::numeric) - coalesce(mv.paid, pay.paid, 0::numeric) as outstanding
  from public.fee_dues d
  left join lateral (select sum(case when a.kind = 'penalty' then a.amount else -a.amount end) as net
                       from public.fee_adjustments a where a.due_id = d.id) adj on true
  left join lateral (select sum(pa.amount) as paid
                       from public.payment_allocations pa join public.payments p on p.id = pa.payment_id
                      where pa.due_id = d.id and p.reversed_at is null) pay on true
  left join public._moved_due_paid() mv on mv.due_id = d.id;

create or replace function public._moved_balances()
returns table (resident_id uuid, outstanding numeric, credit numeric, deposit_balance numeric)
language sql stable security definer set search_path = '' as $$
  select r.id,
         coalesce((select sum(public._due_outstanding(d.id)) from public.fee_dues d where d.resident_id = r.id), 0),
         coalesce((select sum(p.amount) from public.payments p where p.resident_id = r.id and p.reversed_at is null), 0)
           - coalesce((select sum(pa.amount) from public.payment_allocations pa join public.payments p on p.id = pa.payment_id
                        where p.resident_id = r.id and p.reversed_at is null), 0),
         coalesce((select sum(case t.kind when 'received' then t.amount else -t.amount end) from public.deposit_transactions t where t.resident_id = r.id), 0)
    from public.residents r
   where r.id in (select m.resident_id from public.resident_moves m where m.kind = 'building')
     and r.building_id in (select public._building_ids()) and r.organization_id in (select public._perm_orgs('fees.view'));
$$;

create or replace view public.resident_balances with (security_invoker = true) as
select r.id as resident_id, r.organization_id, r.building_id,
       coalesce(mv.outstanding, (select sum(b.outstanding) from public.due_balances b where b.resident_id = r.id), 0::numeric) as outstanding,
       coalesce(mv.credit,
         coalesce((select sum(p.amount) from public.payments p where p.resident_id = r.id and p.reversed_at is null), 0::numeric)
         - coalesce((select sum(pa.amount) from public.payment_allocations pa join public.payments p on p.id = pa.payment_id
                      where p.resident_id = r.id and p.reversed_at is null), 0::numeric)) as credit,
       coalesce(mv.deposit_balance,
         (select sum(case t.kind when 'received' then t.amount else -t.amount end) from public.deposit_transactions t where t.resident_id = r.id),
         0::numeric) as deposit_balance
  from public.residents r left join public._moved_balances() mv on mv.resident_id = r.id;

-- Names for old rows: the staff of a building can still see WHO an old payment or due belongs to after that person moved.
create or replace function public.moved_resident_names(p_org uuid)
returns table (id uuid, code text, full_name text) language sql stable security definer set search_path = '' as $$
  select distinct r.id, r.code, r.full_name
    from public.resident_moves m join public.residents r on r.id = m.resident_id
   where m.organization_id = p_org and m.kind = 'building' and m.from_building_id in (select public._building_ids());
$$;
revoke execute on function public._moved_due_paid(), public._moved_balances(), public.moved_resident_names(uuid) from public, anon;
grant execute on function public._moved_due_paid(), public._moved_balances(), public.moved_resident_names(uuid) to authenticated, service_role;

-- ===========================================================================
-- 4. One-time charges in a chosen building
-- ===========================================================================
create or replace function public._one_time_fee(p_org uuid, p_building uuid, p_resident uuid, p_label text, p_amount numeric, p_start date, p_offset integer default 0)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  insert into public.resident_fee_assignments (organization_id, building_id, resident_id, label, service, amount, start_date, due_offset_days)
    values (p_org, p_building, p_resident, p_label, 'other', p_amount, p_start, p_offset) returning id into v_id;
  perform public._generate_dues(v_id, 1, 0);
  return v_id;
end $$;
revoke execute on function public._one_time_fee(uuid, uuid, uuid, text, numeric, date, integer) from public, anon, authenticated;

-- A shared bill also reaches someone who stayed during the period and has since moved to another building. Their share
-- belongs to the building of the bill (before: it was put in the new building, or refused for lack of access to it).
create or replace function public.split_utility_bill(
  p_building uuid, p_room uuid, p_kind text, p_label text, p_total numeric, p_start date, p_end date, p_due_on date, p_mode text, p_note text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid; v_bill uuid; v_label text := trim(coalesce(p_label, '')); v_offset integer; v_count integer := 0;
  v_sum numeric := 0; x record; v_asg uuid;
begin
  v_org := public._utility_check(p_building, p_room, p_start, p_end, p_total, p_mode);
  if p_kind not in ('electricity', 'water', 'internet', 'gas', 'other') then raise exception 'Choose the kind of bill' using errcode = '23514'; end if;
  if v_label = '' or length(v_label) > 80 then raise exception 'Give the bill a name (80 characters at most)' using errcode = '23514'; end if;
  if p_due_on is null then raise exception 'Choose the due date' using errcode = '23514'; end if;
  v_offset := p_due_on - p_start;
  if v_offset < -60 or v_offset > 365 then raise exception 'The due date must be within a year of the period start' using errcode = '23514'; end if;
  if not exists (select 1 from public._utility_split(p_building, p_room, p_start, p_end, p_total, p_mode)) then
    raise exception 'Nobody stayed there during that period, so there is no one to charge' using errcode = '23514';
  end if;
  if exists (select 1 from public._utility_split(p_building, p_room, p_start, p_end, p_total, p_mode) s where s.share <= 0) then
    raise exception 'The amount is too small to split between these residents' using errcode = '23514';
  end if;

  begin
    insert into public.utility_bills (organization_id, building_id, room_id, kind, label, total_amount, period_start, period_end, due_on,
                                      split_mode, residents_count, note)
      values (v_org, p_building, p_room, p_kind, v_label, p_total, p_start, p_end, p_due_on, p_mode, 1, nullif(trim(coalesce(p_note, '')), ''))
      returning id into v_bill;
  exception when unique_violation then
    raise exception 'This bill has already been split for that place and period' using errcode = '23505';
  end;

  for x in select * from public._utility_split(p_building, p_room, p_start, p_end, p_total, p_mode) order by resident_id loop
    perform 1 from public.residents where id = x.resident_id for update;
    v_asg := public._one_time_fee(v_org, p_building, x.resident_id, v_label, x.share, p_start, v_offset);
    perform public._apply_credit(x.resident_id);
    insert into public.utility_bill_shares (bill_id, resident_id, amount, days, assignment_id) values (v_bill, x.resident_id, x.share, x.days, v_asg);
    v_count := v_count + 1;
    v_sum := v_sum + x.share;
  end loop;
  if v_sum <> p_total then raise exception 'The shares do not add up to the bill. Nothing was saved.' using errcode = '23514'; end if;
  update public.utility_bills set residents_count = v_count where id = v_bill;
  return v_bill;
end $$;

-- A discount or penalty on a due of the old building can also be given by the manager of the building they live in now.
create or replace function public.add_adjustment(p_due uuid, p_kind text, p_amount numeric, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare d public.fee_dues; r public.residents;
begin
  select * into d from public.fee_dues where id = p_due;
  if not found then raise exception 'Due not found' using errcode = '23503'; end if;
  select * into r from public.residents where id = d.resident_id for update;
  if not public.has_permission(d.organization_id, 'fees.waive')
     or not (public.can_access_building(d.building_id) or public.can_access_building(r.building_id)) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then
    raise exception 'Enter an amount above 0 with at most 2 decimals' using errcode = '23514';
  end if;
  insert into public.fee_adjustments (organization_id, building_id, resident_id, due_id, kind, amount, reason)
    values (d.organization_id, d.building_id, d.resident_id, d.id, p_kind, p_amount, p_reason);
end $$;

-- ===========================================================================
-- 5. Changing one repeating fee: the single place that works it out
-- ===========================================================================
-- p_change: {"action": "keep" | "amount" | "plan" | "stop", "amount": 9000, "plan": "<fee plan id>"}
-- p_timing: 'next' = the running period stays as it was billed; 'now' = the remaining days are recalculated from p_on.
-- "credit" is everything the resident gets back; "rest" is the part already paid, which _change_fees takes off other dues.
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
  select coalesce(max(f.term_no) + 1, 0) into v_k from public.fee_dues f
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
revoke execute on function public._change_fee(uuid, uuid, date, text, jsonb) from public, anon, authenticated;

-- Changes several fees, then uses up the credit for days already paid: first on what is still owed, then on coming
-- periods. Returns {"fees": [...], "left_over": amount that could not be used (no fee is left to take it off)}.
create or replace function public._change_fees(p_resident uuid, p_building uuid, p_on date, p_timing text, p_changes jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a record; d record; v_one jsonb; v_all jsonb := '[]'::jsonb; v_credit numeric := 0; v_take numeric; v_asg uuid; v_next integer; v_i integer;
begin
  for a in select x.id from public.resident_fee_assignments x
            where x.resident_id = p_resident and x.status = 'active' and x.cycle_unit is not null order by x.created_at, x.id loop
    v_one := public._change_fee(a.id, p_building, p_on, p_timing,
               coalesce((select c from jsonb_array_elements(coalesce(p_changes, '[]'::jsonb)) c where c ->> 'assignment' = a.id::text limit 1), '{"action":"keep"}'::jsonb));
    if v_one is not null then
      v_all := v_all || (v_one - 'rest');
      v_credit := v_credit + (v_one ->> 'rest')::numeric;
    end if;
  end loop;

  for v_i in 0 .. 24 loop
    exit when v_credit <= 0;
    for d in select f.id, f.organization_id, f.building_id, b.outstanding from public.fee_dues f join public.due_balances b on b.due_id = f.id
              where f.resident_id = p_resident and b.outstanding > 0 order by f.due_date, f.created_at loop
      v_take := least(d.outstanding, v_credit);
      insert into public.fee_adjustments (organization_id, building_id, resident_id, due_id, kind, amount, reason)
        values (d.organization_id, d.building_id, p_resident, d.id, 'discount', v_take, 'Fee change: credit for days already paid');
      v_credit := v_credit - v_take;
      exit when v_credit <= 0;
    end loop;
    exit when v_credit <= 0;
    -- add one more period of a running fee to take the rest off
    select x.id into v_asg from public.resident_fee_assignments x
     where x.resident_id = p_resident and x.status = 'active' and x.cycle_unit is not null order by x.amount desc limit 1;
    exit when v_asg is null;
    select coalesce(max(f.term_no) + 1, 0) into v_next from public.fee_dues f where f.assignment_id = v_asg;
    perform public._generate_dues(v_asg, 1, v_next);
  end loop;
  perform public._apply_credit(p_resident);
  return jsonb_build_object('fees', v_all, 'left_over', greatest(v_credit, 0));
end $$;
revoke execute on function public._change_fees(uuid, uuid, date, text, jsonb) from public, anon, authenticated;

-- Used by renew_stay: same rules, one implementation.
create or replace function public._change_rent(p_assignment uuid, p_amount numeric, p_from date)
returns date language plpgsql security definer set search_path = '' as $$
declare a public.resident_fee_assignments; v jsonb;
begin
  select * into a from public.resident_fee_assignments where id = p_assignment;
  v := public._change_fee(a.id, a.building_id, p_from, 'next', jsonb_build_object('action', 'amount', 'amount', p_amount));
  perform public._apply_credit(a.resident_id);
  return (v ->> 'from')::date;
end $$;

-- ===========================================================================
-- 6. Carrying out a move
-- ===========================================================================
create or replace function public._bed_name(p_bed uuid)
returns text language sql stable security definer set search_path = '' as $$
  select 'Room ' || r.label || ' · Bed ' || b.label from public.beds b join public.rooms r on r.id = b.room_id where b.id = p_bed;
$$;
revoke execute on function public._bed_name(uuid) from public, anon, authenticated;

-- Ends the present stay on a day. A move on the check-in day itself corrects the bed: that stay never happened.
create or replace function public._leave_bed(p_resident uuid, p_on date)
returns uuid language plpgsql security definer set search_path = '' as $$
declare s public.stays;
begin
  select * into s from public.stays where resident_id = p_resident and end_date is null for update;
  if not found then return null; end if;
  if p_on < s.start_date then
    raise exception 'The move date cannot be before the check-in date (%).', to_char(s.start_date, 'DD Mon YYYY') using errcode = '23514';
  elsif p_on = s.start_date then
    delete from public.stays where id = s.id;
  else
    update public.stays set end_date = p_on where id = s.id;
  end if;
  return s.bed_id;
end $$;
revoke execute on function public._leave_bed(uuid, date) from public, anon, authenticated;

create or replace function public._do_move(p_resident uuid, p_building uuid, p_bed uuid, p_on date, p_changes jsonb, p_timing text, p_note text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.residents; v_old_bed uuid; v_old_name text; v jsonb; v_to text; v_from text;
begin
  select * into r from public.residents where id = p_resident for update;
  v_old_bed := public._leave_bed(r.id, p_on);
  v_old_name := public._bed_name(v_old_bed);

  if p_building <> r.building_id then
    perform set_config('app.moving_resident', r.id::text, true);
    update public.residents set building_id = p_building where id = r.id;
    perform set_config('app.moving_resident', '', true);
    -- what belongs to the person goes along; what happened in the old building stays there
    update public.resident_logins set building_id = p_building where resident_id = r.id;
    update public.attachments set building_id = p_building where entity_type = 'resident_document' and entity_id = r.id;
    update public.stay_renewals set building_id = p_building where resident_id = r.id and status = 'pending';
  end if;
  if p_bed is not null then
    insert into public.stays (organization_id, building_id, resident_id, bed_id, start_date) values (r.organization_id, p_building, r.id, p_bed, p_on);
  end if;

  v := public._change_fees(r.id, p_building, p_on, p_timing, p_changes);

  update public.resident_bed_change_requests set status = 'approved', reviewed_by = auth.uid(), reviewed_at = now(),
         manager_note = coalesce(manager_note, 'Moved to ' || coalesce(public._bed_name(p_bed), 'the new building'))
   where resident_id = r.id and status = 'pending';

  insert into public.resident_moves (organization_id, resident_id, kind, from_building_id, to_building_id, from_label, to_label, moved_on, fees, note)
    values (r.organization_id, r.id, case when p_building <> r.building_id then 'building' else 'bed' end, r.building_id, p_building,
            v_old_name, public._bed_name(p_bed), p_on, v -> 'fees', p_note);

  if p_building <> r.building_id then
    select name into v_from from public.buildings where id = r.building_id;
    select name into v_to from public.buildings where id = p_building;
    perform public._notify_members(r.organization_id, p_building, 'residents.manage', 'move', 'Moved in from ' || v_from || ': ' || r.full_name,
      coalesce(public._bed_name(p_bed), 'No bed yet'), '/residents/' || r.id, 'movein:' || r.id || ':' || p_on || ':' || p_building, auth.uid());
    perform public._notify_members(r.organization_id, r.building_id, 'residents.manage', 'move', 'Moved to ' || v_to || ': ' || r.full_name,
      coalesce(v_old_name || ' is free now', 'They had no bed here'), '/residents', 'moveout:' || r.id || ':' || p_on || ':' || p_building, auth.uid());
  end if;
  return v;
end $$;
revoke execute on function public._do_move(uuid, uuid, uuid, date, jsonb, text, text) from public, anon, authenticated;

-- The one call behind the "Move" form. p_dry = true works everything out, saves nothing, and returns the same answer.
create or replace function public.move_resident(
  p_resident uuid, p_building uuid, p_bed uuid default null, p_on date default null, p_changes jsonb default '[]'::jsonb,
  p_timing text default 'next', p_note text default null, p_dry boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r public.residents; b public.buildings; s public.stays; x public.bed_reservations;
  v_today date; v_on date; v jsonb; v_note text := nullif(trim(coalesce(p_note, '')), ''); v_stay boolean; v_planned uuid;
begin
  select * into r from public.residents where id = p_resident for update;
  if not found then raise exception 'Resident not found' using errcode = '23503'; end if;
  select * into b from public.buildings where id = p_building and organization_id = r.organization_id;
  if not found then raise exception 'Building not found' using errcode = '23503'; end if;
  if not public.has_permission(r.organization_id, 'residents.manage') or not public.can_access_building(r.building_id) or not public.can_access_building(b.id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if jsonb_typeof(coalesce(p_changes, '[]'::jsonb)) <> 'array' then raise exception 'Check the fee changes' using errcode = '23514'; end if;
  if exists (select 1 from jsonb_array_elements(coalesce(p_changes, '[]'::jsonb)) c where coalesce(c ->> 'action', 'keep') <> 'keep')
     and not public.has_permission(r.organization_id, 'fees.manage') then
    raise exception 'You are not allowed to change fees' using errcode = '42501';
  end if;
  if exists (select 1 from jsonb_array_elements(coalesce(p_changes, '[]'::jsonb)) c
              where not exists (select 1 from public.resident_fee_assignments f where f.id::text = c ->> 'assignment' and f.resident_id = r.id and f.status = 'active')) then
    raise exception 'One of these fees has changed meanwhile. Refresh the page and try again.' using errcode = '23514';
  end if;
  if r.status <> 'active' then raise exception 'This resident has already left' using errcode = '23514'; end if;
  if b.archived_at is not null then raise exception 'That building has been archived' using errcode = '23514'; end if;
  if length(coalesce(v_note, '')) > 300 then raise exception 'Keep the note under 300 characters' using errcode = '23514'; end if;
  if coalesce(p_timing, '') not in ('next', 'now') then raise exception 'Choose when the new amount starts' using errcode = '23514'; end if;

  v_today := public._org_today(r.organization_id);
  v_on := coalesce(p_on, v_today);
  if v_on > v_today + 730 then raise exception 'A move can be planned up to 2 years ahead' using errcode = '23514'; end if;
  if v_on < v_today - 366 then raise exception 'The move date cannot be more than a year ago' using errcode = '23514'; end if;
  if r.planned_leave_on is not null and v_on >= r.planned_leave_on then
    raise exception 'They are leaving on %. Cancel the notice first, or move them before that day.', to_char(r.planned_leave_on, 'DD Mon YYYY') using errcode = '23514';
  end if;

  select * into s from public.stays where resident_id = r.id and end_date is null;
  select t.includes_stay into v_stay from public.resident_types t where t.id = r.resident_type_id;
  if p_bed is null then
    if s.id is not null or b.id = r.building_id then raise exception 'Choose the new bed' using errcode = '23514'; end if;
    if v_on > v_today then raise exception 'Choose a bed to plan a move for a later day' using errcode = '23514'; end if;
  else
    if p_bed = s.bed_id then raise exception 'They are already in this bed' using errcode = '23514'; end if;
    if not coalesce(v_stay, false) then raise exception 'This resident type does not include accommodation' using errcode = '23514'; end if;
    -- a move that was planned earlier: only the same bed may be used, or it has to be cancelled first
    select id into v_planned from public.bed_reservations where resident_id = r.id and kind = 'move' and status = 'active' and bed_id = p_bed;
    if v_planned is null and public._next_move_date(r.id) is not null or (v_planned is not null and v_on > v_today) then
      raise exception 'A move is already planned for %. Cancel it first.', to_char(public._next_move_date(r.id), 'DD Mon YYYY') using errcode = '23514';
    end if;
    perform public._expire_reservations(r.organization_id);
    perform public._check_bed_for_reservation(p_bed, b.id, v_on, null, v_planned);
    if v_on > v_today then
      x := public._bed_promised_before(r.id, v_on);
      if x.id is not null then
        raise exception 'Their current bed is reserved for % from %. Move them on or before that day.', x.person_name, to_char(x.from_date, 'DD Mon YYYY') using errcode = '23514';
      end if;
    end if;
  end if;

  if v_on > v_today then
    -- work out the fees now, so mistakes are found today and the person sees what will happen; then undo it
    begin
      v := public._change_fees(r.id, b.id, v_on, p_timing, p_changes);
      raise exception 'undo' using errcode = 'ZZ001';
    exception when sqlstate 'ZZ001' then null;
    end;
    if not p_dry then
      insert into public.bed_reservations (organization_id, building_id, bed_id, kind, person_name, phone, resident_id, from_date, hold_until, note, move_plan)
        values (r.organization_id, b.id, p_bed, 'move', left(trim(r.full_name), 80), left(r.phone, 20), r.id, v_on, v_on, v_note,
                jsonb_build_object('changes', coalesce(p_changes, '[]'::jsonb), 'timing', p_timing));
      update public.resident_bed_change_requests set status = 'approved', reviewed_by = auth.uid(), reviewed_at = now(),
             manager_note = coalesce(manager_note, 'Moving to ' || public._bed_name(p_bed) || ' on ' || to_char(v_on, 'DD Mon YYYY'))
       where resident_id = r.id and status = 'pending';
    end if;
    return v || jsonb_build_object('when', 'planned', 'on', v_on);
  end if;

  begin
    v := public._do_move(r.id, b.id, p_bed, v_on, p_changes, p_timing, v_note);
    if p_dry then raise exception 'undo' using errcode = 'ZZ001'; end if;
  exception when sqlstate 'ZZ001' then null;
  end;
  return v || jsonb_build_object('when', 'now', 'on', v_on);
end $$;

-- A new amount, another plan, or stopping a fee, without moving.
create or replace function public.change_resident_fee(p_assignment uuid, p_change jsonb, p_on date default null, p_timing text default 'next', p_note text default null, p_dry boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a public.resident_fee_assignments; r public.residents; v_today date; v_on date; v jsonb; v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  select * into a from public.resident_fee_assignments where id = p_assignment;
  if not found then raise exception 'Fee not found' using errcode = '23503'; end if;
  select * into r from public.residents where id = a.resident_id for update;
  if not public.has_permission(r.organization_id, 'fees.manage') or not public.can_access_building(r.building_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if r.status <> 'active' then raise exception 'This resident has already left' using errcode = '23514'; end if;
  if coalesce(p_change ->> 'action', '') not in ('amount', 'plan', 'stop') then raise exception 'Choose what to change' using errcode = '23514'; end if;
  if length(coalesce(v_note, '')) > 300 then raise exception 'Keep the note under 300 characters' using errcode = '23514'; end if;
  v_today := public._org_today(r.organization_id);
  v_on := coalesce(p_on, v_today);
  if v_on < v_today - 366 or v_on > v_today + 730 then raise exception 'Choose a date within the last year or the next 2 years' using errcode = '23514'; end if;
  if v_on > v_today and (p_timing = 'now' or p_change ->> 'action' <> 'amount') then
    raise exception 'For a later day, only a new amount from the next period can be saved now' using errcode = '23514';
  end if;
  -- a planned move already says what happens to this fee
  if exists (select 1 from public.bed_reservations m where m.resident_id = r.id and m.kind = 'move' and m.status = 'active'
               and exists (select 1 from jsonb_array_elements(coalesce(m.move_plan -> 'changes', '[]'::jsonb)) c
                            where c ->> 'assignment' = a.id::text and coalesce(c ->> 'action', 'keep') <> 'keep')) then
    raise exception 'A planned move already changes this fee. Cancel that move first.' using errcode = '23514';
  end if;
  begin
    perform 1 from public.resident_fee_assignments where id = a.id and status = 'active' and cycle_unit is not null;
    if not found then raise exception 'Choose an active repeating fee' using errcode = '23514'; end if;
    v := public._change_fees(r.id, r.building_id, v_on, p_timing, jsonb_build_array(p_change || jsonb_build_object('assignment', a.id)));
    if jsonb_array_length(v -> 'fees') = 0 then raise exception 'That is what they pay already' using errcode = '23514'; end if;
    insert into public.resident_moves (organization_id, resident_id, kind, from_building_id, to_building_id, moved_on, fees, note)
      values (r.organization_id, r.id, 'fee', r.building_id, r.building_id, v_on, v -> 'fees', v_note);
    if p_dry then raise exception 'undo' using errcode = 'ZZ001'; end if;
  exception when sqlstate 'ZZ001' then null;
  end;
  return v;
end $$;

-- Two residents of the same building change places (neither bed is free, so two normal moves cannot do it). Fees stay.
create or replace function public.swap_beds(p_a uuid, p_b uuid, p_on date default null, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare a public.residents; b public.residents; v_on date; v_today date; v_bed_a uuid; v_bed_b uuid; v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  if p_a = p_b then raise exception 'Choose two different residents' using errcode = '23514'; end if;
  perform 1 from public.residents where id in (p_a, p_b) order by id for update;    -- same order every time, so two swaps cannot block each other
  select * into a from public.residents where id = p_a;
  select * into b from public.residents where id = p_b;
  if a.id is null or b.id is null then raise exception 'Resident not found' using errcode = '23503'; end if;
  if not public.has_permission(a.organization_id, 'residents.manage') or not public.can_access_building(a.building_id) or not public.can_access_building(b.building_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if a.building_id <> b.building_id then raise exception 'Both residents must be in the same building' using errcode = '23514'; end if;
  if length(coalesce(v_note, '')) > 300 then raise exception 'Keep the note under 300 characters' using errcode = '23514'; end if;
  v_today := public._org_today(a.organization_id);
  v_on := coalesce(p_on, v_today);
  if v_on > v_today then raise exception 'Beds can be swapped today or on an earlier day' using errcode = '23514'; end if;
  if public._next_move_date(a.id) is not null or public._next_move_date(b.id) is not null then
    raise exception 'One of them has a planned move. Cancel it first.' using errcode = '23514';
  end if;
  v_bed_a := public._leave_bed(a.id, v_on);
  v_bed_b := public._leave_bed(b.id, v_on);
  if v_bed_a is null or v_bed_b is null then raise exception 'Both residents need a bed to swap' using errcode = '23514'; end if;
  insert into public.stays (organization_id, building_id, resident_id, bed_id, start_date) values
    (a.organization_id, a.building_id, a.id, v_bed_b, v_on), (b.organization_id, b.building_id, b.id, v_bed_a, v_on);
  insert into public.resident_moves (organization_id, resident_id, kind, from_building_id, to_building_id, from_label, to_label, moved_on, note) values
    (a.organization_id, a.id, 'swap', a.building_id, a.building_id, public._bed_name(v_bed_a), public._bed_name(v_bed_b), v_on, v_note),
    (b.organization_id, b.id, 'swap', b.building_id, b.building_id, public._bed_name(v_bed_b), public._bed_name(v_bed_a), v_on, v_note);
end $$;

revoke execute on function public.move_resident(uuid, uuid, uuid, date, jsonb, text, text, boolean),
  public.change_resident_fee(uuid, jsonb, date, text, text, boolean), public.swap_beds(uuid, uuid, date, text) from public, anon;
grant execute on function public.move_resident(uuid, uuid, uuid, date, jsonb, text, text, boolean),
  public.change_resident_fee(uuid, jsonb, date, text, text, boolean), public.swap_beds(uuid, uuid, date, text) to authenticated;

-- ===========================================================================
-- 7. Planned moves carry their building and fee change
-- ===========================================================================
create or replace function public._run_move(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare x public.bed_reservations; s public.stays; v_changes jsonb;
begin
  select * into x from public.bed_reservations where id = p_id and kind = 'move' and status = 'active' for update;
  if not found then return; end if;
  perform 1 from public.residents where id = x.resident_id for update;
  select * into s from public.stays where resident_id = x.resident_id and end_date is null;
  -- a fee that ended since the move was planned is simply no longer part of it
  select coalesce(jsonb_agg(c), '[]'::jsonb) into v_changes from jsonb_array_elements(coalesce(x.move_plan -> 'changes', '[]'::jsonb)) c
   where exists (select 1 from public.resident_fee_assignments f where f.id::text = c ->> 'assignment' and f.status = 'active');
  perform public._do_move(x.resident_id, x.building_id, x.bed_id, greatest(x.from_date, s.start_date), v_changes,
                          coalesce(x.move_plan ->> 'timing', 'next'), x.note);          -- the trigger on stays marks the plan as done
end $$;

-- Daily job. Moves can depend on each other (one bed becomes free when another person moves), so it tries again as long
-- as something moved. One move that cannot happen never stops the others.
create or replace function public.apply_due_moves()
returns integer language plpgsql security definer set search_path = '' as $$
declare m record; v_n integer := 0; v_done integer; v_msg text; v_state text;
begin
  for v_pass in 1 .. 20 loop
    v_done := 0;
    for m in
      select x.id, x.organization_id, x.building_id, x.resident_id, x.person_name, x.from_date, public._org_today(x.organization_id) as today
        from public.bed_reservations x join public.organizations o on o.id = x.organization_id and o.status = 'active'
       where x.kind = 'move' and x.status = 'active' and x.from_date <= public._org_today(x.organization_id) order by x.from_date, x.created_at
    loop
      begin
        perform public._run_move(m.id);
        v_done := v_done + 1;
        perform public._notify_members(m.organization_id, m.building_id, 'residents.manage', 'move', 'Moved to the new bed: ' || m.person_name,
          'The move planned for ' || to_char(m.from_date, 'DD Mon YYYY') || ' is done.', '/residents/' || m.resident_id, 'move:' || m.id, null);
      exception when others then null;
      end;
    end loop;
    v_n := v_n + v_done;
    exit when v_done = 0;
  end loop;
  -- what is still open could not happen today: say why
  for m in
    select x.id, x.organization_id, x.building_id, x.resident_id, x.person_name, public._org_today(x.organization_id) as today
      from public.bed_reservations x join public.organizations o on o.id = x.organization_id and o.status = 'active'
     where x.kind = 'move' and x.status = 'active' and x.from_date <= public._org_today(x.organization_id)
  loop
    begin
      perform public._run_move(m.id);
      v_n := v_n + 1;
    exception when others then
      get stacked diagnostics v_msg = message_text, v_state = returned_sqlstate;
      perform public._notify_members(m.organization_id, m.building_id, 'residents.manage', 'move', 'Move could not happen: ' || m.person_name,
        case when v_state = '23514' and v_msg !~* 'constraint|violat' then v_msg else 'The new bed is not free yet. Check out the person in it, or change the move.' end,
        '/residents/' || m.resident_id, 'movefail:' || m.id || ':' || m.today, null);
    end;
  end loop;
  return v_n;
end $$;

-- The resident sees the building too when the planned move is to another one.
create or replace function public.my_stay()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare rl public.resident_logins;
begin
  rl := public._my_resident_login();
  if not public._portal_stay_enabled(rl.organization_id) then return null; end if;
  return (select jsonb_build_object(
    'active', r.status = 'active', 'stay_until', r.stay_until, 'leaving_on', r.planned_leave_on,
    'move', (select jsonb_build_object('on', m.from_date, 'bed', case when m.building_id <> r.building_id then bl.name || ' · ' else '' end || 'Room ' || rm.label || ' · Bed ' || bd.label)
               from public.bed_reservations m join public.beds bd on bd.id = m.bed_id join public.rooms rm on rm.id = bd.room_id join public.buildings bl on bl.id = m.building_id
              where m.resident_id = r.id and m.kind = 'move' and m.status = 'active' order by m.from_date limit 1),
    'requests', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'status', q.status, 'until', q.new_until, 'same_bed', q.same_bed, 'preferred_bed', q.preferred_bed,
                                     'note', q.note, 'manager_note', q.manager_note, 'created_at', q.created_at) order by q.created_at desc)
                   from (select * from public.stay_renewals z where z.resident_id = r.id and z.source = 'resident' order by z.created_at desc limit 10) q), '[]'::jsonb))
    from public.residents r where r.id = rl.resident_id);
end $$;

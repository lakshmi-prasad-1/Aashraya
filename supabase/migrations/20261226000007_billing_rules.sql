-- Billing rules: nothing about how a PG charges is fixed in code any more. See docs/BILLING-DESIGN.md for the scenarios and reasons.
--
--   * billing_rules: one optional rule per organization (building_id null) and one optional rule per building.
--   * fee plans and resident fees carry their own cycle (every N days / weeks / months / years, or one time).
--   * the rule that applies is copied onto the resident fee when it is assigned (money rows never change afterwards).
--   * one SQL function (_term_row) computes every period and due date, used by assigning, renewing, previewing and the daily job.
-- System defaults equal the old behaviour (every 1 month from the joining date, due on the first day of each period).

-- ===========================================================================
-- 1. Rules
-- ===========================================================================
create table public.billing_rules (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  building_id uuid,                                   -- null = the organization default
  cycle_unit text not null default 'month' check (cycle_unit in ('day', 'week', 'month', 'year')),
  cycle_every integer not null default 1 check (cycle_every between 1 and 366),
  period_anchor text not null default 'start_date' check (period_anchor in ('start_date', 'calendar')),
  first_period text not null default 'full' check (first_period in ('full', 'prorate', 'free')),
  due_basis text not null default 'period_start' check (due_basis in ('period_start', 'period_end')),
  due_offset_days integer not null default 0 check (due_offset_days between -60 and 365),
  due_day_of_month integer check (due_day_of_month is null or due_day_of_month between 1 and 31),
  due_month_shift integer not null default 0 check (due_month_shift between 0 and 12),
  checkout_rule text not null default 'full_period' check (checkout_rule in ('full_period', 'prorate')),
  auto_extend_days integer check (auto_extend_days is null or auto_extend_days between 0 and 366),  -- null = do not extend automatically
  initial_terms integer not null default 1 check (initial_terms between 1 and 60),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (period_anchor = 'start_date' or cycle_unit in ('month', 'year')),
  foreign key (organization_id, building_id) references public.buildings (organization_id, id) on delete cascade,
  unique (organization_id, id)
);
create unique index billing_rules_one_per_scope on public.billing_rules
  (organization_id, coalesce(building_id, '00000000-0000-0000-0000-000000000000'::uuid));
create trigger billing_rules_updated_at before update on public.billing_rules
  for each row execute function public.set_updated_at();
create trigger audit_billing_rules after insert or update or delete on public.billing_rules
  for each row execute function public.log_audit();

alter table public.billing_rules enable row level security;
create policy billing_rules_select on public.billing_rules for select to authenticated using (
  (select public._is_platform_admin())
  or (organization_id in (select public._perm_orgs('fees.view'))
      and (building_id is null or building_id in (select public._building_ids()))));
create policy billing_rules_insert on public.billing_rules for insert to authenticated with check (
  (select public._is_platform_admin())
  or (organization_id in (select public._perm_orgs('fees.manage'))
      and (building_id is null or building_id in (select public._building_ids()))));
create policy billing_rules_update on public.billing_rules for update to authenticated using (
  (select public._is_platform_admin())
  or (organization_id in (select public._perm_orgs('fees.manage'))
      and (building_id is null or building_id in (select public._building_ids()))))
  with check (
  (select public._is_platform_admin())
  or (organization_id in (select public._perm_orgs('fees.manage'))
      and (building_id is null or building_id in (select public._building_ids()))));
create policy billing_rules_delete on public.billing_rules for delete to authenticated using (
  (select public._is_platform_admin())
  or (organization_id in (select public._perm_orgs('fees.manage'))
      and (building_id is null or building_id in (select public._building_ids()))));
revoke all on public.billing_rules from anon;
grant select, insert, update, delete on public.billing_rules to authenticated;

-- ===========================================================================
-- 2. Fee plans: their own cycle
-- ===========================================================================
-- cycle_mode: 'rule' = follow the billing rule, 'every' = cycle_unit/cycle_every, 'once' = a single charge.
alter table public.fee_plans
  add column cycle_mode text,
  add column cycle_unit text check (cycle_unit is null or cycle_unit in ('day', 'week', 'month', 'year')),
  add column cycle_every integer check (cycle_every is null or cycle_every between 1 and 366);
update public.fee_plans set
  cycle_mode = case when period_months is null then 'once' else 'every' end,
  cycle_unit = case when period_months is null then null else 'month' end,
  cycle_every = period_months;
alter table public.fee_plans
  alter column cycle_mode set not null,
  add constraint fee_plans_cycle_mode_check check (cycle_mode in ('rule', 'every', 'once')),
  add constraint fee_plans_cycle_consistent check ((cycle_mode = 'every') = (cycle_unit is not null and cycle_every is not null));

-- period_months (old column) is kept in step for anything that still reads it: whole months only, else null.
create or replace function public._legacy_months(p_unit text, p_every integer)
returns integer language sql immutable set search_path = '' as $$
  select case
    when p_unit = 'month' and p_every between 1 and 60 then p_every
    when p_unit = 'year' and p_every * 12 between 1 and 60 then p_every * 12
    else null end;
$$;

create or replace function public.fee_plans_normalize()
returns trigger language plpgsql set search_path = '' as $$
begin
  -- an insert that only knows the old column (period_months) keeps working
  if new.cycle_mode is null then
    new.cycle_mode := case when new.period_months is null then 'once' else 'every' end;
  end if;
  if new.cycle_mode = 'every' and new.cycle_unit is null then
    new.cycle_unit := 'month'; new.cycle_every := new.period_months;
  end if;
  if new.cycle_mode <> 'every' then new.cycle_unit := null; new.cycle_every := null; end if;
  new.period_months := public._legacy_months(new.cycle_unit, new.cycle_every);
  return new;
end $$;
revoke execute on function public._legacy_months(text, integer) from public, anon;
grant execute on function public._legacy_months(text, integer) to authenticated;
create trigger fee_plans_normalize before insert or update on public.fee_plans
  for each row execute function public.fee_plans_normalize();

-- ===========================================================================
-- 3. Resident fees: the rule is copied here when the fee is assigned
-- ===========================================================================
alter table public.resident_fee_assignments
  add column cycle_unit text check (cycle_unit is null or cycle_unit in ('day', 'week', 'month', 'year')),   -- null = one-time
  add column cycle_every integer check (cycle_every is null or cycle_every between 1 and 366),
  add column period_anchor text not null default 'start_date' check (period_anchor in ('start_date', 'calendar')),
  add column first_period text not null default 'full' check (first_period in ('full', 'prorate', 'free')),
  add column due_basis text not null default 'period_start' check (due_basis in ('period_start', 'period_end')),
  add column due_day_of_month integer check (due_day_of_month is null or due_day_of_month between 1 and 31),
  add column due_month_shift integer not null default 0 check (due_month_shift between 0 and 12),
  add column checkout_rule text not null default 'full_period' check (checkout_rule in ('full_period', 'prorate')),
  add column auto_extend_days integer check (auto_extend_days is null or auto_extend_days between 0 and 366);

alter table public.resident_fee_assignments disable trigger audit_assignments;   -- backfill, not a user action
update public.resident_fee_assignments set
  cycle_unit = case when period_months is null then null else 'month' end,
  cycle_every = period_months;
alter table public.resident_fee_assignments enable trigger audit_assignments;
alter table public.resident_fee_assignments
  add constraint assignments_cycle_consistent check ((cycle_unit is null) = (cycle_every is null)),
  add constraint assignments_calendar_needs_months check (period_anchor = 'start_date' or cycle_unit in ('month', 'year'));

create or replace function public.assignments_sync_legacy()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.period_months := public._legacy_months(new.cycle_unit, new.cycle_every);
  return new;
end $$;
create trigger assignments_sync_legacy before insert or update on public.resident_fee_assignments
  for each row execute function public.assignments_sync_legacy();

-- every due remembers which term of the fee it is (renewing continues from here, whatever the cycle)
alter table public.fee_dues add column term_no integer;
alter table public.fee_dues disable trigger fee_dues_no_update;   -- backfill of a new column only
update public.fee_dues d set term_no = x.rn - 1
  from (select id, row_number() over (partition by assignment_id order by period_start) as rn
          from public.fee_dues where assignment_id is not null) x
 where d.id = x.id;
alter table public.fee_dues enable trigger fee_dues_no_update;
create unique index fee_dues_assignment_term on public.fee_dues (assignment_id, term_no) where term_no is not null;

-- ===========================================================================
-- 4. The one place that knows how a period and a due date are worked out
-- ===========================================================================
create or replace function public._term_row(
  p_unit text, p_every integer, p_anchor text, p_first text, p_basis text, p_offset integer, p_due_day integer, p_shift integer,
  p_start date, p_amount numeric, p_k integer)
returns table (skip boolean, ps date, pe date, due date, amt numeric, part boolean)
language plpgsql stable set search_path = '' as $$
declare
  v_mstep integer;
  g0 date; gs date; ge date;
  v_ps date; v_pe date;
  v_amt numeric := p_amount;
  v_skip boolean := false;
  v_part boolean := false;
  v_basis date; v_m date; v_last date; v_due date;
begin
  if p_unit is null then                                   -- one-time
    v_ps := p_start; v_pe := null;
  elsif p_anchor = 'calendar' and p_unit in ('month', 'year') then
    v_mstep := case p_unit when 'month' then p_every else 12 * p_every end;
    g0 := p_start - (extract(day from p_start)::int - 1);                      -- first day of the joining month
    gs := (g0 + make_interval(months => p_k * v_mstep))::date;
    ge := (g0 + make_interval(months => (p_k + 1) * v_mstep))::date - 1;
    if p_k = 0 and p_start > g0 then                                            -- joined part-way through the first period
      v_ps := p_start; v_pe := ge; v_part := true;
      if p_first = 'free' then v_skip := true;
      elsif p_first = 'prorate' then v_amt := round(p_amount * (ge - p_start + 1)::numeric / (ge - g0 + 1), 2);
      end if;
    else
      v_ps := gs; v_pe := ge;
    end if;
  else                                                                          -- periods counted from the start date
    v_ps := case p_unit
      when 'day' then p_start + p_k * p_every
      when 'week' then p_start + p_k * p_every * 7
      when 'month' then (p_start + make_interval(months => p_k * p_every))::date
      else (p_start + make_interval(months => p_k * p_every * 12))::date end;
    v_pe := case p_unit
      when 'day' then p_start + (p_k + 1) * p_every
      when 'week' then p_start + (p_k + 1) * p_every * 7
      when 'month' then (p_start + make_interval(months => (p_k + 1) * p_every))::date
      else (p_start + make_interval(months => (p_k + 1) * p_every * 12))::date end - 1;
  end if;

  v_basis := case when p_basis = 'period_end' and v_pe is not null then v_pe else v_ps end;
  if p_due_day is not null then
    v_m := (v_basis - (extract(day from v_basis)::int - 1) + make_interval(months => coalesce(p_shift, 0)))::date;
    v_last := (v_m + make_interval(months => 1))::date - 1;
    v_due := v_m + (least(p_due_day, extract(day from v_last)::int) - 1);
    if p_k = 0 and v_due < p_start then v_due := p_start; end if;               -- never due before the person joined
  else
    v_due := v_basis + coalesce(p_offset, 0);
  end if;
  if v_amt is null or v_amt <= 0 then v_skip := true; end if;
  return query select v_skip, v_ps, v_pe, v_due, v_amt, v_part;
end $$;

revoke execute on function public._term_row(text, integer, text, text, text, integer, integer, integer, date, numeric, integer) from public, anon, authenticated;

-- The rule that applies to a building: its own rule, else the organization's, else the system default.
create or replace function public._billing_rule(p_org uuid, p_building uuid)
returns public.billing_rules language plpgsql stable security definer set search_path = '' as $$
declare r public.billing_rules;
begin
  if p_building is not null then
    select * into r from public.billing_rules where organization_id = p_org and building_id = p_building;
    if found then return r; end if;
  end if;
  select * into r from public.billing_rules where organization_id = p_org and building_id is null;
  if found then return r; end if;
  r.organization_id := p_org; r.cycle_unit := 'month'; r.cycle_every := 1; r.period_anchor := 'start_date';
  r.first_period := 'full'; r.due_basis := 'period_start'; r.due_offset_days := 0; r.due_day_of_month := null;
  r.due_month_shift := 0; r.checkout_rule := 'full_period'; r.auto_extend_days := null; r.initial_terms := 1;
  return r;
end $$;
revoke execute on function public._billing_rule(uuid, uuid) from public, anon, authenticated;

-- What the UI shows as "the rule that applies here" (and whether it comes from the building, the organization or the defaults).
create or replace function public.effective_billing_rule(p_org uuid, p_building uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r public.billing_rules; v_source text;
begin
  if not (public.has_permission(p_org, 'fees.view') or public.has_permission(p_org, 'fees.manage')) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_building is not null and not public.can_access_building(p_building) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  r := public._billing_rule(p_org, p_building);
  v_source := case
    when r.id is null then 'default'
    when r.building_id is not null then 'building'
    else 'organization' end;
  return to_jsonb(r) - 'created_at' - 'updated_at' || jsonb_build_object('source', v_source);
end $$;
revoke execute on function public.effective_billing_rule(uuid, uuid) from public, anon;
grant execute on function public.effective_billing_rule(uuid, uuid) to authenticated;

-- Works out the exact terms of a fee from: plan, building/organization rule and the options the person chose.
-- Option keys (all optional): cycle ('rule'|'once'|'every'), cycle_unit, cycle_every, anchor, first_period, due_basis,
-- due_mode ('offset'|'day'), due_offset_days, due_day_of_month, due_month_shift, checkout_rule, auto_extend ('off' or days).
create or replace function public._resolve_terms(p_org uuid, p_building uuid, p_plan uuid, p_options jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  r public.billing_rules := public._billing_rule(p_org, p_building);
  plan public.fee_plans;
  o jsonb := coalesce(p_options, '{}'::jsonb);
  v_cycle text := coalesce(nullif(o ->> 'cycle', ''), 'rule');
  v_unit text; v_every integer; v_max integer;
  v_anchor text := coalesce(nullif(o ->> 'anchor', ''), r.period_anchor);
  v_first text := coalesce(nullif(o ->> 'first_period', ''), r.first_period);
  v_basis text := coalesce(nullif(o ->> 'due_basis', ''), r.due_basis);
  v_mode text := nullif(o ->> 'due_mode', '');
  v_offset integer; v_day integer; v_shift integer;
  v_checkout text := coalesce(nullif(o ->> 'checkout_rule', ''), r.checkout_rule);
  v_ext integer;
  v_terms integer;
begin
  if p_plan is not null then
    select * into plan from public.fee_plans where id = p_plan and organization_id = p_org;
  end if;

  -- cycle: the person's choice, else the plan's, else the rule's
  if v_cycle = 'rule' and p_plan is not null and plan.cycle_mode = 'once' then v_cycle := 'once'; end if;
  if v_cycle = 'rule' and p_plan is not null and plan.cycle_mode = 'every' then
    v_unit := plan.cycle_unit; v_every := plan.cycle_every;
  elsif v_cycle = 'every' then
    v_unit := o ->> 'cycle_unit'; v_every := nullif(o ->> 'cycle_every', '')::integer;
  elsif v_cycle = 'once' then
    v_unit := null; v_every := null;
  else
    v_unit := r.cycle_unit; v_every := r.cycle_every;
  end if;
  if v_unit is not null then
    if v_unit not in ('day', 'week', 'month', 'year') then raise exception 'Choose days, weeks, months or years' using errcode = '23514'; end if;
    v_max := case v_unit when 'day' then 366 when 'week' then 104 when 'month' then 120 else 10 end;
    if v_every is null or v_every < 1 or v_every > v_max then
      raise exception 'The repeat count is out of range for %', v_unit || 's' using errcode = '23514';
    end if;
  end if;
  if v_anchor = 'calendar' and (v_unit is null or v_unit not in ('month', 'year')) then v_anchor := 'start_date'; end if;
  if v_first not in ('full', 'prorate', 'free') then raise exception 'Choose how the first part-period is charged' using errcode = '23514'; end if;
  if v_basis not in ('period_start', 'period_end') then raise exception 'Choose whether the deadline counts from the start or the end of the period' using errcode = '23514'; end if;
  if v_checkout not in ('full_period', 'prorate') then raise exception 'Choose how the last period is charged' using errcode = '23514'; end if;

  -- deadline: a number of days from the period start/end, or a day of the month
  if v_mode = 'day' or (v_mode is null and r.due_day_of_month is not null) then
    v_day := coalesce(nullif(o ->> 'due_day_of_month', '')::integer, r.due_day_of_month);
    v_shift := coalesce(nullif(o ->> 'due_month_shift', '')::integer, r.due_month_shift);
    v_offset := 0;
    if v_day is null or v_day not between 1 and 31 then raise exception 'The due day must be between 1 and 31' using errcode = '23514'; end if;
    if v_shift not between 0 and 12 then raise exception 'The due month shift must be between 0 and 12' using errcode = '23514'; end if;
  else
    v_day := null; v_shift := 0;
    v_offset := coalesce(nullif(o ->> 'due_offset_days', '')::integer, r.due_offset_days);
    if v_offset not between -60 and 365 then raise exception 'The due date can be at most 60 days before or 365 days after' using errcode = '23514'; end if;
  end if;

  if (o ? 'auto_extend') then
    v_ext := case when o ->> 'auto_extend' in ('off', '') then null else (o ->> 'auto_extend')::integer end;
  else
    v_ext := r.auto_extend_days;
  end if;
  if v_ext is not null and v_ext not between 0 and 366 then raise exception 'Automatic extension must be between 0 and 366 days' using errcode = '23514'; end if;
  if v_unit is null then v_ext := null; end if;

  v_terms := case when v_unit is null then 1 else coalesce(nullif(o ->> 'terms', '')::integer, r.initial_terms) end;
  if v_terms < 1 or v_terms > 60 then raise exception 'Choose between 1 and 60 terms' using errcode = '23514'; end if;

  return jsonb_build_object(
    'cycle_unit', v_unit, 'cycle_every', v_every, 'period_anchor', v_anchor, 'first_period', v_first,
    'due_basis', v_basis, 'due_offset_days', v_offset, 'due_day_of_month', v_day, 'due_month_shift', v_shift,
    'checkout_rule', v_checkout, 'auto_extend_days', v_ext, 'terms', v_terms);
end $$;
revoke execute on function public._resolve_terms(uuid, uuid, uuid, jsonb) from public, anon, authenticated;

-- ===========================================================================
-- 5. Generating dues
-- ===========================================================================
drop function if exists public._generate_dues(uuid, date, integer, integer);
create or replace function public._generate_dues(p_assignment uuid, p_terms integer, p_skip integer default 0)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  a public.resident_fee_assignments;
  t record;
  k integer := p_skip;
  v_made integer := 0;
  v_label text;
  v_guard integer := 0;
begin
  select * into a from public.resident_fee_assignments where id = p_assignment;
  while v_made < p_terms and v_guard < 500 loop
    v_guard := v_guard + 1;
    select * into t from public._term_row(a.cycle_unit, a.cycle_every, a.period_anchor, a.first_period, a.due_basis,
                                          a.due_offset_days, a.due_day_of_month, a.due_month_shift, a.start_date, a.amount, k);
    if not t.skip then
      if a.cycle_unit is null then
        v_label := a.label;
      elsif a.cycle_unit = 'month' and a.cycle_every = 1 then
        v_label := a.label || ' - ' || to_char(t.ps, 'Mon YYYY') || case when t.part then ' (part month)' else '' end;
      else
        v_label := a.label || ' (' || to_char(t.ps, 'DD Mon YYYY') || ' to ' || to_char(t.pe, 'DD Mon YYYY') || ')';
      end if;
      insert into public.fee_dues (organization_id, building_id, resident_id, assignment_id, label,
                                   period_start, period_end, due_date, amount, term_no)
        values (a.organization_id, a.building_id, a.resident_id, a.id, v_label, t.ps, t.pe, t.due, t.amt, k);
      v_made := v_made + 1;
    end if;
    k := k + 1;
    exit when a.cycle_unit is null;
  end loop;
  return v_made;
end $$;
revoke execute on function public._generate_dues(uuid, integer, integer) from public, anon, authenticated;

-- The new way to give a resident a fee. Anything not chosen comes from the plan, then the building rule, then the organization rule.
create or replace function public.create_fee_assignment(
  p_resident uuid, p_plan uuid, p_label text, p_amount numeric, p_start date, p_terms integer, p_options jsonb default '{}'::jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  r public.residents;
  plan public.fee_plans;
  v_label text; v_amount numeric; v_service text := 'other';
  v_t jsonb; v_id uuid;
  v_opts jsonb := coalesce(p_options, '{}'::jsonb) || case when p_terms is null then '{}'::jsonb else jsonb_build_object('terms', p_terms) end;
begin
  select * into r from public.residents where id = p_resident for update;
  if not found then raise exception 'Resident not found' using errcode = '23503'; end if;
  if not public.has_permission(r.organization_id, 'fees.manage') or not public.can_access_building(r.building_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if r.status <> 'active' then raise exception 'This resident has already left' using errcode = '23514'; end if;
  if p_start is null then raise exception 'Choose the date the fee starts' using errcode = '23514'; end if;

  if p_plan is not null then
    select * into plan from public.fee_plans
      where id = p_plan and organization_id = r.organization_id and archived_at is null
        and (building_id is null or building_id = r.building_id);
    if not found then raise exception 'That fee plan is not available for this resident' using errcode = '23514'; end if;
    v_label := coalesce(nullif(trim(p_label), ''), plan.name);
    v_amount := coalesce(p_amount, plan.amount);
    v_service := plan.service;
  else
    v_label := trim(coalesce(p_label, ''));
    v_amount := p_amount;
  end if;
  if v_label = '' then raise exception 'Give the fee a name' using errcode = '23514'; end if;
  if v_amount is null or v_amount <= 0 then raise exception 'The amount must be more than 0' using errcode = '23514'; end if;

  v_t := public._resolve_terms(r.organization_id, r.building_id, p_plan, v_opts);

  insert into public.resident_fee_assignments
      (organization_id, building_id, resident_id, plan_id, label, service, amount, start_date,
       cycle_unit, cycle_every, period_anchor, first_period, due_basis, due_offset_days, due_day_of_month, due_month_shift,
       checkout_rule, auto_extend_days)
    values (r.organization_id, r.building_id, r.id, p_plan, v_label, v_service, round(v_amount, 2), p_start,
            v_t ->> 'cycle_unit', (v_t ->> 'cycle_every')::integer, v_t ->> 'period_anchor', v_t ->> 'first_period',
            v_t ->> 'due_basis', (v_t ->> 'due_offset_days')::integer, (v_t ->> 'due_day_of_month')::integer,
            (v_t ->> 'due_month_shift')::integer, v_t ->> 'checkout_rule', (v_t ->> 'auto_extend_days')::integer)
    returning id into v_id;

  perform public._generate_dues(v_id, (v_t ->> 'terms')::integer, 0);
  perform public._apply_credit(r.id);
  return v_id;
end $$;
revoke execute on function public.create_fee_assignment(uuid, uuid, text, numeric, date, integer, jsonb) from public, anon;
grant execute on function public.create_fee_assignment(uuid, uuid, text, numeric, date, integer, jsonb) to authenticated;

-- Old entry point: same arguments, same behaviour as before billing rules (calendar-free, whole months, first day of the period).
create or replace function public.assign_fee(
  p_resident uuid, p_plan uuid, p_label text, p_amount numeric, p_period_months integer,
  p_start date, p_terms integer, p_due_offset_days integer default 0)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_opts jsonb;
begin
  v_opts := jsonb_build_object(
    'cycle', case
      when p_period_months = 0 then 'once'
      when p_period_months is not null then 'every'
      when p_plan is null then 'once'
      else 'rule' end,
    'cycle_unit', 'month', 'cycle_every', p_period_months,
    'anchor', 'start_date', 'first_period', 'full', 'due_basis', 'period_start', 'due_mode', 'offset',
    'due_offset_days', coalesce(p_due_offset_days, 0), 'checkout_rule', 'full_period', 'auto_extend', 'off');
  return public.create_fee_assignment(p_resident, p_plan, p_label, p_amount, p_start, p_terms, v_opts);
end $$;

create or replace function public.renew_assignment(p_assignment uuid, p_terms integer)
returns void language plpgsql security definer set search_path = '' as $$
declare
  a public.resident_fee_assignments;
  r public.residents;
  v_next integer;
begin
  select * into a from public.resident_fee_assignments where id = p_assignment for update;
  if not found then raise exception 'Fee not found' using errcode = '23503'; end if;
  select * into r from public.residents where id = a.resident_id for update;
  if not public.has_permission(a.organization_id, 'fees.manage') or not public.can_access_building(a.building_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if a.status <> 'active' or r.status <> 'active' then raise exception 'This fee has ended' using errcode = '23514'; end if;
  if a.cycle_unit is null then raise exception 'A one-time fee cannot be renewed' using errcode = '23514'; end if;
  if p_terms < 1 or p_terms > 60 then raise exception 'Choose between 1 and 60 terms' using errcode = '23514'; end if;

  select coalesce(max(term_no) + 1, 0) into v_next from public.fee_dues where assignment_id = a.id;
  perform public._generate_dues(a.id, p_terms, v_next);
  perform public._apply_credit(a.resident_id);
end $$;

-- Daily job: keeps dues coming for fees that are set to extend themselves, until the resident leaves or the fee ends.
create or replace function public.extend_fee_dues()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  a record;
  v_today date;
  v_next integer;
  t record;
  v_total integer := 0;
  v_i integer;
begin
  for a in
    select fa.*, coalesce(o.timezone, 'Asia/Kolkata') as tz
    from public.resident_fee_assignments fa
    join public.organizations o on o.id = fa.organization_id and o.status = 'active'
    join public.residents r on r.id = fa.resident_id and r.status = 'active'
    where fa.status = 'active' and fa.cycle_unit is not null and fa.auto_extend_days is not null
  loop
    v_today := (now() at time zone a.tz)::date;
    for v_i in 1 .. 24 loop
      select coalesce(max(term_no) + 1, 0) into v_next from public.fee_dues where assignment_id = a.id;
      select * into t from public._term_row(a.cycle_unit, a.cycle_every, a.period_anchor, a.first_period, a.due_basis,
                                            a.due_offset_days, a.due_day_of_month, a.due_month_shift, a.start_date, a.amount, v_next);
      exit when t.ps > v_today + a.auto_extend_days;
      v_total := v_total + public._generate_dues(a.id, 1, v_next);
    end loop;
    perform public._apply_credit(a.resident_id);
  end loop;
  return v_total;
end $$;
revoke execute on function public.extend_fee_dues() from public, anon, authenticated;
grant execute on function public.extend_fee_dues() to service_role;

-- Shows what a rule does, without saving anything.
create or replace function public.preview_billing(
  p_org uuid, p_building uuid, p_start date, p_amount numeric, p_options jsonb default '{}'::jsonb, p_terms integer default 4)
returns table (term_no integer, period_start date, period_end date, due_date date, amount numeric, part boolean)
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb; k integer := 0; n integer := 0; t record;
begin
  if not (public.has_permission(p_org, 'fees.view') or public.has_permission(p_org, 'fees.manage')) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  v := public._resolve_terms(p_org, p_building, null, coalesce(p_options, '{}'::jsonb));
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
revoke execute on function public.preview_billing(uuid, uuid, date, numeric, jsonb, integer) from public, anon;
grant execute on function public.preview_billing(uuid, uuid, date, numeric, jsonb, integer) to authenticated;

-- ===========================================================================
-- 6. Check-out: the last period can be charged by days stayed instead of in full
-- ===========================================================================
create or replace function public.check_out(p_resident uuid, p_date date, p_waive_remaining boolean, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.residents;
  s public.stays;
  d record;
  v_out numeric;
  v_total numeric := 0;
  v_unused integer;
  v_days integer;
  v_cut numeric;
begin
  select * into r from public.residents where id = p_resident for update;
  if not found then raise exception 'Resident not found' using errcode = '23503'; end if;
  if not public.has_permission(r.organization_id, 'residents.manage') or not public.can_access_building(r.building_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if r.status <> 'active' then raise exception 'This resident has already left' using errcode = '23514'; end if;

  select * into s from public.stays where resident_id = r.id and end_date is null for update;
  if found then
    if p_date <= s.start_date then
      raise exception 'The check-out date must be after the check-in date (%).', s.start_date using errcode = '23514';
    end if;
    update public.stays set end_date = p_date where id = s.id;
  end if;

  -- fees that charge only the days stayed: waive the unused days of the period that contains the check-out date
  for d in
    select fd.id, fd.amount, fd.period_start, fd.period_end
    from public.fee_dues fd
    join public.resident_fee_assignments fa on fa.id = fd.assignment_id
    where fd.resident_id = r.id and fa.checkout_rule = 'prorate' and fa.cycle_unit is not null
      and fd.period_end is not null and fd.period_start <= p_date and fd.period_end > p_date
  loop
    v_unused := d.period_end - p_date;                       -- the check-out day itself counts as stayed
    v_days := d.period_end - d.period_start + 1;
    v_out := public._due_outstanding(d.id);
    v_cut := least(round(d.amount * v_unused / v_days, 2), v_out);
    if v_cut > 0 then
      insert into public.fee_adjustments (organization_id, building_id, resident_id, due_id, kind, amount, reason)
        values (r.organization_id, r.building_id, r.id, d.id, 'waiver', v_cut,
                'Prorated at check-out: ' || v_unused || ' unused day' || case when v_unused = 1 then '' else 's' end);
    end if;
  end loop;

  update public.resident_fee_assignments set status = 'ended', ended_on = p_date
    where resident_id = r.id and status = 'active';

  -- dues for periods that had not started yet and have no payment applied are simply cancelled
  for d in select id from public.fee_dues where resident_id = r.id and period_start > p_date loop
    v_out := public._due_outstanding(d.id);
    if v_out > 0 and not exists (select 1 from public.payment_allocations pa
                                 join public.payments p on p.id = pa.payment_id
                                 where pa.due_id = d.id and p.reversed_at is null)
       and not exists (select 1 from public.fee_adjustments a where a.due_id = d.id) then
      insert into public.fee_adjustments (organization_id, building_id, resident_id, due_id, kind, amount, reason)
        values (r.organization_id, r.building_id, r.id, d.id, 'waiver', v_out, 'Cancelled: resident checked out before this period');
    end if;
  end loop;

  select coalesce(sum(greatest(public._due_outstanding(id), 0)), 0) into v_total
    from public.fee_dues where resident_id = r.id;

  if v_total > 0 then
    if not p_waive_remaining then
      raise exception 'This resident still owes %. Collect it first, or choose to waive it.', v_total using errcode = '23514';
    end if;
    if not public.has_permission(r.organization_id, 'fees.waive') then
      raise exception 'You are not allowed to waive dues' using errcode = '42501';
    end if;
    if length(trim(coalesce(p_reason, ''))) = 0 then
      raise exception 'Give a reason for waiving the remaining dues' using errcode = '23514';
    end if;
    for d in select id from public.fee_dues where resident_id = r.id loop
      v_out := public._due_outstanding(d.id);
      if v_out > 0 then
        insert into public.fee_adjustments (organization_id, building_id, resident_id, due_id, kind, amount, reason)
          values (r.organization_id, r.building_id, r.id, d.id, 'waiver', v_out, 'Waived at check-out: ' || trim(p_reason));
      end if;
    end loop;
  end if;

  update public.residents set status = 'left', left_on = p_date where id = r.id;
end $$;

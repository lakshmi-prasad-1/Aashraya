-- Fees: what "every month" means, and putting right a fee that was saved with the wrong rhythm.
--  1. An organization that never set a billing rule used to get ONE bill for a monthly fee and then nothing. Now the next bill is
--     added 7 days before its period starts. Organizations with a rule keep what they chose. Fees that already exist are not changed here.
--  2. The daily job no longer bills a period that begins on or after the day the resident leaves.
--  3. A one-time fee can have a "pay by" date when a resident is added.
--  4. correct_fee_cycle: a fee saved as "every month" that was really one total (or the other way round). Payments are never touched.
--  5. set_fee_auto: next bills added automatically, on or off, for one fee.

CREATE OR REPLACE FUNCTION public._billing_rule(p_org uuid, p_building uuid)
 RETURNS billing_rules
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  r.due_month_shift := 0; r.checkout_rule := 'full_period'; r.auto_extend_days := 7; r.initial_terms := 1;
  return r;
end $function$;

CREATE OR REPLACE FUNCTION public.extend_fee_dues()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  a record;
  v_today date;
  v_next integer;
  t record;
  v_total integer := 0;
  v_i integer;
begin
  for a in
    select fa.*, coalesce(o.timezone, 'Asia/Kolkata') as tz, coalesce(r.planned_leave_on, r.stay_until) as leaves_on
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
      -- nothing is billed for a period that begins on or after the day they leave (someone who stays past that day is billed as usual)
      exit when a.leaves_on >= v_today and t.ps >= a.leaves_on;
      v_total := v_total + public._generate_dues(a.id, 1, v_next);
    end loop;
    perform public._apply_credit(a.resident_id);
  end loop;
  return v_total;
end $function$;

CREATE OR REPLACE FUNCTION public.add_resident_full(p_building uuid, p_resident jsonb, p_bed uuid DEFAULT NULL::uuid, p_fee jsonb DEFAULT NULL::jsonb, p_deposit jsonb DEFAULT NULL::jsonb, p_payment jsonb DEFAULT NULL::jsonb, p_enquiry uuid DEFAULT NULL::uuid, p_reservation uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  b public.buildings;
  rv public.bed_reservations;
  v_id uuid;
  v_org uuid;
  v_join date;
  v_until date;
  v_today date;
  v_existing uuid;
  v_key uuid;
  v_bed uuid := p_bed;
  v_enquiry uuid := p_enquiry;
begin
  select * into b from public.buildings where id = p_building;
  if not found then raise exception 'Building not found' using errcode = '23503'; end if;
  v_org := b.organization_id;
  if not public.has_permission(v_org, 'residents.manage') or not public.can_access_building(b.id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  v_today := public._org_today(v_org);

  if p_payment is not null and nullif(p_payment ->> 'idempotency', '') is not null then
    v_key := (p_payment ->> 'idempotency')::uuid;
    select p.resident_id into v_existing from public.payments p where p.organization_id = v_org and p.idempotency_key = v_key;
    if found then return v_existing; end if;
  end if;

  if p_reservation is not null then
    perform public._expire_reservations(v_org);
    select * into rv from public.bed_reservations where id = p_reservation for update;
    if not found or rv.building_id <> b.id or rv.kind <> 'new' then raise exception 'Reservation not found' using errcode = '23503'; end if;
    if rv.status = 'converted' and rv.resident_id is not null then return rv.resident_id; end if;   -- a repeated click
    if rv.status <> 'active' then raise exception 'This reservation is no longer active (it is %)', rv.status using errcode = '23514'; end if;
    if v_bed is not null and v_bed <> rv.bed_id then
      raise exception 'This reservation is for a specific bed. Change the reservation first if the person should have another bed.' using errcode = '23514';
    end if;
    v_bed := rv.bed_id;
    v_enquiry := coalesce(v_enquiry, rv.enquiry_id);
  end if;

  v_join := coalesce(nullif(p_resident ->> 'join_date', '')::date, v_today);
  if v_join > v_today then
    raise exception 'The joining date cannot be in the future. To keep a bed for a future date, reserve it instead.' using errcode = '23514';
  end if;
  v_until := nullif(p_resident ->> 'stay_until', '')::date;
  if v_until is not null and (v_until <= v_join or v_until > v_join + 3660) then
    raise exception 'The stay period must end after the joining date (and within 10 years)' using errcode = '23514';
  end if;

  insert into public.residents (organization_id, building_id, resident_type_id, full_name, phone, alt_phone, guardian_name,
                                guardian_phone, address, notes, join_date, stay_until, custom)
    values (v_org, b.id, (p_resident ->> 'resident_type_id')::uuid, trim(p_resident ->> 'full_name'),
            nullif(p_resident ->> 'phone', ''), nullif(p_resident ->> 'alt_phone', ''), nullif(p_resident ->> 'guardian_name', ''),
            nullif(p_resident ->> 'guardian_phone', ''), nullif(p_resident ->> 'address', ''), nullif(p_resident ->> 'notes', ''),
            v_join, v_until, coalesce(p_resident -> 'custom', '{}'::jsonb))
    returning id into v_id;

  -- the reservation becomes the resident BEFORE the bed is taken, so the bed's own hold does not block them
  if rv.id is not null then
    update public.bed_reservations set status = 'converted', resident_id = v_id, resolved_at = now() where id = rv.id;
  end if;

  if v_bed is not null then
    perform public.check_in(v_id, v_bed, v_join);
  end if;

  if p_fee is not null then
    perform public.create_fee_assignment(
      v_id, nullif(p_fee ->> 'plan_id', '')::uuid, coalesce(p_fee ->> 'label', ''), nullif(p_fee ->> 'amount', '')::numeric, v_join,
      nullif(p_fee ->> 'terms', '')::integer,
      jsonb_build_object('cycle', coalesce(nullif(p_fee ->> 'cycle', ''), 'rule'),
                         'cycle_unit', p_fee ->> 'cycle_unit', 'cycle_every', p_fee ->> 'cycle_every')
      || case when p_fee ? 'due_offset_days' then jsonb_build_object('due_mode', 'offset', 'due_basis', 'period_start', 'due_offset_days', p_fee ->> 'due_offset_days') else '{}'::jsonb end);
  end if;

  if p_deposit is not null then
    perform public.record_deposit(v_id, 'received', (p_deposit ->> 'amount')::numeric, coalesce(p_deposit ->> 'method', 'cash'),
      p_deposit ->> 'reference', coalesce(nullif(p_deposit ->> 'date', '')::date, v_join), p_deposit ->> 'note');
  end if;

  -- the token paid when the bed was reserved is the resident's first payment
  if rv.id is not null and rv.token_state = 'held' and rv.token_amount > 0 then
    perform public.record_payment(v_id, rv.token_amount, coalesce(rv.token_method, 'cash'), 'Token (bed reservation)',
      least(coalesce(rv.token_received_on, v_join), v_today), 'Token paid when the bed was reserved', null, null);
    update public.bed_reservations set token_state = 'applied' where id = rv.id;
  end if;

  if p_payment is not null then
    perform public.record_payment(v_id, (p_payment ->> 'amount')::numeric, coalesce(p_payment ->> 'method', 'cash'),
      p_payment ->> 'reference', coalesce(nullif(p_payment ->> 'paid_on', '')::date, v_join), p_payment ->> 'note', v_key, null);
  end if;

  if v_enquiry is not null then
    begin
      perform public.link_enquiry_resident(v_enquiry, v_id);
    exception when others then
      null;
    end;
  end if;

  return v_id;
end $function$;

-- Bills cannot be edited. The one exception is correct_fee_cycle below, which may fix the words, dates and amount of a fee's first bill.
create or replace function public.fee_dues_guard_update()
returns trigger language plpgsql set search_path = '' as $$
begin
  if coalesce(current_setting('app.correcting_fee', true), '') = old.assignment_id::text
     and (new.id, new.organization_id, new.building_id, new.resident_id, new.assignment_id, new.period_start, new.term_no, new.created_at)
         is not distinct from (old.id, old.organization_id, old.building_id, old.resident_id, old.assignment_id, old.period_start, old.term_no, old.created_at) then
    return new;
  end if;
  raise exception 'Records in fee_dues cannot be edited. Use an adjustment or a reversal instead.' using errcode = '23514';
end $$;
revoke execute on function public.fee_dues_guard_update() from public, anon, authenticated;
drop trigger fee_dues_no_update on public.fee_dues;
create trigger fee_dues_no_update before update on public.fee_dues for each row execute function public.fee_dues_guard_update();

create or replace function public.correct_fee_cycle(p_assignment uuid, p_unit text, p_every integer)
returns void language plpgsql security definer set search_path = '' as $$
declare
  a public.resident_fee_assignments;
  r public.residents;
  d public.fee_dues;
  x record; t record;
  v_out numeric; v_terms jsonb; v_label text; v_paid numeric;
begin
  select * into a from public.resident_fee_assignments where id = p_assignment;
  if not found then raise exception 'Fee not found' using errcode = '23503'; end if;
  select * into r from public.residents where id = a.resident_id for update;
  if not public.has_permission(r.organization_id, 'fees.manage') or not public.can_access_building(r.building_id) or not public.can_access_building(a.building_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select * into a from public.resident_fee_assignments where id = p_assignment for update;
  if a.status <> 'active' or r.status <> 'active' then raise exception 'This fee has ended' using errcode = '23514'; end if;
  if (nullif(p_unit, ''), p_every) is not distinct from (a.cycle_unit, a.cycle_every) then raise exception 'The fee is already charged that way' using errcode = '23514'; end if;
  if a.replaces is not null or exists (select 1 from public.resident_fee_assignments n where n.replaces = a.id) then
    raise exception 'This fee was changed before. Use "Change a fee" instead.' using errcode = '23514';
  end if;
  if exists (select 1 from public.bed_reservations m where m.resident_id = r.id and m.kind = 'move' and m.status = 'active'
               and coalesce(m.move_plan -> 'changes', '[]'::jsonb) @> jsonb_build_array(jsonb_build_object('assignment', a.id))) then
    raise exception 'A planned move already uses this fee. Cancel that move first.' using errcode = '23514';
  end if;

  select * into d from public.fee_dues where assignment_id = a.id order by term_no, period_start limit 1;

  -- later bills: cancelled when nothing was paid on them, otherwise the fee really is a repeating one
  for x in select f.id from public.fee_dues f where f.assignment_id = a.id and f.id <> d.id loop
    if exists (select 1 from public.payment_allocations pa join public.payments p on p.id = pa.payment_id where pa.due_id = x.id and p.reversed_at is null) then
      raise exception 'Money was already paid for later periods of this fee. Use "Change a fee" instead.' using errcode = '23514';
    end if;
    if nullif(p_unit, '') is not null then
      raise exception 'More than one bill was already made for this fee. Stop it with "Change a fee" and add a new one.' using errcode = '23514';
    end if;
    v_out := public._due_outstanding(x.id);
    if v_out > 0 then
      insert into public.fee_adjustments (organization_id, building_id, resident_id, due_id, kind, amount, reason)
        values (a.organization_id, a.building_id, a.resident_id, x.id, 'waiver', v_out, 'Cancelled: this is a one-time fee');
    end if;
  end loop;

  v_terms := public._resolve_terms(a.organization_id, a.building_id, null,
    case when nullif(p_unit, '') is null then '{"cycle":"once"}'::jsonb else jsonb_build_object('cycle', 'every', 'cycle_unit', p_unit, 'cycle_every', p_every) end);
  update public.resident_fee_assignments
     set cycle_unit = v_terms ->> 'cycle_unit', cycle_every = (v_terms ->> 'cycle_every')::integer,
         period_anchor = case when v_terms ->> 'cycle_unit' in ('month', 'year') then period_anchor else 'start_date' end,
         auto_extend_days = case when v_terms ->> 'cycle_unit' is null then null else coalesce(auto_extend_days, (v_terms ->> 'auto_extend_days')::integer) end
   where id = a.id returning * into a;

  if d.id is not null then
    select * into t from public._term_row(a.cycle_unit, a.cycle_every, a.period_anchor, a.first_period, a.due_basis, a.due_offset_days,
                                          a.due_day_of_month, a.due_month_shift, a.start_date, a.amount, coalesce(d.term_no, 0));
    select coalesce(sum(pa.amount), 0) into v_paid from public.payment_allocations pa join public.payments p on p.id = pa.payment_id
     where pa.due_id = d.id and p.reversed_at is null;
    if t.amt < v_paid then raise exception 'More than the new amount was already paid on this fee. Use "Change a fee" instead.' using errcode = '23514'; end if;
    v_label := case when a.cycle_unit is null then a.label
                    when a.cycle_unit = 'month' and a.cycle_every = 1 then a.label || ' - ' || to_char(d.period_start, 'Mon YYYY') || case when t.part then ' (part month)' else '' end
                    else a.label || ' (' || to_char(d.period_start, 'DD Mon YYYY') || ' to ' || to_char(t.pe, 'DD Mon YYYY') || ')' end;
    perform set_config('app.correcting_fee', a.id::text, true);
    update public.fee_dues set label = v_label, period_end = t.pe, due_date = t.due, amount = t.amt where id = d.id;
    perform set_config('app.correcting_fee', '', true);
  end if;
  perform public._apply_credit(r.id);
end $$;
revoke execute on function public.correct_fee_cycle(uuid, text, integer) from public, anon;
grant execute on function public.correct_fee_cycle(uuid, text, integer) to authenticated;

create or replace function public.set_fee_auto(p_assignment uuid, p_on boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare a public.resident_fee_assignments;
begin
  select * into a from public.resident_fee_assignments where id = p_assignment for update;
  if not found then raise exception 'Fee not found' using errcode = '23503'; end if;
  if not public.has_permission(a.organization_id, 'fees.manage') or not public.can_access_building(a.building_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if a.status <> 'active' then raise exception 'This fee has ended' using errcode = '23514'; end if;
  if a.cycle_unit is null then raise exception 'A one-time fee has no next bill' using errcode = '23514'; end if;
  update public.resident_fee_assignments
     set auto_extend_days = case when p_on then coalesce((public._billing_rule(a.organization_id, a.building_id)).auto_extend_days, 7) end where id = a.id;
end $$;
revoke execute on function public.set_fee_auto(uuid, boolean) from public, anon;
grant execute on function public.set_fee_auto(uuid, boolean) to authenticated;

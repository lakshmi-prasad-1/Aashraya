-- Part 3 of the booking work: staying on after the agreed period (same bed or another bed), plus corrections to part 2.

-- ===========================================================================
-- A. Corrections to reservations
-- ===========================================================================
-- A bed is free from the day the person leaves. Someone whose leaving date has passed but who is still there has not
-- left, so the bed is not free ("infinity") until they are checked out or given a new date.
create or replace function public._bed_occupied_until(p_bed uuid, p_ignore_resident uuid default null)
returns date language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select max(case when x.leaves < x.today then 'infinity'::date else x.leaves end)
       from (select public._org_today(s.organization_id) as today,
                    coalesce(s.end_date,
                      least(coalesce(r.planned_leave_on, 'infinity'::date),
                            coalesce((select min(m.from_date) from public.bed_reservations m
                                       where m.kind = 'move' and m.status = 'active' and m.resident_id = r.id), 'infinity'::date))) as leaves
               from public.stays s join public.residents r on r.id = s.resident_id
              where s.bed_id = p_bed and r.id is distinct from p_ignore_resident
                and (s.end_date is null or s.end_date > public._org_today(s.organization_id))) x),
    '-infinity'::date);
$$;

create or replace function public.bed_availability(
  p_building uuid, p_from date, p_to date default null, p_ignore_reservation uuid default null, p_ignore_resident uuid default null)
returns table (bed_id uuid, floor_label text, floor_order integer, room_label text, bed_label text, busy_until date, next_reserved date)
language plpgsql security definer set search_path = '' as $$
declare b public.buildings;
begin
  select * into b from public.buildings where id = p_building;
  if not found then raise exception 'Building not found' using errcode = '23503'; end if;
  if not public.has_permission(b.organization_id, 'residents.manage') or not public.can_access_building(b.id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  perform public._expire_reservations(b.organization_id);
  return query
  with other as (   -- active holds that belong to somebody else
    select x.bed_id as bid, x.from_date, x.to_date from public.bed_reservations x
     where x.building_id = p_building and x.status = 'active' and x.id is distinct from p_ignore_reservation
       and (p_ignore_resident is null or x.resident_id is distinct from p_ignore_resident)
  ), d as (
    select bd.*, public._bed_occupied_until(bd.bed_id, p_ignore_resident) as until
      from public.bed_directory bd where bd.building_id = p_building and bd.bed_status = 'active'
  )
  select d.bed_id, d.floor_label, d.floor_order::integer, d.room_label, d.bed_label, nullif(d.until, '-infinity'::date),
         (select min(o.from_date) from other o where o.bid = d.bed_id and o.from_date >= p_from)
    from d
   where d.until <= p_from
     and not exists (select 1 from other o where o.bid = d.bed_id
          and daterange(o.from_date, coalesce(o.to_date, 'infinity'::date), '[)') && daterange(p_from, coalesce(p_to, 'infinity'::date), '[)'))
   order by d.floor_order, d.room_label, d.bed_label;
end $$;

-- Who else holds this bed before the resident in it would leave? (used by every action that keeps someone in a bed)
create or replace function public._bed_promised_before(p_resident uuid, p_leaves date)
returns public.bed_reservations language sql stable security definer set search_path = '' as $$
  select x.* from public.stays s join public.bed_reservations x on x.bed_id = s.bed_id
   where s.resident_id = p_resident and s.end_date is null and x.status = 'active' and x.resident_id is distinct from p_resident
     and x.from_date < coalesce(p_leaves, 'infinity'::date)
   order by x.from_date limit 1;
$$;
revoke execute on function public._bed_promised_before(uuid, date) from public, anon, authenticated;

create or replace function public._next_move_date(p_resident uuid)
returns date language sql stable security definer set search_path = '' as $$
  select min(from_date) from public.bed_reservations where resident_id = p_resident and kind = 'move' and status = 'active';
$$;
revoke execute on function public._next_move_date(uuid) from public, anon, authenticated;

-- Cancelling or postponing a leaving date is refused once the bed has been promised to somebody else.
create or replace function public.guard_leaving_date()
returns trigger language plpgsql security definer set search_path = '' as $$
declare x public.bed_reservations;
begin
  if new.status = 'active' and new.planned_leave_on is distinct from old.planned_leave_on then
    x := public._bed_promised_before(new.id, least(coalesce(new.planned_leave_on, 'infinity'::date), coalesce(public._next_move_date(new.id), 'infinity'::date)));
    if x.id is not null then
      raise exception 'This bed is reserved for % from %. Move or cancel that reservation first, or keep a leaving date on or before that day.',
        x.person_name, to_char(x.from_date, 'DD Mon YYYY') using errcode = '23514';
    end if;
  end if;
  return new;
end $$;
create trigger residents_leaving_date_guard before update of planned_leave_on on public.residents
  for each row execute function public.guard_leaving_date();

create or replace function public.cancel_reservation(p_id uuid, p_reason text, p_token_action text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare x public.bed_reservations; o public.bed_reservations; v_reason text := trim(coalesce(p_reason, ''));
begin
  select * into x from public.bed_reservations where id = p_id for update;
  if not found then raise exception 'Reservation not found' using errcode = '23503'; end if;
  if not public.has_permission(x.organization_id, 'residents.manage') or not public.can_access_building(x.building_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if x.status <> 'active' then raise exception 'This reservation is already %', x.status using errcode = '23514'; end if;
  if v_reason = '' or length(v_reason) > 200 then raise exception 'Give a reason (200 characters at most)' using errcode = '23514'; end if;
  if x.token_state = 'held' and coalesce(p_token_action, '') not in ('refunded', 'forfeited') then
    raise exception 'A token of % is held. Say whether it was refunded or kept.', x.token_amount using errcode = '23514';
  end if;
  -- without the move the resident stays in the old bed: not possible if that bed is already promised to someone
  if x.kind = 'move' then
    o := public._bed_promised_before(x.resident_id, (select r.planned_leave_on from public.residents r where r.id = x.resident_id));
    if o.id is not null then
      raise exception 'Their current bed is reserved for % from %, so this move cannot be cancelled. Change that reservation first.',
        o.person_name, to_char(o.from_date, 'DD Mon YYYY') using errcode = '23514';
    end if;
  end if;
  update public.bed_reservations set status = 'cancelled', cancel_reason = v_reason, resolved_at = now(),
         token_state = case when x.token_state = 'held' then p_token_action else x.token_state end
   where id = x.id;
end $$;

create or replace function public.resolve_reservation_token(p_id uuid, p_action text)
returns void language plpgsql security definer set search_path = '' as $$
declare x public.bed_reservations;
begin
  select * into x from public.bed_reservations where id = p_id for update;
  if not found then raise exception 'Reservation not found' using errcode = '23503'; end if;
  if not public.has_permission(x.organization_id, 'residents.manage') or not public.can_access_building(x.building_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if x.token_state <> 'held' or x.status = 'active' then raise exception 'There is no held token to settle on this reservation' using errcode = '23514'; end if;
  if coalesce(p_action, '') not in ('refunded', 'forfeited') then raise exception 'Choose refunded or kept' using errcode = '23514'; end if;
  update public.bed_reservations set token_state = p_action where id = x.id;
end $$;

-- Same as part 2, and a stay cannot begin in the future: the bed would look taken today and the old bed empty.
create or replace function public.guard_stay_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_bed public.beds;
  v_res public.residents;
  v_stay boolean;
  x public.bed_reservations;
begin
  select * into v_bed from public.beds where id = new.bed_id;
  if v_bed.archived_at is not null or v_bed.status <> 'active' then
    raise exception 'This bed is not available (it is archived, blocked or under maintenance)' using errcode = '23514';
  end if;
  select * into v_res from public.residents where id = new.resident_id;
  if v_res.status <> 'active' then
    raise exception 'This resident has already left' using errcode = '23514';
  end if;
  select t.includes_stay into v_stay from public.resident_types t
    where t.organization_id = v_res.organization_id and t.id = v_res.resident_type_id;
  if not coalesce(v_stay, false) then
    raise exception 'This resident type does not include accommodation' using errcode = '23514';
  end if;
  if new.start_date > public._org_today(new.organization_id) then
    raise exception 'A stay cannot start in the future. Reserve the bed, or schedule the move from "Stay period", instead.' using errcode = '23514';
  end if;
  perform public._expire_reservations(new.organization_id);
  select * into x from public.bed_reservations
   where bed_id = new.bed_id and status = 'active' and resident_id is distinct from new.resident_id
     and daterange(from_date, coalesce(to_date, 'infinity'::date), '[)') && daterange(new.start_date, coalesce(new.end_date, 'infinity'::date), '[)')
   limit 1;
  if found then
    raise exception 'This bed is reserved for % from %. Choose another bed, or cancel the reservation first.', x.person_name, to_char(x.from_date, 'DD Mon YYYY') using errcode = '23514';
  end if;
  return new;
end $$;

-- Moving someone by hand into the bed that was held for them completes the scheduled move.
create or replace function public.complete_move_reservation()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.bed_reservations set status = 'converted', resolved_at = now()
   where resident_id = new.resident_id and bed_id = new.bed_id and kind = 'move' and status = 'active';
  return new;
end $$;
create trigger stays_complete_move after insert on public.stays
  for each row execute function public.complete_move_reservation();

create or replace function public.process_reservations()
returns integer language plpgsql security definer set search_path = '' as $$
declare v_org uuid; x record; v_n integer := 0;
begin
  for v_org in select o.id from public.organizations o where o.status = 'active' loop
    v_n := v_n + public._expire_reservations(v_org);
  end loop;
  for x in
    select r.id, r.organization_id, r.building_id, r.person_name, r.from_date, public._org_today(r.organization_id) as today
      from public.bed_reservations r join public.organizations o on o.id = r.organization_id and o.status = 'active'
     where r.status = 'active' and r.kind = 'new' and r.from_date between public._org_today(r.organization_id) and public._org_today(r.organization_id) + 1
  loop
    perform public._notify_members(x.organization_id, x.building_id, 'residents.manage', 'reservation',
      case when x.from_date = x.today then 'Arriving today: ' else 'Arriving tomorrow: ' end || x.person_name,
      'A bed is reserved from ' || to_char(x.from_date, 'DD Mon YYYY') || '. Open Reservations to check them in.',
      '/reservations', 'resarr:' || x.id || ':' || x.from_date || ':' || x.today, null);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- ===========================================================================
-- B. Renewals: asked for by the resident, or done directly by the manager
-- ===========================================================================
create table public.stay_renewals (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  building_id uuid not null,
  resident_id uuid not null,
  source text not null check (source in ('resident', 'manager')),
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'cancelled')),
  old_until date,
  new_until date,                                   -- null = no end date
  same_bed boolean not null default true,
  preferred_bed text check (preferred_bed is null or length(preferred_bed) <= 100),
  new_bed_id uuid references public.beds (id) on delete set null,
  move_on date,
  old_rent numeric(12, 2),
  new_rent numeric(12, 2),
  rent_from date,
  note text check (note is null or length(note) <= 500),
  manager_note text check (manager_note is null or length(manager_note) <= 500),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  reviewed_by uuid,
  reviewed_at timestamptz,
  foreign key (organization_id, building_id) references public.buildings (organization_id, id) on delete cascade,
  foreign key (resident_id, building_id) references public.residents (id, building_id) on delete cascade
);
create unique index stay_renewals_one_pending on public.stay_renewals (resident_id) where status = 'pending';
create index stay_renewals_org_idx on public.stay_renewals (organization_id, status, created_at desc);
create index stay_renewals_resident_idx on public.stay_renewals (resident_id, created_at desc);
create index residents_stay_until_idx on public.residents (organization_id, stay_until) where stay_until is not null and status = 'active';
create trigger audit_stay_renewals after insert or update on public.stay_renewals
  for each row execute function public.log_audit();
alter table public.stay_renewals enable row level security;
create policy stay_renewals_select on public.stay_renewals for select to authenticated using (
  organization_id in (select public._perm_orgs('residents.manage')) and building_id in (select public._building_ids()));
revoke all on public.stay_renewals from anon, authenticated;
grant select on public.stay_renewals to authenticated;

-- ---------------------------------------------------------------------------
-- Rent change. Money rows are never edited: the old rent ends, periods not yet started and not touched by a payment or
-- adjustment are cancelled, and the same fee continues with the new amount from there. Periods already paid keep the
-- old rent. The new fee keeps the original start date and simply continues at the next period number, so period dates
-- (for example the 31st) never drift. Returns the first day charged at the new rent.
-- ---------------------------------------------------------------------------
create or replace function public._change_rent(p_assignment uuid, p_amount numeric, p_from date)
returns date language plpgsql security definer set search_path = '' as $$
declare a public.resident_fee_assignments; d record; v_k integer; v_n integer := 0; v_out numeric; v_new uuid; v_start date;
begin
  select * into a from public.resident_fee_assignments where id = p_assignment for update;
  select coalesce(max(f.term_no) + 1, 0) into v_k from public.fee_dues f
   where f.assignment_id = a.id
     and (f.period_start < p_from
          or exists (select 1 from public.payment_allocations pa join public.payments p on p.id = pa.payment_id
                      where pa.due_id = f.id and p.reversed_at is null)
          or exists (select 1 from public.fee_adjustments x where x.due_id = f.id));
  for d in select f.id from public.fee_dues f where f.assignment_id = a.id and f.term_no >= v_k loop
    v_n := v_n + 1;
    v_out := public._due_outstanding(d.id);
    if v_out > 0 then
      insert into public.fee_adjustments (organization_id, building_id, resident_id, due_id, kind, amount, reason)
        values (a.organization_id, a.building_id, a.resident_id, d.id, 'waiver', v_out, 'Replaced: rent changed from ' || a.amount || ' to ' || p_amount);
    end if;
  end loop;
  insert into public.resident_fee_assignments
      (organization_id, building_id, resident_id, plan_id, label, service, amount, start_date, cycle_unit, cycle_every, period_anchor,
       first_period, due_basis, due_offset_days, due_day_of_month, due_month_shift, checkout_rule, auto_extend_days)
    values (a.organization_id, a.building_id, a.resident_id, a.plan_id, a.label, a.service, p_amount, a.start_date, a.cycle_unit, a.cycle_every,
            a.period_anchor, a.first_period, a.due_basis, a.due_offset_days, a.due_day_of_month, a.due_month_shift, a.checkout_rule, a.auto_extend_days)
    returning id into v_new;
  perform public._generate_dues(v_new, greatest(v_n, 1), v_k);
  select min(f.period_start) into v_start from public.fee_dues f where f.assignment_id = v_new;
  update public.resident_fee_assignments set status = 'ended', ended_on = v_start where id = a.id;
  perform public._apply_credit(a.resident_id);
  return v_start;
end $$;
revoke execute on function public._change_rent(uuid, numeric, date) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Renew: new end date + (same bed | another bed now or later) + optional new rent, all or nothing
-- ---------------------------------------------------------------------------
create or replace function public.renew_stay(
  p_resident uuid, p_until date default null, p_new_bed uuid default null, p_move_on date default null,
  p_assignment uuid default null, p_rent numeric default null, p_rent_from date default null,
  p_extend_dues boolean default false, p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r public.residents;
  s public.stays;
  x public.bed_reservations;
  a public.resident_fee_assignments;
  t record;
  v_today date; v_move date; v_moved text; v_rent_from date; v_old_rent numeric; v_added integer := 0; v_next integer; v_i integer;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  select * into r from public.residents where id = p_resident for update;
  if not found then raise exception 'Resident not found' using errcode = '23503'; end if;
  if not public.has_permission(r.organization_id, 'residents.manage') or not public.can_access_building(r.building_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if r.status <> 'active' then raise exception 'This resident has already left. Make them active again first.' using errcode = '23514'; end if;
  if length(coalesce(v_note, '')) > 500 then raise exception 'Keep the note under 500 characters' using errcode = '23514'; end if;
  v_today := public._org_today(r.organization_id);
  if p_until is not null and p_until <= v_today then raise exception 'The new end date must be after today' using errcode = '23514'; end if;
  if p_until is not null and p_until > v_today + 3660 then raise exception 'The new end date must be within 10 years' using errcode = '23514'; end if;

  select * into s from public.stays where resident_id = r.id and end_date is null for update;

  -- 1. the bed
  if p_new_bed is not null and p_new_bed is distinct from s.bed_id then
    if public._next_move_date(r.id) is not null then
      raise exception 'A move to another bed is already scheduled. Cancel it first.' using errcode = '23514';
    end if;
    if not exists (select 1 from public.resident_types rt where rt.id = r.resident_type_id and rt.includes_stay) then
      raise exception 'This resident type does not include accommodation' using errcode = '23514';
    end if;
    v_move := coalesce(p_move_on, greatest(r.stay_until, v_today));
    if v_move > v_today + 730 then raise exception 'A move can be scheduled up to 2 years ahead' using errcode = '23514'; end if;
    if p_until is not null and v_move >= p_until then raise exception 'The move must be before the new end date' using errcode = '23514'; end if;
    -- the current bed may be promised to someone from an earlier day than the move
    x := public._bed_promised_before(r.id, v_move);
    if x.id is not null then
      raise exception 'Their current bed is reserved for % from %. Move them on or before that day.', x.person_name, to_char(x.from_date, 'DD Mon YYYY') using errcode = '23514';
    end if;
    perform public._expire_reservations(r.organization_id);
    perform public._check_bed_for_reservation(p_new_bed, r.building_id, v_move, null);
    if v_move <= v_today then
      if s.id is null then perform public.check_in(r.id, p_new_bed, v_move);
      else perform public.transfer_bed(r.id, p_new_bed, v_move); end if;
      v_moved := 'now';
    else
      insert into public.bed_reservations (organization_id, building_id, bed_id, kind, person_name, phone, resident_id, from_date, hold_until, note)
        values (r.organization_id, r.building_id, p_new_bed, 'move', left(trim(r.full_name), 80), left(r.phone, 20), r.id, v_move, v_move, 'Scheduled when the stay was renewed');
      v_moved := 'scheduled';
    end if;
    update public.residents set stay_until = p_until, notice_on = null, planned_leave_on = null, notice_note = null where id = r.id;
  else
    -- staying in the same bed: only as long as it is not promised to someone else (a scheduled move also counts as leaving it)
    x := public._bed_promised_before(r.id, least(coalesce(p_until, 'infinity'::date), coalesce(public._next_move_date(r.id), 'infinity'::date)));
    if x.id is not null then
      raise exception 'This bed is reserved for % from %. They can stay in it until that day, or renew with another bed.', x.person_name, to_char(x.from_date, 'DD Mon YYYY') using errcode = '23514';
    end if;
    x := public._bed_promised_before(r.id, coalesce(public._next_move_date(r.id), 'infinity'::date));
    if x.id is not null then
      -- a short extension before the next person arrives: they still have to leave on the new date
      update public.residents set stay_until = p_until, notice_on = least(coalesce(r.notice_on, v_today), p_until), planned_leave_on = p_until where id = r.id;
    else
      update public.residents set stay_until = p_until, notice_on = null, planned_leave_on = null, notice_note = null where id = r.id;
    end if;
  end if;

  -- 2. the rent
  if p_rent is not null or p_extend_dues then
    if not public.has_permission(r.organization_id, 'fees.manage') then raise exception 'You are not allowed to change fees' using errcode = '42501'; end if;
  end if;
  if p_rent is not null then
    if p_rent <= 0 or p_rent <> round(p_rent, 2) then raise exception 'Enter a rent above 0 with at most 2 decimals' using errcode = '23514'; end if;
    select * into a from public.resident_fee_assignments
     where id = p_assignment and resident_id = r.id and status = 'active' and cycle_unit is not null;
    if not found then raise exception 'Choose which repeating fee gets the new amount' using errcode = '23514'; end if;
    if p_rent <> a.amount then
      v_old_rent := a.amount;
      v_rent_from := public._change_rent(a.id, p_rent, coalesce(p_rent_from, greatest(r.stay_until, v_today)));
    end if;
  end if;

  -- 3. dues for the renewed period, for fees that do not already extend themselves
  if p_extend_dues and p_until is not null then
    for a in select * from public.resident_fee_assignments where resident_id = r.id and status = 'active' and cycle_unit is not null and auto_extend_days is null loop
      for v_i in 1 .. 60 loop
        select coalesce(max(term_no) + 1, 0) into v_next from public.fee_dues where assignment_id = a.id;
        select * into t from public._term_row(a.cycle_unit, a.cycle_every, a.period_anchor, a.first_period, a.due_basis,
                                              a.due_offset_days, a.due_day_of_month, a.due_month_shift, a.start_date, a.amount, v_next);
        exit when t.ps >= p_until;
        v_added := v_added + public._generate_dues(a.id, 1, v_next);
      end loop;
    end loop;
    perform public._apply_credit(r.id);
  end if;

  -- 4. the record: approves the resident's own request if there is one
  update public.stay_renewals set status = 'approved', old_until = r.stay_until, new_until = p_until, same_bed = (v_moved is null), new_bed_id = case when v_moved is not null then p_new_bed end,
         move_on = v_move, old_rent = v_old_rent, new_rent = case when v_old_rent is not null then p_rent end, rent_from = v_rent_from, manager_note = v_note,
         reviewed_by = auth.uid(), reviewed_at = now()
   where resident_id = r.id and status = 'pending';
  if not found then
    insert into public.stay_renewals (organization_id, building_id, resident_id, source, status, old_until, new_until, same_bed, new_bed_id, move_on,
                                      old_rent, new_rent, rent_from, manager_note, reviewed_by, reviewed_at)
      values (r.organization_id, r.building_id, r.id, 'manager', 'approved', r.stay_until, p_until, v_moved is null, case when v_moved is not null then p_new_bed end, v_move,
              v_old_rent, case when v_old_rent is not null then p_rent end, v_rent_from, v_note, auth.uid(), now());
  end if;
  return jsonb_build_object('moved', v_moved, 'move_on', v_move, 'rent_from', v_rent_from, 'dues_added', v_added);
end $$;

create or replace function public.decline_renewal(p_id uuid, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare q public.stay_renewals;
begin
  select * into q from public.stay_renewals where id = p_id for update;
  if not found then raise exception 'Request not found' using errcode = '23503'; end if;
  if not public.has_permission(q.organization_id, 'residents.manage') or not public.can_access_building(q.building_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if q.status <> 'pending' then raise exception 'This request was already %', q.status using errcode = '23514'; end if;
  if length(trim(coalesce(p_note, ''))) > 500 then raise exception 'Keep the reply under 500 characters' using errcode = '23514'; end if;
  update public.stay_renewals set status = 'declined', manager_note = nullif(trim(coalesce(p_note, '')), ''), reviewed_by = auth.uid(), reviewed_at = now() where id = q.id;
end $$;

-- ---------------------------------------------------------------------------
-- Resident portal (follows the owner's "Room/bed change requests" switch)
-- ---------------------------------------------------------------------------
create or replace function public._portal_stay_enabled(p_org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.resident_portal_permissions p where p.organization_id = p_org and p.field_key = 'section:bed_changes' and p.visible);
$$;
revoke execute on function public._portal_stay_enabled(uuid) from public, anon, authenticated;

create or replace function public.request_my_renewal(p_until date, p_same_bed boolean, p_preferred_bed text, p_note text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare rl public.resident_logins; r public.residents; v_id uuid;
begin
  rl := public._my_resident_login();
  if not public._portal_stay_enabled(rl.organization_id) then raise exception 'Stay requests are turned off by the property' using errcode = '42501'; end if;
  select * into r from public.residents where id = rl.resident_id;
  if r.status <> 'active' then raise exception 'Your stay has ended. Please contact the property.' using errcode = '23514'; end if;
  if p_until is not null and p_until <= public._org_today(rl.organization_id) then raise exception 'Choose a date after today' using errcode = '23514'; end if;
  if p_until is not null and p_until > public._org_today(rl.organization_id) + 3660 then raise exception 'Choose a date within 10 years' using errcode = '23514'; end if;
  if length(trim(coalesce(p_preferred_bed, ''))) > 100 then raise exception 'Keep the bed preference under 100 characters' using errcode = '23514'; end if;
  if length(trim(coalesce(p_note, ''))) > 500 then raise exception 'Keep the note under 500 characters' using errcode = '23514'; end if;
  begin
    insert into public.stay_renewals (organization_id, building_id, resident_id, source, old_until, new_until, same_bed, preferred_bed, note)
      values (rl.organization_id, rl.building_id, rl.resident_id, 'resident', r.stay_until, p_until, coalesce(p_same_bed, true),
              nullif(trim(coalesce(p_preferred_bed, '')), ''), nullif(trim(coalesce(p_note, '')), ''))
      returning id into v_id;
  exception when unique_violation then
    raise exception 'You already have a request waiting for an answer' using errcode = '23514';
  end;
  perform public._notify_members(rl.organization_id, rl.building_id, 'residents.manage', 'renewal', 'Wants to stay longer: ' || r.full_name,
    case when p_until is null then 'No end date' else 'Until ' || to_char(p_until, 'DD Mon YYYY') end || case when coalesce(p_same_bed, true) then ', same bed.' else ', another bed.' end,
    '/requests', 'renew:' || v_id, auth.uid());
  return v_id;
end $$;

create or replace function public.withdraw_my_renewal()
returns void language plpgsql security definer set search_path = '' as $$
declare rl public.resident_logins;
begin
  rl := public._my_resident_login();
  update public.stay_renewals set status = 'cancelled', reviewed_at = now() where resident_id = rl.resident_id and status = 'pending';
  if not found then raise exception 'There is no request to withdraw' using errcode = '23514'; end if;
end $$;

create or replace function public.my_stay()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare rl public.resident_logins;
begin
  rl := public._my_resident_login();
  if not public._portal_stay_enabled(rl.organization_id) then return null; end if;
  return (select jsonb_build_object(
    'active', r.status = 'active', 'stay_until', r.stay_until, 'leaving_on', r.planned_leave_on,
    'move', (select jsonb_build_object('on', m.from_date, 'bed', 'Room ' || rm.label || ' · Bed ' || bd.label)
               from public.bed_reservations m join public.beds bd on bd.id = m.bed_id join public.rooms rm on rm.id = bd.room_id
              where m.resident_id = r.id and m.kind = 'move' and m.status = 'active' order by m.from_date limit 1),
    'requests', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'status', q.status, 'until', q.new_until, 'same_bed', q.same_bed, 'preferred_bed', q.preferred_bed,
                                     'note', q.note, 'manager_note', q.manager_note, 'created_at', q.created_at) order by q.created_at desc)
                   from (select * from public.stay_renewals z where z.resident_id = r.id and z.source = 'resident' order by z.created_at desc limit 10) q), '[]'::jsonb))
    from public.residents r where r.id = rl.resident_id);
end $$;

-- ---------------------------------------------------------------------------
-- Scheduled moves
-- ---------------------------------------------------------------------------
create or replace function public._run_move(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare x public.bed_reservations; s public.stays; v_date date;
begin
  select * into x from public.bed_reservations where id = p_id and kind = 'move' and status = 'active' for update;
  if not found then return; end if;
  perform 1 from public.residents where id = x.resident_id for update;
  select * into s from public.stays where resident_id = x.resident_id and end_date is null for update;
  v_date := x.from_date;
  if s.id is not null then
    v_date := greatest(x.from_date, s.start_date + 1);
    update public.stays set end_date = v_date where id = s.id;
  end if;
  insert into public.stays (organization_id, building_id, resident_id, bed_id, start_date)
    values (x.organization_id, x.building_id, x.resident_id, x.bed_id, v_date);   -- the trigger marks the move as done
end $$;
revoke execute on function public._run_move(uuid) from public, anon, authenticated;

-- "Move now": the manager carries out a scheduled move today, if the new bed is already free.
create or replace function public.move_now(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare x public.bed_reservations; v_today date;
begin
  select * into x from public.bed_reservations where id = p_id for update;
  if not found or x.kind <> 'move' then raise exception 'Scheduled move not found' using errcode = '23503'; end if;
  if not public.has_permission(x.organization_id, 'residents.manage') or not public.can_access_building(x.building_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if x.status <> 'active' then raise exception 'This move is already %', case when x.status = 'converted' then 'done' else x.status end using errcode = '23514'; end if;
  v_today := public._org_today(x.organization_id);
  perform public._check_bed_for_reservation(x.bed_id, x.building_id, least(x.from_date, v_today), null, x.id);
  if x.from_date > v_today then update public.bed_reservations set from_date = v_today, hold_until = v_today where id = x.id; end if;
  perform public._run_move(x.id);
end $$;

-- Daily job. One move that cannot happen (the new bed's last person has not left) must not stop the others.
create or replace function public.apply_due_moves()
returns integer language plpgsql security definer set search_path = '' as $$
declare m record; v_n integer := 0;
begin
  for m in
    select x.id, x.organization_id, x.building_id, x.resident_id, x.person_name, x.from_date, public._org_today(x.organization_id) as today
      from public.bed_reservations x join public.organizations o on o.id = x.organization_id and o.status = 'active'
     where x.kind = 'move' and x.status = 'active' and x.from_date <= public._org_today(x.organization_id) order by x.from_date
  loop
    begin
      perform public._run_move(m.id);
      v_n := v_n + 1;
      perform public._notify_members(m.organization_id, m.building_id, 'residents.manage', 'move', 'Moved to the new bed: ' || m.person_name,
        'The move planned for ' || to_char(m.from_date, 'DD Mon YYYY') || ' is done.', '/residents/' || m.resident_id, 'move:' || m.id, null);
    exception when others then
      perform public._notify_members(m.organization_id, m.building_id, 'residents.manage', 'move', 'Move could not happen: ' || m.person_name,
        'The new bed is not free yet. Check out the person in it, or change the move.', '/residents/' || m.resident_id, 'movefail:' || m.id || ':' || m.today, null);
    end;
  end loop;
  return v_n;
end $$;

-- Daily job: tells managers 30 days before, 7 days before, and once the agreed period has ended without a decision.
create or replace function public.generate_stay_end_reminders()
returns integer language plpgsql security definer set search_path = '' as $$
declare x record; v_n integer := 0; v_stage text;
begin
  for x in
    select r.id, r.organization_id, r.building_id, r.full_name, r.stay_until, public._org_today(r.organization_id) as today
      from public.residents r join public.organizations o on o.id = r.organization_id and o.status = 'active'
     where r.status = 'active' and r.planned_leave_on is null and r.stay_until is not null and r.stay_until <= public._org_today(r.organization_id) + 30
  loop
    v_stage := case when x.stay_until <= x.today then 'ended' when x.stay_until <= x.today + 7 then '7' else '30' end;
    perform public._notify_members(x.organization_id, x.building_id, 'residents.manage', 'stay_end',
      case when v_stage = 'ended' then 'Stay period ended: ' else 'Stay period ending: ' end || x.full_name,
      'Agreed until ' || to_char(x.stay_until, 'DD Mon YYYY') || '. Renew the stay, or record the leaving date.',
      '/residents/' || x.id, 'stayend:' || x.id || ':' || x.stay_until || ':' || v_stage, null);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- Someone who leaves has no open request either
create or replace function public.cancel_move_reservations()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.bed_reservations set status = 'cancelled', cancel_reason = 'The resident left', resolved_at = now()
   where resident_id = new.id and kind = 'move' and status = 'active';
  update public.stay_renewals set status = 'cancelled', reviewed_at = now() where resident_id = new.id and status = 'pending';
  return new;
end $$;

revoke execute on function public.renew_stay(uuid, date, uuid, date, uuid, numeric, date, boolean, text), public.decline_renewal(uuid, text),
  public.request_my_renewal(date, boolean, text, text), public.withdraw_my_renewal(), public.my_stay(), public.move_now(uuid) from public, anon;
grant execute on function public.renew_stay(uuid, date, uuid, date, uuid, numeric, date, boolean, text), public.decline_renewal(uuid, text),
  public.request_my_renewal(date, boolean, text, text), public.withdraw_my_renewal(), public.my_stay(), public.move_now(uuid) to authenticated;
revoke execute on function public.apply_due_moves(), public.generate_stay_end_reminders() from public, anon, authenticated;
grant execute on function public.apply_due_moves(), public.generate_stay_end_reminders() to service_role;

-- The sidebar's "requests" number includes renewals (otherwise unchanged from 20261227000004)
create or replace function public.nav_signals(p_slug text)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with ctx as (
    select o.id, public.my_permissions(o.id) as perms, (now() at time zone o.timezone)::date as today
      from public.organizations o where o.slug = p_slug
  )
  select jsonb_build_object(
    'unread', (select count(*) from public.notifications n
                where n.organization_id = c.id and n.recipient = (select auth.uid()) and n.read_at is null),
    'open_complaints', case when 'complaints.manage' = any (c.perms) then
        (select count(*) from public.complaints k where k.organization_id = c.id and k.status in ('open', 'assigned', 'in_progress')) end,
    'pending_requests', case when 'residents.manage' = any (c.perms) then
        (select count(*) from public.resident_bed_change_requests q where q.organization_id = c.id and q.status = 'pending')
        + (select count(*) from public.stay_renewals w where w.organization_id = c.id and w.status = 'pending') end,
    'new_enquiries', case when 'residents.manage' = any (c.perms) then
        (select count(*) from public.enquiries e where e.organization_id = c.id and e.status = 'new') end,
    'overdue', case when 'fees.view' = any (c.perms) then
        (select jsonb_build_object('residents', count(distinct d.resident_id), 'amount', coalesce(sum(d.outstanding), 0))
           from public.due_balances d
          where d.organization_id = c.id and d.due_date < c.today and d.outstanding > 0) end
  )
  from ctx c;
$$;

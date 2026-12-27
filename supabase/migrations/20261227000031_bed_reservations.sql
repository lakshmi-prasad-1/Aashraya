-- Part 2 of the booking work: reserving a bed for someone who will join later.
--
-- A reservation is NOT a stay. A stay means "sleeping there now"; a reservation means "this bed is held for these dates".
-- Keeping them apart means a bed is never shown as occupied before the person arrives. The rules live in the database:
--   * two active reservations can never overlap on one bed (database constraint)
--   * a bed that someone sleeps in can only be reserved from the day they will leave (they need a leaving date)
--   * nobody can be checked into a reserved bed unless the reservation is theirs
--   * a reserved bed cannot be archived or put under maintenance, and a building with reservations cannot be archived
--   * a reservation that is not claimed by its "hold until" date expires by itself; any token money stays flagged until
--     the manager decides (refund or keep)
--   * "convert" turns the reservation into a resident in the same transaction (add_resident_full), and records the
--     token as the resident's first payment
-- kind = 'move' is used by stay renewals (part 3): an existing resident's bed from a future date.

create table public.bed_reservations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  building_id uuid not null,
  bed_id uuid not null,
  kind text not null default 'new' check (kind in ('new', 'move')),
  person_name text not null check (length(trim(person_name)) between 1 and 80),
  phone text check (phone is null or length(phone) <= 20),
  resident_id uuid references public.residents (id) on delete set null,
  enquiry_id uuid references public.enquiries (id) on delete set null,
  from_date date not null,
  to_date date,
  hold_until date not null,
  status text not null default 'active' check (status in ('active', 'converted', 'cancelled', 'expired')),
  token_amount numeric(12, 2) not null default 0 check (token_amount >= 0),
  token_method text check (token_method is null or length(token_method) <= 20),
  token_received_on date,
  token_state text not null default 'none' check (token_state in ('none', 'held', 'applied', 'refunded', 'forfeited')),
  note text check (note is null or length(note) <= 300),
  cancel_reason text check (cancel_reason is null or length(cancel_reason) <= 200),
  resolved_at timestamptz,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (to_date is null or to_date > from_date),
  check (hold_until >= from_date),
  check ((token_amount = 0 and token_state = 'none') or (token_amount > 0 and token_state <> 'none')),
  foreign key (organization_id, building_id) references public.buildings (organization_id, id) on delete cascade,
  foreign key (bed_id, building_id) references public.beds (id, building_id) on delete cascade,
  constraint reservations_no_overlap exclude using gist (
    bed_id with =, daterange(from_date, coalesce(to_date, 'infinity'::date), '[)') with &&) where (status = 'active')
);
create index bed_reservations_org_idx on public.bed_reservations (organization_id, status, from_date);
create index bed_reservations_resident_idx on public.bed_reservations (resident_id) where resident_id is not null;
create trigger bed_reservations_updated_at before update on public.bed_reservations
  for each row execute function public.set_updated_at();
create trigger audit_bed_reservations after insert or update on public.bed_reservations
  for each row execute function public.log_audit();

alter table public.bed_reservations enable row level security;
create policy bed_reservations_select on public.bed_reservations for select to authenticated using (
  organization_id in (select public._perm_orgs('residents.manage')) and building_id in (select public._building_ids()));
revoke all on public.bed_reservations from anon, authenticated;
grant select on public.bed_reservations to authenticated;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
-- The day a bed becomes free: '-infinity' if nobody is in it now, 'infinity' if the person has no leaving date.
-- A leaving date (notice) or a scheduled move to another bed counts as the day they leave.
create or replace function public._bed_occupied_until(p_bed uuid, p_ignore_resident uuid default null)
returns date language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select least(coalesce(r.planned_leave_on, 'infinity'::date),
                  coalesce((select min(m.from_date) from public.bed_reservations m
                             where m.kind = 'move' and m.status = 'active' and m.resident_id = r.id), 'infinity'::date))
       from public.stays s join public.residents r on r.id = s.resident_id
      where s.bed_id = p_bed and s.end_date is null and r.id is distinct from p_ignore_resident),
    '-infinity'::date);
$$;
revoke execute on function public._bed_occupied_until(uuid, uuid) from public, anon, authenticated;

-- Reservations nobody claimed by their hold date expire; the manager is told, and told again if token money is still held.
create or replace function public._expire_reservations(p_org uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare x record; v_n integer := 0;
begin
  for x in
    update public.bed_reservations set status = 'expired', resolved_at = now()
     where organization_id = p_org and kind = 'new' and status = 'active' and hold_until < public._org_today(p_org)
    returning id, building_id, person_name, from_date, token_amount, token_state
  loop
    v_n := v_n + 1;
    perform public._notify_members(p_org, x.building_id, 'residents.manage', 'reservation',
      'Reservation expired: ' || x.person_name,
      'Did not arrive by the hold date (booked from ' || to_char(x.from_date, 'DD Mon YYYY') || ').'
        || case when x.token_state = 'held' then ' A token of ' || x.token_amount || ' is still held: refund it or keep it.' else '' end,
      '/reservations', 'resexp:' || x.id, null);
  end loop;
  return v_n;
end $$;
revoke execute on function public._expire_reservations(uuid) from public, anon, authenticated;

-- Beds that are free for the whole period [p_from, p_to) (p_to null = no end date).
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
  select d.bed_id, d.floor_label, d.floor_order::integer, d.room_label, d.bed_label,
         nullif(public._bed_occupied_until(d.bed_id, p_ignore_resident), '-infinity'::date),
         (select min(x.from_date) from public.bed_reservations x
           where x.bed_id = d.bed_id and x.status = 'active' and x.from_date >= p_from and x.id is distinct from p_ignore_reservation
             and x.resident_id is distinct from p_ignore_resident)
    from public.bed_directory d
   where d.building_id = p_building and d.bed_status = 'active'
     and public._bed_occupied_until(d.bed_id, p_ignore_resident) <= p_from
     and not exists (
       select 1 from public.bed_reservations x
        where x.bed_id = d.bed_id and x.status = 'active'
          and x.id is distinct from p_ignore_reservation and x.resident_id is distinct from p_ignore_resident
          and daterange(x.from_date, coalesce(x.to_date, 'infinity'::date), '[)') && daterange(p_from, coalesce(p_to, 'infinity'::date), '[)'))
   order by d.floor_order, d.room_label, d.bed_label;
end $$;
revoke execute on function public.bed_availability(uuid, date, date, uuid, uuid) from public, anon;
grant execute on function public.bed_availability(uuid, date, date, uuid, uuid) to authenticated;

-- One place that explains why a bed cannot be held for a period (used by create and change).
create or replace function public._check_bed_for_reservation(
  p_bed uuid, p_building uuid, p_from date, p_to date, p_ignore uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_bed public.beds; v_until date; x public.bed_reservations;
begin
  select * into v_bed from public.beds where id = p_bed;
  if not found or v_bed.building_id <> p_building then raise exception 'That bed is not in this building' using errcode = '23514'; end if;
  if v_bed.archived_at is not null or v_bed.status <> 'active' then
    raise exception 'This bed is not available (it is archived, blocked or under maintenance)' using errcode = '23514';
  end if;
  v_until := public._bed_occupied_until(p_bed);
  if v_until > p_from then
    if v_until = 'infinity'::date then
      raise exception 'Someone is staying in this bed and has no leaving date. Give them a leaving date first, or choose another bed.' using errcode = '23514';
    end if;
    raise exception 'This bed is occupied until %. Choose a date after that, or another bed.', to_char(v_until, 'DD Mon YYYY') using errcode = '23514';
  end if;
  select * into x from public.bed_reservations
   where bed_id = p_bed and status = 'active' and id is distinct from p_ignore
     and daterange(from_date, coalesce(to_date, 'infinity'::date), '[)') && daterange(p_from, coalesce(p_to, 'infinity'::date), '[)')
   limit 1;
  if found then
    raise exception 'This bed is already reserved for % from % %.', x.person_name, to_char(x.from_date, 'DD Mon YYYY'),
      case when x.to_date is null then '(no end date)' else 'to ' || to_char(x.to_date, 'DD Mon YYYY') end using errcode = '23514';
  end if;
end $$;
revoke execute on function public._check_bed_for_reservation(uuid, uuid, date, date, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Create, change, cancel
-- ---------------------------------------------------------------------------
create or replace function public.create_reservation(
  p_building uuid, p_bed uuid, p_name text, p_phone text, p_from date, p_to date default null,
  p_hold_days integer default 2, p_note text default null,
  p_token numeric default 0, p_token_method text default null, p_token_on date default null, p_enquiry uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  b public.buildings; v_today date; v_id uuid; v_phone text := nullif(trim(coalesce(p_phone, '')), '');
  v_token numeric := coalesce(p_token, 0);
begin
  select * into b from public.buildings where id = p_building;
  if not found then raise exception 'Building not found' using errcode = '23503'; end if;
  if not public.has_permission(b.organization_id, 'residents.manage') or not public.can_access_building(b.id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if b.archived_at is not null then raise exception 'This building has been archived' using errcode = '23514'; end if;
  perform public._expire_reservations(b.organization_id);
  v_today := public._org_today(b.organization_id);

  if length(trim(coalesce(p_name, ''))) = 0 or length(trim(p_name)) > 80 then raise exception 'Enter the person''s name (80 characters at most)' using errcode = '23514'; end if;
  if p_from is null or p_from < v_today then raise exception 'The arrival date cannot be in the past' using errcode = '23514'; end if;
  if p_from > v_today + 730 then raise exception 'Reservations can be made up to 2 years ahead' using errcode = '23514'; end if;
  if p_to is not null and (p_to <= p_from or p_to > p_from + 3660) then raise exception 'The end date must be after the arrival date' using errcode = '23514'; end if;
  if p_hold_days is null or p_hold_days < 0 or p_hold_days > 30 then raise exception 'Hold the bed for 0 to 30 days after the arrival date' using errcode = '23514'; end if;
  if v_token < 0 or v_token <> round(v_token, 2) then raise exception 'Enter a token amount with at most 2 decimals' using errcode = '23514'; end if;
  if v_token > 0 and length(trim(coalesce(p_token_method, ''))) = 0 then raise exception 'Say how the token was paid' using errcode = '23514'; end if;
  if v_token > 0 and p_token_on is not null and p_token_on > v_today + 1 then raise exception 'The token date cannot be in the future' using errcode = '23514'; end if;

  -- the same person cannot hold two beds for overlapping dates
  if v_phone is not null and exists (
       select 1 from public.bed_reservations x
        where x.organization_id = b.organization_id and x.status = 'active' and x.kind = 'new' and x.phone = v_phone
          and daterange(x.from_date, coalesce(x.to_date, 'infinity'::date), '[)') && daterange(p_from, coalesce(p_to, 'infinity'::date), '[)')) then
    raise exception 'This phone number already has a reservation for those dates' using errcode = '23514';
  end if;
  perform public._check_bed_for_reservation(p_bed, b.id, p_from, p_to);

  insert into public.bed_reservations (organization_id, building_id, bed_id, kind, person_name, phone, enquiry_id, from_date, to_date,
                                       hold_until, token_amount, token_method, token_received_on, token_state, note)
    values (b.organization_id, b.id, p_bed, 'new', trim(p_name), v_phone, p_enquiry, p_from, p_to, p_from + p_hold_days,
            v_token, case when v_token > 0 then trim(p_token_method) end, case when v_token > 0 then coalesce(p_token_on, v_today) end,
            case when v_token > 0 then 'held' else 'none' end, nullif(trim(coalesce(p_note, '')), ''))
    returning id into v_id;

  -- the enquiry (if any) moves to "booked"
  if p_enquiry is not null then
    update public.enquiries set status = 'booked'
     where id = p_enquiry and organization_id = b.organization_id and status not in ('joined', 'lost', 'booked');
  end if;
  return v_id;
end $$;

create or replace function public.change_reservation(
  p_id uuid, p_bed uuid, p_name text, p_phone text, p_from date, p_to date, p_hold_until date, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
declare x public.bed_reservations; v_today date; v_phone text := nullif(trim(coalesce(p_phone, '')), '');
begin
  select * into x from public.bed_reservations where id = p_id for update;
  if not found then raise exception 'Reservation not found' using errcode = '23503'; end if;
  if not public.has_permission(x.organization_id, 'residents.manage') or not public.can_access_building(x.building_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if x.kind <> 'new' or x.status <> 'active' then raise exception 'Only an active reservation can be changed' using errcode = '23514'; end if;
  v_today := public._org_today(x.organization_id);
  if length(trim(coalesce(p_name, ''))) = 0 or length(trim(p_name)) > 80 then raise exception 'Enter the person''s name (80 characters at most)' using errcode = '23514'; end if;
  if p_from <> x.from_date and p_from < v_today then raise exception 'The arrival date cannot be in the past' using errcode = '23514'; end if;
  if p_to is not null and p_to <= p_from then raise exception 'The end date must be after the arrival date' using errcode = '23514'; end if;
  if p_hold_until is null or p_hold_until < p_from or p_hold_until > p_from + 30 then
    raise exception 'The hold date must be between the arrival date and 30 days after it' using errcode = '23514';
  end if;
  if v_phone is not null and exists (
       select 1 from public.bed_reservations o
        where o.organization_id = x.organization_id and o.id <> x.id and o.status = 'active' and o.kind = 'new' and o.phone = v_phone
          and daterange(o.from_date, coalesce(o.to_date, 'infinity'::date), '[)') && daterange(p_from, coalesce(p_to, 'infinity'::date), '[)')) then
    raise exception 'This phone number already has a reservation for those dates' using errcode = '23514';
  end if;
  perform public._check_bed_for_reservation(p_bed, x.building_id, p_from, p_to, x.id);
  update public.bed_reservations set bed_id = p_bed, person_name = trim(p_name), phone = v_phone, from_date = p_from, to_date = p_to,
         hold_until = p_hold_until, note = nullif(trim(coalesce(p_note, '')), '') where id = x.id;
end $$;

-- p_token_action is required when money is held: 'refunded' (given back) or 'forfeited' (kept).
create or replace function public.cancel_reservation(p_id uuid, p_reason text, p_token_action text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare x public.bed_reservations; v_reason text := trim(coalesce(p_reason, ''));
begin
  select * into x from public.bed_reservations where id = p_id for update;
  if not found then raise exception 'Reservation not found' using errcode = '23503'; end if;
  if not public.has_permission(x.organization_id, 'residents.manage') or not public.can_access_building(x.building_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if x.status <> 'active' then raise exception 'This reservation is already %', x.status using errcode = '23514'; end if;
  if v_reason = '' or length(v_reason) > 200 then raise exception 'Give a reason (200 characters at most)' using errcode = '23514'; end if;
  if x.token_state = 'held' and p_token_action not in ('refunded', 'forfeited') then
    raise exception 'A token of % is held. Say whether it was refunded or kept.', x.token_amount using errcode = '23514';
  end if;
  update public.bed_reservations set status = 'cancelled', cancel_reason = v_reason, resolved_at = now(),
         token_state = case when x.token_state = 'held' then p_token_action else x.token_state end
   where id = x.id;
end $$;

-- For a reservation that ended (expired or cancelled) with the token still held.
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
  if p_action not in ('refunded', 'forfeited') then raise exception 'Choose refunded or kept' using errcode = '23514'; end if;
  update public.bed_reservations set token_state = p_action where id = x.id;
end $$;

revoke execute on function public.create_reservation(uuid, uuid, text, text, date, date, integer, text, numeric, text, date, uuid),
  public.change_reservation(uuid, uuid, text, text, date, date, date, text),
  public.cancel_reservation(uuid, text, text), public.resolve_reservation_token(uuid, text) from public, anon;
grant execute on function public.create_reservation(uuid, uuid, text, text, date, date, integer, text, numeric, text, date, uuid),
  public.change_reservation(uuid, uuid, text, text, date, date, date, text),
  public.cancel_reservation(uuid, text, text), public.resolve_reservation_token(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Guards: a reserved bed stays reserved
-- ---------------------------------------------------------------------------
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
  -- reserved for somebody else?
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

create or replace function public.guard_bed_occupied()
returns trigger language plpgsql security definer set search_path = '' as $$
declare x public.bed_reservations;
begin
  if (old.archived_at is null and new.archived_at is not null)
     or (old.status = 'active' and new.status <> 'active') then
    if exists (select 1 from public.stays s where s.bed_id = old.id and s.end_date is null) then
      raise exception 'This bed is occupied. Move or check out the resident first.' using errcode = '23514';
    end if;
    select * into x from public.bed_reservations where bed_id = old.id and status = 'active' limit 1;
    if found then
      raise exception 'This bed is reserved for % from %. Cancel or move the reservation first.', x.person_name, to_char(x.from_date, 'DD Mon YYYY') using errcode = '23514';
    end if;
  end if;
  return new;
end $$;

-- A building with bed reservations cannot be archived (the delete rules from the earlier migration, extended)
create or replace function public.guard_structure_archive()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_n bigint;
begin
  if old.archived_at is null and new.archived_at is not null then
    if tg_table_name = 'buildings' then
      select count(*) into v_n from public.residents r where r.building_id = old.id and r.status = 'active' and r.archived_at is null;
      if v_n > 0 then
        raise exception '% resident% still staying in this building. Check them out (or delete them if they were added by mistake) first.',
          v_n, case when v_n = 1 then ' is' else 's are' end using errcode = '23514';
      end if;
      select count(*) into v_n from public.bed_reservations x where x.building_id = old.id and x.status = 'active';
      if v_n > 0 then
        raise exception '% bed reservation% still active in this building. Cancel % first.', v_n, case when v_n = 1 then ' is' else 's are' end,
          case when v_n = 1 then 'it' else 'them' end using errcode = '23514';
      end if;
      if exists (select 1 from public.floors f where f.building_id = old.id and f.archived_at is null) then
        raise exception 'Archive this building''s floors first' using errcode = '23514';
      end if;
    elsif tg_table_name = 'floors' and (
      exists (select 1 from public.rooms r where r.floor_id = old.id and r.archived_at is null)
      or exists (select 1 from public.areas a where a.floor_id = old.id and a.archived_at is null)) then
      raise exception 'Archive this floor''s rooms and areas first' using errcode = '23514';
    elsif tg_table_name = 'rooms' and exists (
      select 1 from public.beds b where b.room_id = old.id and b.archived_at is null) then
      raise exception 'Archive this room''s beds first' using errcode = '23514';
    end if;
  end if;
  return new;
end $$;

create or replace function public.archive_building(p_building uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  b public.buildings;
  v_n bigint;
begin
  select * into b from public.buildings where id = p_building and archived_at is null for update;
  if not found then raise exception 'Building not found' using errcode = '23503'; end if;
  if not public.has_permission(b.organization_id, 'buildings.manage') or not public.can_access_building(b.id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select count(*) into v_n from public.residents r where r.building_id = b.id and r.status = 'active' and r.archived_at is null;
  if v_n > 0 then
    raise exception '% resident% still staying in this building. Check them out (or delete them if they were added by mistake) first.',
      v_n, case when v_n = 1 then ' is' else 's are' end using errcode = '23514';
  end if;
  select count(*) into v_n from public.bed_reservations x where x.building_id = b.id and x.status = 'active';
  if v_n > 0 then
    raise exception '% bed reservation% still active in this building. Cancel % first.', v_n, case when v_n = 1 then ' is' else 's are' end,
      case when v_n = 1 then 'it' else 'them' end using errcode = '23514';
  end if;
  update public.beds  set archived_at = now() where archived_at is null and room_id in (select id from public.rooms where building_id = b.id);
  update public.rooms set archived_at = now() where archived_at is null and building_id = b.id;
  update public.areas set archived_at = now() where archived_at is null and building_id = b.id;
  update public.floors set archived_at = now() where archived_at is null and building_id = b.id;
  update public.buildings set archived_at = now() where id = b.id;
  insert into public.audit_logs (organization_id, table_name, row_id, action, old_data)
    values (b.organization_id, 'buildings', b.id, 'ARCHIVE', to_jsonb(b));
end $$;

-- A resident who leaves no longer needs a bed held for them in the future
create or replace function public.cancel_move_reservations()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.bed_reservations set status = 'cancelled', cancel_reason = 'The resident left', resolved_at = now()
   where resident_id = new.id and kind = 'move' and status = 'active';
  return new;
end $$;
create trigger residents_cancel_moves after update of status on public.residents
  for each row when (old.status <> 'left' and new.status = 'left') execute function public.cancel_move_reservations();

-- delete_resident also frees any bed held for them
create or replace function public.delete_resident(p_resident uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.residents;
begin
  select * into r from public.residents where id = p_resident for update;
  if not found then raise exception 'Resident not found' using errcode = '23503'; end if;
  if not public.has_permission(r.organization_id, 'residents.manage') or not public.can_access_building(r.building_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if exists (select 1 from public.resident_fee_assignments where resident_id = r.id)
     or exists (select 1 from public.fee_dues where resident_id = r.id)
     or exists (select 1 from public.payments where resident_id = r.id)
     or exists (select 1 from public.deposit_transactions where resident_id = r.id)
     or exists (select 1 from public.fee_adjustments where resident_id = r.id) then
    raise exception 'This resident has fees or payments on record, so they cannot be deleted. Check them out instead; their history is kept.'
      using errcode = '23514';
  end if;
  if exists (select 1 from public.complaints where resident_id = r.id) then
    raise exception 'This resident has complaints on record, so they cannot be deleted. Check them out instead.' using errcode = '23514';
  end if;
  update public.bed_reservations set status = 'cancelled', cancel_reason = 'The resident was deleted', resolved_at = now()
   where resident_id = r.id and kind = 'move' and status = 'active';
  insert into public.audit_logs (organization_id, table_name, row_id, action, old_data)
    values (r.organization_id, 'residents', r.id, 'DELETE', to_jsonb(r));
  delete from public.residents where id = r.id;
end $$;

-- ---------------------------------------------------------------------------
-- Add resident: now also turns a reservation into the resident (and the token into their first payment)
-- ---------------------------------------------------------------------------
drop function public.add_resident_full(uuid, jsonb, uuid, jsonb, jsonb, jsonb, uuid);
create or replace function public.add_resident_full(
  p_building uuid, p_resident jsonb, p_bed uuid default null,
  p_fee jsonb default null, p_deposit jsonb default null, p_payment jsonb default null, p_enquiry uuid default null,
  p_reservation uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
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
                         'cycle_unit', p_fee ->> 'cycle_unit', 'cycle_every', p_fee ->> 'cycle_every'));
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
end $$;
revoke execute on function public.add_resident_full(uuid, jsonb, uuid, jsonb, jsonb, jsonb, uuid, uuid) from public, anon;
grant execute on function public.add_resident_full(uuid, jsonb, uuid, jsonb, jsonb, jsonb, uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Daily job: expire unclaimed holds, remind about arrivals
-- ---------------------------------------------------------------------------
create or replace function public.process_reservations()
returns integer language plpgsql security definer set search_path = '' as $$
declare o record; x record; v_n integer := 0;
begin
  for o in select id from public.organizations where status = 'active' loop
    v_n := v_n + public._expire_reservations(o.id);
  end loop;
  for x in
    select r.id, r.organization_id, r.building_id, r.person_name, r.from_date, public._org_today(r.organization_id) as today
      from public.bed_reservations r join public.organizations o on o.id = r.organization_id and o.status = 'active'
     where r.status = 'active' and r.kind = 'new' and r.from_date between public._org_today(r.organization_id) and public._org_today(r.organization_id) + 1
  loop
    perform public._notify_members(x.organization_id, x.building_id, 'residents.manage', 'reservation',
      case when x.from_date = x.today then 'Arriving today: ' else 'Arriving tomorrow: ' end || x.person_name,
      'A bed is reserved from ' || to_char(x.from_date, 'DD Mon YYYY') || '. Open Reservations to check them in.',
      '/reservations', 'resarr:' || x.id || ':' || x.from_date, null);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
revoke execute on function public.process_reservations() from public, anon, authenticated;
grant execute on function public.process_reservations() to service_role;

-- Mess (food) menu.
--
--   * mess_menus    who a menu is for: one shared menu for the organization, and optionally a building's own menu.
--                   A building with its own menu ignores the shared one completely (same idea as billing rules).
--   * mess_slots    the meals of a menu with their times (Breakfast, Lunch, ... any names, any number, any times).
--   * mess_weekly   what is usually served: one row per meal and weekday (1 = Monday ... 7 = Sunday).
--   * mess_changes  a change for ONE date and meal: other food, not served, other time, or a note. It never edits the
--                   weekly menu, so the usual food is back the next day by itself. A change can be for every building on
--                   the menu, or for one building only (the building's change wins).
--
-- Who may write: 'mess.manage' plus access to the building. The shared menu needs access to EVERY building, because it
-- changes the food of all of them. All writes go through the functions below; the tables are read-only to the app.

insert into public.permissions (key, description) values ('mess.manage', 'Set the food menu and meal times') on conflict (key) do nothing;
insert into public.role_permissions (organization_id, role_id, permission_key)
  select r.organization_id, r.id, 'mess.manage' from public.roles r where r.is_owner or r.name = 'Manager'
  on conflict do nothing;

-- new organizations: managers can set the menu, residents can see it
create or replace function public.create_default_roles()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  owner_role uuid;
  manager_role uuid;
  staff_role uuid;
begin
  insert into public.roles (organization_id, name, is_owner)
    values (new.id, 'Owner', true) returning id into owner_role;
  insert into public.roles (organization_id, name)
    values (new.id, 'Manager') returning id into manager_role;
  insert into public.roles (organization_id, name)
    values (new.id, 'Staff') returning id into staff_role;

  -- Owner gets everything implicitly (is_owner), but we store rows too for clarity in the UI.
  insert into public.role_permissions (organization_id, role_id, permission_key)
    select new.id, owner_role, key from public.permissions;

  insert into public.role_permissions (organization_id, role_id, permission_key)
    select new.id, manager_role, k from unnest(array[
      'buildings.view','buildings.manage','inventory.manage',
      'residents.view','residents.manage','fees.view','fees.manage',
      'payments.record','fees.waive','staff.view','staff.manage',
      'expenses.manage','reports.view','complaints.manage','mess.manage']) as k;

  insert into public.role_permissions (organization_id, role_id, permission_key)
    select new.id, staff_role, k from unnest(array[
      'buildings.view','residents.view','fees.view','complaints.manage']) as k;

  return new;
end $$;

create or replace function public.seed_resident_portal_permissions(p_org uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.resident_portal_permissions (organization_id, field_key, visible, editable)
  values
    (p_org, 'full_name', true, false),
    (p_org, 'resident_code', true, false),
    (p_org, 'phone', true, false),
    (p_org, 'alt_phone', true, false),
    (p_org, 'guardian_name', true, false),
    (p_org, 'guardian_phone', true, false),
    (p_org, 'address', true, false),
    (p_org, 'notes', false, false),
    (p_org, 'join_date', true, false),
    (p_org, 'status', true, false),
    (p_org, 'left_on', true, false),
    (p_org, 'resident_type', true, false),
    (p_org, 'building', true, false),
    (p_org, 'room', true, false),
    (p_org, 'bed', true, false),
    (p_org, 'section:fees', true, false),
    (p_org, 'section:payments', true, false),
    (p_org, 'section:complaints', true, false),
    (p_org, 'section:documents', false, false),
    (p_org, 'section:announcements', true, false),
    (p_org, 'section:bed_changes', true, false),
    (p_org, 'section:mess', true, false)
  on conflict (organization_id, field_key) do nothing;
end
$$;
insert into public.resident_portal_permissions (organization_id, field_key, visible, editable)
  select o.id, 'section:mess', true, false from public.organizations o
  on conflict (organization_id, field_key) do nothing;

-- ===========================================================================
-- Tables
-- ===========================================================================
create table public.mess_menus (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  building_id uuid,
  created_at timestamptz not null default now(),
  foreign key (organization_id, building_id) references public.buildings (organization_id, id) on delete cascade,
  unique (organization_id, id)
);
create unique index mess_menus_shared on public.mess_menus (organization_id) where building_id is null;
create unique index mess_menus_building on public.mess_menus (building_id) where building_id is not null;

create table public.mess_slots (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  menu_id uuid not null,
  name text not null check (length(trim(name)) between 1 and 40),
  starts_at time not null,
  ends_at time not null,                       -- earlier than starts_at = ends after midnight
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (starts_at <> ends_at),
  foreign key (organization_id, menu_id) references public.mess_menus (organization_id, id) on delete cascade,
  unique (organization_id, id)
);
create unique index mess_slots_name on public.mess_slots (menu_id, lower(name));

create table public.mess_weekly (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  slot_id uuid not null,
  weekday smallint not null check (weekday between 1 and 7),
  items text check (length(trim(items)) between 1 and 500),
  closed boolean not null default false,       -- this meal is not served on this weekday
  updated_at timestamptz not null default now(),
  check (closed or items is not null),
  foreign key (organization_id, slot_id) references public.mess_slots (organization_id, id) on delete cascade,
  unique (slot_id, weekday)
);

create table public.mess_changes (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  slot_id uuid not null,
  building_id uuid,                            -- null = every building that uses this menu
  on_date date not null,
  items text check (length(trim(items)) between 1 and 500),
  closed boolean not null default false,
  starts_at time,
  ends_at time,
  note text check (length(trim(note)) between 1 and 200),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((starts_at is null) = (ends_at is null) and (starts_at is null or starts_at <> ends_at)),
  check (closed or items is not null or starts_at is not null or note is not null),
  foreign key (organization_id, slot_id) references public.mess_slots (organization_id, id) on delete cascade,
  foreign key (organization_id, building_id) references public.buildings (organization_id, id) on delete cascade
);
create unique index mess_changes_shared on public.mess_changes (slot_id, on_date) where building_id is null;
create unique index mess_changes_building on public.mess_changes (slot_id, on_date, building_id) where building_id is not null;
create index mess_changes_org_date on public.mess_changes (organization_id, on_date);

create trigger audit_mess_slots after insert or update or delete on public.mess_slots for each row execute function public.log_audit();
create trigger audit_mess_changes after insert or update or delete on public.mess_changes for each row execute function public.log_audit();

alter table public.mess_menus enable row level security;
alter table public.mess_slots enable row level security;
alter table public.mess_weekly enable row level security;
alter table public.mess_changes enable row level security;
create policy mess_menus_select on public.mess_menus for select to authenticated using (
  (select public._is_platform_admin()) or (organization_id in (select public.my_org_ids()) and (building_id is null or building_id in (select public._building_ids()))));
create policy mess_slots_select on public.mess_slots for select to authenticated using (menu_id in (select m.id from public.mess_menus m));
create policy mess_weekly_select on public.mess_weekly for select to authenticated using (slot_id in (select s.id from public.mess_slots s));
create policy mess_changes_select on public.mess_changes for select to authenticated using (
  slot_id in (select s.id from public.mess_slots s)
  and ((select public._is_platform_admin()) or building_id is null or building_id in (select public._building_ids())));
revoke all on public.mess_menus, public.mess_slots, public.mess_weekly, public.mess_changes from anon, authenticated;
grant select on public.mess_menus, public.mess_slots, public.mess_weekly, public.mess_changes to authenticated;

-- ===========================================================================
-- Who may write
-- ===========================================================================
create or replace function public.can_edit_mess(p_org uuid, p_building uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(public.has_permission(p_org, 'mess.manage'), false)
     and case when p_building is null
           then not exists (select 1 from public.buildings b where b.organization_id = p_org and b.archived_at is null and not public.can_access_building(b.id))
           else exists (select 1 from public.buildings b where b.id = p_building and b.organization_id = p_org and b.archived_at is null)
                and public.can_access_building(p_building) end;
$$;

create or replace function public._mess_guard(p_org uuid, p_building uuid)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.can_edit_mess(p_org, p_building) then raise exception 'Not allowed' using errcode = '42501'; end if;
end $$;

create or replace function public._mess_today(p_org uuid)
returns date language sql stable security definer set search_path = '' as $$
  select (now() at time zone coalesce(o.timezone, 'Asia/Kolkata'))::date from public.organizations o where o.id = p_org;
$$;

-- ===========================================================================
-- Writes
-- ===========================================================================
-- The first menu starts with four common meals to edit. A building's own menu starts as a copy of the shared one,
-- including the changes already announced for the coming days, so nothing residents were told is lost.
create or replace function public.start_mess_menu(p_org uuid, p_building uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_shared uuid; v_menu uuid; s record; v_slot uuid;
begin
  perform public._mess_guard(p_org, p_building);
  if exists (select 1 from public.mess_menus m where m.organization_id = p_org and m.building_id is not distinct from p_building) then
    raise exception 'This menu already exists. Refresh the page.' using errcode = '23514';
  end if;
  insert into public.mess_menus (organization_id, building_id) values (p_org, p_building) returning id into v_menu;
  select id into v_shared from public.mess_menus where organization_id = p_org and building_id is null and id <> v_menu;
  if p_building is null or v_shared is null then
    insert into public.mess_slots (organization_id, menu_id, name, starts_at, ends_at) values
      (p_org, v_menu, 'Breakfast', '07:30', '09:30'), (p_org, v_menu, 'Lunch', '12:30', '14:30'),
      (p_org, v_menu, 'Snacks', '17:00', '18:00'), (p_org, v_menu, 'Dinner', '19:30', '21:30');
    return v_menu;
  end if;
  for s in select * from public.mess_slots where menu_id = v_shared loop
    insert into public.mess_slots (organization_id, menu_id, name, starts_at, ends_at)
      values (p_org, v_menu, s.name, s.starts_at, s.ends_at) returning id into v_slot;
    insert into public.mess_weekly (organization_id, slot_id, weekday, items, closed)
      select p_org, v_slot, w.weekday, w.items, w.closed from public.mess_weekly w where w.slot_id = s.id;
    insert into public.mess_changes (organization_id, slot_id, building_id, on_date, items, closed, starts_at, ends_at, note)
      select distinct on (c.on_date) p_org, v_slot, p_building, c.on_date, c.items, c.closed, c.starts_at, c.ends_at, c.note
        from public.mess_changes c
       where c.slot_id = s.id and c.on_date >= public._mess_today(p_org) and (c.building_id is null or c.building_id = p_building)
       order by c.on_date, c.building_id nulls last;
  end loop;
  return v_menu;
end $$;

-- A building goes back to the shared menu: its own meals, weekly menu and changes are removed.
create or replace function public.remove_building_mess_menu(p_building uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.mess_menus;
begin
  select * into m from public.mess_menus where building_id = p_building;
  if not found then raise exception 'This building already uses the shared menu' using errcode = '23514'; end if;
  perform public._mess_guard(m.organization_id, p_building);
  delete from public.mess_menus where id = m.id;
end $$;

create or replace function public.save_mess_slot(p_menu uuid, p_slot uuid, p_name text, p_starts time, p_ends time)
returns uuid language plpgsql security definer set search_path = '' as $$
declare m public.mess_menus; v_id uuid; v_name text := regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g');
begin
  select * into m from public.mess_menus where id = p_menu for update;
  if not found then raise exception 'Menu not found' using errcode = '23503'; end if;
  perform public._mess_guard(m.organization_id, m.building_id);
  if length(v_name) not between 1 and 40 then raise exception 'Give the meal a name (up to 40 letters)' using errcode = '23514'; end if;
  if p_starts is null or p_ends is null then raise exception 'Enter the start and end time' using errcode = '23514'; end if;
  if p_starts = p_ends then raise exception 'The start and end time cannot be the same' using errcode = '23514'; end if;
  if exists (select 1 from public.mess_slots s where s.menu_id = p_menu and lower(s.name) = lower(v_name) and s.id is distinct from p_slot) then
    raise exception 'This menu already has a meal called %', v_name using errcode = '23514';
  end if;
  if p_slot is null then
    if (select count(*) from public.mess_slots s where s.menu_id = p_menu) >= 12 then
      raise exception 'A menu can have at most 12 meals a day' using errcode = '23514';
    end if;
    insert into public.mess_slots (organization_id, menu_id, name, starts_at, ends_at)
      values (m.organization_id, p_menu, v_name, p_starts, p_ends) returning id into v_id;
  else
    update public.mess_slots set name = v_name, starts_at = p_starts, ends_at = p_ends, updated_at = now()
      where id = p_slot and menu_id = p_menu returning id into v_id;
    if v_id is null then raise exception 'Meal not found' using errcode = '23503'; end if;
  end if;
  return v_id;
end $$;

create or replace function public.delete_mess_slot(p_slot uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.mess_menus;
begin
  select mm.* into m from public.mess_slots s join public.mess_menus mm on mm.id = s.menu_id where s.id = p_slot;
  if not found then raise exception 'Meal not found' using errcode = '23503'; end if;
  perform public._mess_guard(m.organization_id, m.building_id);
  delete from public.mess_slots where id = p_slot;
end $$;

-- Saves one day of the weekly menu, for one or more weekdays at once. p_entries: [{"slot": id, "items": text, "closed": bool}].
-- Empty food that is not "not served" clears the entry (residents then see "Not added yet").
create or replace function public.save_mess_day(p_menu uuid, p_weekdays integer[], p_entries jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.mess_menus; e record; d integer; v_items text;
begin
  select * into m from public.mess_menus where id = p_menu for update;
  if not found then raise exception 'Menu not found' using errcode = '23503'; end if;
  perform public._mess_guard(m.organization_id, m.building_id);
  if coalesce(cardinality(p_weekdays), 0) = 0 or exists (select 1 from unnest(p_weekdays) x where x is null or x not between 1 and 7) then
    raise exception 'Choose a day' using errcode = '23514';
  end if;
  for e in select * from jsonb_to_recordset(coalesce(p_entries, '[]'::jsonb)) as x(slot uuid, items text, closed boolean) loop
    if not exists (select 1 from public.mess_slots s where s.id = e.slot and s.menu_id = p_menu) then
      raise exception 'A meal on this page was removed. Refresh and try again.' using errcode = '23514';
    end if;
    v_items := nullif(trim(coalesce(e.items, '')), '');
    if length(v_items) > 500 then raise exception 'Keep each meal under 500 letters' using errcode = '23514'; end if;
    foreach d in array p_weekdays loop
      if v_items is null and not coalesce(e.closed, false) then
        delete from public.mess_weekly where slot_id = e.slot and weekday = d;
      else
        insert into public.mess_weekly as w (organization_id, slot_id, weekday, items, closed)
          values (m.organization_id, e.slot, d, v_items, coalesce(e.closed, false))
          on conflict (slot_id, weekday) do update set items = excluded.items, closed = excluded.closed, updated_at = now()
          where (w.items, w.closed) is distinct from (excluded.items, excluded.closed);
      end if;
    end loop;
  end loop;
end $$;

-- A change for one date and one meal. p_building null = every building on this menu (needs access to all of them).
create or replace function public.save_mess_change(p_slot uuid, p_building uuid, p_date date, p_items text, p_closed boolean,
                                                   p_starts time, p_ends time, p_note text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  m public.mess_menus; v_id uuid; v_today date;
  v_items text := nullif(trim(coalesce(p_items, '')), ''); v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_closed boolean := coalesce(p_closed, false);
begin
  select mm.* into m from public.mess_slots s join public.mess_menus mm on mm.id = s.menu_id where s.id = p_slot for update of mm;
  if not found then raise exception 'Meal not found' using errcode = '23503'; end if;
  if m.building_id is not null then p_building := m.building_id; end if;
  perform public._mess_guard(m.organization_id, p_building);
  if m.building_id is null and p_building is not null and exists (select 1 from public.mess_menus o where o.building_id = p_building) then
    raise exception 'This building has its own menu now. Refresh the page.' using errcode = '23514';
  end if;
  v_today := public._mess_today(m.organization_id);
  if p_date is null or p_date < v_today then raise exception 'Choose today or a later date' using errcode = '23514'; end if;
  if p_date > v_today + 90 then raise exception 'A change can be set up to 90 days ahead' using errcode = '23514'; end if;
  if (p_starts is null) <> (p_ends is null) then raise exception 'Enter both the start and end time, or neither' using errcode = '23514'; end if;
  if p_starts = p_ends then raise exception 'The start and end time cannot be the same' using errcode = '23514'; end if;
  if length(v_items) > 500 then raise exception 'Keep the food under 500 letters' using errcode = '23514'; end if;
  if length(v_note) > 200 then raise exception 'Keep the note under 200 letters' using errcode = '23514'; end if;
  if v_closed then v_items := null; p_starts := null; p_ends := null; end if;
  if not v_closed and v_items is null and p_starts is null and v_note is null then
    raise exception 'Enter what changes: the food, the time, or a note' using errcode = '23514';
  end if;
  update public.mess_changes set items = v_items, closed = v_closed, starts_at = p_starts, ends_at = p_ends, note = v_note, updated_at = now()
    where slot_id = p_slot and on_date = p_date and building_id is not distinct from p_building returning id into v_id;
  if v_id is null then
    insert into public.mess_changes (organization_id, slot_id, building_id, on_date, items, closed, starts_at, ends_at, note)
      values (m.organization_id, p_slot, p_building, p_date, v_items, v_closed, p_starts, p_ends, v_note) returning id into v_id;
  end if;
  return v_id;
end $$;

create or replace function public.remove_mess_change(p_change uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.mess_changes;
begin
  select * into c from public.mess_changes where id = p_change;
  if not found then raise exception 'This change was already removed' using errcode = '23514'; end if;
  perform public._mess_guard(c.organization_id, c.building_id);
  delete from public.mess_changes where id = p_change;
end $$;

-- ===========================================================================
-- Reads: the ONE place that decides what is served where and when (staff and residents both use it)
-- ===========================================================================
create or replace function public._mess_days(p_org uuid, p_building uuid, p_from date, p_days integer)
returns jsonb language sql stable security definer set search_path = '' as $$
  with menu as (
    select m.id, m.building_id from public.mess_menus m
     where m.organization_id = p_org and (m.building_id = p_building or m.building_id is null)
     order by m.building_id nulls last limit 1
  ), days as (
    select (p_from + g)::date as d from generate_series(0, least(greatest(p_days, 1), 31) - 1) g
  )
  select jsonb_build_object(
    'menu_id', (select id from menu),
    'own', (select building_id is not null from menu),
    'today', public._mess_today(p_org),
    'now', (select to_char(now() at time zone coalesce(o.timezone, 'Asia/Kolkata'), 'HH24:MI') from public.organizations o where o.id = p_org),
    'days', (select jsonb_agg(jsonb_build_object('date', days.d, 'weekday', extract(isodow from days.d)::int, 'meals', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'slot', s.id, 'name', s.name,
                 'starts', to_char(coalesce(c.starts_at, s.starts_at), 'HH24:MI'), 'ends', to_char(coalesce(c.ends_at, s.ends_at), 'HH24:MI'),
                 'items', case when c.closed then null else coalesce(c.items, w.items) end,
                 'closed', case when c.closed or c.items is not null then c.closed else coalesce(w.closed, false) end,
                 'note', c.note, 'change', c.id, 'change_shared', c.id is not null and c.building_id is null,
                 'food_changed', c.id is not null and (c.closed or c.items is not null), 'time_changed', c.starts_at is not null,
                 'usual_items', w.items, 'usual_closed', coalesce(w.closed, false),
                 'usual_starts', to_char(s.starts_at, 'HH24:MI'), 'usual_ends', to_char(s.ends_at, 'HH24:MI'))
               order by coalesce(c.starts_at, s.starts_at), s.name)
          from public.mess_slots s
          left join public.mess_weekly w on w.slot_id = s.id and w.weekday = extract(isodow from days.d)
          left join lateral (
            select x.* from public.mess_changes x
             where x.slot_id = s.id and x.on_date = days.d and (x.building_id is null or x.building_id = p_building)
             order by x.building_id nulls last limit 1) c on true
         where s.menu_id = (select id from menu)), '[]'::jsonb)) order by days.d) from days));
$$;

create or replace function public.mess_days(p_org uuid, p_building uuid, p_from date default null, p_days integer default 7)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not (public.is_platform_admin() or p_org in (select public.my_org_ids())) then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_building is not null and (not public.can_access_building(p_building)
     or not exists (select 1 from public.buildings b where b.id = p_building and b.organization_id = p_org)) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return public._mess_days(p_org, p_building, coalesce(p_from, public._mess_today(p_org)), p_days);
end $$;

-- The signed-in resident's food for the coming days, for the building they live in now. Null when the property does not share it.
create or replace function public.my_mess(p_days integer default 7)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare rl public.resident_logins; v_building uuid;
begin
  rl := public._my_resident_login();
  if not exists (select 1 from public.resident_portal_permissions p
                  where p.organization_id = rl.organization_id and p.field_key = 'section:mess' and p.visible) then return null; end if;
  select r.building_id into v_building from public.residents r where r.id = rl.resident_id;
  return public._mess_days(rl.organization_id, v_building, public._mess_today(rl.organization_id), p_days);
end $$;

revoke execute on function public._mess_guard(uuid, uuid), public._mess_today(uuid), public._mess_days(uuid, uuid, date, integer) from public, anon, authenticated;
revoke execute on function public.can_edit_mess(uuid, uuid), public.start_mess_menu(uuid, uuid), public.remove_building_mess_menu(uuid),
  public.save_mess_slot(uuid, uuid, text, time, time), public.delete_mess_slot(uuid), public.save_mess_day(uuid, integer[], jsonb),
  public.save_mess_change(uuid, uuid, date, text, boolean, time, time, text), public.remove_mess_change(uuid),
  public.mess_days(uuid, uuid, date, integer), public.my_mess(integer) from public, anon;
grant execute on function public.can_edit_mess(uuid, uuid), public.start_mess_menu(uuid, uuid), public.remove_building_mess_menu(uuid),
  public.save_mess_slot(uuid, uuid, text, time, time), public.delete_mess_slot(uuid), public.save_mess_day(uuid, integer[], jsonb),
  public.save_mess_change(uuid, uuid, date, text, boolean, time, time, text), public.remove_mess_change(uuid),
  public.mess_days(uuid, uuid, date, integer), public.my_mess(integer) to authenticated;

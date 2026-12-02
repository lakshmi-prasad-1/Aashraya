-- Phase 2: dynamic building structure (floors, rooms, beds, areas) + configurable catalogues.
-- Nothing here fixes a count: any floor may have any number of rooms, any room any number of beds.
-- Consistency is enforced by composite foreign keys, so a room can never point at a floor of a different
-- building or organization, and a bed can never point at a room of a different building.

-- ---------------------------------------------------------------------------
-- Configurable catalogue (room categories, area types, later: item types, fee types ...)
-- ---------------------------------------------------------------------------
create table public.catalog_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  kind text not null check (kind ~ '^[a-z_]+$'),
  name text not null check (length(trim(name)) > 0),
  sort_order integer not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  unique (organization_id, id)
);
create unique index catalog_items_unique_name
  on public.catalog_items (organization_id, kind, lower(name)) where archived_at is null;

-- ---------------------------------------------------------------------------
-- Floors
-- ---------------------------------------------------------------------------
create table public.floors (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  building_id uuid not null,
  label text not null check (length(trim(label)) > 0),
  sort_order integer not null default 0,
  notes text,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (organization_id, building_id) references public.buildings (organization_id, id) on delete cascade,
  unique (organization_id, id),
  unique (id, building_id)
);
create unique index floors_unique_label on public.floors (building_id, lower(label)) where archived_at is null;
create index floors_building_idx on public.floors (building_id, sort_order);
create trigger floors_updated_at before update on public.floors
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Rooms
-- ---------------------------------------------------------------------------
create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  building_id uuid not null,
  floor_id uuid not null,
  label text not null check (length(trim(label)) > 0),
  category_id uuid,
  notes text,
  custom jsonb not null default '{}'::jsonb,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (organization_id, building_id) references public.buildings (organization_id, id) on delete cascade,
  foreign key (floor_id, building_id) references public.floors (id, building_id) on delete cascade,
  foreign key (organization_id, category_id) references public.catalog_items (organization_id, id),
  unique (organization_id, id),
  unique (id, building_id)
);
create unique index rooms_unique_label on public.rooms (building_id, lower(label)) where archived_at is null;
create index rooms_floor_idx on public.rooms (floor_id);
create trigger rooms_updated_at before update on public.rooms
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Beds (capacity of a room = number of its non-archived beds; never stored separately)
-- ---------------------------------------------------------------------------
create table public.beds (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  building_id uuid not null,
  room_id uuid not null,
  label text not null check (length(trim(label)) > 0),
  status text not null default 'active' check (status in ('active', 'maintenance', 'blocked')),
  notes text,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (organization_id, building_id) references public.buildings (organization_id, id) on delete cascade,
  foreign key (room_id, building_id) references public.rooms (id, building_id) on delete cascade,
  unique (organization_id, id),
  unique (id, building_id)
);
create unique index beds_unique_label on public.beds (room_id, lower(label)) where archived_at is null;
create index beds_room_idx on public.beds (room_id);
create trigger beds_updated_at before update on public.beds
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Areas (washrooms, kitchen, dining hall, corridor ... on a floor or building-wide)
-- ---------------------------------------------------------------------------
create table public.areas (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  building_id uuid not null,
  floor_id uuid,
  name text not null check (length(trim(name)) > 0),
  area_type_id uuid,
  notes text,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (organization_id, building_id) references public.buildings (organization_id, id) on delete cascade,
  foreign key (floor_id, building_id) references public.floors (id, building_id) on delete cascade,
  foreign key (organization_id, area_type_id) references public.catalog_items (organization_id, id),
  unique (organization_id, id)
);
create unique index areas_unique_name on public.areas (building_id, coalesce(floor_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name))
  where archived_at is null;
create trigger areas_updated_at before update on public.areas
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Archive guards: you cannot archive something that still has active things inside it.
-- (Phase 4 extends this to "beds with an active stay".)
-- ---------------------------------------------------------------------------
create or replace function public.guard_structure_archive()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.archived_at is null and new.archived_at is not null then
    if tg_table_name = 'buildings' and exists (
      select 1 from public.floors f where f.building_id = old.id and f.archived_at is null) then
      raise exception 'Archive this building''s floors first' using errcode = '23514';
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

create trigger buildings_archive_guard before update on public.buildings
  for each row execute function public.guard_structure_archive();
create trigger floors_archive_guard before update on public.floors
  for each row execute function public.guard_structure_archive();
create trigger rooms_archive_guard before update on public.rooms
  for each row execute function public.guard_structure_archive();

-- ---------------------------------------------------------------------------
-- Default catalogue entries for every organization (new and existing)
-- ---------------------------------------------------------------------------
create or replace function public.seed_default_catalog(p_org uuid)
returns void language sql security definer set search_path = '' as $$
  insert into public.catalog_items (organization_id, kind, name, sort_order)
  select p_org, v.kind, v.name, v.ord
  from (values
    ('room_category', 'Single sharing', 1), ('room_category', 'Double sharing', 2),
    ('room_category', 'Triple sharing', 3), ('room_category', 'Four sharing', 4),
    ('room_category', 'Dormitory', 5),
    ('area_type', 'Washroom', 1), ('area_type', 'Kitchen', 2), ('area_type', 'Dining hall', 3),
    ('area_type', 'Corridor', 4), ('area_type', 'Reception', 5), ('area_type', 'Laundry', 6),
    ('area_type', 'Terrace', 7), ('area_type', 'Parking', 8)
  ) as v(kind, name, ord)
  on conflict do nothing;
$$;
revoke execute on function public.seed_default_catalog(uuid) from public, anon, authenticated;

create or replace function public.seed_catalog_on_org_create()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.seed_default_catalog(new.id);
  return new;
end $$;
create trigger organizations_seed_catalog after insert on public.organizations
  for each row execute function public.seed_catalog_on_org_create();

select public.seed_default_catalog(id) from public.organizations;

-- ---------------------------------------------------------------------------
-- Layout creation in ONE transaction (used by the "rough layout" wizard)
-- p_layout = { "floors": [ { "label": "Ground", "rooms": [ { "label": "101", "category_id": null,
--                                                            "beds": ["A","B","C"] } ] } ] }
-- ---------------------------------------------------------------------------
-- Inserts rooms (and their beds) into one floor. p_rooms = [ { "label": "101", "category_id": null, "beds": ["A","B"] } ]
create or replace function public._insert_rooms(p_org uuid, p_building uuid, p_floor uuid, p_rooms jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r jsonb;
  b text;
  v_room uuid;
  v_beds integer;
begin
  if jsonb_typeof(p_rooms) is distinct from 'array' then
    raise exception 'rooms must be an array' using errcode = '22023';
  end if;
  if jsonb_array_length(p_rooms) > 500 then
    raise exception 'Too many rooms in one request (max 500)' using errcode = '22023';
  end if;

  for r in select * from jsonb_array_elements(p_rooms) loop
    insert into public.rooms (organization_id, building_id, floor_id, label, category_id)
      values (p_org, p_building, p_floor, trim(r->>'label'), nullif(r->>'category_id', '')::uuid)
      returning id into v_room;

    v_beds := coalesce(jsonb_array_length(r->'beds'), 0);
    if v_beds > 100 then
      raise exception 'Too many beds in one room (max 100)' using errcode = '22023';
    end if;
    for b in select * from jsonb_array_elements_text(coalesce(r->'beds', '[]'::jsonb)) loop
      insert into public.beds (organization_id, building_id, room_id, label)
        values (p_org, p_building, v_room, trim(b));
    end loop;
  end loop;
end $$;
revoke execute on function public._insert_rooms(uuid, uuid, uuid, jsonb) from public, anon, authenticated;

create or replace function public._insert_layout(p_org uuid, p_building uuid, p_layout jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  f jsonb;
  v_floor uuid;
  v_sort integer;
begin
  if jsonb_typeof(p_layout->'floors') is distinct from 'array' then
    raise exception 'Layout must contain a floors array' using errcode = '22023';
  end if;
  if jsonb_array_length(p_layout->'floors') > 100 then
    raise exception 'Too many floors in one request (max 100)' using errcode = '22023';
  end if;

  select coalesce(max(sort_order), -1) + 1 into v_sort from public.floors where building_id = p_building;

  for f in select * from jsonb_array_elements(p_layout->'floors') loop
    insert into public.floors (organization_id, building_id, label, sort_order)
      values (p_org, p_building, trim(f->>'label'), v_sort)
      returning id into v_floor;
    v_sort := v_sort + 1;
    perform public._insert_rooms(p_org, p_building, v_floor, coalesce(f->'rooms', '[]'::jsonb));
  end loop;
end $$;
revoke execute on function public._insert_layout(uuid, uuid, jsonb) from public, anon, authenticated;

create or replace function public.create_building_with_layout(
  p_org uuid, p_name text, p_code text, p_address text, p_layout jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_building uuid;
  v_member uuid;
begin
  if not public.has_permission(p_org, 'buildings.manage') then
    raise exception 'Not allowed to create buildings' using errcode = '42501';
  end if;

  insert into public.buildings (organization_id, name, code, address)
    values (p_org, trim(p_name), nullif(trim(coalesce(p_code, '')), ''), nullif(trim(coalesce(p_address, '')), ''))
    returning id into v_building;

  -- A non-owner creator (e.g. a manager) must be able to see what they just created.
  select m.id into v_member from public.org_members m
    where m.organization_id = p_org and m.profile_id = auth.uid() and m.status = 'active';
  if v_member is not null and not public.is_org_owner(p_org) then
    insert into public.building_access (organization_id, member_id, building_id)
      values (p_org, v_member, v_building) on conflict do nothing;
  end if;

  if p_layout is not null then
    perform public._insert_layout(p_org, v_building, p_layout);
  end if;
  return v_building;
end $$;

create or replace function public.add_layout_to_building(p_building uuid, p_layout jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare v_org uuid;
begin
  select organization_id into v_org from public.buildings where id = p_building and archived_at is null;
  if v_org is null
     or not public.can_access_building(p_building)
     or not public.has_permission(v_org, 'buildings.manage') then
    raise exception 'Not allowed to change this building' using errcode = '42501';
  end if;
  perform public._insert_layout(v_org, p_building, p_layout);
end $$;

create or replace function public.add_rooms_to_floor(p_floor uuid, p_rooms jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid;
  v_building uuid;
begin
  select f.organization_id, f.building_id into v_org, v_building
    from public.floors f where f.id = p_floor and f.archived_at is null;
  if v_org is null
     or not public.can_access_building(v_building)
     or not public.has_permission(v_org, 'buildings.manage') then
    raise exception 'Not allowed to change this floor' using errcode = '42501';
  end if;
  perform public._insert_rooms(v_org, v_building, p_floor, p_rooms);
end $$;

revoke execute on function public.create_building_with_layout(uuid, text, text, text, jsonb) from public, anon;
revoke execute on function public.add_layout_to_building(uuid, jsonb) from public, anon;
revoke execute on function public.add_rooms_to_floor(uuid, jsonb) from public, anon;
grant execute on function public.create_building_with_layout(uuid, text, text, text, jsonb) to authenticated;
grant execute on function public.add_layout_to_building(uuid, jsonb) to authenticated;
grant execute on function public.add_rooms_to_floor(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- Replace a member's building access in ONE transaction (e.g. a manager responsible for 3 buildings)
-- ---------------------------------------------------------------------------
create or replace function public.set_member_buildings(p_member uuid, p_buildings uuid[])
returns void language plpgsql security definer set search_path = '' as $$
declare v_org uuid;
begin
  select organization_id into v_org from public.org_members where id = p_member;
  if v_org is null or not public.has_permission(v_org, 'members.manage') then
    raise exception 'Not allowed to change access' using errcode = '42501';
  end if;
  if exists (
    select 1 from unnest(p_buildings) as b
    where not exists (select 1 from public.buildings x
                      where x.id = b and x.organization_id = v_org and x.archived_at is null)) then
    raise exception 'Unknown building' using errcode = '23503';
  end if;

  delete from public.building_access where member_id = p_member and building_id <> all (p_buildings);
  insert into public.building_access (organization_id, member_id, building_id)
    select v_org, p_member, b from unnest(p_buildings) as b
    on conflict do nothing;
end $$;
revoke execute on function public.set_member_buildings(uuid, uuid[]) from public, anon;
grant execute on function public.set_member_buildings(uuid, uuid[]) to authenticated;

-- ---------------------------------------------------------------------------
-- Per-building counts, always derived from real rows (RLS of the caller applies)
-- ---------------------------------------------------------------------------
create view public.building_stats with (security_invoker = true) as
select
  b.id as building_id,
  b.organization_id,
  (select count(*) from public.floors f where f.building_id = b.id and f.archived_at is null) as floors,
  (select count(*) from public.rooms r where r.building_id = b.id and r.archived_at is null) as rooms,
  (select count(*) from public.beds d where d.building_id = b.id and d.archived_at is null) as beds,
  (select count(*) from public.beds d where d.building_id = b.id and d.archived_at is null and d.status = 'active') as usable_beds
from public.buildings b;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.catalog_items enable row level security;
alter table public.floors        enable row level security;
alter table public.rooms         enable row level security;
alter table public.beds          enable row level security;
alter table public.areas         enable row level security;

create policy catalog_items_select on public.catalog_items for select to authenticated using (
  public.is_platform_admin() or organization_id in (select public.my_org_ids()));
create policy catalog_items_write on public.catalog_items for all to authenticated
  using (public.has_permission(organization_id, 'buildings.manage'))
  with check (public.has_permission(organization_id, 'buildings.manage'));

-- floors / rooms / beds / areas: readable if the building is accessible; writable with buildings.manage.
-- No DELETE policies: structure is archived, never hard-deleted by clients.
create policy floors_select on public.floors for select to authenticated using (public.can_access_building(building_id));
create policy floors_insert on public.floors for insert to authenticated
  with check (public.has_permission(organization_id, 'buildings.manage') and public.can_access_building(building_id));
create policy floors_update on public.floors for update to authenticated
  using (public.has_permission(organization_id, 'buildings.manage') and public.can_access_building(building_id))
  with check (public.has_permission(organization_id, 'buildings.manage') and public.can_access_building(building_id));

create policy rooms_select on public.rooms for select to authenticated using (public.can_access_building(building_id));
create policy rooms_insert on public.rooms for insert to authenticated
  with check (public.has_permission(organization_id, 'buildings.manage') and public.can_access_building(building_id));
create policy rooms_update on public.rooms for update to authenticated
  using (public.has_permission(organization_id, 'buildings.manage') and public.can_access_building(building_id))
  with check (public.has_permission(organization_id, 'buildings.manage') and public.can_access_building(building_id));

create policy beds_select on public.beds for select to authenticated using (public.can_access_building(building_id));
create policy beds_insert on public.beds for insert to authenticated
  with check (public.has_permission(organization_id, 'buildings.manage') and public.can_access_building(building_id));
create policy beds_update on public.beds for update to authenticated
  using (public.has_permission(organization_id, 'buildings.manage') and public.can_access_building(building_id))
  with check (public.has_permission(organization_id, 'buildings.manage') and public.can_access_building(building_id));

create policy areas_select on public.areas for select to authenticated using (public.can_access_building(building_id));
create policy areas_insert on public.areas for insert to authenticated
  with check (public.has_permission(organization_id, 'buildings.manage') and public.can_access_building(building_id));
create policy areas_update on public.areas for update to authenticated
  using (public.has_permission(organization_id, 'buildings.manage') and public.can_access_building(building_id))
  with check (public.has_permission(organization_id, 'buildings.manage') and public.can_access_building(building_id));

-- Table privileges for tables created in this migration (RLS still applies)
revoke all on public.catalog_items, public.floors, public.rooms, public.beds, public.areas, public.building_stats from anon;
grant select, insert, update, delete on public.catalog_items, public.floors, public.rooms, public.beds, public.areas to authenticated;
grant select on public.building_stats to authenticated;
revoke delete on public.floors, public.rooms, public.beds, public.areas from authenticated;

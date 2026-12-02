-- Phase 3: inventory / assets (fans, lights, cots, washroom fittings ...) with automatic history.
-- An item sits in exactly one place: the building itself, a floor, a room, an area (washroom, kitchen ...) or a bed.

alter table public.areas add constraint areas_id_building_key unique (id, building_id);

-- ---------------------------------------------------------------------------
-- Default item types (extends the catalogue seeding from Phase 2)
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
    ('area_type', 'Terrace', 7), ('area_type', 'Parking', 8),
    ('item_type', 'Ceiling fan', 1), ('item_type', 'Exhaust fan', 2), ('item_type', 'LED light', 3),
    ('item_type', 'Tube light', 4), ('item_type', 'AC', 5), ('item_type', 'Geyser', 6),
    ('item_type', 'Power socket', 7), ('item_type', 'Cot', 8), ('item_type', 'Mattress', 9),
    ('item_type', 'Wardrobe', 10), ('item_type', 'Study table', 11), ('item_type', 'Chair', 12),
    ('item_type', 'Mirror', 13), ('item_type', 'Dustbin', 14), ('item_type', 'Curtain', 15),
    ('item_type', 'Tap', 16), ('item_type', 'Shower', 17), ('item_type', 'Wash basin', 18),
    ('item_type', 'Toilet', 19), ('item_type', 'Water purifier', 20), ('item_type', 'CCTV camera', 21)
  ) as v(kind, name, ord)
  on conflict do nothing;
$$;
revoke execute on function public.seed_default_catalog(uuid) from public, anon, authenticated;
select public.seed_default_catalog(id) from public.organizations;

-- ---------------------------------------------------------------------------
-- Items
-- ---------------------------------------------------------------------------
create table public.inventory_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  building_id uuid not null,
  floor_id uuid,
  room_id uuid,
  area_id uuid,
  bed_id uuid,
  item_type_id uuid not null,
  quantity integer not null default 1 check (quantity >= 0),
  condition text not null default 'good' check (condition in ('good', 'working', 'needs_repair', 'damaged', 'missing')),
  notes text,
  serial_no text,
  purchase_date date,
  warranty_until date,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint inventory_one_location check (num_nonnulls(floor_id, room_id, area_id, bed_id) <= 1),
  foreign key (organization_id, building_id) references public.buildings (organization_id, id) on delete cascade,
  foreign key (floor_id, building_id) references public.floors (id, building_id) on delete cascade,
  foreign key (room_id, building_id) references public.rooms (id, building_id) on delete cascade,
  foreign key (area_id, building_id) references public.areas (id, building_id) on delete cascade,
  foreign key (bed_id, building_id) references public.beds (id, building_id) on delete cascade,
  foreign key (organization_id, item_type_id) references public.catalog_items (organization_id, id),
  unique (organization_id, id)
);
create index inventory_items_building_idx on public.inventory_items (building_id) where archived_at is null;
create index inventory_items_room_idx on public.inventory_items (room_id) where room_id is not null;
create trigger inventory_items_updated_at before update on public.inventory_items
  for each row execute function public.set_updated_at();

-- Append-only history, written by a trigger so application code cannot skip it
create table public.inventory_events (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  building_id uuid not null,
  item_id uuid not null references public.inventory_items (id) on delete cascade,
  event_type text not null check (event_type in ('added', 'quantity_changed', 'condition_changed', 'moved', 'removed')),
  quantity_before integer,
  quantity_after integer,
  condition_before text,
  condition_after text,
  actor uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index inventory_events_item_idx on public.inventory_events (item_id, created_at desc);

create or replace function public.log_inventory_event()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_type text;
begin
  if tg_op = 'INSERT' then
    insert into public.inventory_events (organization_id, building_id, item_id, event_type, quantity_after, condition_after)
      values (new.organization_id, new.building_id, new.id, 'added', new.quantity, new.condition);
    return new;
  end if;

  if old.archived_at is null and new.archived_at is not null then
    v_type := 'removed';
  elsif new.quantity is distinct from old.quantity then
    v_type := 'quantity_changed';
  elsif new.condition is distinct from old.condition then
    v_type := 'condition_changed';
  elsif (new.floor_id, new.room_id, new.area_id, new.bed_id)
        is distinct from (old.floor_id, old.room_id, old.area_id, old.bed_id) then
    v_type := 'moved';
  else
    return new;
  end if;

  insert into public.inventory_events (organization_id, building_id, item_id, event_type,
                                       quantity_before, quantity_after, condition_before, condition_after)
    values (new.organization_id, new.building_id, new.id, v_type,
            old.quantity, new.quantity, old.condition, new.condition);
  return new;
end $$;

create trigger inventory_items_history after insert or update on public.inventory_items
  for each row execute function public.log_inventory_event();

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.inventory_items  enable row level security;
alter table public.inventory_events enable row level security;

create policy inventory_items_select on public.inventory_items for select to authenticated
  using (public.can_access_building(building_id));
create policy inventory_items_insert on public.inventory_items for insert to authenticated
  with check (public.has_permission(organization_id, 'inventory.manage') and public.can_access_building(building_id));
create policy inventory_items_update on public.inventory_items for update to authenticated
  using (public.has_permission(organization_id, 'inventory.manage') and public.can_access_building(building_id))
  with check (public.has_permission(organization_id, 'inventory.manage') and public.can_access_building(building_id));

create policy inventory_events_select on public.inventory_events for select to authenticated
  using (public.can_access_building(building_id));

revoke all on public.inventory_items, public.inventory_events from anon, authenticated;
grant select, insert, update on public.inventory_items to authenticated;
grant select on public.inventory_events to authenticated;

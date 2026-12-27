-- A room type limits how many beds a room can have: Single 1, Double 2, Triple 3, Four 4. Dormitory and "no type" have no limit.
-- Fewer beds than the limit is fine (a room can be filled in step by step). Rooms that already exist are not changed.

alter table public.catalog_items add column bed_limit integer check (bed_limit between 1 and 100);
comment on column public.catalog_items.bed_limit is 'Room types only: the most beds a room of this type can have. Null = no limit.';

create or replace function public.seed_default_catalog(p_org uuid)
returns void language sql security definer set search_path = '' as $$
  insert into public.catalog_items (organization_id, kind, name, sort_order, bed_limit)
  select p_org, v.kind, v.name, v.ord, v.bed_limit
  from (values
    ('room_category', 'Single sharing', 1, 1), ('room_category', 'Double sharing', 2, 2),
    ('room_category', 'Triple sharing', 3, 3), ('room_category', 'Four sharing', 4, 4),
    ('room_category', 'Dormitory', 5, null),
    ('area_type', 'Washroom', 1, null), ('area_type', 'Kitchen', 2, null), ('area_type', 'Dining hall', 3, null),
    ('area_type', 'Corridor', 4, null), ('area_type', 'Reception', 5, null), ('area_type', 'Laundry', 6, null),
    ('area_type', 'Terrace', 7, null), ('area_type', 'Parking', 8, null),
    ('item_type', 'Ceiling fan', 1, null), ('item_type', 'Exhaust fan', 2, null), ('item_type', 'LED light', 3, null),
    ('item_type', 'Tube light', 4, null), ('item_type', 'AC', 5, null), ('item_type', 'Geyser', 6, null),
    ('item_type', 'Power socket', 7, null), ('item_type', 'Cot', 8, null), ('item_type', 'Mattress', 9, null),
    ('item_type', 'Wardrobe', 10, null), ('item_type', 'Study table', 11, null), ('item_type', 'Chair', 12, null),
    ('item_type', 'Mirror', 13, null), ('item_type', 'Dustbin', 14, null), ('item_type', 'Curtain', 15, null),
    ('item_type', 'Tap', 16, null), ('item_type', 'Shower', 17, null), ('item_type', 'Wash basin', 18, null),
    ('item_type', 'Toilet', 19, null), ('item_type', 'Water purifier', 20, null), ('item_type', 'CCTV camera', 21, null)
  ) as v(kind, name, ord, bed_limit)
  on conflict do nothing;
$$;
revoke execute on function public.seed_default_catalog(uuid) from public, anon, authenticated;

update public.catalog_items c set bed_limit = v.n
  from (values ('single sharing', 1), ('double sharing', 2), ('triple sharing', 3), ('four sharing', 4)) as v(name, n)
 where c.kind = 'room_category' and lower(trim(c.name)) = v.name;

-- Adding a bed (or bringing one back, or putting it in another room): there must be space for it.
create or replace function public.guard_room_bed_limit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_room text; v_category uuid; v_type text; v_limit integer; v_beds integer;
begin
  if new.archived_at is not null
     or (tg_op = 'UPDATE' and old.archived_at is null and old.room_id = new.room_id) then
    return new;
  end if;
  -- the room is locked, so two people adding a bed at the same moment cannot both get the last place
  select label, category_id into v_room, v_category from public.rooms where id = new.room_id for no key update;
  if v_category is null then return new; end if;
  select name, bed_limit into v_type, v_limit from public.catalog_items where id = v_category;
  if v_limit is null then return new; end if;
  select count(*) into v_beds from public.beds where room_id = new.room_id and archived_at is null and id <> new.id;
  if v_beds >= v_limit then
    raise exception 'Room % is % and can have only % bed%. Choose a bigger room type first.', v_room, v_type, v_limit, case when v_limit = 1 then '' else 's' end
      using errcode = '23514';
  end if;
  return new;
end $$;
revoke execute on function public.guard_room_bed_limit() from public, anon, authenticated;
create trigger beds_room_limit before insert or update of room_id, archived_at on public.beds
  for each row execute function public.guard_room_bed_limit();

-- Changing a room's type: the beds already there must fit.
create or replace function public.guard_room_type_fits()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_type text; v_limit integer; v_beds integer;
begin
  if new.category_id is null or new.category_id is not distinct from old.category_id then return new; end if;
  select name, bed_limit into v_type, v_limit from public.catalog_items where id = new.category_id;
  if v_limit is null then return new; end if;
  select count(*) into v_beds from public.beds where room_id = new.id and archived_at is null;
  if v_beds > v_limit then
    raise exception 'Room % has % beds, but % allows only %. Remove % first.', new.label, v_beds, v_type, v_limit,
      case when v_beds - v_limit = 1 then '1 bed' else (v_beds - v_limit) || ' beds' end using errcode = '23514';
  end if;
  return new;
end $$;
revoke execute on function public.guard_room_type_fits() from public, anon, authenticated;
create trigger rooms_type_fits before update of category_id on public.rooms
  for each row execute function public.guard_room_type_fits();

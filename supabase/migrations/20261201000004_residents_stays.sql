-- Phase 4: residents, owner-defined form fields, resident types (stay / food / both / custom) and bed stays.
-- A bed can never have two overlapping stays, and a resident can never be in two beds at once: enforced by the
-- database itself (exclusion constraints), so even a bug or two simultaneous requests cannot double-book.

-- ---------------------------------------------------------------------------
-- Gap-free document numbering (resident codes, receipt numbers ...)
-- The counter row is locked while a transaction uses it, and a rollback also rolls the number back.
-- ---------------------------------------------------------------------------
create table public.document_sequences (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  key text not null,
  next_value bigint not null default 1,
  primary key (organization_id, key)
);
alter table public.document_sequences enable row level security; -- no policies: only server functions touch it

create or replace function public.next_sequence(p_org uuid, p_key text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v bigint;
begin
  insert into public.document_sequences (organization_id, key, next_value) values (p_org, p_key, 1)
    on conflict do nothing;
  update public.document_sequences set next_value = next_value + 1
    where organization_id = p_org and key = p_key
    returning next_value - 1 into v;
  return v;
end $$;
revoke execute on function public.next_sequence(uuid, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Resident types: which services a kind of resident gets (owner-defined)
-- ---------------------------------------------------------------------------
create table public.resident_types (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  includes_stay boolean not null default true,
  includes_food boolean not null default false,
  sort_order integer not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  unique (organization_id, id)
);
create unique index resident_types_unique_name on public.resident_types (organization_id, lower(name)) where archived_at is null;

create or replace function public.seed_resident_types(p_org uuid)
returns void language sql security definer set search_path = '' as $$
  insert into public.resident_types (organization_id, name, includes_stay, includes_food, sort_order)
  select p_org, v.name, v.stay, v.food, v.ord
  from (values ('Stay + Food', true, true, 1), ('Stay only', true, false, 2), ('Food only', false, true, 3))
    as v(name, stay, food, ord)
  where not exists (select 1 from public.resident_types t where t.organization_id = p_org);
$$;
revoke execute on function public.seed_resident_types(uuid) from public, anon, authenticated;

create or replace function public.seed_resident_types_on_org_create()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.seed_resident_types(new.id);
  return new;
end $$;
create trigger organizations_seed_resident_types after insert on public.organizations
  for each row execute function public.seed_resident_types_on_org_create();
select public.seed_resident_types(id) from public.organizations;

-- ---------------------------------------------------------------------------
-- Owner-defined extra fields on the resident form
-- ---------------------------------------------------------------------------
create table public.custom_field_definitions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  entity text not null default 'resident' check (entity in ('resident')),
  key text not null check (key ~ '^[a-z][a-z0-9_]{0,39}$'),
  label text not null check (length(trim(label)) > 0),
  field_type text not null check (field_type in ('text', 'number', 'date', 'boolean', 'select')),
  options jsonb not null default '[]'::jsonb,
  required boolean not null default false,
  sort_order integer not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  unique (organization_id, entity, key)
);

-- ---------------------------------------------------------------------------
-- Residents. building_id is the home building and never changes (money records depend on it).
-- ---------------------------------------------------------------------------
create table public.residents (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  building_id uuid not null,
  code text,
  resident_type_id uuid not null,
  full_name text not null check (length(trim(full_name)) > 0),
  phone text,
  alt_phone text,
  guardian_name text,
  guardian_phone text,
  address text,
  notes text,
  join_date date not null default current_date,
  status text not null default 'active' check (status in ('active', 'left')),
  left_on date,
  custom jsonb not null default '{}'::jsonb,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (organization_id, building_id) references public.buildings (organization_id, id) on delete cascade,
  foreign key (organization_id, resident_type_id) references public.resident_types (organization_id, id),
  unique (organization_id, id),
  unique (id, building_id),
  unique (organization_id, code)
);
create index residents_building_idx on public.residents (building_id, status);
create trigger residents_updated_at before update on public.residents
  for each row execute function public.set_updated_at();

create or replace function public.residents_before_write()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.code is null then
      new.code := 'R' || lpad(public.next_sequence(new.organization_id, 'resident')::text, 4, '0');
    end if;
  else
    if new.building_id <> old.building_id or new.organization_id <> old.organization_id then
      raise exception 'A resident cannot be moved to another building this way' using errcode = '23514';
    end if;
    new.code := old.code;
  end if;
  return new;
end $$;
create trigger residents_before_write before insert or update on public.residents
  for each row execute function public.residents_before_write();

-- ---------------------------------------------------------------------------
-- Stays (resident <-> bed over a date range; end_date null = still staying)
-- ---------------------------------------------------------------------------
create table public.stays (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  building_id uuid not null,
  resident_id uuid not null,
  bed_id uuid not null,
  start_date date not null,
  end_date date,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  check (end_date is null or end_date > start_date),
  foreign key (organization_id, building_id) references public.buildings (organization_id, id) on delete cascade,
  foreign key (resident_id, building_id) references public.residents (id, building_id) on delete cascade,
  foreign key (bed_id, building_id) references public.beds (id, building_id) on delete cascade,
  constraint stays_no_bed_overlap exclude using gist (
    bed_id with =, daterange(start_date, coalesce(end_date, 'infinity'::date), '[)') with &&),
  constraint stays_no_resident_overlap exclude using gist (
    resident_id with =, daterange(start_date, coalesce(end_date, 'infinity'::date), '[)') with &&)
);
create index stays_building_idx on public.stays (building_id);
create unique index stays_one_open_per_resident on public.stays (resident_id) where end_date is null;
create unique index stays_one_open_per_bed on public.stays (bed_id) where end_date is null;

create or replace function public.guard_stay_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_bed public.beds;
  v_res public.residents;
  v_stay boolean;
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
  return new;
end $$;
create trigger stays_guard before insert on public.stays
  for each row execute function public.guard_stay_insert();

-- A bed that someone is sleeping in cannot be archived, blocked or put under maintenance
create or replace function public.guard_bed_occupied()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (old.archived_at is null and new.archived_at is not null)
     or (old.status = 'active' and new.status <> 'active') then
    if exists (select 1 from public.stays s where s.bed_id = old.id and s.end_date is null) then
      raise exception 'This bed is occupied. Move or check out the resident first.' using errcode = '23514';
    end if;
  end if;
  return new;
end $$;
create trigger beds_occupied_guard before update on public.beds
  for each row execute function public.guard_bed_occupied();

-- ---------------------------------------------------------------------------
-- Check-in and transfer (checkout lives in the fees migration because it settles dues)
-- ---------------------------------------------------------------------------
create or replace function public.check_in(p_resident uuid, p_bed uuid, p_start date)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  r public.residents;
  v_bed_building uuid;
  v_id uuid;
begin
  select * into r from public.residents where id = p_resident for update;
  if not found then raise exception 'Resident not found' using errcode = '23503'; end if;
  if not public.has_permission(r.organization_id, 'residents.manage') or not public.can_access_building(r.building_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select building_id into v_bed_building from public.beds where id = p_bed;
  if v_bed_building is distinct from r.building_id then
    raise exception 'That bed is in a different building from the resident' using errcode = '23514';
  end if;

  insert into public.stays (organization_id, building_id, resident_id, bed_id, start_date)
    values (r.organization_id, r.building_id, r.id, p_bed, p_start)
    returning id into v_id;
  return v_id;
end $$;

create or replace function public.transfer_bed(p_resident uuid, p_new_bed uuid, p_date date)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  r public.residents;
  s public.stays;
  v_bed_building uuid;
  v_id uuid;
begin
  select * into r from public.residents where id = p_resident for update;
  if not found then raise exception 'Resident not found' using errcode = '23503'; end if;
  if not public.has_permission(r.organization_id, 'residents.manage') or not public.can_access_building(r.building_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select * into s from public.stays where resident_id = p_resident and end_date is null for update;
  if not found then raise exception 'This resident has no current bed to move from' using errcode = '23514'; end if;
  if p_date <= s.start_date then
    raise exception 'The move date must be after the check-in date (%).', s.start_date using errcode = '23514';
  end if;
  select building_id into v_bed_building from public.beds where id = p_new_bed;
  if v_bed_building is distinct from r.building_id then
    raise exception 'That bed is in a different building from the resident' using errcode = '23514';
  end if;

  update public.stays set end_date = p_date where id = s.id;
  insert into public.stays (organization_id, building_id, resident_id, bed_id, start_date)
    values (r.organization_id, r.building_id, r.id, p_new_bed, p_date)
    returning id into v_id;
  return v_id;
end $$;

revoke execute on function public.check_in(uuid, uuid, date) from public, anon;
revoke execute on function public.transfer_bed(uuid, uuid, date) from public, anon;
grant execute on function public.check_in(uuid, uuid, date) to authenticated;
grant execute on function public.transfer_bed(uuid, uuid, date) to authenticated;

-- ---------------------------------------------------------------------------
-- Who sleeps where, and which beds are free (derived from stays, never stored)
-- ---------------------------------------------------------------------------
create view public.bed_directory with (security_invoker = true) as
select
  b.id as bed_id, b.organization_id, b.building_id,
  f.id as floor_id, f.label as floor_label, f.sort_order as floor_order,
  r.id as room_id, r.label as room_label,
  b.label as bed_label, b.status as bed_status,
  s.resident_id, res.full_name as resident_name, s.start_date as occupied_since
from public.beds b
join public.rooms r on r.id = b.room_id
join public.floors f on f.id = r.floor_id
left join public.stays s on s.bed_id = b.id and s.end_date is null
left join public.residents res on res.id = s.resident_id
where b.archived_at is null and r.archived_at is null and f.archived_at is null;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.resident_types           enable row level security;
alter table public.custom_field_definitions enable row level security;
alter table public.residents                enable row level security;
alter table public.stays                    enable row level security;

create policy resident_types_select on public.resident_types for select to authenticated
  using (public.is_platform_admin() or organization_id in (select public.my_org_ids()));
create policy resident_types_write on public.resident_types for all to authenticated
  using (public.has_permission(organization_id, 'org.manage'))
  with check (public.has_permission(organization_id, 'org.manage'));

create policy custom_fields_select on public.custom_field_definitions for select to authenticated
  using (public.is_platform_admin() or organization_id in (select public.my_org_ids()));
create policy custom_fields_write on public.custom_field_definitions for all to authenticated
  using (public.has_permission(organization_id, 'org.manage'))
  with check (public.has_permission(organization_id, 'org.manage'));

create policy residents_select on public.residents for select to authenticated
  using (public.can_access_building(building_id));
create policy residents_insert on public.residents for insert to authenticated
  with check (public.has_permission(organization_id, 'residents.manage') and public.can_access_building(building_id));
create policy residents_update on public.residents for update to authenticated
  using (public.has_permission(organization_id, 'residents.manage') and public.can_access_building(building_id))
  with check (public.has_permission(organization_id, 'residents.manage') and public.can_access_building(building_id));

-- stays: read-only for clients; changes go through check_in / transfer_bed / check_out
create policy stays_select on public.stays for select to authenticated
  using (public.can_access_building(building_id));

revoke all on public.resident_types, public.custom_field_definitions, public.residents, public.stays,
              public.bed_directory, public.document_sequences from anon, authenticated;
grant select, insert, update, delete on public.resident_types, public.custom_field_definitions to authenticated;
grant select, insert, update on public.residents to authenticated;
grant select on public.stays, public.bed_directory to authenticated;

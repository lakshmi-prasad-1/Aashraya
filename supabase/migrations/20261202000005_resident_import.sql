-- Phase 7: bulk resident import.
-- All rows are saved in ONE transaction: either every resident (and bed) is created, or none is.
-- A one-time batch key stops the same upload from being applied twice (double click, refresh, retry).
-- Runs as the caller, so the normal rules apply: residents.manage permission and access to the building.

create table public.import_batches (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  building_id uuid not null,
  batch_key uuid not null,
  row_count integer not null check (row_count > 0),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  foreign key (organization_id, building_id) references public.buildings (organization_id, id) on delete cascade,
  unique (organization_id, batch_key)
);
alter table public.import_batches enable row level security;
create policy import_batches_select on public.import_batches for select to authenticated
  using (public.has_permission(organization_id, 'residents.manage') and public.can_access_building(building_id));
create policy import_batches_insert on public.import_batches for insert to authenticated
  with check (public.has_permission(organization_id, 'residents.manage') and public.can_access_building(building_id));
revoke all on public.import_batches from anon, authenticated;
grant select, insert on public.import_batches to authenticated;

-- p_rows: [{ full_name, phone, alt_phone, guardian_name, guardian_phone, address, notes, join_date, resident_type_id, bed_id }]
create or replace function public.import_residents(p_building uuid, p_key uuid, p_rows jsonb)
returns integer language plpgsql security invoker set search_path = '' as $$
declare
  v_org uuid;
  v_row jsonb;
  v_i integer := 0;
  v_id uuid;
  v_date date;
  v_bed uuid;
begin
  if p_key is null then raise exception 'Missing import key' using errcode = '22023'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'There are no rows to import' using errcode = '22023';
  end if;
  if jsonb_array_length(p_rows) > 500 then
    raise exception 'Import at most 500 residents at a time' using errcode = '22023';
  end if;

  select organization_id into v_org from public.buildings where id = p_building;
  if v_org is null or not public.has_permission(v_org, 'residents.manage') or not public.can_access_building(p_building) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;

  begin
    insert into public.import_batches (organization_id, building_id, batch_key, row_count)
      values (v_org, p_building, p_key, jsonb_array_length(p_rows));
  exception when unique_violation then
    raise exception 'This file was already imported' using errcode = '23505';
  end;

  for v_row in select value from jsonb_array_elements(p_rows) loop
    v_i := v_i + 1;
    begin
      v_date := coalesce(nullif(v_row ->> 'join_date', '')::date, current_date);
      insert into public.residents (
        organization_id, building_id, resident_type_id, full_name, phone, alt_phone,
        guardian_name, guardian_phone, address, notes, join_date)
      values (
        v_org, p_building, (v_row ->> 'resident_type_id')::uuid, trim(v_row ->> 'full_name'),
        nullif(trim(v_row ->> 'phone'), ''), nullif(trim(v_row ->> 'alt_phone'), ''),
        nullif(trim(v_row ->> 'guardian_name'), ''), nullif(trim(v_row ->> 'guardian_phone'), ''),
        nullif(trim(v_row ->> 'address'), ''), nullif(trim(v_row ->> 'notes'), ''), v_date)
      returning id into v_id;

      v_bed := nullif(v_row ->> 'bed_id', '')::uuid;
      if v_bed is not null then
        perform public.check_in(v_id, v_bed, v_date);
      end if;
    exception when others then
      -- name the failing row, keep the original error class, and let the whole transaction roll back
      raise exception 'Row %: %', v_i, sqlerrm using errcode = sqlstate;
    end;
  end loop;

  return v_i;
end $$;

revoke execute on function public.import_residents(uuid, uuid, jsonb) from public, anon;
grant execute on function public.import_residents(uuid, uuid, jsonb) to authenticated;

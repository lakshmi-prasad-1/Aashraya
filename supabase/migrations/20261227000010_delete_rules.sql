-- Delete rules, enforced in the database (so they hold for every screen, import and script).
--  1. A building with residents still staying cannot be archived. A new function archives a whole building
--     (beds, rooms, areas, floors, building) in one step, all or nothing.
--  2. Nobody can be added to an archived building.
--  3. A resident entered by mistake can be deleted, but only if there is no money history and no complaints.
--  4. A utility bill split by mistake can be cancelled while nobody has paid towards it.
--  5. An enquiry entered by mistake can be deleted (not one that became a resident).

-- ---------------------------------------------------------------------------
-- 1) Archive guard: residents first, then the structure
-- ---------------------------------------------------------------------------
create or replace function public.guard_structure_archive()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_n bigint;
begin
  if old.archived_at is null and new.archived_at is not null then
    if tg_table_name = 'buildings' then
      select count(*) into v_n from public.residents r
       where r.building_id = old.id and r.status = 'active' and r.archived_at is null;
      if v_n > 0 then
        raise exception '% resident% still staying in this building. Check them out (or delete them if they were added by mistake) first.',
          v_n, case when v_n = 1 then ' is' else 's are' end using errcode = '23514';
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

-- All-in-one archive of a building. Runs inside one transaction: if anything is not allowed, nothing changes.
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
  -- children first, so each guard is satisfied in turn
  update public.beds  set archived_at = now() where archived_at is null and room_id in (select id from public.rooms where building_id = b.id);
  update public.rooms set archived_at = now() where archived_at is null and building_id = b.id;
  update public.areas set archived_at = now() where archived_at is null and building_id = b.id;
  update public.floors set archived_at = now() where archived_at is null and building_id = b.id;
  update public.buildings set archived_at = now() where id = b.id;
  insert into public.audit_logs (organization_id, table_name, row_id, action, old_data)
    values (b.organization_id, 'buildings', b.id, 'ARCHIVE', to_jsonb(b));
end $$;
revoke execute on function public.archive_building(uuid) from public, anon;
grant execute on function public.archive_building(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 2) Nobody can be added to an archived building
-- ---------------------------------------------------------------------------
create or replace function public.guard_resident_building()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.buildings b where b.id = new.building_id and b.archived_at is not null) then
    raise exception 'This building has been archived, so no one can be added to it' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger residents_building_guard before insert on public.residents
  for each row execute function public.guard_resident_building();

-- ---------------------------------------------------------------------------
-- 3) Delete a resident (mistaken entry only)
-- ---------------------------------------------------------------------------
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
  insert into public.audit_logs (organization_id, table_name, row_id, action, old_data)
    values (r.organization_id, 'residents', r.id, 'DELETE', to_jsonb(r));
  delete from public.residents where id = r.id;   -- bed stays, documents links and portal login row go with them
end $$;
revoke execute on function public.delete_resident(uuid) from public, anon;
grant execute on function public.delete_resident(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 4) Cancel a utility bill split by mistake
-- ---------------------------------------------------------------------------
alter table public.utility_bills
  add column voided_at timestamptz,
  add column void_reason text check (void_reason is null or length(void_reason) <= 200),
  add column voided_by uuid;

-- the "one bill per place and period" rule only counts bills that are still in force
drop index public.utility_bills_once;
create unique index utility_bills_once on public.utility_bills
  (building_id, coalesce(room_id, '00000000-0000-0000-0000-000000000000'::uuid), kind, period_start, period_end)
  where voided_at is null;

create or replace function public.void_utility_bill(p_bill uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  b public.utility_bills;
  v_reason text := trim(coalesce(p_reason, ''));
  v_paid integer;
  x record;
  v_open numeric;
begin
  select * into b from public.utility_bills where id = p_bill for update;
  if not found then raise exception 'Bill not found' using errcode = '23503'; end if;
  if not public.has_permission(b.organization_id, 'fees.manage') or not public.can_access_building(b.building_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if b.voided_at is not null then raise exception 'This bill is already cancelled' using errcode = '23514'; end if;
  if v_reason = '' or length(v_reason) > 200 then raise exception 'Give a reason (200 characters at most)' using errcode = '23514'; end if;

  -- somebody has already paid towards it: the payment has to be reversed first (money rows are never silently undone)
  select count(distinct d.resident_id) into v_paid
    from public.utility_bill_shares s
    join public.fee_dues d on d.assignment_id = s.assignment_id
    join public.payment_allocations pa on pa.due_id = d.id
    join public.payments p on p.id = pa.payment_id and p.reversed_at is null
   where s.bill_id = b.id;
  if v_paid > 0 then
    raise exception '% resident% already paid towards this bill. Reverse those payments first, then cancel the bill.',
      v_paid, case when v_paid = 1 then ' has' else 's have' end using errcode = '23514';
  end if;

  -- waive what is still owed and stop the charge from continuing
  for x in
    select d.id as due_id, d.resident_id, d.building_id, d.organization_id, s.assignment_id
      from public.utility_bill_shares s join public.fee_dues d on d.assignment_id = s.assignment_id
     where s.bill_id = b.id
  loop
    v_open := public._due_outstanding(x.due_id);
    if v_open > 0 then
      insert into public.fee_adjustments (organization_id, building_id, resident_id, due_id, kind, amount, reason)
        values (x.organization_id, x.building_id, x.resident_id, x.due_id, 'waiver', v_open, 'Utility bill cancelled: ' || v_reason);
    end if;
  end loop;
  update public.resident_fee_assignments set status = 'ended', ended_on = current_date
   where id in (select assignment_id from public.utility_bill_shares where bill_id = b.id) and status = 'active';

  update public.utility_bills set voided_at = now(), void_reason = v_reason, voided_by = auth.uid() where id = b.id;
  insert into public.audit_logs (organization_id, table_name, row_id, action, old_data)
    values (b.organization_id, 'utility_bills', b.id, 'VOID', to_jsonb(b));
end $$;
revoke execute on function public.void_utility_bill(uuid, text) from public, anon;
grant execute on function public.void_utility_bill(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5) Delete an enquiry entered by mistake
-- ---------------------------------------------------------------------------
create or replace function public.delete_enquiry(p_enquiry uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare e public.enquiries;
begin
  select * into e from public.enquiries where id = p_enquiry for update;
  if not found then raise exception 'Enquiry not found' using errcode = '23503'; end if;
  perform public._enquiry_access(e.organization_id, e.building_id);
  if e.status = 'joined' then
    raise exception 'This person became a resident, so the enquiry is kept as the record of how they joined' using errcode = '23514';
  end if;
  insert into public.audit_logs (organization_id, table_name, row_id, action, old_data)
    values (e.organization_id, 'enquiries', e.id, 'DELETE', to_jsonb(e));
  delete from public.enquiries where id = e.id;
end $$;
revoke execute on function public.delete_enquiry(uuid) from public, anon;
grant execute on function public.delete_enquiry(uuid) to authenticated;

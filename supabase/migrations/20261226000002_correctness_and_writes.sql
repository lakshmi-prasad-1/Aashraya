-- Correctness fixes and write reductions found in the full review (see docs/IMPROVEMENT-PLAN.md).

-- ===========================================================================
-- 1. Fees
-- ===========================================================================
-- 1a. "Once" on a recurring plan was ignored (null meant "use the plan's period"). 0 now means "one-time".
-- 1b. _generate_dues can start at term number p_skip, so renewals keep the ORIGINAL start day
--     (a fee that started on the 31st no longer drifts to the 28th after the first renewal).
drop function if exists public._generate_dues(uuid, date, integer);
create or replace function public._generate_dues(p_assignment uuid, p_from date, p_terms integer, p_skip integer default 0)
returns void language plpgsql security definer set search_path = '' as $$
declare
  a public.resident_fee_assignments;
  i integer;
  ps date;
  pe date;
  v_label text;
begin
  select * into a from public.resident_fee_assignments where id = p_assignment;
  for i in p_skip .. p_skip + p_terms - 1 loop
    if a.period_months is null then
      ps := p_from;
      pe := null;
      v_label := a.label;
    else
      ps := (p_from + make_interval(months => i * a.period_months))::date;
      pe := (p_from + make_interval(months => (i + 1) * a.period_months))::date - 1;
      v_label := a.label || case when a.period_months = 1
        then ' - ' || to_char(ps, 'Mon YYYY')
        else ' (' || to_char(ps, 'DD Mon YYYY') || ' to ' || to_char(pe, 'DD Mon YYYY') || ')' end;
    end if;
    insert into public.fee_dues (organization_id, building_id, resident_id, assignment_id, label,
                                 period_start, period_end, due_date, amount)
      values (a.organization_id, a.building_id, a.resident_id, a.id, v_label,
              ps, pe, ps + a.due_offset_days, a.amount);
  end loop;
end $$;
revoke execute on function public._generate_dues(uuid, date, integer, integer) from public, anon, authenticated;

create or replace function public.assign_fee(
  p_resident uuid, p_plan uuid, p_label text, p_amount numeric, p_period_months integer,
  p_start date, p_terms integer, p_due_offset_days integer default 0)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  r public.residents;
  plan public.fee_plans;
  v_label text;
  v_amount numeric;
  v_period integer;
  v_service text := 'other';
  v_id uuid;
  v_terms integer;
begin
  select * into r from public.residents where id = p_resident for update;
  if not found then raise exception 'Resident not found' using errcode = '23503'; end if;
  if not public.has_permission(r.organization_id, 'fees.manage') or not public.can_access_building(r.building_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if r.status <> 'active' then raise exception 'This resident has already left' using errcode = '23514'; end if;

  if p_plan is not null then
    select * into plan from public.fee_plans
      where id = p_plan and organization_id = r.organization_id and archived_at is null
        and (building_id is null or building_id = r.building_id);
    if not found then raise exception 'That fee plan is not available for this resident' using errcode = '23514'; end if;
    v_label := coalesce(nullif(trim(p_label), ''), plan.name);
    v_amount := coalesce(p_amount, plan.amount);
    -- null = use the plan's period, 0 = charge once
    v_period := case when p_period_months = 0 then null else coalesce(p_period_months, plan.period_months) end;
    v_service := plan.service;
  else
    v_label := trim(coalesce(p_label, ''));
    v_amount := p_amount;
    v_period := nullif(p_period_months, 0);
  end if;

  if v_label = '' then raise exception 'Give the fee a name' using errcode = '23514'; end if;
  if v_amount is null or v_amount <= 0 then raise exception 'The amount must be more than 0' using errcode = '23514'; end if;
  v_terms := case when v_period is null then 1 else coalesce(p_terms, 1) end;
  if v_terms < 1 or v_terms > 60 then raise exception 'Choose between 1 and 60 terms' using errcode = '23514'; end if;

  insert into public.resident_fee_assignments
      (organization_id, building_id, resident_id, plan_id, label, service, amount, period_months, start_date, due_offset_days)
    values (r.organization_id, r.building_id, r.id, p_plan, v_label, v_service, round(v_amount, 2), v_period,
            p_start, coalesce(p_due_offset_days, 0))
    returning id into v_id;

  perform public._generate_dues(v_id, p_start, v_terms);
  perform public._apply_credit(r.id);
  return v_id;
end $$;

create or replace function public.renew_assignment(p_assignment uuid, p_terms integer)
returns void language plpgsql security definer set search_path = '' as $$
declare
  a public.resident_fee_assignments;
  r public.residents;
  v_count integer;
begin
  select * into a from public.resident_fee_assignments where id = p_assignment for update;
  if not found then raise exception 'Fee not found' using errcode = '23503'; end if;
  select * into r from public.residents where id = a.resident_id for update;
  if not public.has_permission(a.organization_id, 'fees.manage') or not public.can_access_building(a.building_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if a.status <> 'active' or r.status <> 'active' then raise exception 'This fee has ended' using errcode = '23514'; end if;
  if a.period_months is null then raise exception 'A one-time fee cannot be renewed' using errcode = '23514'; end if;
  if p_terms < 1 or p_terms > 60 then raise exception 'Choose between 1 and 60 terms' using errcode = '23514'; end if;

  select count(*) into v_count from public.fee_dues where assignment_id = a.id;
  -- terms are always counted from the original start date
  perform public._generate_dues(a.id, a.start_date, p_terms, v_count);
  perform public._apply_credit(a.resident_id);
end $$;

-- ===========================================================================
-- 2. Credit: re-apply after a reversal / after paying selected dues; loop over open dues only
-- ===========================================================================
create or replace function public._apply_credit(p_resident uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  p record;
  d record;
  v_free numeric;
  v_take numeric;
begin
  for p in
    select pay.id, pay.building_id, pay.organization_id, pay.amount,
           pay.amount - coalesce((select sum(a.amount) from public.payment_allocations a where a.payment_id = pay.id), 0) as free
    from public.payments pay
    where pay.resident_id = p_resident and pay.reversed_at is null
    order by pay.paid_on, pay.created_at
  loop
    v_free := p.free;
    continue when v_free <= 0;
    for d in
      select fd.id, b.outstanding
      from public.fee_dues fd
      join public.due_balances b on b.due_id = fd.id
      where fd.resident_id = p_resident and b.outstanding > 0
      order by fd.due_date, fd.created_at
    loop
      v_take := least(d.outstanding, v_free);
      insert into public.payment_allocations (organization_id, building_id, payment_id, due_id, amount)
        values (p.organization_id, p.building_id, p.id, d.id, v_take);
      v_free := v_free - v_take;
      exit when v_free <= 0;
    end loop;
  end loop;
end $$;

create or replace function public.reverse_payment(p_payment uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  pay public.payments;
begin
  select * into pay from public.payments where id = p_payment for update;
  if not found then raise exception 'Payment not found' using errcode = '23503'; end if;
  perform 1 from public.residents where id = pay.resident_id for update;
  if not public.has_permission(pay.organization_id, 'payments.reverse') or not public.can_access_building(pay.building_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if pay.reversed_at is not null then raise exception 'This payment was already reversed' using errcode = '23514'; end if;
  if length(trim(coalesce(p_reason, ''))) = 0 then raise exception 'Give a reason for the reversal' using errcode = '23514'; end if;

  update public.payments set reversed_at = now(), reversed_by = auth.uid(), reverse_reason = trim(p_reason)
    where id = p_payment;
  -- money that was sitting as advance credit now covers the dues this payment used to cover
  perform public._apply_credit(pay.resident_id);
end $$;

create or replace function public.record_payment(
  p_resident uuid, p_amount numeric, p_method text, p_reference text, p_paid_on date,
  p_note text, p_idempotency uuid, p_due_ids uuid[] default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  r public.residents;
  v_id uuid;
  v_receipt text;
  v_due uuid;
  v_dd public.fee_dues;
  v_free numeric;
  v_out numeric;
  v_take numeric;
begin
  select * into r from public.residents where id = p_resident for update;   -- serializes all money work per resident
  if not found then raise exception 'Resident not found' using errcode = '23503'; end if;
  if not public.has_permission(r.organization_id, 'payments.record') or not public.can_access_building(r.building_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;

  if p_idempotency is not null then
    select id into v_id from public.payments where organization_id = r.organization_id and idempotency_key = p_idempotency;
    if found then return v_id; end if;   -- a double click / retry returns the same payment
  end if;

  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then
    raise exception 'Enter an amount above 0 with at most 2 decimals' using errcode = '23514';
  end if;
  if p_paid_on is null or p_paid_on > current_date + 1 then
    raise exception 'The payment date cannot be in the future' using errcode = '23514';
  end if;

  v_receipt := 'R-' || lpad(public.next_sequence(r.organization_id, 'receipt')::text, 6, '0');
  insert into public.payments (organization_id, building_id, resident_id, amount, method, reference, paid_on, note,
                               receipt_no, idempotency_key)
    values (r.organization_id, r.building_id, r.id, p_amount, p_method, nullif(trim(coalesce(p_reference, '')), ''),
            p_paid_on, nullif(trim(coalesce(p_note, '')), ''), v_receipt, p_idempotency)
    returning id into v_id;

  if p_due_ids is not null and cardinality(p_due_ids) > 0 then
    v_free := p_amount;
    foreach v_due in array p_due_ids loop
      exit when v_free <= 0;
      select * into v_dd from public.fee_dues where id = v_due and resident_id = r.id;
      if not found then raise exception 'A selected due does not belong to this resident' using errcode = '23514'; end if;
      v_out := public._due_outstanding(v_due);
      v_take := least(v_out, v_free);
      if v_take > 0 then
        insert into public.payment_allocations (organization_id, building_id, payment_id, due_id, amount)
          values (r.organization_id, r.building_id, v_id, v_due, v_take);
        v_free := v_free - v_take;
      end if;
    end loop;
    -- anything left over after the selected dues goes to the oldest open dues instead of sitting unused
    if v_free > 0 then perform public._apply_credit(r.id); end if;
  else
    perform public._apply_credit(r.id);
  end if;

  return v_id;
end $$;

-- ===========================================================================
-- 3. Sequences: one statement instead of two
-- ===========================================================================
create or replace function public.next_sequence(p_org uuid, p_key text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v bigint;
begin
  insert into public.document_sequences as s (organization_id, key, next_value) values (p_org, p_key, 2)
    on conflict (organization_id, key) do update set next_value = s.next_value + 1
    returning s.next_value - 1 into v;
  return v;
end $$;

-- ===========================================================================
-- 4. Audit log: stop writing rows nobody can read, and skip no-op updates
-- ===========================================================================
-- fee_dues and payment_allocations are side effects of an assignment / payment (already logged). The Activity page never
-- lists them, but every fee assignment wrote one row per month and every payment one row per due.
-- Existing audit rows are kept (the audit trail is never rewritten).
drop trigger if exists audit_fee_dues on public.fee_dues;
drop trigger if exists audit_payment_allocations on public.payment_allocations;

create or replace function public.log_audit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_row jsonb := to_jsonb(case when tg_op = 'DELETE' then old else new end);
begin
  -- an update that changes nothing except updated_at is not worth a row
  if tg_op = 'UPDATE' and (to_jsonb(new) - 'updated_at') = (to_jsonb(old) - 'updated_at') then
    return null;
  end if;
  insert into public.audit_logs (organization_id, table_name, row_id, action, old_data, new_data)
  values ((v_row->>'organization_id')::uuid, tg_table_name, (v_row->>'id')::uuid, tg_op,
          case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
          case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end);
  return null;
end $$;

-- ===========================================================================
-- 5. Login lock-out: failures expire (a real sliding window), old rows are pruned
-- ===========================================================================
create or replace function public.login_record_failure(p_login text, p_max integer default 5, p_minutes integer default 15)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare v_key text := lower(trim(p_login)); v_fails integer; v_lock timestamptz;
begin
  if length(v_key) = 0 or length(v_key) > 200 then return null; end if;
  insert into public.login_throttle (login_key, fails) values (v_key, 1)
  on conflict (login_key) do update set
    fails = case
      when public.login_throttle.locked_until is not null and public.login_throttle.locked_until <= now() then 1
      when public.login_throttle.updated_at < now() - make_interval(mins => greatest(p_minutes, 1)) then 1
      else public.login_throttle.fails + 1 end,
    updated_at = now()
  returning fails into v_fails;
  if v_fails >= greatest(p_max, 1) then
    v_lock := now() + make_interval(mins => greatest(p_minutes, 1));
    update public.login_throttle set locked_until = v_lock, fails = 0 where login_key = v_key;
  end if;
  return v_lock;
end $$;

-- Daily housekeeping, called by /api/cron/daily with the service key.
create or replace function public.prune_housekeeping()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_throttle int; v_notes int;
begin
  delete from public.login_throttle
   where updated_at < now() - interval '1 day' and (locked_until is null or locked_until < now());
  get diagnostics v_throttle = row_count;
  delete from public.notifications where read_at is not null and read_at < now() - interval '60 days';
  get diagnostics v_notes = row_count;
  return jsonb_build_object('login_throttle', v_throttle, 'notifications', v_notes);
end $$;
revoke execute on function public.prune_housekeeping() from public, anon, authenticated;
grant execute on function public.prune_housekeeping() to service_role;

-- A password reset must end the old sessions (a lost phone, a leaked password).
create or replace function public.revoke_user_sessions(p_user uuid)
returns void language sql security definer set search_path = '' as $$
  delete from auth.sessions where user_id = p_user;
$$;
revoke execute on function public.revoke_user_sessions(uuid) from public, anon, authenticated;
grant execute on function public.revoke_user_sessions(uuid) to service_role;

-- ===========================================================================
-- 6. Notifications
-- ===========================================================================
-- Links are stored relative to the organization ("/requests"); the page adds "/o/<slug>".
create or replace function public.resident_request_bed_change(p_preferred_room text, p_reason text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  rl public.resident_logins;
  v_id uuid;
begin
  rl := public._my_resident_login();
  if not exists (
    select 1 from public.resident_portal_permissions p
     where p.organization_id = rl.organization_id and p.field_key = 'section:bed_changes' and p.visible
  ) then
    raise exception 'Room-change requests are disabled for the resident portal' using errcode = '42501';
  end if;
  if length(trim(coalesce(p_reason, ''))) = 0 or length(trim(p_reason)) > 1000 then
    raise exception 'Add a reason (up to 1000 characters)' using errcode = '22023';
  end if;
  if length(trim(coalesce(p_preferred_room, ''))) > 100 then
    raise exception 'Room preference must be 100 characters or fewer' using errcode = '22023';
  end if;
  if exists (select 1 from public.resident_bed_change_requests r where r.resident_id = rl.resident_id and r.status = 'pending') then
    raise exception 'You already have a pending room-change request' using errcode = '23514';
  end if;

  begin
    insert into public.resident_bed_change_requests (organization_id, building_id, resident_id, preferred_room, reason)
    values (rl.organization_id, rl.building_id, rl.resident_id, nullif(trim(coalesce(p_preferred_room, '')), ''), trim(p_reason))
    returning id into v_id;
  exception when unique_violation then
    raise exception 'You already have a pending room-change request' using errcode = '23514';
  end;

  perform public._notify_members(rl.organization_id, rl.building_id, 'residents.manage', 'bed_change_request',
    'Resident requested a room change', trim(p_reason), '/requests', null, auth.uid());
  return v_id;
end $$;

update public.notifications set link = regexp_replace(link, '^/o/[^/]+', '') where link ~ '^/o/[^/]+/';

-- Two pending requests for one resident (double click) can no longer exist.
create unique index if not exists resident_bed_change_requests_one_pending
  on public.resident_bed_change_requests (resident_id) where status = 'pending';

-- "Mark all read" now only touches the organization on screen (the unread badge counts one organization).
drop function if exists public.mark_notifications_read(uuid[]);
create or replace function public.mark_notifications_read(p_ids uuid[] default null, p_org uuid default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  update public.notifications set read_at = now()
   where recipient = auth.uid() and read_at is null
     and (p_ids is null or id = any (p_ids))
     and (p_org is null or organization_id = p_org);
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.mark_notifications_read(uuid[], uuid) from public, anon;
grant execute on function public.mark_notifications_read(uuid[], uuid) to authenticated;

-- ===========================================================================
-- 7. Bulk import: one summary notification instead of one per row per manager
-- ===========================================================================
create or replace function public.notify_new_resident()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(current_setting('app.bulk_import', true), '') = 'on' then return new; end if;
  perform public._notify_members(new.organization_id, new.building_id, 'residents.manage', 'resident_new',
    'New resident: ' || new.full_name, new.code, '/residents/' || new.id, null, auth.uid());
  return new;
end $$;

create or replace function public._notify_import(p_org uuid, p_building uuid, p_count integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.has_permission(p_org, 'residents.manage') then return; end if;
  perform public._notify_members(p_org, p_building, 'residents.manage', 'resident_new',
    p_count || ' residents imported', null, '/residents', null, auth.uid());
end $$;
revoke execute on function public._notify_import(uuid, uuid, integer) from public, anon;
grant execute on function public._notify_import(uuid, uuid, integer) to authenticated;

create or replace function public.import_residents(p_building uuid, p_key uuid, p_rows jsonb)
returns integer language plpgsql set search_path = '' as $$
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

  perform set_config('app.bulk_import', 'on', true);   -- per-row "new resident" notifications are replaced by one summary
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
  perform set_config('app.bulk_import', 'off', true);
  perform public._notify_import(v_org, p_building, v_i);

  return v_i;
end $$;

-- ===========================================================================
-- 8. Access: owners are protected, roles cannot grant more than the editor holds
-- ===========================================================================
create or replace function public.guard_owner_membership()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_org uuid := coalesce(new.organization_id, old.organization_id);
begin
  -- server-side account management (no signed-in user) is checked in the application
  if auth.uid() is null or public.is_platform_admin() or public.is_org_owner(v_org) then
    return coalesce(new, old);
  end if;
  if (tg_op in ('UPDATE', 'DELETE') and exists (select 1 from public.roles r where r.id = old.role_id and r.is_owner))
     or (tg_op in ('INSERT', 'UPDATE') and exists (select 1 from public.roles r where r.id = new.role_id and r.is_owner)) then
    raise exception 'Only an owner can change an owner' using errcode = '42501';
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists org_members_guard_owner on public.org_members;
create trigger org_members_guard_owner before insert or update or delete on public.org_members
  for each row execute function public.guard_owner_membership();

create or replace function public.set_role_permissions(p_role uuid, p_keys text[])
returns void language plpgsql security definer set search_path = '' as $$
declare r public.roles; v_mine text[];
begin
  select * into r from public.roles where id = p_role for update;
  if not found then raise exception 'Role not found' using errcode = '23503'; end if;
  if not public.has_permission(r.organization_id, 'roles.manage') then raise exception 'Not allowed' using errcode = '42501'; end if;
  if r.is_owner then raise exception 'The Owner role always has full access and cannot be changed' using errcode = '23514'; end if;
  if not (public.is_platform_admin() or public.is_org_owner(r.organization_id)) then
    v_mine := public.my_permissions(r.organization_id);
    if exists (select 1 from unnest(coalesce(p_keys, '{}')) k where not (k = any (v_mine))) then
      raise exception 'You cannot give a role a permission you do not have yourself' using errcode = '42501';
    end if;
  end if;
  delete from public.role_permissions where role_id = p_role;
  insert into public.role_permissions (organization_id, role_id, permission_key)
    select r.organization_id, p_role, k from (select distinct unnest(coalesce(p_keys, '{}')) as k) s
     where exists (select 1 from public.permissions p where p.key = s.k);
end $$;

create or replace function public.create_custom_role(p_org uuid, p_name text, p_keys text[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_name text := trim(coalesce(p_name, '')); v_mine text[];
begin
  if not public.has_permission(p_org, 'roles.manage') then raise exception 'Not allowed' using errcode = '42501'; end if;
  if length(v_name) = 0 or length(v_name) > 40 then raise exception 'Give the role a name of up to 40 characters' using errcode = '23514'; end if;
  if exists (select 1 from public.roles where organization_id = p_org and lower(name) = lower(v_name)) then
    raise exception 'A role with that name already exists' using errcode = '23505';
  end if;
  if not (public.is_platform_admin() or public.is_org_owner(p_org)) then
    v_mine := public.my_permissions(p_org);
    if exists (select 1 from unnest(coalesce(p_keys, '{}')) k where not (k = any (v_mine))) then
      raise exception 'You cannot give a role a permission you do not have yourself' using errcode = '42501';
    end if;
  end if;
  insert into public.roles (organization_id, name) values (p_org, v_name) returning id into v_id;
  insert into public.role_permissions (organization_id, role_id, permission_key)
    select p_org, v_id, k from (select distinct unnest(coalesce(p_keys, '{}')) as k) s
     where exists (select 1 from public.permissions p where p.key = s.k);
  return v_id;
end $$;

-- ===========================================================================
-- 9. Integrity
-- ===========================================================================
-- Fee plan names only have to be unique within one building (or among the all-building plans).
drop index if exists public.fee_plans_unique_name;
create unique index fee_plans_unique_name on public.fee_plans
  (organization_id, coalesce(building_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name)) where archived_at is null;

alter table public.residents alter column code set not null;
alter table public.residents add constraint residents_left_consistent check ((status = 'left') = (left_on is not null));
alter table public.fee_dues add constraint fee_dues_period_order check (period_end is null or period_end >= period_start);

-- A bed cannot be archived while someone is being checked into it.
create or replace function public.guard_stay_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_bed public.beds;
  v_res public.residents;
  v_stay boolean;
begin
  select * into v_bed from public.beds where id = new.bed_id for share;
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

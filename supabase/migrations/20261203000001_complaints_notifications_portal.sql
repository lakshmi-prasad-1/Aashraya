-- Phase 8: complaints and maintenance, in-app notifications, resident portal.
--
-- Design rules (same as the money tables):
--   * Complaints and their timeline are written ONLY through functions that check permission and building access.
--   * The timeline (complaint_events) is append-only; nothing can edit or delete a row.
--   * Residents who get a login are NOT organization members. They have no building access and no role, so every
--     existing row level security rule already hides everything from them. They can only call the small set of
--     "my_*" functions below, which return data for their own resident record and nothing else.

-- ===========================================================================
-- Complaints
-- ===========================================================================
create table public.complaints (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  building_id uuid not null,
  complaint_no text not null,
  resident_id uuid,
  room_id uuid,
  area_id uuid,
  category text not null check (category in ('plumbing', 'electrical', 'cleaning', 'food', 'internet', 'furniture', 'noise', 'security', 'other')),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  title text not null check (length(trim(title)) > 0 and length(title) <= 120),
  description text check (length(description) <= 2000),
  status text not null default 'open' check (status in ('open', 'assigned', 'in_progress', 'resolved', 'closed')),
  assigned_staff_id uuid,
  cost numeric(12, 2) check (cost >= 0),
  raised_by uuid default auth.uid(),
  raised_via text not null default 'staff' check (raised_via in ('staff', 'resident')),
  resolved_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (num_nonnulls(room_id, area_id) <= 1),
  foreign key (organization_id, building_id) references public.buildings (organization_id, id) on delete cascade,
  foreign key (resident_id, building_id) references public.residents (id, building_id) on delete cascade,
  foreign key (room_id, building_id) references public.rooms (id, building_id) on delete cascade,
  foreign key (area_id, building_id) references public.areas (id, building_id) on delete cascade,
  foreign key (organization_id, assigned_staff_id) references public.staff (organization_id, id),
  unique (organization_id, id),
  unique (id, building_id),
  unique (organization_id, complaint_no)
);
create index complaints_org_status_idx on public.complaints (organization_id, status, created_at desc);
create index complaints_resident_idx on public.complaints (resident_id) where resident_id is not null;
create trigger complaints_updated_at before update on public.complaints
  for each row execute function public.set_updated_at();

create table public.complaint_events (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  building_id uuid not null,
  complaint_id uuid not null,
  kind text not null check (kind in ('created', 'status', 'assigned', 'comment', 'cost')),
  from_status text,
  to_status text,
  staff_id uuid,
  amount numeric(12, 2),
  note text,
  actor uuid default auth.uid(),
  created_at timestamptz not null default now(),
  foreign key (complaint_id, building_id) references public.complaints (id, building_id) on delete cascade
);
create index complaint_events_idx on public.complaint_events (complaint_id, id);
create trigger complaint_events_no_update before update on public.complaint_events
  for each row execute function public.forbid_update();

-- Only these functions may change a complaint: block direct edits that skip the timeline.
create or replace function public.guard_complaint_update()
returns trigger language plpgsql as $$
begin
  if coalesce(current_setting('app.complaint_fn', true), '') <> 'on' and auth.uid() is not null then
    raise exception 'Complaints can only be changed through the complaint actions.' using errcode = '42501';
  end if;
  if new.organization_id <> old.organization_id or new.building_id <> old.building_id
     or new.complaint_no <> old.complaint_no or new.created_at <> old.created_at then
    raise exception 'That part of a complaint cannot be changed' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger complaints_guard_update before update on public.complaints
  for each row execute function public.guard_complaint_update();

-- ===========================================================================
-- Notifications (in-app)
-- ===========================================================================
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  recipient uuid not null references public.profiles (id) on delete cascade,
  kind text not null,
  title text not null,
  body text,
  link text,
  dedupe_key text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index notifications_dedupe on public.notifications (recipient, dedupe_key) where dedupe_key is not null;
create index notifications_recipient_idx on public.notifications (recipient, created_at desc);

-- Sends one notification to everyone who holds `p_perm` and can see `p_building` (owners see every building).
create or replace function public._notify_members(
  p_org uuid, p_building uuid, p_perm text, p_kind text, p_title text, p_body text, p_link text, p_dedupe text, p_exclude uuid
) returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.notifications (organization_id, recipient, kind, title, body, link, dedupe_key)
  select distinct p_org, m.profile_id, p_kind, p_title, p_body, p_link, p_dedupe
  from public.org_members m
  join public.roles r on r.id = m.role_id
  join public.role_permissions rp on rp.role_id = m.role_id and rp.permission_key = p_perm
  join public.profiles pr on pr.id = m.profile_id and pr.status = 'active'
  where m.organization_id = p_org and m.status = 'active'
    and (p_exclude is null or m.profile_id <> p_exclude)
    and (r.is_owner or p_building is null or exists (
      select 1 from public.building_access ba where ba.member_id = m.id and ba.building_id = p_building))
  on conflict do nothing;
end $$;
revoke execute on function public._notify_members(uuid, uuid, text, text, text, text, text, text, uuid) from public, anon, authenticated;

-- ===========================================================================
-- Complaint functions
-- ===========================================================================
create or replace function public._complaint_for_update(p_id uuid)
returns public.complaints language plpgsql security definer set search_path = '' as $$
declare c public.complaints;
begin
  select * into c from public.complaints where id = p_id for update;
  if not found then raise exception 'Complaint not found' using errcode = '23503'; end if;
  if not public.has_permission(c.organization_id, 'complaints.manage') or not public.can_access_building(c.building_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return c;
end $$;
revoke execute on function public._complaint_for_update(uuid) from public, anon, authenticated;

create or replace function public.create_complaint(
  p_building uuid, p_title text, p_description text, p_category text, p_priority text,
  p_resident uuid default null, p_room uuid default null, p_area uuid default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_org uuid; v_id uuid; v_no text;
begin
  select organization_id into v_org from public.buildings where id = p_building and archived_at is null;
  if v_org is null then raise exception 'Building not found' using errcode = '23503'; end if;
  if not public.has_permission(v_org, 'complaints.manage') or not public.can_access_building(p_building) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  v_no := 'C-' || lpad(public.next_sequence(v_org, 'complaint')::text, 5, '0');
  perform set_config('app.complaint_fn', 'on', true);
  insert into public.complaints (organization_id, building_id, complaint_no, resident_id, room_id, area_id, category, priority, title, description)
    values (v_org, p_building, v_no, p_resident, p_room, p_area, p_category, coalesce(p_priority, 'normal'), trim(p_title), nullif(trim(coalesce(p_description, '')), ''))
    returning id into v_id;
  insert into public.complaint_events (organization_id, building_id, complaint_id, kind, to_status, note)
    values (v_org, p_building, v_id, 'created', 'open', nullif(trim(coalesce(p_description, '')), ''));
  perform public._notify_members(v_org, p_building, 'complaints.manage', 'complaint_new',
    'New complaint ' || v_no, trim(p_title), '/complaints/' || v_id, null, auth.uid());
  return v_id;
end $$;

create or replace function public.set_complaint_status(p_complaint uuid, p_status text, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.complaints; ok boolean;
begin
  c := public._complaint_for_update(p_complaint);
  if p_status = c.status then raise exception 'The complaint is already %', replace(c.status, '_', ' ') using errcode = '23514'; end if;
  ok := case c.status
    when 'open' then p_status in ('in_progress', 'resolved', 'closed')
    when 'assigned' then p_status in ('in_progress', 'resolved', 'closed', 'open')
    when 'in_progress' then p_status in ('resolved', 'open')
    when 'resolved' then p_status in ('closed', 'in_progress')
    when 'closed' then p_status = 'open'
    else false end;
  if not ok then
    raise exception 'A % complaint cannot move to %', replace(c.status, '_', ' '), replace(p_status, '_', ' ') using errcode = '23514';
  end if;
  -- reopening needs a reason
  if (c.status in ('resolved', 'closed') and p_status in ('open', 'in_progress')) and length(trim(coalesce(p_note, ''))) = 0 then
    raise exception 'Give a reason for reopening this complaint' using errcode = '23514';
  end if;
  perform set_config('app.complaint_fn', 'on', true);
  update public.complaints set
    status = p_status,
    resolved_at = case when p_status = 'resolved' then now() when p_status in ('open', 'in_progress') then null else resolved_at end,
    closed_at = case when p_status = 'closed' then now() else null end
  where id = c.id;
  insert into public.complaint_events (organization_id, building_id, complaint_id, kind, from_status, to_status, note)
    values (c.organization_id, c.building_id, c.id, 'status', c.status, p_status, nullif(trim(coalesce(p_note, '')), ''));
end $$;

create or replace function public.assign_complaint(p_complaint uuid, p_staff uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.complaints; s public.staff; v_status text;
begin
  c := public._complaint_for_update(p_complaint);
  if c.status in ('resolved', 'closed') then
    raise exception 'Reopen the complaint before assigning it' using errcode = '23514';
  end if;
  if p_staff is not null then
    select * into s from public.staff where id = p_staff and organization_id = c.organization_id and status = 'active';
    if not found then raise exception 'That staff member is not available' using errcode = '23514'; end if;
  end if;
  v_status := case when p_staff is null and c.status = 'assigned' then 'open'
                   when p_staff is not null and c.status = 'open' then 'assigned'
                   else c.status end;
  perform set_config('app.complaint_fn', 'on', true);
  update public.complaints set assigned_staff_id = p_staff, status = v_status where id = c.id;
  insert into public.complaint_events (organization_id, building_id, complaint_id, kind, from_status, to_status, staff_id)
    values (c.organization_id, c.building_id, c.id, 'assigned', c.status, v_status, p_staff);
  if s.profile_id is not null and s.profile_id <> auth.uid() then
    insert into public.notifications (organization_id, recipient, kind, title, body, link, dedupe_key)
      values (c.organization_id, s.profile_id, 'complaint_assigned', 'Complaint ' || c.complaint_no || ' assigned to you', c.title,
              '/complaints/' || c.id, 'assign:' || c.id || ':' || extract(epoch from now())::bigint)
      on conflict do nothing;
  end if;
end $$;

create or replace function public.add_complaint_comment(p_complaint uuid, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.complaints;
begin
  c := public._complaint_for_update(p_complaint);
  if length(trim(coalesce(p_note, ''))) = 0 then raise exception 'Write a note first' using errcode = '23514'; end if;
  if length(p_note) > 1000 then raise exception 'Keep the note under 1000 characters' using errcode = '23514'; end if;
  insert into public.complaint_events (organization_id, building_id, complaint_id, kind, note)
    values (c.organization_id, c.building_id, c.id, 'comment', trim(p_note));
end $$;

create or replace function public.set_complaint_cost(p_complaint uuid, p_amount numeric, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.complaints;
begin
  c := public._complaint_for_update(p_complaint);
  if p_amount is null or p_amount < 0 then raise exception 'Enter the cost (0 or more)' using errcode = '23514'; end if;
  if c.status = 'closed' then raise exception 'Reopen the complaint before changing its cost' using errcode = '23514'; end if;
  perform set_config('app.complaint_fn', 'on', true);
  update public.complaints set cost = p_amount where id = c.id;
  insert into public.complaint_events (organization_id, building_id, complaint_id, kind, amount, note)
    values (c.organization_id, c.building_id, c.id, 'cost', p_amount, nullif(trim(coalesce(p_note, '')), ''));
end $$;

grant execute on function public.create_complaint(uuid, text, text, text, text, uuid, uuid, uuid) to authenticated;
grant execute on function public.set_complaint_status(uuid, text, text) to authenticated;
grant execute on function public.assign_complaint(uuid, uuid) to authenticated;
grant execute on function public.add_complaint_comment(uuid, text) to authenticated;
grant execute on function public.set_complaint_cost(uuid, numeric, text) to authenticated;
revoke execute on function public.create_complaint(uuid, text, text, text, text, uuid, uuid, uuid) from public, anon;
revoke execute on function public.set_complaint_status(uuid, text, text) from public, anon;
revoke execute on function public.assign_complaint(uuid, uuid) from public, anon;
revoke execute on function public.add_complaint_comment(uuid, text) from public, anon;
revoke execute on function public.set_complaint_cost(uuid, numeric, text) from public, anon;

-- ===========================================================================
-- Notification functions
-- ===========================================================================
create or replace function public.mark_notifications_read(p_ids uuid[] default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  update public.notifications set read_at = now()
   where recipient = auth.uid() and read_at is null and (p_ids is null or id = any (p_ids));
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.mark_notifications_read(uuid[]) from public, anon;
grant execute on function public.mark_notifications_read(uuid[]) to authenticated;

-- New resident added -> tell the people who manage residents in that building.
create or replace function public.notify_new_resident()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public._notify_members(new.organization_id, new.building_id, 'residents.manage', 'resident_new',
    'New resident: ' || new.full_name, new.code, '/residents/' || new.id, null, auth.uid());
  return new;
end $$;
create trigger residents_notify_new after insert on public.residents
  for each row execute function public.notify_new_resident();

-- Daily summary of overdue dues. Called by the scheduled job with the service key only. Safe to run twice a day
-- (one notification per person per day).
create or replace function public.generate_overdue_notifications()
returns integer language plpgsql security definer set search_path = '' as $$
declare o record; m record; v_today date; v_n integer := 0; v_cnt integer; v_amt numeric; v_before integer;
begin
  for o in select id, timezone from public.organizations where status = 'active' loop
    v_today := (now() at time zone coalesce(o.timezone, 'Asia/Kolkata'))::date;
    for m in
      select distinct mm.id as member_id, mm.profile_id, r.is_owner
      from public.org_members mm
      join public.roles r on r.id = mm.role_id
      join public.role_permissions rp on rp.role_id = mm.role_id and rp.permission_key = 'fees.view'
      join public.profiles pr on pr.id = mm.profile_id and pr.status = 'active'
      where mm.organization_id = o.id and mm.status = 'active'
    loop
      select count(distinct d.resident_id), coalesce(sum(d.outstanding), 0) into v_cnt, v_amt
      from public.due_balances d
      where d.organization_id = o.id and d.outstanding > 0 and d.due_date < v_today
        and (m.is_owner or exists (select 1 from public.building_access ba where ba.member_id = m.member_id and ba.building_id = d.building_id));
      if v_cnt > 0 then
        select count(*) into v_before from public.notifications where recipient = m.profile_id and dedupe_key = 'overdue:' || v_today;
        insert into public.notifications (organization_id, recipient, kind, title, body, link, dedupe_key)
          values (o.id, m.profile_id, 'overdue_digest', v_cnt || ' resident' || case when v_cnt = 1 then ' has' else 's have' end || ' overdue fees',
                  'Total overdue: ' || to_char(v_amt, 'FM99,99,99,990.00'), '/fees', 'overdue:' || v_today)
          on conflict do nothing;
        if v_before = 0 then v_n := v_n + 1; end if;
      end if;
    end loop;
  end loop;
  return v_n;
end $$;
revoke execute on function public.generate_overdue_notifications() from public, anon, authenticated;

-- ===========================================================================
-- Resident portal
-- ===========================================================================
create table public.resident_logins (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  organization_id uuid not null,
  building_id uuid not null,
  resident_id uuid not null,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  foreign key (resident_id, building_id) references public.residents (id, building_id) on delete cascade,
  unique (resident_id)
);

create or replace function public._my_resident_login()
returns public.resident_logins language plpgsql stable security definer set search_path = '' as $$
declare r public.resident_logins;
begin
  select rl.* into r from public.resident_logins rl
    join public.profiles p on p.id = rl.profile_id and p.status = 'active'
    join public.organizations o on o.id = rl.organization_id and o.status = 'active'
   where rl.profile_id = auth.uid();
  if not found then raise exception 'No resident account' using errcode = '42501'; end if;
  return r;
end $$;
revoke execute on function public._my_resident_login() from public, anon, authenticated;

-- Everything a resident may see, for their own record only.
create or replace function public.my_portal()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare rl public.resident_logins; v jsonb;
begin
  rl := public._my_resident_login();
  select jsonb_build_object(
    'resident', (select jsonb_build_object('name', r.full_name, 'code', r.code, 'phone', r.phone, 'status', r.status, 'join_date', r.join_date,
                   'organization', o.name, 'currency', o.currency, 'building', b.name,
                   'bed', (select 'Room ' || bd.room_label || ' · Bed ' || bd.bed_label from public.bed_directory bd where bd.resident_id = r.id limit 1))
                 from public.residents r join public.buildings b on b.id = r.building_id join public.organizations o on o.id = r.organization_id
                 where r.id = rl.resident_id),
    'balance', (select jsonb_build_object('outstanding', rb.outstanding, 'credit', rb.credit, 'deposit', rb.deposit_balance)
                from public.resident_balances rb where rb.resident_id = rl.resident_id),
    'dues', coalesce((select jsonb_agg(jsonb_build_object('label', d.label, 'due_date', d.due_date, 'amount', d.amount, 'adjustment', d.adjustment,
                        'paid', d.paid, 'outstanding', d.outstanding) order by d.due_date desc)
                      from public.due_balances d where d.resident_id = rl.resident_id), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('receipt_no', p.receipt_no, 'paid_on', p.paid_on, 'amount', p.amount, 'method', p.method,
                           'reversed', p.reversed_at is not null) order by p.paid_on desc, p.created_at desc)
                          from public.payments p where p.resident_id = rl.resident_id), '[]'::jsonb),
    'complaints', coalesce((select jsonb_agg(jsonb_build_object('no', c.complaint_no, 'title', c.title, 'status', c.status, 'category', c.category,
                             'created_at', c.created_at, 'resolved_at', c.resolved_at) order by c.created_at desc)
                            from public.complaints c where c.resident_id = rl.resident_id), '[]'::jsonb)
  ) into v;
  return v;
end $$;

create or replace function public.resident_raise_complaint(p_title text, p_description text, p_category text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare rl public.resident_logins; v_id uuid; v_no text; v_recent integer;
begin
  rl := public._my_resident_login();
  if length(trim(coalesce(p_title, ''))) = 0 then raise exception 'Give your complaint a short title' using errcode = '23514'; end if;
  -- simple flood guard: at most 10 complaints a day
  select count(*) into v_recent from public.complaints where resident_id = rl.resident_id and created_at > now() - interval '1 day';
  if v_recent >= 10 then raise exception 'You have raised many complaints today. Please wait until tomorrow.' using errcode = '23514'; end if;
  v_no := 'C-' || lpad(public.next_sequence(rl.organization_id, 'complaint')::text, 5, '0');
  perform set_config('app.complaint_fn', 'on', true);
  insert into public.complaints (organization_id, building_id, complaint_no, resident_id, category, priority, title, description, raised_by, raised_via)
    values (rl.organization_id, rl.building_id, v_no, rl.resident_id, coalesce(p_category, 'other'), 'normal', trim(p_title),
            nullif(trim(coalesce(p_description, '')), ''), auth.uid(), 'resident')
    returning id into v_id;
  insert into public.complaint_events (organization_id, building_id, complaint_id, kind, to_status, note)
    values (rl.organization_id, rl.building_id, v_id, 'created', 'open', nullif(trim(coalesce(p_description, '')), ''));
  perform public._notify_members(rl.organization_id, rl.building_id, 'complaints.manage', 'complaint_new',
    'New complaint ' || v_no || ' from a resident', trim(p_title), '/complaints/' || v_id, null, null);
  return v_id;
end $$;

revoke execute on function public.my_portal() from public, anon;
revoke execute on function public.resident_raise_complaint(text, text, text) from public, anon;
grant execute on function public.my_portal() to authenticated;
grant execute on function public.resident_raise_complaint(text, text, text) to authenticated;

-- ===========================================================================
-- Row level security and grants
-- ===========================================================================
alter table public.complaints enable row level security;
alter table public.complaint_events enable row level security;
alter table public.notifications enable row level security;
alter table public.resident_logins enable row level security;

create policy complaints_select on public.complaints for select to authenticated using (
  public.has_permission(organization_id, 'complaints.manage') and public.can_access_building(building_id));
create policy complaint_events_select on public.complaint_events for select to authenticated using (
  public.has_permission(organization_id, 'complaints.manage') and public.can_access_building(building_id));
create policy notifications_select on public.notifications for select to authenticated using (recipient = auth.uid());
-- a resident may see that THEY have a login; managers see which of their residents have one
create policy resident_logins_select on public.resident_logins for select to authenticated using (
  profile_id = auth.uid()
  or (public.has_permission(organization_id, 'residents.manage') and public.can_access_building(building_id)));

revoke all on public.complaints, public.complaint_events, public.notifications, public.resident_logins from anon, authenticated;
grant select on public.complaints, public.complaint_events, public.notifications, public.resident_logins to authenticated;

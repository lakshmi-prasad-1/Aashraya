-- Growth features: notice and exit, enquiries and bookings, utility bill splitting, profit by building, owner plans.
--
-- Same rules as the rest of the system: row level security on every table, no anonymous access, writes only through
-- functions that check permission and building access, every definer function has a fixed search_path.

-- ===========================================================================
-- 1. Notice period and exit
-- ===========================================================================
alter table public.residents
  add column notice_on date,
  add column planned_leave_on date,
  add column notice_note text check (notice_note is null or length(notice_note) <= 300),
  add constraint residents_notice_ck check (
    (notice_on is null and planned_leave_on is null and notice_note is null)
    or (notice_on is not null and planned_leave_on is not null and planned_leave_on >= notice_on));
create index residents_vacating_idx on public.residents (organization_id, planned_leave_on)
  where planned_leave_on is not null and status = 'active';

create or replace function public._org_today(p_org uuid)
returns date language sql stable security definer set search_path = '' as $$
  select (now() at time zone coalesce((select o.timezone from public.organizations o where o.id = p_org), 'Asia/Kolkata'))::date;
$$;
revoke execute on function public._org_today(uuid) from public, anon, authenticated;

create or replace function public.give_notice(p_resident uuid, p_leave_on date, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.residents; v_today date;
begin
  select * into r from public.residents where id = p_resident for update;
  if not found then raise exception 'Resident not found' using errcode = '23503'; end if;
  if not public.has_permission(r.organization_id, 'residents.manage') or not public.can_access_building(r.building_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if r.status <> 'active' then raise exception 'This resident has already left' using errcode = '23514'; end if;
  if p_leave_on is null then raise exception 'Choose the date the resident will leave' using errcode = '23514'; end if;
  if p_leave_on < r.join_date then raise exception 'The leaving date cannot be before the joining date' using errcode = '23514'; end if;
  if length(coalesce(p_note, '')) > 300 then raise exception 'Keep the note under 300 characters' using errcode = '23514'; end if;
  v_today := public._org_today(r.organization_id);

  update public.residents
     set notice_on = least(coalesce(r.notice_on, v_today), p_leave_on),
         planned_leave_on = p_leave_on,
         notice_note = nullif(trim(coalesce(p_note, '')), '')
   where id = r.id;

  perform public._notify_members(r.organization_id, r.building_id, 'residents.manage', 'notice',
    'Notice given: ' || r.full_name, 'Leaving on ' || to_char(p_leave_on, 'DD Mon YYYY'),
    '/residents/' || r.id, 'notice:' || r.id || ':' || p_leave_on, auth.uid());
end $$;

create or replace function public.cancel_notice(p_resident uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.residents;
begin
  select * into r from public.residents where id = p_resident for update;
  if not found then raise exception 'Resident not found' using errcode = '23503'; end if;
  if not public.has_permission(r.organization_id, 'residents.manage') or not public.can_access_building(r.building_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  update public.residents set notice_on = null, planned_leave_on = null, notice_note = null where id = r.id;
end $$;

-- Daily job: tells the managers about residents leaving within 3 days, and about leaving dates that have passed
-- without a check-out. One message per resident per leaving date.
create or replace function public.generate_exit_reminders()
returns integer language plpgsql security definer set search_path = '' as $$
declare x record; v_n integer := 0;
begin
  for x in
    select r.id, r.organization_id, r.building_id, r.full_name, r.planned_leave_on,
           public._org_today(r.organization_id) as today
    from public.residents r
    join public.organizations o on o.id = r.organization_id and o.status = 'active'
    where r.status = 'active' and r.planned_leave_on is not null
      and r.planned_leave_on <= public._org_today(r.organization_id) + 3
  loop
    perform public._notify_members(x.organization_id, x.building_id, 'residents.manage', 'exit',
      case when x.planned_leave_on < x.today then 'Leaving date passed: ' || x.full_name else 'Leaving soon: ' || x.full_name end,
      case when x.planned_leave_on < x.today then 'Was due to leave on ' else 'Leaves on ' end || to_char(x.planned_leave_on, 'DD Mon YYYY') || '. Collect dues and check out.',
      '/residents/' || x.id, 'exit:' || x.id || ':' || x.planned_leave_on, null);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
revoke execute on function public.generate_exit_reminders() from public, anon, authenticated;
grant execute on function public.generate_exit_reminders() to service_role;

-- ===========================================================================
-- 2. Enquiries and bookings
-- ===========================================================================
create table public.enquiries (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  building_id uuid,
  name text not null check (length(trim(name)) between 1 and 80),
  phone text check (phone is null or length(phone) <= 20),
  source text not null default 'walk_in' check (source in ('walk_in', 'phone', 'website', 'referral', 'social', 'broker', 'other')),
  status text not null default 'new' check (status in ('new', 'contacted', 'visit_scheduled', 'visited', 'booked', 'joined', 'lost')),
  expected_join_on date,
  visit_on date,
  follow_up_on date,
  budget numeric(12, 2) check (budget is null or budget >= 0),
  token_amount numeric(12, 2) check (token_amount is null or token_amount >= 0),
  notes text check (notes is null or length(notes) <= 1000),
  lost_reason text check (lost_reason is null or length(lost_reason) <= 200),
  resident_id uuid references public.residents (id) on delete set null,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (organization_id, building_id) references public.buildings (organization_id, id) on delete cascade
);
create index enquiries_org_status_idx on public.enquiries (organization_id, status, created_at desc);
create index enquiries_follow_up_idx on public.enquiries (organization_id, follow_up_on)
  where status not in ('joined', 'lost') and follow_up_on is not null;
create trigger enquiries_updated_at before update on public.enquiries
  for each row execute function public.set_updated_at();
create trigger audit_enquiries after insert or update on public.enquiries
  for each row execute function public.log_audit();

alter table public.enquiries enable row level security;
create policy enquiries_select on public.enquiries for select to authenticated using (
  organization_id in (select public._perm_orgs('residents.manage'))
  and (building_id is null or building_id in (select public._building_ids())));
revoke all on public.enquiries from anon, authenticated;
grant select on public.enquiries to authenticated;

create or replace function public._enquiry_access(p_org uuid, p_building uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.has_permission(p_org, 'residents.manage') then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_building is not null then
    if not exists (select 1 from public.buildings b where b.id = p_building and b.organization_id = p_org) then
      raise exception 'Building not found' using errcode = '23503';
    end if;
    if not public.can_access_building(p_building) then raise exception 'Not allowed' using errcode = '42501'; end if;
  end if;
end $$;
revoke execute on function public._enquiry_access(uuid, uuid) from public, anon, authenticated;

create or replace function public.create_enquiry(
  p_org uuid, p_building uuid, p_name text, p_phone text, p_source text,
  p_expected_join_on date, p_follow_up_on date, p_budget numeric, p_notes text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform public._enquiry_access(p_org, p_building);
  if length(trim(coalesce(p_name, ''))) = 0 then raise exception 'Enter the person''s name' using errcode = '23514'; end if;
  insert into public.enquiries (organization_id, building_id, name, phone, source, expected_join_on, follow_up_on, budget, notes)
    values (p_org, p_building, trim(p_name), nullif(trim(coalesce(p_phone, '')), ''), coalesce(p_source, 'walk_in'),
            p_expected_join_on, p_follow_up_on, p_budget, nullif(trim(coalesce(p_notes, '')), ''))
    returning id into v_id;
  return v_id;
end $$;

create or replace function public.update_enquiry(
  p_id uuid, p_status text, p_visit_on date, p_follow_up_on date, p_expected_join_on date,
  p_token_amount numeric, p_notes text, p_lost_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare e public.enquiries;
begin
  select * into e from public.enquiries where id = p_id for update;
  if not found then raise exception 'Enquiry not found' using errcode = '23503'; end if;
  perform public._enquiry_access(e.organization_id, e.building_id);
  if e.status = 'joined' then raise exception 'This person has already joined' using errcode = '23514'; end if;
  if p_status = 'joined' then raise exception 'Add them as a resident to mark them as joined' using errcode = '23514'; end if;
  update public.enquiries set
    status = p_status, visit_on = p_visit_on, follow_up_on = p_follow_up_on, expected_join_on = p_expected_join_on,
    token_amount = p_token_amount, notes = nullif(trim(coalesce(p_notes, '')), ''),
    lost_reason = case when p_status = 'lost' then nullif(trim(coalesce(p_lost_reason, '')), '') end
  where id = e.id;
end $$;

-- Called when the person is added as a resident from the enquiry.
create or replace function public.link_enquiry_resident(p_enquiry uuid, p_resident uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare e public.enquiries; r public.residents;
begin
  select * into e from public.enquiries where id = p_enquiry for update;
  if not found then raise exception 'Enquiry not found' using errcode = '23503'; end if;
  select * into r from public.residents where id = p_resident;
  if not found or r.organization_id <> e.organization_id then raise exception 'Resident not found' using errcode = '23503'; end if;
  perform public._enquiry_access(e.organization_id, e.building_id);
  update public.enquiries set status = 'joined', resident_id = r.id, follow_up_on = null where id = e.id;
end $$;

create or replace function public.enquiry_summary(p_org uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when public.has_permission(p_org, 'residents.manage') then
    (select jsonb_build_object(
       'by_status', coalesce((select jsonb_object_agg(s.status, s.n) from (
           select e.status, count(*) as n from public.enquiries e
            where e.organization_id = p_org and (e.building_id is null or e.building_id in (select public._building_ids()))
            group by e.status) s), '{}'::jsonb),
       'follow_ups_due', (select count(*) from public.enquiries e
            where e.organization_id = p_org and e.status not in ('joined', 'lost') and e.follow_up_on <= public._org_today(p_org)
              and (e.building_id is null or e.building_id in (select public._building_ids())))))
  end;
$$;

revoke execute on function public.give_notice(uuid, date, text), public.cancel_notice(uuid),
  public.create_enquiry(uuid, uuid, text, text, text, date, date, numeric, text),
  public.update_enquiry(uuid, text, date, date, date, numeric, text, text),
  public.link_enquiry_resident(uuid, uuid), public.enquiry_summary(uuid) from public, anon;
grant execute on function public.give_notice(uuid, date, text), public.cancel_notice(uuid),
  public.create_enquiry(uuid, uuid, text, text, text, date, date, numeric, text),
  public.update_enquiry(uuid, text, date, date, date, numeric, text, text),
  public.link_enquiry_resident(uuid, uuid), public.enquiry_summary(uuid) to authenticated;

-- ===========================================================================
-- 3. Utility bills (electricity, water, internet...) split between the residents who stayed
-- ===========================================================================
create table public.utility_bills (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  building_id uuid not null,
  room_id uuid,
  kind text not null check (kind in ('electricity', 'water', 'internet', 'gas', 'other')),
  label text not null check (length(trim(label)) between 1 and 80),
  total_amount numeric(12, 2) not null check (total_amount > 0),
  period_start date not null,
  period_end date not null,
  due_on date not null,
  split_mode text not null check (split_mode in ('equal', 'by_days')),
  residents_count integer not null check (residents_count > 0),
  note text check (note is null or length(note) <= 300),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  check (period_end >= period_start),
  foreign key (organization_id, building_id) references public.buildings (organization_id, id) on delete cascade,
  foreign key (room_id, building_id) references public.rooms (id, building_id) on delete cascade
);
-- the same bill for the same place and period can only be split once (a double click must not charge people twice)
create unique index utility_bills_once on public.utility_bills
  (building_id, coalesce(room_id, '00000000-0000-0000-0000-000000000000'::uuid), kind, period_start, period_end);
create index utility_bills_org_idx on public.utility_bills (organization_id, created_at desc);

create table public.utility_bill_shares (
  bill_id uuid not null references public.utility_bills (id) on delete cascade,
  resident_id uuid not null references public.residents (id) on delete cascade,
  amount numeric(12, 2) not null check (amount > 0),
  days integer not null check (days >= 0),
  assignment_id uuid,
  primary key (bill_id, resident_id)
);
create trigger audit_utility_bills after insert on public.utility_bills
  for each row execute function public.log_audit();

alter table public.utility_bills enable row level security;
alter table public.utility_bill_shares enable row level security;
create policy utility_bills_select on public.utility_bills for select to authenticated using (
  organization_id in (select public._perm_orgs('fees.view')) and building_id in (select public._building_ids()));
create policy utility_bill_shares_select on public.utility_bill_shares for select to authenticated using (
  exists (select 1 from public.utility_bills b where b.id = bill_id
          and b.organization_id in (select public._perm_orgs('fees.view')) and b.building_id in (select public._building_ids())));
revoke all on public.utility_bills, public.utility_bill_shares from anon, authenticated;
grant select on public.utility_bills, public.utility_bill_shares to authenticated;

-- Who stayed in the building (or room) during the period, and each person's share.
-- by_days: shares follow the number of days each person stayed. equal: everyone pays the same.
-- Only people who are still residents are charged; the rounding remainder (paise) goes to the first person so the shares add up exactly.
create or replace function public._utility_split(p_building uuid, p_room uuid, p_start date, p_end date, p_total numeric, p_mode text)
returns table (resident_id uuid, days integer, share numeric)
language sql stable security definer set search_path = '' as $$
  with spans as (
    select s.resident_id,
           sum(greatest(least(coalesce(s.end_date, p_end + 1), p_end + 1) - greatest(s.start_date, p_start), 0))::integer as days
    from public.stays s
    join public.beds b on b.id = s.bed_id
    join public.residents r on r.id = s.resident_id and r.status = 'active'
    where b.building_id = p_building and (p_room is null or b.room_id = p_room)
      and s.start_date <= p_end and (s.end_date is null or s.end_date > p_start)
    group by s.resident_id
  ),
  w as (select sp.resident_id, sp.days, case when p_mode = 'by_days' then sp.days else 1 end as wt from spans sp where sp.days > 0),
  tot as (select sum(w.wt)::numeric as t from w),
  raw as (
    select w.resident_id, w.days, round(p_total * w.wt / tot.t, 2) as share, row_number() over (order by w.resident_id) as rn
    from w cross join tot
  )
  select raw.resident_id, raw.days,
         raw.share + case when raw.rn = 1 then p_total - (select sum(r2.share) from raw r2) else 0 end
  from raw;
$$;
revoke execute on function public._utility_split(uuid, uuid, date, date, numeric, text) from public, anon, authenticated;

create or replace function public._utility_check(p_building uuid, p_room uuid, p_start date, p_end date, p_total numeric, p_mode text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_org uuid;
begin
  select b.organization_id into v_org from public.buildings b where b.id = p_building;
  if v_org is null then raise exception 'Building not found' using errcode = '23503'; end if;
  if not public.has_permission(v_org, 'fees.manage') or not public.can_access_building(p_building) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_room is not null and not exists (select 1 from public.rooms rm where rm.id = p_room and rm.building_id = p_building) then
    raise exception 'Room not found in that building' using errcode = '23503';
  end if;
  if p_total is null or p_total <= 0 or p_total <> round(p_total, 2) then
    raise exception 'Enter the bill amount above 0 with at most 2 decimals' using errcode = '23514';
  end if;
  if p_start is null or p_end is null or p_end < p_start then raise exception 'Check the bill period dates' using errcode = '23514'; end if;
  if p_end - p_start > 400 then raise exception 'A bill period cannot be longer than 400 days' using errcode = '23514'; end if;
  if p_mode not in ('equal', 'by_days') then raise exception 'Choose how to split the bill' using errcode = '23514'; end if;
  return v_org;
end $$;
revoke execute on function public._utility_check(uuid, uuid, date, date, numeric, text) from public, anon, authenticated;

create or replace function public.utility_split_preview(p_building uuid, p_room uuid, p_start date, p_end date, p_total numeric, p_mode text)
returns table (resident_id uuid, full_name text, code text, room_label text, days integer, share numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public._utility_check(p_building, p_room, p_start, p_end, p_total, p_mode);
  return query
    select x.resident_id, r.full_name, r.code,
           (select bd.room_label from public.bed_directory bd where bd.resident_id = x.resident_id limit 1),
           x.days, x.share
    from public._utility_split(p_building, p_room, p_start, p_end, p_total, p_mode) x
    join public.residents r on r.id = x.resident_id
    order by r.full_name;
end $$;

create or replace function public.split_utility_bill(
  p_building uuid, p_room uuid, p_kind text, p_label text, p_total numeric,
  p_start date, p_end date, p_due_on date, p_mode text, p_note text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid; v_bill uuid; v_label text := trim(coalesce(p_label, '')); v_offset integer; v_count integer := 0; x record; v_asg uuid;
begin
  v_org := public._utility_check(p_building, p_room, p_start, p_end, p_total, p_mode);
  if p_kind not in ('electricity', 'water', 'internet', 'gas', 'other') then raise exception 'Choose the kind of bill' using errcode = '23514'; end if;
  if v_label = '' or length(v_label) > 80 then raise exception 'Give the bill a name (80 characters at most)' using errcode = '23514'; end if;
  if p_due_on is null then raise exception 'Choose the due date' using errcode = '23514'; end if;
  v_offset := p_due_on - p_start;
  if v_offset < -60 or v_offset > 365 then raise exception 'The due date must be within a year of the period start' using errcode = '23514'; end if;
  if not exists (select 1 from public._utility_split(p_building, p_room, p_start, p_end, p_total, p_mode)) then
    raise exception 'Nobody stayed there during that period, so there is no one to charge' using errcode = '23514';
  end if;

  begin
    insert into public.utility_bills (organization_id, building_id, room_id, kind, label, total_amount, period_start, period_end, due_on,
                                      split_mode, residents_count, note)
      values (v_org, p_building, p_room, p_kind, v_label, p_total, p_start, p_end, p_due_on, p_mode, 1, nullif(trim(coalesce(p_note, '')), ''))
      returning id into v_bill;
  exception when unique_violation then
    raise exception 'This bill has already been split for that place and period' using errcode = '23505';
  end;

  for x in select * from public._utility_split(p_building, p_room, p_start, p_end, p_total, p_mode) loop
    continue when x.share <= 0;
    v_asg := public.assign_fee(x.resident_id, null, v_label, x.share, 0, p_start, 1, v_offset);
    insert into public.utility_bill_shares (bill_id, resident_id, amount, days, assignment_id) values (v_bill, x.resident_id, x.share, x.days, v_asg);
    v_count := v_count + 1;
  end loop;
  if v_count = 0 then raise exception 'The amount is too small to split between these residents' using errcode = '23514'; end if;
  update public.utility_bills set residents_count = v_count where id = v_bill;
  return v_bill;
end $$;

revoke execute on function public.utility_split_preview(uuid, uuid, date, date, numeric, text),
  public.split_utility_bill(uuid, uuid, text, text, numeric, date, date, date, text, text) from public, anon;
grant execute on function public.utility_split_preview(uuid, uuid, date, date, numeric, text),
  public.split_utility_bill(uuid, uuid, text, text, numeric, date, date, date, text, text) to authenticated;

-- ===========================================================================
-- 4. Profit by building (cash basis: money collected minus money spent, same as the dashboard)
-- ===========================================================================
-- Salaries and expenses that belong to no single building are shown on one "Shared" line. Only owners see it.
create or replace function public.profit_by_building(p_org uuid, p_from date, p_to date)
returns table (building_id uuid, building_name text, collected numeric, spent numeric, net numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_permission(p_org, 'reports.view') then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'Check the dates' using errcode = '23514'; end if;
  return query
  with mine as (select b.id, b.name from public.buildings b
                 where b.organization_id = p_org and b.archived_at is null and b.id in (select public._building_ids())),
  c as (select p.building_id as bid, sum(p.amount) as v from public.payments p
         where p.organization_id = p_org and p.reversed_at is null and p.paid_on between p_from and p_to group by p.building_id),
  e as (select x.building_id as bid, sum(x.amount) as v from public.expenses x
         where x.organization_id = p_org and x.voided_at is null and x.expense_date between p_from and p_to and x.building_id is not null group by x.building_id),
  rows_ as (
    select m.id as bid, m.name as bname, coalesce(c.v, 0) as col, coalesce(e.v, 0) as sp
    from mine m left join c on c.bid = m.id left join e on e.bid = m.id
    union all
    select null::uuid, 'Shared (salaries and costs for all buildings)',
           0::numeric,
           coalesce((select sum(x.amount) from public.expenses x where x.organization_id = p_org and x.voided_at is null
                      and x.building_id is null and x.expense_date between p_from and p_to), 0)
         + coalesce((select sum(s.net_amount) from public.salary_payments s where s.organization_id = p_org and s.reversed_at is null
                      and s.paid_on between p_from and p_to), 0)
    where p_org in (select public._owner_orgs())
  )
  select r.bid, r.bname, r.col, r.sp, r.col - r.sp from rows_ r order by r.bid is null, r.bname;
end $$;
revoke execute on function public.profit_by_building(uuid, date, date) from public, anon;
grant execute on function public.profit_by_building(uuid, date, date) to authenticated;

-- ===========================================================================
-- 5. Owner plans (set by the platform admin; no payment is collected here)
-- ===========================================================================
alter table public.organizations
  add column plan text not null default 'trial' check (plan in ('trial', 'starter', 'standard', 'pro')),
  add column plan_until date default (current_date + 30),
  add column bed_limit integer check (bed_limit is null or bed_limit > 0);
-- organizations that already exist keep working exactly as before: no end date, no bed limit
update public.organizations set plan = 'standard', plan_until = null;

create or replace function public.guard_bed_limit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_limit integer; v_count integer;
begin
  select o.bed_limit into v_limit from public.organizations o where o.id = new.organization_id;
  if v_limit is null then return new; end if;
  select count(*) into v_count from public.beds b where b.organization_id = new.organization_id and b.archived_at is null;
  if v_count >= v_limit then
    raise exception 'Your plan allows % beds. Ask your administrator to upgrade the plan.', v_limit using errcode = '23514';
  end if;
  return new;
end $$;
create trigger beds_limit before insert on public.beds for each row execute function public.guard_bed_limit();

-- The organization context the app loads on every page now also carries the plan.
create or replace function public.my_org_context(p_slug text)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with ctx as (
    select o.*, public.my_permissions(o.id) as perms from public.organizations o where o.slug = p_slug
  )
  select jsonb_build_object(
    'org', jsonb_build_object('id', c.id, 'name', c.name, 'slug', c.slug, 'city', c.city, 'status', c.status,
                              'currency', c.currency, 'timezone', c.timezone,
                              'plan', c.plan, 'plan_until', c.plan_until, 'bed_limit', c.bed_limit),
    'permissions', to_jsonb(c.perms),
    'role', (select r.name from public.org_members m join public.roles r on r.organization_id = m.organization_id and r.id = m.role_id
              where m.organization_id = c.id and m.profile_id = (select auth.uid()) limit 1),
    'unread', (select count(*) from public.notifications n
                where n.organization_id = c.id and n.recipient = (select auth.uid()) and n.read_at is null),
    'open_complaints', case when 'complaints.manage' = any (c.perms) then
        (select count(*) from public.complaints k where k.organization_id = c.id and k.status in ('open', 'assigned', 'in_progress')) end,
    'pending_requests', case when 'residents.manage' = any (c.perms) then
        (select count(*) from public.resident_bed_change_requests q where q.organization_id = c.id and q.status = 'pending') end
  )
  from ctx c;
$$;

-- Audit follow-up.
-- 1) search_residents(): one flexible search over name, code, phone (any formatting, +91 or not), alternate/guardian
--    phone, guardian name, building, resident type, ROOM and BED, address. Every word typed must match something,
--    so "ravi 101" finds Ravi in room 101. Paged, with a total count. Runs as the caller, so building access applies.
-- 2) fees_overview() and building_occupancy: totals computed in the database. The API silently returns at most 1000
--    rows, so adding up rows in the app gave wrong totals for a larger PG.
-- 3) my_portal(): "overdue" and "upcoming" are separated, and "today" uses the organization's time zone.
-- 4) Login lock-out keyed by login + IP (an attacker elsewhere cannot lock the real owner out), plus per-IP and
--    per-login ceilings against distributed guessing.

-- ===========================================================================
-- 1) Search
-- ===========================================================================
create or replace function public.search_residents(
  p_org uuid, p_query text default null, p_building uuid default null, p_status text default 'active',
  p_limit integer default 50, p_offset integer default 0, p_today date default null
) returns table (
  id uuid, code text, full_name text, phone text, status text, building_id uuid, resident_type_id uuid,
  join_date date, left_on date, room_label text, bed_label text, overdue numeric, upcoming numeric, total_count bigint
)
language plpgsql stable security invoker set search_path = '' as $$
#variable_conflict use_column
declare
  v_tokens text[];
  v_fees boolean;
  v_today date := coalesce(p_today, current_date);
begin
  if p_status not in ('active', 'left', 'all') then raise exception 'Invalid status' using errcode = '22023'; end if;
  v_fees := public.has_permission(p_org, 'fees.view');
  v_tokens := array(select lower(t) from unnest(regexp_split_to_array(trim(coalesce(p_query, '')), '\s+')) as t where t <> '');
  if cardinality(v_tokens) > 8 then v_tokens := v_tokens[1:8]; end if;

  return query
  with base as (
    select r.id as rid, r.code as rcode, r.full_name as rname, r.phone as rphone, r.status as rstatus, r.building_id as rbuilding,
           r.resident_type_id as rtype, r.join_date as rjoin, r.left_on as rleft,
           bd.room_label as room, bd.bed_label as bed,
           lower(concat_ws(' ', r.full_name, r.code, r.phone, r.alt_phone, r.guardian_name, r.guardian_phone, b.name, rt.name, r.address,
                           case when bd.room_label is not null then 'room ' || bd.room_label || ' ' || bd.room_label || ' bed ' || bd.bed_label end)) as hay,
           regexp_replace(concat_ws(' ', r.phone, r.alt_phone, r.guardian_phone), '\D', '', 'g') as digits
      from public.residents r
      join public.buildings b on b.id = r.building_id
      left join public.resident_types rt on rt.id = r.resident_type_id
      left join public.bed_directory bd on bd.resident_id = r.id
     where r.organization_id = p_org and r.archived_at is null
       and (p_building is null or r.building_id = p_building)
       and (p_status = 'all' or r.status = p_status)
  ), hits as (
    select base.*,
           case when cardinality(v_tokens) = 0 then 3
                when lower(base.rcode) = v_tokens[1] then 0
                when left(lower(base.rname), length(v_tokens[1])) = v_tokens[1] then 1
                when lower(base.room) = v_tokens[1] then 2
                else 3 end as rnk
      from base
     where not exists (
       select 1 from unnest(v_tokens) as tok
        where position(tok in base.hay) = 0
          -- a long number also matches phone numbers stored with spaces/dashes, with or without +91
          and not (
            length(regexp_replace(tok, '\D', '', 'g')) >= 5
            and tok ~ '^[+0-9\-()]+$'
            and position(regexp_replace(regexp_replace(tok, '\D', '', 'g'), '^91(?=\d{10}$)', '') in base.digits) > 0))
  )
  select h.rid, h.rcode, h.rname, h.rphone, h.rstatus, h.rbuilding, h.rtype, h.rjoin, h.rleft, h.room, h.bed,
         case when v_fees then (select coalesce(sum(d.outstanding), 0) from public.due_balances d
                                 where d.resident_id = h.rid and d.outstanding > 0 and d.due_date < v_today) end,
         case when v_fees then (select coalesce(sum(d.outstanding), 0) from public.due_balances d
                                 where d.resident_id = h.rid and d.outstanding > 0 and d.due_date >= v_today) end,
         count(*) over ()
    from hits h
   order by h.rnk, lower(h.rname), h.rid
   limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0);
end $$;
revoke execute on function public.search_residents(uuid, text, uuid, text, integer, integer, date) from public, anon;
grant execute on function public.search_residents(uuid, text, uuid, text, integer, integer, date) to authenticated;

-- ===========================================================================
-- 2) Totals computed in the database
-- ===========================================================================
create or replace function public.fees_overview(p_org uuid, p_today date, p_month_start date)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare v jsonb;
begin
  if not public.has_permission(p_org, 'fees.view') then raise exception 'You do not have permission to view fees' using errcode = '42501'; end if;
  select jsonb_build_object(
    'outstanding', coalesce(sum(d.outstanding), 0),
    'overdue', coalesce(sum(d.outstanding) filter (where d.due_date < p_today), 0),
    'upcoming', coalesce(sum(d.outstanding) filter (where d.due_date >= p_today), 0),
    'd0_30', coalesce(sum(d.outstanding) filter (where d.due_date < p_today and p_today - d.due_date <= 30), 0),
    'd31_60', coalesce(sum(d.outstanding) filter (where d.due_date < p_today and p_today - d.due_date between 31 and 60), 0),
    'd61_plus', coalesce(sum(d.outstanding) filter (where d.due_date < p_today and p_today - d.due_date > 60), 0),
    'overdue_residents', count(distinct d.resident_id) filter (where d.due_date < p_today)
  ) into v
  from public.due_balances d where d.organization_id = p_org and d.outstanding > 0;

  v := v || jsonb_build_object(
    'collected_month', (select coalesce(sum(p.amount), 0) from public.payments p
                         where p.organization_id = p_org and p.reversed_at is null
                           and p.paid_on >= p_month_start and p.paid_on < (p_month_start + interval '1 month')::date),
    'credit_held', (select coalesce(sum(rb.credit), 0) from public.resident_balances rb where rb.organization_id = p_org and rb.credit > 0),
    'top', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.overdue desc, x.name)
        from (
          select r.id as resident_id, r.full_name as name, r.code, r.phone, r.building_id, b.name as building,
                 min(d.due_date) filter (where d.due_date < p_today) as oldest,
                 sum(d.outstanding) filter (where d.due_date < p_today) as overdue,
                 sum(d.outstanding) as owed
            from public.due_balances d
            join public.residents r on r.id = d.resident_id
            join public.buildings b on b.id = r.building_id
           where d.organization_id = p_org and d.outstanding > 0
           group by r.id, r.full_name, r.code, r.phone, r.building_id, b.name
          having sum(d.outstanding) filter (where d.due_date < p_today) > 0
           order by 8 desc, r.full_name
           limit 50) x), '[]'::jsonb));
  return v;
end $$;
revoke execute on function public.fees_overview(uuid, date, date) from public, anon;
grant execute on function public.fees_overview(uuid, date, date) to authenticated;

create view public.building_occupancy with (security_invoker = true) as
select d.building_id, d.organization_id,
       count(*) filter (where d.bed_status = 'active') as usable_beds,
       count(*) filter (where d.bed_status = 'active' and d.resident_id is not null) as occupied_beds
  from public.bed_directory d
 group by d.building_id, d.organization_id;
revoke all on public.building_occupancy from anon, authenticated;
grant select on public.building_occupancy to authenticated;

-- ===========================================================================
-- 3) Resident portal: overdue vs upcoming, organization time zone
-- ===========================================================================
create or replace function public.my_portal()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare rl public.resident_logins; v jsonb; v_today date;
begin
  rl := public._my_resident_login();
  select (now() at time zone coalesce(o.timezone, 'Asia/Kolkata'))::date into v_today from public.organizations o where o.id = rl.organization_id;
  select jsonb_build_object(
    'today', v_today,
    'resident', (select jsonb_build_object('name', r.full_name, 'code', r.code, 'phone', r.phone, 'status', r.status, 'join_date', r.join_date,
                   'organization', o.name, 'currency', o.currency, 'building', b.name,
                   'bed', (select 'Room ' || bd.room_label || ' · Bed ' || bd.bed_label from public.bed_directory bd where bd.resident_id = r.id limit 1))
                 from public.residents r join public.buildings b on b.id = r.building_id join public.organizations o on o.id = r.organization_id
                 where r.id = rl.resident_id),
    'balance', (select jsonb_build_object(
                  'outstanding', rb.outstanding, 'credit', rb.credit, 'deposit', rb.deposit_balance,
                  'overdue', (select coalesce(sum(d.outstanding), 0) from public.due_balances d where d.resident_id = rl.resident_id and d.outstanding > 0 and d.due_date < v_today),
                  'upcoming', (select coalesce(sum(d.outstanding), 0) from public.due_balances d where d.resident_id = rl.resident_id and d.outstanding > 0 and d.due_date >= v_today))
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

-- ===========================================================================
-- 4) Login throttle: configurable ceiling per key
-- ===========================================================================
drop function if exists public.login_record_failure(text);
create or replace function public.login_record_failure(p_login text, p_max integer default 5, p_minutes integer default 15)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare v_key text := lower(trim(p_login)); v_fails integer; v_lock timestamptz;
begin
  if length(v_key) = 0 or length(v_key) > 200 then return null; end if;
  insert into public.login_throttle (login_key, fails) values (v_key, 1)
  on conflict (login_key) do update set
    fails = case when public.login_throttle.locked_until is not null and public.login_throttle.locked_until <= now() then 1
                 else public.login_throttle.fails + 1 end,
    updated_at = now()
  returning fails into v_fails;
  if v_fails >= greatest(p_max, 1) then
    v_lock := now() + make_interval(mins => greatest(p_minutes, 1));
    update public.login_throttle set locked_until = v_lock, fails = 0 where login_key = v_key;
  end if;
  return v_lock;
end $$;
revoke execute on function public.login_record_failure(text, integer, integer) from public, anon, authenticated;
grant execute on function public.login_record_failure(text, integer, integer) to service_role;

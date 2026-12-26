-- Utility bills: spread the rounding paise one by one over the first few residents instead of piling them on one person
-- (with 70 residents the first person could be 20 paise off). Shares still add up to the bill exactly.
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
  ),
  rem as (select round((p_total - sum(raw.share)) * 100)::integer as paise from raw)
  select raw.resident_id, raw.days,
         raw.share + case when raw.rn <= abs(rem.paise) then sign(rem.paise) * 0.01 else 0 end
  from raw cross join rem;
$$;
revoke execute on function public._utility_split(uuid, uuid, date, date, numeric, text) from public, anon, authenticated;

create or replace function public.split_utility_bill(
  p_building uuid, p_room uuid, p_kind text, p_label text, p_total numeric,
  p_start date, p_end date, p_due_on date, p_mode text, p_note text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid; v_bill uuid; v_label text := trim(coalesce(p_label, '')); v_offset integer; v_count integer := 0;
  v_sum numeric := 0; x record; v_asg uuid;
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
  if exists (select 1 from public._utility_split(p_building, p_room, p_start, p_end, p_total, p_mode) s where s.share <= 0) then
    raise exception 'The amount is too small to split between these residents' using errcode = '23514';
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
    v_asg := public.assign_fee(x.resident_id, null, v_label, x.share, 0, p_start, 1, v_offset);
    insert into public.utility_bill_shares (bill_id, resident_id, amount, days, assignment_id) values (v_bill, x.resident_id, x.share, x.days, v_asg);
    v_count := v_count + 1;
    v_sum := v_sum + x.share;
  end loop;
  if v_sum <> p_total then raise exception 'The shares do not add up to the bill. Nothing was saved.' using errcode = '23514'; end if;
  update public.utility_bills set residents_count = v_count where id = v_bill;
  return v_bill;
end $$;
revoke execute on function public.split_utility_bill(uuid, uuid, text, text, numeric, date, date, date, text, text) from public, anon;
grant execute on function public.split_utility_bill(uuid, uuid, text, text, numeric, date, date, date, text, text) to authenticated;

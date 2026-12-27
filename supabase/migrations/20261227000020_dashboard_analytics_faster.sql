-- The dashboard's analytics function took about 335 ms in the database. Three blocks made up most of it, each because it read
-- the same tables over and over:
--   * building comparison (139 ms): every building ran about a dozen separate passes; now each figure is computed for all
--     buildings in one pass and matched to its building,
--   * the 6-month trend (83 ms) and the previous-period comparison (25 ms): every month was its own pass; now rent billed,
--     payments and spending are each read once for the whole window and split by month,
-- and the top-overdue list now carries each resident's phone number, so the page no longer needs a second round trip for it.
-- Every figure is unchanged (checked against the previous version for several months, buildings and roles before applying).
create or replace function public.dashboard_analytics(
  p_org uuid,
  p_building uuid,
  p_from date,
  p_to date,
  p_today date
) returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_fees boolean;
  v_staff boolean;
  v_complaints boolean;
  v_residents boolean;
  v_prev_from date;
  v_prev_to date;
  v_prev_billed numeric := 0;
  v_prev_collected numeric := 0;
  v_prev_spent numeric := 0;
  v_monthly_trend jsonb := '[]'::jsonb;
  v_payment_methods jsonb := '[]'::jsonb;
  v_spending_breakdown jsonb := '[]'::jsonb;
  v_resident_types jsonb := '[]'::jsonb;
  v_joined integer := 0;
  v_left integer := 0;
  v_upcoming_7d_dues numeric := 0;
  v_upcoming_7d_count integer := 0;
  v_pending_requests integer := 0;
  v_buildings jsonb := '[]'::jsonb;
  v_top_overdue jsonb := '[]'::jsonb;
  v_complaints_obj jsonb := null;
  v_c_total integer := 0;
  v_c_open integer := 0;
  v_c_assigned integer := 0;
  v_c_in_progress integer := 0;
  v_c_resolved integer := 0;
  v_c_closed integer := 0;
  v_c_urgent integer := 0;
  v_c_period integer := 0;
  v_c_cost numeric := 0;
  v_c_categories jsonb := '[]'::jsonb;
  v_c_recent jsonb := '[]'::jsonb;
  v_end_month date;
  v_win_from date;
  v_win_to date;
  v_bids uuid[];
begin
  if not public.has_permission(p_org, 'reports.view') then
    raise exception 'You do not have permission to view reports' using errcode = '42501';
  end if;
  if p_building is not null then
    if not exists (select 1 from public.buildings b where b.id = p_building and b.organization_id = p_org)
       or not public.can_access_building(p_building) then
      raise exception 'You do not have access to this building' using errcode = '42501';
    end if;
  end if;
  if p_from is null or p_to is null or p_from > p_to then
    raise exception 'Choose a valid date range' using errcode = '22023';
  end if;

  v_fees := public.has_permission(p_org, 'fees.view');
  v_staff := public.has_permission(p_org, 'staff.view');
  v_complaints := public.has_permission(p_org, 'complaints.manage');
  v_residents := public.has_permission(p_org, 'residents.manage');

  v_prev_from := (p_from - interval '1 month')::date;
  v_prev_to := (p_from - interval '1 day')::date;
  v_end_month := date_trunc('month', p_to)::date;

  -- Previous period comparison and the 6-month trend. Rent billed, payments and spending are each read ONCE for a window
  -- that covers both and then split by month (before, every month was its own pass over the same rows).
  v_win_from := least(v_prev_from, (v_end_month - interval '5 months')::date);
  v_win_to := greatest(v_prev_to, (v_end_month + interval '1 month' - interval '1 day')::date);

  with bl as materialized (
    select b.due_date as dt, b.amount + b.adjustment as v
      from public.due_balances b
     where v_fees and b.organization_id = p_org
       and (p_building is null or b.building_id = p_building)
       and b.due_date between v_win_from and v_win_to
  ), pm as materialized (
    select p.paid_on as dt, p.amount as v
      from public.payments p
     where v_fees and p.organization_id = p_org
       and (p_building is null or p.building_id = p_building)
       and p.reversed_at is null
       and p.paid_on between v_win_from and v_win_to
  ), sp as materialized (
    select s.spent_on as dt, s.amount as v
      from public.spending_entries s
     where s.organization_id = p_org
       and (p_building is null or s.building_id = p_building)
       and s.spent_on between v_win_from and v_win_to
  )
  select
    coalesce((select sum(v) from bl where dt between v_prev_from and v_prev_to), 0),
    coalesce((select sum(v) from pm where dt between v_prev_from and v_prev_to), 0),
    coalesce((select sum(v) from sp where dt between v_prev_from and v_prev_to), 0),
    (select coalesce(jsonb_agg(jsonb_build_object(
              'month', to_char(m.d, 'YYYY-MM'), 'billed', m.billed, 'collected', m.collected, 'spent', m.spent,
              'net', m.collected - m.spent) order by m.d), '[]'::jsonb)
       from (
         select gs.d::date as d,
                coalesce((select sum(v) from bl where dt >= gs.d::date and dt < (gs.d + interval '1 month')::date), 0) as billed,
                coalesce((select sum(v) from pm where dt >= gs.d::date and dt < (gs.d + interval '1 month')::date), 0) as collected,
                coalesce((select sum(v) from sp where dt >= gs.d::date and dt < (gs.d + interval '1 month')::date), 0) as spent
           from generate_series(v_end_month - interval '5 months', v_end_month, interval '1 month') as gs(d)
       ) m)
    into v_prev_billed, v_prev_collected, v_prev_spent, v_monthly_trend;

  -- Collections by payment method in period
  if v_fees then
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'method', pm.method,
          'amount', pm.amount,
          'count', pm.cnt
        )
        order by pm.amount desc, pm.method
      ),
      '[]'::jsonb
    )
      into v_payment_methods
      from (
        select p.method, coalesce(sum(p.amount), 0) as amount, count(*)::int as cnt
          from public.payments p
         where p.organization_id = p_org
           and (p_building is null or p.building_id = p_building)
           and p.reversed_at is null
           and p.paid_on between p_from and p_to
         group by p.method
      ) pm;
  end if;

  -- Spending breakdown by category/source in period
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'category', sb.category,
        'source', sb.source,
        'amount', sb.amount,
        'count', sb.cnt
      )
      order by sb.amount desc, sb.category
    ),
    '[]'::jsonb
  )
    into v_spending_breakdown
    from (
      select s.category, s.source, coalesce(sum(s.amount), 0) as amount, count(*)::int as cnt
        from public.spending_entries s
       where s.organization_id = p_org
         and (p_building is null or s.building_id = p_building)
         and s.spent_on between p_from and p_to
       group by s.category, s.source
    ) sb;

  -- Active residents by resident type
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'name', rt_counts.name,
        'includes_stay', rt_counts.includes_stay,
        'includes_food', rt_counts.includes_food,
        'count', rt_counts.cnt
      )
      order by rt_counts.cnt desc, rt_counts.name
    ),
    '[]'::jsonb
  )
    into v_resident_types
    from (
      select
        coalesce(rt.name, 'Other') as name,
        coalesce(rt.includes_stay, true) as includes_stay,
        coalesce(rt.includes_food, false) as includes_food,
        count(*)::int as cnt
        from public.residents r
        left join public.resident_types rt on rt.id = r.resident_type_id
       where r.organization_id = p_org
         and r.status = 'active'
         and r.archived_at is null
         and (p_building is null or r.building_id = p_building)
       group by rt.name, rt.includes_stay, rt.includes_food
    ) rt_counts;

  -- Resident move-ins / move-outs in period
  select
    count(*) filter (where r.join_date between p_from and p_to)::int,
    count(*) filter (where r.left_on between p_from and p_to)::int
    into v_joined, v_left
    from public.residents r
   where r.organization_id = p_org
     and r.archived_at is null
     and (p_building is null or r.building_id = p_building);

  -- Upcoming 7 days dues
  if v_fees then
    select
      coalesce(sum(d.outstanding), 0),
      count(distinct d.resident_id)::int
      into v_upcoming_7d_dues, v_upcoming_7d_count
      from public.due_balances d
     where d.organization_id = p_org
       and (p_building is null or d.building_id = p_building)
       and d.outstanding > 0
       and d.due_date between p_today and (p_today + 7);
  end if;

  -- Pending room change requests
  if v_residents then
    select count(*)::int
      into v_pending_requests
      from public.resident_bed_change_requests req
     where req.organization_id = p_org
       and (p_building is null or req.building_id = p_building)
       and req.status = 'pending';
  end if;

  -- Building-by-building comparison. Each figure is worked out for all the buildings in one pass and then matched to its
  -- building (before, every building ran its own set of separate passes over the same tables).
  v_bids := array(
    select b.id from public.buildings b
     where b.organization_id = p_org and b.archived_at is null and (p_building is null or b.id = p_building));

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', b.id,
        'name', b.name,
        'code', b.code,
        'total_beds', coalesce(bd.total, 0),
        'occupied_beds', coalesce(bd.occupied, 0),
        'vacant_beds', coalesce(bd.vacant, 0),
        'unavailable_beds', coalesce(bd.unavailable, 0),
        'active_residents', coalesce(rs.n, 0),
        'billed', case when v_fees then coalesce(dd.billed, 0) else 0 end,
        'collected', case when v_fees then coalesce(pc.v, 0) else 0 end,
        'expenses', coalesce(ex.v, 0),
        'overdue', case when v_fees then coalesce(dd.overdue, 0) else 0 end,
        'overdue_residents', case when v_fees then coalesce(dd.overdue_residents, 0) else 0 end,
        'open_complaints', case when v_complaints then coalesce(cm.n, 0) else 0 end
      )
      order by b.name
    ),
    '[]'::jsonb
  )
    into v_buildings
    from public.buildings b
    left join (
      select d.building_id,
             count(*)::int as total,
             count(*) filter (where d.bed_status = 'active' and d.resident_id is not null)::int as occupied,
             count(*) filter (where d.bed_status = 'active' and d.resident_id is null)::int as vacant,
             count(*) filter (where d.bed_status <> 'active')::int as unavailable
        from public.bed_directory d where d.building_id = any (v_bids) group by d.building_id
    ) bd on bd.building_id = b.id
    left join (
      select r.building_id, count(*)::int as n from public.residents r
       where r.building_id = any (v_bids) and r.status = 'active' and r.archived_at is null group by r.building_id
    ) rs on rs.building_id = b.id
    left join (
      select db.building_id,
             sum(db.amount + db.adjustment) filter (where db.due_date between p_from and p_to) as billed,
             sum(db.outstanding) filter (where db.outstanding > 0 and db.due_date < p_today) as overdue,
             count(distinct db.resident_id) filter (where db.outstanding > 0 and db.due_date < p_today)::int as overdue_residents
        from public.due_balances db
       where v_fees and db.building_id = any (v_bids) and (db.due_date between p_from and p_to or db.due_date < p_today)
       group by db.building_id
    ) dd on dd.building_id = b.id
    left join (
      select p.building_id, sum(p.amount) as v from public.payments p
       where v_fees and p.building_id = any (v_bids) and p.reversed_at is null and p.paid_on between p_from and p_to
       group by p.building_id
    ) pc on pc.building_id = b.id
    left join (
      select e.building_id, sum(e.amount) as v from public.expenses e
       where e.building_id = any (v_bids) and e.voided_at is null and e.expense_date between p_from and p_to
       group by e.building_id
    ) ex on ex.building_id = b.id
    left join (
      select c.building_id, count(*)::int as n from public.complaints c
       where v_complaints and c.building_id = any (v_bids) and c.status in ('open', 'assigned', 'in_progress')
       group by c.building_id
    ) cm on cm.building_id = b.id
   where b.id = any (v_bids);

  -- Top overdue residents
  if v_fees then
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'id', t.id,
          'full_name', t.full_name,
          'code', t.code,
          'phone', t.phone,
          'building_id', t.building_id,
          'building_name', t.building_name,
          'overdue_amount', t.overdue_amount,
          'due_count', t.due_count,
          'oldest_due_date', t.oldest_due_date,
          'days_overdue', (p_today - t.oldest_due_date)
        )
        order by t.overdue_amount desc, t.oldest_due_date asc
      ),
      '[]'::jsonb
    )
      into v_top_overdue
      from (
        select
          r.id,
          r.full_name,
          r.code,
          r.phone,
          r.building_id,
          b.name as building_name,
          sum(d.outstanding) as overdue_amount,
          count(*)::int as due_count,
          min(d.due_date) as oldest_due_date
          from public.due_balances d
          join public.residents r on r.id = d.resident_id
          join public.buildings b on b.id = r.building_id
         where d.organization_id = p_org
           and (p_building is null or d.building_id = p_building)
           and d.outstanding > 0
           and d.due_date < p_today
         group by r.id, r.full_name, r.code, r.phone, r.building_id, b.name
         order by sum(d.outstanding) desc, min(d.due_date) asc
         limit 8
      ) t;
  end if;

  -- Complaints overview
  if v_complaints then
    select
      count(*)::int,
      count(*) filter (where c.status = 'open')::int,
      count(*) filter (where c.status = 'assigned')::int,
      count(*) filter (where c.status = 'in_progress')::int,
      count(*) filter (where c.status = 'resolved')::int,
      count(*) filter (where c.status = 'closed')::int,
      count(*) filter (where c.status in ('open', 'assigned', 'in_progress') and c.priority in ('high', 'urgent'))::int,
      count(*) filter (where c.created_at::date between p_from and p_to)::int,
      coalesce(sum(c.cost) filter (where c.created_at::date between p_from and p_to), 0)
      into v_c_total, v_c_open, v_c_assigned, v_c_in_progress, v_c_resolved, v_c_closed, v_c_urgent, v_c_period, v_c_cost
      from public.complaints c
     where c.organization_id = p_org
       and (p_building is null or c.building_id = p_building);

    select coalesce(
      jsonb_agg(
        jsonb_build_object('category', cc.category, 'count', cc.cnt)
        order by cc.cnt desc, cc.category
      ),
      '[]'::jsonb
    )
      into v_c_categories
      from (
        select c.category, count(*)::int as cnt
          from public.complaints c
         where c.organization_id = p_org
           and (p_building is null or c.building_id = p_building)
           and c.status in ('open', 'assigned', 'in_progress')
         group by c.category
      ) cc;

    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'id', rc.id,
          'complaint_no', rc.complaint_no,
          'title', rc.title,
          'category', rc.category,
          'priority', rc.priority,
          'status', rc.status,
          'building_name', rc.building_name,
          'created_at', rc.created_at
        )
        order by rc.prio_rank, rc.created_at desc
      ),
      '[]'::jsonb
    )
      into v_c_recent
      from (
        select
          c.id,
          c.complaint_no,
          c.title,
          c.category,
          c.priority,
          c.status,
          b.name as building_name,
          c.created_at,
          case c.priority when 'urgent' then 1 when 'high' then 2 when 'normal' then 3 else 4 end as prio_rank
          from public.complaints c
          join public.buildings b on b.id = c.building_id
         where c.organization_id = p_org
           and (p_building is null or c.building_id = p_building)
           and c.status in ('open', 'assigned', 'in_progress')
         order by prio_rank, c.created_at desc
         limit 5
      ) rc;

    v_complaints_obj := jsonb_build_object(
      'total', v_c_total,
      'open', v_c_open,
      'assigned', v_c_assigned,
      'in_progress', v_c_in_progress,
      'resolved', v_c_resolved,
      'closed', v_c_closed,
      'urgent_open', v_c_urgent,
      'created_in_period', v_c_period,
      'cost_in_period', v_c_cost,
      'by_category', v_c_categories,
      'recent_open', v_c_recent
    );
  end if;

  return jsonb_build_object(
    'fees_visible', v_fees,
    'staff_visible', v_staff,
    'complaints_visible', v_complaints,
    'requests_visible', v_residents,
    'prev_period', jsonb_build_object(
      'billed', v_prev_billed,
      'collected', v_prev_collected,
      'spent', v_prev_spent,
      'net_cash', v_prev_collected - v_prev_spent
    ),
    'monthly_trend', v_monthly_trend,
    'payment_methods', v_payment_methods,
    'spending_breakdown', v_spending_breakdown,
    'resident_types', v_resident_types,
    'resident_activity', jsonb_build_object(
      'joined', v_joined,
      'left_count', v_left,
      'upcoming_7d_dues', v_upcoming_7d_dues,
      'upcoming_7d_count', v_upcoming_7d_count,
      'pending_bed_requests', v_pending_requests
    ),
    'buildings', v_buildings,
    'top_overdue_residents', v_top_overdue,
    'complaints', v_complaints_obj
  );
end
$$;

revoke execute on function public.dashboard_analytics(uuid, uuid, date, date, date) from public, anon;
grant execute on function public.dashboard_analytics(uuid, uuid, date, date, date) to authenticated;

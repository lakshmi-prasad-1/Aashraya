-- Detailed owner/manager dashboard analytics RPC.
-- Security invoker: runs with the caller's permissions and row level security (including building_access).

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

  -- Previous period comparison
  if v_fees then
    select coalesce(sum(b.amount + b.adjustment), 0)
      into v_prev_billed
      from public.due_balances b
     where b.organization_id = p_org
       and (p_building is null or b.building_id = p_building)
       and b.due_date between v_prev_from and v_prev_to;

    select coalesce(sum(p.amount), 0)
      into v_prev_collected
      from public.payments p
     where p.organization_id = p_org
       and (p_building is null or p.building_id = p_building)
       and p.reversed_at is null
       and p.paid_on between v_prev_from and v_prev_to;
  end if;

  select coalesce(sum(s.amount), 0)
    into v_prev_spent
    from public.spending_entries s
   where s.organization_id = p_org
     and (p_building is null or s.building_id = p_building)
     and s.spent_on between v_prev_from and v_prev_to;

  -- 6-month trend ending at selected month (p_to)
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'month', to_char(m.d, 'YYYY-MM'),
        'billed', m.billed,
        'collected', m.collected,
        'spent', m.spent,
        'net', m.collected - m.spent
      )
      order by m.d
    ),
    '[]'::jsonb
  )
    into v_monthly_trend
    from (
      select
        gs.d::date as d,
        case when v_fees then (
          select coalesce(sum(b.amount + b.adjustment), 0)
            from public.due_balances b
           where b.organization_id = p_org
             and (p_building is null or b.building_id = p_building)
             and b.due_date >= gs.d::date
             and b.due_date < (gs.d + interval '1 month')::date
        ) else 0 end as billed,
        case when v_fees then (
          select coalesce(sum(p.amount), 0)
            from public.payments p
           where p.organization_id = p_org
             and (p_building is null or p.building_id = p_building)
             and p.reversed_at is null
             and p.paid_on >= gs.d::date
             and p.paid_on < (gs.d + interval '1 month')::date
        ) else 0 end as collected,
        (
          select coalesce(sum(s.amount), 0)
            from public.spending_entries s
           where s.organization_id = p_org
             and (p_building is null or s.building_id = p_building)
             and s.spent_on >= gs.d::date
             and s.spent_on < (gs.d + interval '1 month')::date
        ) as spent
      from generate_series(v_end_month - interval '5 months', v_end_month, interval '1 month') as gs(d)
    ) m;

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

  -- Building-by-building comparison
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', b.id,
        'name', b.name,
        'code', b.code,
        'total_beds', coalesce((
          select count(*)::int from public.bed_directory d
           where d.building_id = b.id
        ), 0),
        'occupied_beds', coalesce((
          select count(*)::int from public.bed_directory d
           where d.building_id = b.id and d.bed_status = 'active' and d.resident_id is not null
        ), 0),
        'vacant_beds', coalesce((
          select count(*)::int from public.bed_directory d
           where d.building_id = b.id and d.bed_status = 'active' and d.resident_id is null
        ), 0),
        'unavailable_beds', coalesce((
          select count(*)::int from public.bed_directory d
           where d.building_id = b.id and d.bed_status <> 'active'
        ), 0),
        'active_residents', coalesce((
          select count(*)::int from public.residents r
           where r.building_id = b.id and r.status = 'active' and r.archived_at is null
        ), 0),
        'billed', case when v_fees then coalesce((
          select sum(db.amount + db.adjustment) from public.due_balances db
           where db.building_id = b.id and db.due_date between p_from and p_to
        ), 0) else 0 end,
        'collected', case when v_fees then coalesce((
          select sum(p.amount) from public.payments p
           where p.building_id = b.id and p.reversed_at is null and p.paid_on between p_from and p_to
        ), 0) else 0 end,
        'expenses', coalesce((
          select sum(e.amount) from public.expenses e
           where e.building_id = b.id and e.voided_at is null and e.expense_date between p_from and p_to
        ), 0),
        'overdue', case when v_fees then coalesce((
          select sum(db.outstanding) from public.due_balances db
           where db.building_id = b.id and db.outstanding > 0 and db.due_date < p_today
        ), 0) else 0 end,
        'overdue_residents', case when v_fees then coalesce((
          select count(distinct db.resident_id)::int from public.due_balances db
           where db.building_id = b.id and db.outstanding > 0 and db.due_date < p_today
        ), 0) else 0 end,
        'open_complaints', case when v_complaints then coalesce((
          select count(*)::int from public.complaints c
           where c.building_id = b.id and c.status in ('open', 'assigned', 'in_progress')
        ), 0) else 0 end
      )
      order by b.name
    ),
    '[]'::jsonb
  )
    into v_buildings
    from public.buildings b
   where b.organization_id = p_org
     and b.archived_at is null
     and (p_building is null or b.id = p_building);

  -- Top overdue residents
  if v_fees then
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'id', t.id,
          'full_name', t.full_name,
          'code', t.code,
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
         group by r.id, r.full_name, r.code, r.building_id, b.name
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

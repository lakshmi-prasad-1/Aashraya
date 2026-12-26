-- Performance: make the access-rule helpers cheap.
--
-- Before: has_permission(), can_access_building() and is_org_owner() were SECURITY DEFINER SQL functions that Postgres
-- cannot inline, and they were called once per row by almost every policy (and each ran 3-6 lookups). A list of 3,000 dues
-- cost 6+ seconds; dashboard and fee totals hit the 8 second statement limit at about 200 residents.
--
-- Now: small SECURITY DEFINER set-returning helpers (_owner_orgs, _perm_orgs, _building_ids, _is_platform_admin) and every
-- policy uses them in the form `org IN (select _perm_orgs('k'))`. The subquery does not depend on the row, so Postgres runs it
-- ONCE per query and hashes the result. (Wrapping the old functions does not work: Postgres will not inline a function whose
-- body contains a sub-select.)

-- ---------------------------------------------------------------------------
-- Definer helpers (evaluated once per statement)
-- ---------------------------------------------------------------------------
create or replace function public._is_platform_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select p.is_platform_admin from public.profiles p where p.id = (select auth.uid()) and p.status = 'active'),
    false);
$$;

create or replace function public._owner_orgs()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select m.organization_id
  from public.org_members m
  join public.roles r on r.organization_id = m.organization_id and r.id = m.role_id
  join public.organizations o on o.id = m.organization_id
  where m.profile_id = (select auth.uid()) and m.status = 'active' and r.is_owner and o.status = 'active';
$$;

create or replace function public._perm_orgs(perm text)
returns setof uuid language sql stable security definer set search_path = '' as $$
  select m.organization_id
  from public.org_members m
  join public.roles r on r.organization_id = m.organization_id and r.id = m.role_id
  join public.organizations o on o.id = m.organization_id
  where m.profile_id = (select auth.uid()) and m.status = 'active' and o.status = 'active' and r.is_owner
  union
  select m.organization_id
  from public.org_members m
  join public.role_permissions rp on rp.organization_id = m.organization_id and rp.role_id = m.role_id
  join public.organizations o on o.id = m.organization_id
  where m.profile_id = (select auth.uid()) and m.status = 'active' and o.status = 'active' and rp.permission_key = perm;
$$;

create or replace function public._building_ids()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select b.id from public.buildings b where b.organization_id in (select public._owner_orgs())
  union
  select ba.building_id
  from public.org_members m
  join public.building_access ba on ba.organization_id = m.organization_id and ba.member_id = m.id
  join public.organizations o on o.id = m.organization_id
  where m.profile_id = (select auth.uid()) and m.status = 'active' and o.status = 'active';
$$;

-- All permission keys the signed-in user holds in one organization (one call instead of one call per permission).
create or replace function public.my_permissions(p_org uuid)
returns text[] language sql stable security definer set search_path = '' as $$
  select case
    when (select public._is_platform_admin()) or p_org in (select public._owner_orgs())
      then coalesce((select array_agg(k.key order by k.key) from public.permissions k), '{}')
    else coalesce((
      select array_agg(distinct rp.permission_key)
      from public.org_members m
      join public.role_permissions rp on rp.organization_id = m.organization_id and rp.role_id = m.role_id
      join public.organizations o on o.id = m.organization_id
      where m.organization_id = p_org and m.profile_id = (select auth.uid()) and m.status = 'active' and o.status = 'active'
    ), '{}')
  end;
$$;

revoke execute on function public._is_platform_admin(), public._owner_orgs(), public._perm_orgs(text), public._building_ids(), public.my_permissions(uuid) from public, anon;
grant execute on function public._is_platform_admin(), public._owner_orgs(), public._perm_orgs(text), public._building_ids(), public.my_permissions(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Rewrite every policy in the public schema to use the once-per-query set form.
--   has_permission(org, 'k')   -> platform admin OR org IN (select _perm_orgs('k'))
--   can_access_building(b)     -> platform admin OR b   IN (select _building_ids())
--   is_org_owner(org)          -> org IN (select _owner_orgs())
--   is_platform_admin()        -> (select _is_platform_admin())          (evaluated once, not per row)
-- Same meaning as before. The original helper functions are left untouched for use inside database functions,
-- where they run once per call. NEW POLICIES MUST USE THE SET FORM (see docs/AUDIT.md section 6).
-- ---------------------------------------------------------------------------
do $mig$
declare
  r record;
  q text;
  w text;
  nq text;
  nw text;
  n_changed int := 0;
  fix text;
begin
  for r in
    select c.relname as tbl, p.polname,
           pg_get_expr(p.polqual, p.polrelid) as qual, pg_get_expr(p.polwithcheck, p.polrelid) as chk
    from pg_policy p join pg_class c on c.oid = p.polrelid join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
  loop
    q := r.qual; w := r.chk;
    foreach fix in array array['q', 'w'] loop
      declare e text := case fix when 'q' then q else w end;
      begin
        if e is not null then
          e := regexp_replace(e, '(?:public\.)?\mhas_permission\(\s*([A-Za-z0-9_."]+)\s*,\s*(''[^'']*''(?:::text)?)\s*\)',
                              '((SELECT public._is_platform_admin()) OR \1 IN (SELECT public._perm_orgs(\2)))', 'g');
          e := regexp_replace(e, '(?:public\.)?\mcan_access_building\(\s*([A-Za-z0-9_."]+)\s*\)',
                              '((SELECT public._is_platform_admin()) OR \1 IN (SELECT public._building_ids()))', 'g');
          e := regexp_replace(e, '(?:public\.)?\mis_org_owner\(\s*([A-Za-z0-9_."]+)\s*\)',
                              '(\1 IN (SELECT public._owner_orgs()))', 'g');
          e := regexp_replace(e, '(?:public\.)?\mis_platform_admin\(\)', '(SELECT public._is_platform_admin())', 'g');
        end if;
        if fix = 'q' then nq := e; else nw := e; end if;
      end;
    end loop;

    if nq is distinct from r.qual or nw is distinct from r.chk then
      if nq is not null and nw is not null then
        execute format('alter policy %I on public.%I using (%s) with check (%s)', r.polname, r.tbl, nq, nw);
      elsif nq is not null then
        execute format('alter policy %I on public.%I using (%s)', r.polname, r.tbl, nq);
      else
        execute format('alter policy %I on public.%I with check (%s)', r.polname, r.tbl, nw);
      end if;
      n_changed := n_changed + 1;
    end if;
  end loop;
  raise notice 'policies rewritten: %', n_changed;

  -- nothing may still call the slow per-row helpers with a column argument
  if exists (
    select 1 from pg_policy p join pg_class c on c.oid = p.polrelid join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and (coalesce(pg_get_expr(p.polqual, p.polrelid), '') || ' ' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), ''))
          ~ '\m(has_permission|can_access_building|is_org_owner)\('
  ) then
    raise exception 'some policies still use the per-row helpers: %', (
      select string_agg(c.relname || '.' || p.polname, ', ')
      from pg_policy p join pg_class c on c.oid = p.polrelid join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and (coalesce(pg_get_expr(p.polqual, p.polrelid), '') || ' ' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), ''))
            ~ '\m(has_permission|can_access_building|is_org_owner)\(');
  end if;
end
$mig$;

-- ---------------------------------------------------------------------------
-- Indexes on the columns the dashboard, reports, search and policies filter by
-- ---------------------------------------------------------------------------
create index if not exists beds_building_idx on public.beds (building_id) where archived_at is null;
create index if not exists fee_dues_org_due_idx on public.fee_dues (organization_id, due_date);
create index if not exists fee_dues_building_due_idx on public.fee_dues (building_id, due_date);
create index if not exists payments_org_paid_idx on public.payments (organization_id, paid_on) where reversed_at is null;
create index if not exists payments_building_paid_idx on public.payments (building_id, paid_on) where reversed_at is null;
create index if not exists expenses_org_date_idx on public.expenses (organization_id, expense_date) where voided_at is null;
create index if not exists expenses_building_date_idx on public.expenses (building_id, expense_date) where voided_at is null;
create index if not exists complaints_building_status_idx on public.complaints (building_id, status);
create index if not exists notifications_unread_idx on public.notifications (recipient, organization_id) where read_at is null;
create index if not exists audit_logs_org_id_idx on public.audit_logs (organization_id, id desc);
create index if not exists residents_org_status_idx on public.residents (organization_id, status) where archived_at is null;
create index if not exists fee_adjustments_resident_idx on public.fee_adjustments (resident_id);
create index if not exists staff_advances_salary_idx on public.staff_advances (salary_payment_id) where salary_payment_id is not null;
-- beds_room_idx duplicates the leading column of beds_unique_label
drop index if exists public.beds_room_idx;

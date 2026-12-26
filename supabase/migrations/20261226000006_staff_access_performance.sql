-- can_access_staff(id) was the last access helper still called once per row (about 16 ms per salary row, which made the
-- manager's dashboard take 7 seconds). Same treatment as the other helpers: a set-returning definer function that Postgres
-- evaluates once per query, and policies that use `staff_id IN (select _staff_ids())`.
create or replace function public._staff_ids()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select s.id
  from public.staff s
  where s.organization_id in (select public.my_org_ids())
    and (
      s.organization_id in (select public._owner_orgs())
      or not exists (select 1 from public.staff_buildings sb where sb.staff_id = s.id)
      or exists (select 1 from public.staff_buildings sb
                 where sb.staff_id = s.id and sb.building_id in (select public._building_ids()))
    );
$$;
revoke execute on function public._staff_ids() from public, anon;
grant execute on function public._staff_ids() to authenticated;

do $mig$
declare
  r record;
  nq text;
  nw text;
  pat constant text := '(?:public\.)?\mcan_access_staff\(\s*([A-Za-z0-9_."]+)\s*\)';
  rep constant text := '((SELECT public._is_platform_admin()) OR \1 IN (SELECT public._staff_ids()))';
begin
  for r in
    select c.relname as tbl, p.polname,
           pg_get_expr(p.polqual, p.polrelid) as qual, pg_get_expr(p.polwithcheck, p.polrelid) as chk
    from pg_policy p join pg_class c on c.oid = p.polrelid join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and (coalesce(pg_get_expr(p.polqual, p.polrelid), '') || ' ' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '')) ~ 'can_access_staff\('
  loop
    nq := case when r.qual is null then null else regexp_replace(r.qual, pat, rep, 'g') end;
    nw := case when r.chk is null then null else regexp_replace(r.chk, pat, rep, 'g') end;
    if nq is not null and nw is not null then
      execute format('alter policy %I on public.%I using (%s) with check (%s)', r.polname, r.tbl, nq, nw);
    elsif nq is not null then
      execute format('alter policy %I on public.%I using (%s)', r.polname, r.tbl, nq);
    else
      execute format('alter policy %I on public.%I with check (%s)', r.polname, r.tbl, nw);
    end if;
  end loop;
  if exists (
    select 1 from pg_policy p join pg_class c on c.oid = p.polrelid join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and (coalesce(pg_get_expr(p.polqual, p.polrelid), '') || ' ' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '')) ~ 'can_access_staff\('
  ) then
    raise exception 'some policies still use can_access_staff';
  end if;
end
$mig$;

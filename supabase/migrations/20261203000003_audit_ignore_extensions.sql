-- The audit should flag OUR functions only, not helper functions that belong to extensions (btree_gist adds hundreds).
create or replace function public.audit_security()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'tables_without_rls', coalesce((
      select jsonb_agg(c.relname order by c.relname) from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity), '[]'::jsonb),
    'anon_table_privileges', coalesce((
      select jsonb_agg(distinct table_name) from information_schema.role_table_grants
       where table_schema = 'public' and grantee = 'anon'), '[]'::jsonb),
    'anon_callable_functions', coalesce((
      select jsonb_agg(p.proname order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.prokind = 'f' and p.prorettype <> 'trigger'::regtype
         and has_function_privilege('anon', p.oid, 'execute')
         and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')), '[]'::jsonb),
    'definer_without_search_path', coalesce((
      select jsonb_agg(p.proname order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.prosecdef
         and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
         and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) cfg where cfg like 'search_path=%')), '[]'::jsonb),
    'public_buckets', coalesce((select jsonb_agg(id) from storage.buckets where public), '[]'::jsonb),
    'tables_checked', (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r')
  );
$$;
revoke execute on function public.audit_security() from public, anon, authenticated;
grant execute on function public.audit_security() to service_role;

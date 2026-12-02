-- Phase 9: security hardening.
-- 1) Login throttling: five wrong passwords for one login ID lock that ID for 15 minutes.
--    Counts are kept for IDs that do not exist too, so an attacker cannot tell real IDs from fake ones.
-- 2) audit_security(): a read-only report used by the security check script (and runnable any time) that lists
--    anything unsafe: tables without row level security, anonymous access, definer functions without a fixed search path.

create table public.login_throttle (
  login_key text primary key,
  fails integer not null default 0,
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.login_throttle enable row level security;
revoke all on public.login_throttle from anon, authenticated;

create or replace function public.login_locked_until(p_login text)
returns timestamptz language sql stable security definer set search_path = '' as $$
  select locked_until from public.login_throttle
   where login_key = lower(trim(p_login)) and locked_until > now();
$$;

create or replace function public.login_record_failure(p_login text)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare v_key text := lower(trim(p_login)); v_fails integer; v_lock timestamptz;
begin
  if length(v_key) = 0 or length(v_key) > 100 then return null; end if;
  insert into public.login_throttle (login_key, fails) values (v_key, 1)
  on conflict (login_key) do update set
    fails = case when public.login_throttle.locked_until is not null and public.login_throttle.locked_until <= now() then 1
                 else public.login_throttle.fails + 1 end,
    updated_at = now()
  returning fails into v_fails;
  if v_fails >= 5 then
    v_lock := now() + interval '15 minutes';
    update public.login_throttle set locked_until = v_lock, fails = 0 where login_key = v_key;
  end if;
  return v_lock;
end $$;

create or replace function public.login_record_success(p_login text)
returns void language sql security definer set search_path = '' as $$
  delete from public.login_throttle where login_key = lower(trim(p_login));
$$;

revoke execute on function public.login_locked_until(text), public.login_record_failure(text), public.login_record_success(text) from public, anon, authenticated;
grant execute on function public.login_locked_until(text), public.login_record_failure(text), public.login_record_success(text) to service_role;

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
         and has_function_privilege('anon', p.oid, 'execute')), '[]'::jsonb),
    'definer_without_search_path', coalesce((
      select jsonb_agg(p.proname order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.prosecdef
         and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) cfg where cfg like 'search_path=%')), '[]'::jsonb),
    'public_buckets', coalesce((select jsonb_agg(id) from storage.buckets where public), '[]'::jsonb),
    'tables_checked', (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r')
  );
$$;
revoke execute on function public.audit_security() from public, anon, authenticated;
grant execute on function public.audit_security() to service_role;

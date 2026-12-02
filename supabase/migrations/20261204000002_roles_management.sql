-- Roles and permissions management. The database already stored per-organization roles and permissions; these
-- functions let an owner create custom roles (for example "Accountant" or "Warden") and change what a role may do,
-- each as one all-or-nothing step. The Owner role can never be changed, and the default Manager and Staff roles
-- cannot be deleted (the Team page relies on them).

create or replace function public.set_role_permissions(p_role uuid, p_keys text[])
returns void language plpgsql security definer set search_path = '' as $$
declare r public.roles;
begin
  select * into r from public.roles where id = p_role for update;
  if not found then raise exception 'Role not found' using errcode = '23503'; end if;
  if not public.has_permission(r.organization_id, 'roles.manage') then raise exception 'Not allowed' using errcode = '42501'; end if;
  if r.is_owner then raise exception 'The Owner role always has full access and cannot be changed' using errcode = '23514'; end if;
  delete from public.role_permissions where role_id = p_role;
  insert into public.role_permissions (organization_id, role_id, permission_key)
    select r.organization_id, p_role, k from (select distinct unnest(coalesce(p_keys, '{}')) as k) s
     where exists (select 1 from public.permissions p where p.key = s.k);
end $$;

create or replace function public.create_custom_role(p_org uuid, p_name text, p_keys text[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_name text := trim(coalesce(p_name, ''));
begin
  if not public.has_permission(p_org, 'roles.manage') then raise exception 'Not allowed' using errcode = '42501'; end if;
  if length(v_name) = 0 or length(v_name) > 40 then raise exception 'Give the role a name of up to 40 characters' using errcode = '23514'; end if;
  if exists (select 1 from public.roles where organization_id = p_org and lower(name) = lower(v_name)) then
    raise exception 'A role with that name already exists' using errcode = '23505';
  end if;
  insert into public.roles (organization_id, name) values (p_org, v_name) returning id into v_id;
  insert into public.role_permissions (organization_id, role_id, permission_key)
    select p_org, v_id, k from (select distinct unnest(coalesce(p_keys, '{}')) as k) s
     where exists (select 1 from public.permissions p where p.key = s.k);
  return v_id;
end $$;

create or replace function public.delete_custom_role(p_role uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.roles; v_members integer;
begin
  select * into r from public.roles where id = p_role for update;
  if not found then raise exception 'Role not found' using errcode = '23503'; end if;
  if not public.has_permission(r.organization_id, 'roles.manage') then raise exception 'Not allowed' using errcode = '42501'; end if;
  if r.is_owner or r.name in ('Owner', 'Manager', 'Staff') then raise exception 'The default roles cannot be deleted' using errcode = '23514'; end if;
  select count(*) into v_members from public.org_members where role_id = p_role;
  if v_members > 0 then
    raise exception 'Move the % person(s) with this role to another role first', v_members using errcode = '23514';
  end if;
  delete from public.roles where id = p_role;
end $$;

revoke execute on function public.set_role_permissions(uuid, text[]), public.create_custom_role(uuid, text, text[]), public.delete_custom_role(uuid) from public, anon;
grant execute on function public.set_role_permissions(uuid, text[]), public.create_custom_role(uuid, text, text[]), public.delete_custom_role(uuid) to authenticated;

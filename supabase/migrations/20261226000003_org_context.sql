-- One call for everything a page needs to know about the organization in the URL: the organization itself, the signed-in
-- user's permissions in it, their role name and their unread notification count. Replaces 1 organization lookup,
-- 9-15 has_permission calls, 1 role lookup and 1 notification count on every page view.
-- SECURITY INVOKER: the organization is only returned if row level security lets the user see it.
create or replace function public.my_org_context(p_slug text)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'org', jsonb_build_object('id', o.id, 'name', o.name, 'slug', o.slug, 'city', o.city, 'status', o.status,
                              'currency', o.currency, 'timezone', o.timezone),
    'permissions', to_jsonb(public.my_permissions(o.id)),
    'role', (select r.name from public.org_members m join public.roles r on r.organization_id = m.organization_id and r.id = m.role_id
              where m.organization_id = o.id and m.profile_id = (select auth.uid()) limit 1),
    'unread', (select count(*) from public.notifications n
                where n.organization_id = o.id and n.recipient = (select auth.uid()) and n.read_at is null)
  )
  from public.organizations o
  where o.slug = p_slug;
$$;
revoke execute on function public.my_org_context(text) from public, anon;
grant execute on function public.my_org_context(text) to authenticated;

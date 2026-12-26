-- Adds the two counts shown as badges in the sidebar (open complaints, pending room-change requests).
-- They are only counted for people who hold the permission that lets them act on them.
create or replace function public.my_org_context(p_slug text)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with ctx as (
    select o.*, public.my_permissions(o.id) as perms from public.organizations o where o.slug = p_slug
  )
  select jsonb_build_object(
    'org', jsonb_build_object('id', c.id, 'name', c.name, 'slug', c.slug, 'city', c.city, 'status', c.status,
                              'currency', c.currency, 'timezone', c.timezone),
    'permissions', to_jsonb(c.perms),
    'role', (select r.name from public.org_members m join public.roles r on r.organization_id = m.organization_id and r.id = m.role_id
              where m.organization_id = c.id and m.profile_id = (select auth.uid()) limit 1),
    'unread', (select count(*) from public.notifications n
                where n.organization_id = c.id and n.recipient = (select auth.uid()) and n.read_at is null),
    'open_complaints', case when 'complaints.manage' = any (c.perms) then
        (select count(*) from public.complaints k where k.organization_id = c.id and k.status in ('open', 'assigned', 'in_progress')) end,
    'pending_requests', case when 'residents.manage' = any (c.perms) then
        (select count(*) from public.resident_bed_change_requests q where q.organization_id = c.id and q.status = 'pending') end
  )
  from ctx c;
$$;

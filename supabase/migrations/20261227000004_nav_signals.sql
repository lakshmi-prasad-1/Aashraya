-- The sidebar shows what needs attention (notifications, new enquiries, room change requests, complaints, overdue rent).
-- Those counts used to be computed inside my_org_context, which runs on EVERY page navigation although only the layout
-- shows them. They now live in nav_signals(), called once by the layout (on a full load and after a change is saved).
-- my_org_context keeps only what every page needs: the organization, the permissions and the role.

create or replace function public.my_org_context(p_slug text)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with ctx as (
    select o.*, public.my_permissions(o.id) as perms from public.organizations o where o.slug = p_slug
  )
  select jsonb_build_object(
    'org', jsonb_build_object('id', c.id, 'name', c.name, 'slug', c.slug, 'city', c.city, 'status', c.status,
                              'currency', c.currency, 'timezone', c.timezone,
                              'plan', c.plan, 'plan_until', c.plan_until, 'bed_limit', c.bed_limit),
    'permissions', to_jsonb(c.perms),
    'role', (select r.name from public.org_members m join public.roles r on r.organization_id = m.organization_id and r.id = m.role_id
              where m.organization_id = c.id and m.profile_id = (select auth.uid()) limit 1)
  )
  from ctx c;
$$;

-- Counts are only returned for people who hold the permission that lets them act on the item.
-- "Overdue" uses the organization's own time zone for today's date.
create or replace function public.nav_signals(p_slug text)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with ctx as (
    select o.id, public.my_permissions(o.id) as perms, (now() at time zone o.timezone)::date as today
      from public.organizations o where o.slug = p_slug
  )
  select jsonb_build_object(
    'unread', (select count(*) from public.notifications n
                where n.organization_id = c.id and n.recipient = (select auth.uid()) and n.read_at is null),
    'open_complaints', case when 'complaints.manage' = any (c.perms) then
        (select count(*) from public.complaints k where k.organization_id = c.id and k.status in ('open', 'assigned', 'in_progress')) end,
    'pending_requests', case when 'residents.manage' = any (c.perms) then
        (select count(*) from public.resident_bed_change_requests q where q.organization_id = c.id and q.status = 'pending') end,
    'new_enquiries', case when 'residents.manage' = any (c.perms) then
        (select count(*) from public.enquiries e where e.organization_id = c.id and e.status = 'new') end,
    'overdue', case when 'fees.view' = any (c.perms) then
        (select jsonb_build_object('residents', count(distinct d.resident_id), 'amount', coalesce(sum(d.outstanding), 0))
           from public.due_balances d
          where d.organization_id = c.id and d.due_date < c.today and d.outstanding > 0) end
  )
  from ctx c;
$$;

revoke execute on function public.nav_signals(text) from public, anon;
grant execute on function public.nav_signals(text) to authenticated;

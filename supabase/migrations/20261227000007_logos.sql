-- Logos for an organization and for each of its buildings, set by the owner.
--
-- The picture lives in a private storage bucket (only the server reads it, like attachments) as a small PNG, one file per
-- organization or building. `logo_updated_at` says whether there is a logo and doubles as the version in the picture's
-- address, so a new upload shows at once while old ones stay cached by the browser.
-- Who may change it is decided by the existing update rules on organizations (org.manage) and buildings (buildings.manage
-- and access to that building): the app updates this column as the signed-in user BEFORE any file is stored.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('logos', 'logos', false, 1048576, array['image/png'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

alter table public.organizations add column logo_updated_at timestamptz;
alter table public.buildings add column logo_updated_at timestamptz;

-- Every page already loads the organization through this function; it now carries the logo version too.
create or replace function public.my_org_context(p_slug text)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with ctx as (
    select o.*, public.my_permissions(o.id) as perms from public.organizations o where o.slug = p_slug
  )
  select jsonb_build_object(
    'org', jsonb_build_object('id', c.id, 'name', c.name, 'slug', c.slug, 'city', c.city, 'status', c.status,
                              'currency', c.currency, 'timezone', c.timezone,
                              'plan', c.plan, 'plan_until', c.plan_until, 'bed_limit', c.bed_limit,
                              'logo_updated_at', c.logo_updated_at),
    'permissions', to_jsonb(c.perms),
    'role', (select r.name from public.org_members m join public.roles r on r.organization_id = m.organization_id and r.id = m.role_id
              where m.organization_id = c.id and m.profile_id = (select auth.uid()) limit 1)
  )
  from ctx c;
$$;

-- For a resident's login: their organization and building, with the logo versions. Residents cannot read those tables
-- directly, so this returns only their own two rows.
create or replace function public.my_branding()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare rl public.resident_logins;
begin
  rl := public._my_resident_login();
  return (select jsonb_build_object('org_id', o.id, 'org_logo', o.logo_updated_at, 'building_id', b.id, 'building_logo', b.logo_updated_at)
            from public.organizations o
            join public.buildings b on b.id = rl.building_id and b.organization_id = o.id
           where o.id = rl.organization_id);
end $$;
revoke execute on function public.my_branding() from public, anon;
grant execute on function public.my_branding() to authenticated;

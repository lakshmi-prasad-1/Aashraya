-- Phase 1: tenancy core (profiles, organizations, roles/permissions, members, buildings, building_access)
-- Every table has RLS enabled. Helper functions are SECURITY DEFINER so policies never recurse.

create extension if not exists btree_gist;

-- ---------------------------------------------------------------------------
-- Utility: updated_at trigger
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- Profiles (one per auth user, global login)
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  login_id text not null,
  full_name text not null,
  phone text,
  must_change_password boolean not null default true,
  is_platform_admin boolean not null default false,
  status text not null default 'active' check (status in ('active', 'disabled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index profiles_login_id_key on public.profiles (lower(login_id));
create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Organizations ("foundations")
-- ---------------------------------------------------------------------------
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  address text,
  city text,
  state text,
  pincode text,
  timezone text not null default 'Asia/Kolkata',
  currency text not null default 'INR',
  expected_building_count integer check (expected_building_count is null or expected_building_count >= 0),
  avg_strength integer check (avg_strength is null or avg_strength >= 0),
  status text not null default 'active' check (status in ('active', 'suspended')),
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger organizations_updated_at before update on public.organizations
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Permissions catalogue + per-organization roles
-- ---------------------------------------------------------------------------
create table public.permissions (
  key text primary key,
  description text not null
);

insert into public.permissions (key, description) values
  ('org.manage',          'Edit organization settings'),
  ('members.manage',      'Create and edit owners, managers, staff logins and building access'),
  ('roles.manage',        'Edit roles and permissions'),
  ('buildings.view',      'View buildings, floors, rooms and beds'),
  ('buildings.manage',    'Create and edit buildings, floors, rooms and beds'),
  ('inventory.manage',    'Manage inventory and assets'),
  ('residents.view',      'View residents'),
  ('residents.manage',    'Add and edit residents, check-in and check-out'),
  ('fees.view',           'View fee plans, dues and payments'),
  ('fees.manage',         'Create fee plans and assign fees'),
  ('payments.record',     'Record payments and issue receipts'),
  ('payments.reverse',    'Reverse payments'),
  ('fees.waive',          'Waive or adjust dues'),
  ('staff.view',          'View staff'),
  ('staff.manage',        'Manage staff and salaries'),
  ('expenses.manage',     'Record and edit expenses'),
  ('reports.view',        'View dashboards and reports'),
  ('complaints.manage',   'Manage complaints and maintenance');

create table public.roles (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  is_owner boolean not null default false,
  created_at timestamptz not null default now(),
  unique (organization_id, name),
  unique (organization_id, id)
);
-- at most one owner-type role per organization
create unique index roles_one_owner_role on public.roles (organization_id) where is_owner;

create table public.role_permissions (
  organization_id uuid not null,
  role_id uuid not null,
  permission_key text not null references public.permissions (key),
  primary key (role_id, permission_key),
  foreign key (organization_id, role_id) references public.roles (organization_id, id) on delete cascade
);

-- ---------------------------------------------------------------------------
-- Members (a profile's membership in an organization)
-- ---------------------------------------------------------------------------
create table public.org_members (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  role_id uuid not null,
  status text not null default 'active' check (status in ('active', 'disabled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, profile_id),
  unique (organization_id, id),
  foreign key (organization_id, role_id) references public.roles (organization_id, id)
);
create index org_members_profile_idx on public.org_members (profile_id) where status = 'active';
create trigger org_members_updated_at before update on public.org_members
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Buildings + building access
-- ---------------------------------------------------------------------------
create table public.buildings (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  code text,
  address text,
  notes text,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id)
);
create unique index buildings_org_name_key on public.buildings (organization_id, lower(name)) where archived_at is null;
create trigger buildings_updated_at before update on public.buildings
  for each row execute function public.set_updated_at();

create table public.building_access (
  organization_id uuid not null,
  member_id uuid not null,
  building_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (member_id, building_id),
  foreign key (organization_id, member_id) references public.org_members (organization_id, id) on delete cascade,
  foreign key (organization_id, building_id) references public.buildings (organization_id, id) on delete cascade
);
create index building_access_building_idx on public.building_access (building_id);

-- ---------------------------------------------------------------------------
-- Helper functions used by RLS (SECURITY DEFINER avoids policy recursion)
-- ---------------------------------------------------------------------------
create or replace function public.is_platform_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select p.is_platform_admin from public.profiles p
      where p.id = auth.uid() and p.status = 'active'),
    false);
$$;

create or replace function public.my_org_ids()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select m.organization_id
  from public.org_members m
  join public.profiles p on p.id = m.profile_id
  join public.organizations o on o.id = m.organization_id
  where m.profile_id = auth.uid()
    and m.status = 'active' and p.status = 'active' and o.status = 'active';
$$;

create or replace function public.is_org_owner(org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.org_members m
    join public.roles r on r.organization_id = m.organization_id and r.id = m.role_id
    where m.organization_id = org and m.profile_id = auth.uid()
      and m.status = 'active' and r.is_owner
      and exists (select 1 from public.organizations o where o.id = org and o.status = 'active'));
$$;

create or replace function public.has_permission(org uuid, perm text)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_platform_admin()
    or public.is_org_owner(org)
    or exists (
      select 1
      from public.org_members m
      join public.role_permissions rp
        on rp.organization_id = m.organization_id and rp.role_id = m.role_id
      where m.organization_id = org and m.profile_id = auth.uid()
        and m.status = 'active' and rp.permission_key = perm
        and exists (select 1 from public.organizations o where o.id = org and o.status = 'active'));
$$;

create or replace function public.can_access_building(bid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_platform_admin()
    or exists (
      select 1 from public.buildings b
      where b.id = bid
        and (
          public.is_org_owner(b.organization_id)
          or exists (
            select 1
            from public.org_members m
            join public.building_access ba
              on ba.organization_id = m.organization_id and ba.member_id = m.id
            where m.organization_id = b.organization_id
              and m.profile_id = auth.uid() and m.status = 'active'
              and ba.building_id = b.id
              and exists (select 1 from public.organizations o
                          where o.id = b.organization_id and o.status = 'active'))));
$$;

grant execute on function public.is_platform_admin() to authenticated;
grant execute on function public.my_org_ids() to authenticated;
grant execute on function public.is_org_owner(uuid) to authenticated;
grant execute on function public.has_permission(uuid, text) to authenticated;
grant execute on function public.can_access_building(uuid) to authenticated;
revoke execute on function public.is_platform_admin() from anon, public;
revoke execute on function public.my_org_ids() from anon, public;
revoke execute on function public.is_org_owner(uuid) from anon, public;
revoke execute on function public.has_permission(uuid, text) from anon, public;
revoke execute on function public.can_access_building(uuid) from anon, public;

-- ---------------------------------------------------------------------------
-- Default roles for every new organization
-- ---------------------------------------------------------------------------
create or replace function public.create_default_roles()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  owner_role uuid;
  manager_role uuid;
  staff_role uuid;
begin
  insert into public.roles (organization_id, name, is_owner)
    values (new.id, 'Owner', true) returning id into owner_role;
  insert into public.roles (organization_id, name)
    values (new.id, 'Manager') returning id into manager_role;
  insert into public.roles (organization_id, name)
    values (new.id, 'Staff') returning id into staff_role;

  -- Owner gets everything implicitly (is_owner), but we store rows too for clarity in the UI.
  insert into public.role_permissions (organization_id, role_id, permission_key)
    select new.id, owner_role, key from public.permissions;

  insert into public.role_permissions (organization_id, role_id, permission_key)
    select new.id, manager_role, k from unnest(array[
      'buildings.view','buildings.manage','inventory.manage',
      'residents.view','residents.manage','fees.view','fees.manage',
      'payments.record','fees.waive','staff.view','staff.manage',
      'expenses.manage','reports.view','complaints.manage']) as k;

  insert into public.role_permissions (organization_id, role_id, permission_key)
    select new.id, staff_role, k from unnest(array[
      'buildings.view','residents.view','fees.view','complaints.manage']) as k;

  return new;
end $$;

create trigger organizations_default_roles after insert on public.organizations
  for each row execute function public.create_default_roles();

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.profiles          enable row level security;
alter table public.organizations     enable row level security;
alter table public.permissions       enable row level security;
alter table public.roles             enable row level security;
alter table public.role_permissions  enable row level security;
alter table public.org_members       enable row level security;
alter table public.buildings         enable row level security;
alter table public.building_access   enable row level security;

-- profiles: own row, platform admin, or people who share one of my organizations.
-- Writes happen through server-side (service role) account management, plus self-update of the password flag.
create policy profiles_select on public.profiles for select to authenticated using (
  id = auth.uid()
  or public.is_platform_admin()
  or exists (select 1 from public.org_members m
             where m.profile_id = profiles.id
               and m.organization_id in (select public.my_org_ids())));

-- organizations
create policy organizations_select on public.organizations for select to authenticated using (
  public.is_platform_admin() or id in (select public.my_org_ids()));
create policy organizations_insert on public.organizations for insert to authenticated
  with check (public.is_platform_admin());
create policy organizations_update on public.organizations for update to authenticated
  using (public.is_platform_admin() or public.has_permission(id, 'org.manage'))
  with check (public.is_platform_admin() or public.has_permission(id, 'org.manage'));

-- permissions catalogue is readable by everyone signed in
create policy permissions_select on public.permissions for select to authenticated using (true);

-- roles / role_permissions
create policy roles_select on public.roles for select to authenticated using (
  public.is_platform_admin() or organization_id in (select public.my_org_ids()));
create policy roles_write on public.roles for all to authenticated
  using (public.has_permission(organization_id, 'roles.manage') and not is_owner)
  with check (public.has_permission(organization_id, 'roles.manage') and not is_owner);

create policy role_permissions_select on public.role_permissions for select to authenticated using (
  public.is_platform_admin() or organization_id in (select public.my_org_ids()));
create policy role_permissions_write on public.role_permissions for all to authenticated
  using (public.has_permission(organization_id, 'roles.manage')
         and not exists (select 1 from public.roles r
                         where r.organization_id = role_permissions.organization_id
                           and r.id = role_permissions.role_id and r.is_owner))
  with check (public.has_permission(organization_id, 'roles.manage')
         and not exists (select 1 from public.roles r
                         where r.organization_id = role_permissions.organization_id
                           and r.id = role_permissions.role_id and r.is_owner));

-- org_members: members see colleagues; only 'members.manage' may change them
create policy org_members_select on public.org_members for select to authenticated using (
  public.is_platform_admin() or organization_id in (select public.my_org_ids()));
create policy org_members_write on public.org_members for all to authenticated
  using (public.has_permission(organization_id, 'members.manage'))
  with check (public.has_permission(organization_id, 'members.manage'));

-- buildings: visibility is building-scoped
create policy buildings_select on public.buildings for select to authenticated using (
  public.can_access_building(id));
create policy buildings_insert on public.buildings for insert to authenticated
  with check (public.has_permission(organization_id, 'buildings.manage'));
create policy buildings_update on public.buildings for update to authenticated
  using (public.has_permission(organization_id, 'buildings.manage') and public.can_access_building(id))
  with check (public.has_permission(organization_id, 'buildings.manage'));
-- no delete policy: buildings are archived, never deleted by clients

-- building_access
create policy building_access_select on public.building_access for select to authenticated using (
  public.is_platform_admin() or organization_id in (select public.my_org_ids()));
create policy building_access_write on public.building_access for all to authenticated
  using (public.has_permission(organization_id, 'members.manage'))
  with check (public.has_permission(organization_id, 'members.manage'));

-- Table privileges: signed-in users go through RLS; anonymous users get nothing.
revoke all on all tables in schema public from anon;
grant select, insert, update, delete on all tables in schema public to authenticated;

begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

-- Fixtures (inserted as the superuser, bypassing RLS) ------------------------
insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner_a@login.invalid'),
  ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mgr_a@login.invalid'),
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner_b@login.invalid');

insert into public.profiles (id, login_id, full_name) values
  ('00000000-0000-0000-0000-0000000000a1', 'owner_a', 'Owner A'),
  ('00000000-0000-0000-0000-0000000000a2', 'mgr_a', 'Manager A'),
  ('00000000-0000-0000-0000-0000000000b1', 'owner_b', 'Owner B');

insert into public.organizations (id, name, slug) values
  ('10000000-0000-0000-0000-00000000000a', 'Org A', 'org-a'),
  ('10000000-0000-0000-0000-00000000000b', 'Org B', 'org-b');

insert into public.org_members (id, organization_id, profile_id, role_id)
select '20000000-0000-0000-0000-0000000000a1', organization_id, '00000000-0000-0000-0000-0000000000a1', id
  from public.roles where organization_id = '10000000-0000-0000-0000-00000000000a' and name = 'Owner';
insert into public.org_members (id, organization_id, profile_id, role_id)
select '20000000-0000-0000-0000-0000000000a2', organization_id, '00000000-0000-0000-0000-0000000000a2', id
  from public.roles where organization_id = '10000000-0000-0000-0000-00000000000a' and name = 'Manager';
insert into public.org_members (id, organization_id, profile_id, role_id)
select '20000000-0000-0000-0000-0000000000b1', organization_id, '00000000-0000-0000-0000-0000000000b1', id
  from public.roles where organization_id = '10000000-0000-0000-0000-00000000000b' and name = 'Owner';

insert into public.buildings (id, organization_id, name) values
  ('30000000-0000-0000-0000-000000000a01', '10000000-0000-0000-0000-00000000000a', 'A Block 1'),
  ('30000000-0000-0000-0000-000000000a02', '10000000-0000-0000-0000-00000000000a', 'A Block 2'),
  ('30000000-0000-0000-0000-000000000b01', '10000000-0000-0000-0000-00000000000b', 'B Block 1');

-- Manager A is assigned only to A Block 1
insert into public.building_access (organization_id, member_id, building_id) values
  ('10000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-0000000000a2', '30000000-0000-0000-0000-000000000a01');

-- Helper to act as a given user
create or replace function pg_temp.act_as(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', uid::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;

-- Owner A sees both of their buildings, not Org B's -------------------------
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
select is((select count(*)::int from public.buildings), 2, 'owner A sees exactly their 2 buildings');
select is((select count(*)::int from public.organizations), 1, 'owner A sees only their own organization');
select is((select count(*)::int from public.buildings where organization_id = '10000000-0000-0000-0000-00000000000b'),
          0, 'owner A cannot see org B buildings');

-- Manager A is limited to the assigned building -----------------------------
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a2');
select is((select count(*)::int from public.buildings), 1, 'manager A sees only the assigned building');
select is((select name from public.buildings), 'A Block 1', 'manager A sees the correct building');
select throws_ok(
  $$ insert into public.org_members (organization_id, profile_id, role_id)
     select organization_id, '00000000-0000-0000-0000-0000000000b1', id from public.roles
      where organization_id = '10000000-0000-0000-0000-00000000000a' and name = 'Staff' $$,
  '42501', null, 'manager without members.manage cannot add members');

-- Owner B cannot write into Org A -------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-0000000000b1');
select throws_ok(
  $$ insert into public.buildings (organization_id, name) values ('10000000-0000-0000-0000-00000000000a', 'Sneaky') $$,
  '42501', null, 'owner B cannot create a building in org A');
select is((select count(*)::int from public.buildings), 1, 'owner B sees only org B building');

-- Cross-organization foreign keys are impossible -----------------------------
reset role;
select throws_ok(
  $$ insert into public.building_access (organization_id, member_id, building_id)
     values ('10000000-0000-0000-0000-00000000000a',
             '20000000-0000-0000-0000-0000000000a2',
             '30000000-0000-0000-0000-000000000b01') $$,
  '23503', null, 'building_access cannot link a member to another organization''s building');

select * from finish();
rollback;

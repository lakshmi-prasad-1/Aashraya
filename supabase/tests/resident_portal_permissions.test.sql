begin;
create extension if not exists pgtap with schema extensions;
select plan(20);

insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'resident_a@login.invalid'),
  ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'resident_b@login.invalid');

insert into public.profiles (id, login_id, full_name) values
  ('00000000-0000-0000-0000-0000000000c1', 'resident_a', 'Portal Resident A'),
  ('00000000-0000-0000-0000-0000000000c2', 'resident_b', 'Portal Resident B');

insert into public.organizations (id, name, slug) values
  ('10000000-0000-0000-0000-00000000000c', 'Portal Org', 'portal-org');

insert into public.buildings (id, organization_id, name) values
  ('30000000-0000-0000-0000-000000000c01', '10000000-0000-0000-0000-00000000000c', 'Portal Building');

insert into public.resident_types (id, organization_id, name, includes_stay, includes_food) values
  ('40000000-0000-0000-0000-0000000000c1', '10000000-0000-0000-0000-00000000000c', 'Stay only', true, false);

insert into public.residents (id, organization_id, building_id, resident_type_id, code, full_name, phone, address) values
  ('50000000-0000-0000-0000-0000000000c1', '10000000-0000-0000-0000-00000000000c', '30000000-0000-0000-0000-000000000c01', '40000000-0000-0000-0000-0000000000c1', 'P-001', 'Portal Resident A', '9876543210', 'Private Address A'),
  ('50000000-0000-0000-0000-0000000000c2', '10000000-0000-0000-0000-00000000000c', '30000000-0000-0000-0000-000000000c01', '40000000-0000-0000-0000-0000000000c1', 'P-002', 'Portal Resident B', '9876543211', 'Private Address B');

insert into public.resident_logins (profile_id, organization_id, building_id, resident_id) values
  ('00000000-0000-0000-0000-0000000000c1', '10000000-0000-0000-0000-00000000000c', '30000000-0000-0000-0000-000000000c01', '50000000-0000-0000-0000-0000000000c1'),
  ('00000000-0000-0000-0000-0000000000c2', '10000000-0000-0000-0000-00000000000c', '30000000-0000-0000-0000-000000000c01', '50000000-0000-0000-0000-0000000000c2');

insert into public.attachments (id, organization_id, building_id, entity_type, entity_id, file_name, mime_type, size_bytes, storage_path) values
  ('60000000-0000-0000-0000-0000000000c1', '10000000-0000-0000-0000-00000000000c', '30000000-0000-0000-0000-000000000c01',
   'resident_document', '50000000-0000-0000-0000-0000000000c1', 'id.pdf', 'application/pdf', 1, 'portal-test/resident_document/one/id.pdf');

insert into public.resident_announcements (id, organization_id, building_id, title, body) values
  ('70000000-0000-0000-0000-0000000000c1', '10000000-0000-0000-0000-00000000000c', '30000000-0000-0000-0000-000000000c01',
   'Water maintenance', 'Water will be unavailable from 10 AM to noon.');

update public.resident_portal_permissions
   set visible = false, editable = false
 where organization_id = '10000000-0000-0000-0000-00000000000c' and field_key = 'address';
update public.resident_portal_permissions
   set visible = true
 where organization_id = '10000000-0000-0000-0000-00000000000c' and field_key = 'section:documents';

create or replace function pg_temp.act_as(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', uid::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;

select pg_temp.act_as('00000000-0000-0000-0000-0000000000c1');
select ok(
  (public.my_portal() -> 'resident' -> 'fields') @> '[{"key":"full_name","value":"Portal Resident A"}]'::jsonb,
  'resident profile contains the signed-in resident’s own name'
);
select is(
  (public.my_portal() -> 'resident' -> 'fields') @> '[{"key":"address"}]'::jsonb,
  false,
  'hidden address field is omitted from the resident portal response'
);
select is(
  position('Private Address A' in public.my_portal()::text),
  0,
  'hidden address value is absent from the complete portal response'
);
select is(
  position('Portal Resident B' in public.my_portal()::text),
  0,
  'another resident’s data is absent from the portal response'
);
select is((select count(*)::int from public.residents), 0, 'resident login cannot query resident rows directly');
select is((select count(*)::int from public.resident_portal_permissions), 0, 'resident login cannot query permission records');
select is((select count(*)::int from public.resident_announcements), 0, 'resident login cannot query announcement records directly');
select ok(
  public.my_portal() -> 'announcements' @> '[{"title":"Water maintenance"}]'::jsonb,
  'resident can read published announcements through the portal'
);
select lives_ok(
  $$ select public.resident_request_bed_change('Lower bunk', 'Noise from the upper bunk') $$,
  'resident can submit a room-change request'
);
select ok(
  public.my_portal() -> 'bed_change_requests' @> '[{"reason":"Noise from the upper bunk","status":"pending"}]'::jsonb,
  'resident can see their own room-change request'
);
select is((select count(*)::int from public.resident_bed_change_requests), 0, 'resident cannot query room-change requests directly');
select is(
  public.resident_can_read_document('60000000-0000-0000-0000-0000000000c1'),
  true,
  'resident can access their own shared document when the section is enabled'
);
select throws_ok(
  $$ select public.resident_update_my_profile('{"address":"Changed privately"}'::jsonb) $$,
  '42501',
  'This profile field is not editable',
  'resident cannot update a hidden field through the profile RPC'
);
reset role;

select pg_temp.act_as('00000000-0000-0000-0000-0000000000c2');
select is(
  position('Noise from the upper bunk' in public.my_portal()::text),
  0,
  'another resident cannot see the room-change request'
);
select is(
  public.resident_can_read_document('60000000-0000-0000-0000-0000000000c1'),
  false,
  'another resident cannot access the document'
);
reset role;

update public.resident_portal_permissions
   set visible = false
 where organization_id = '10000000-0000-0000-0000-00000000000c'
   and field_key in ('section:documents', 'section:bed_changes');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c1');
select is(
  public.resident_can_read_document('60000000-0000-0000-0000-0000000000c1'),
  false,
  'resident cannot download documents when the section is disabled'
);
select throws_ok(
  $$ select public.resident_request_bed_change('Lower bunk', 'Please move me') $$,
  '42501',
  'Room-change requests are disabled for the resident portal',
  'resident cannot submit room-change requests when the section is disabled'
);
reset role;

update public.resident_portal_permissions
   set visible = true, editable = true
 where organization_id = '10000000-0000-0000-0000-00000000000c' and field_key = 'phone';

select pg_temp.act_as('00000000-0000-0000-0000-0000000000c1');
select lives_ok(
  $$ select public.resident_update_my_profile('{"phone":"+91 90000 11111"}'::jsonb) $$,
  'resident can update a visible and editable field'
);
reset role;
select is(
  (select phone from public.residents where id = '50000000-0000-0000-0000-0000000000c1'),
  '+91 90000 11111',
  'portal edit updates the canonical resident record'
);
select is(
  (select phone from public.profiles where id = '00000000-0000-0000-0000-0000000000c1'),
  '+91 90000 11111',
  'resident login profile stays synchronized with the canonical phone'
);

select * from finish();
rollback;

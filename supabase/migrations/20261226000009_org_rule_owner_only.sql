-- The organization-wide billing rule changes how every building charges, so only people who manage the organization may change it.
-- A building's own rule can still be changed by whoever manages fees for that building.
drop policy billing_rules_insert on public.billing_rules;
drop policy billing_rules_update on public.billing_rules;
drop policy billing_rules_delete on public.billing_rules;
create policy billing_rules_insert on public.billing_rules for insert to authenticated with check (
  (select public._is_platform_admin())
  or (building_id is null and organization_id in (select public._perm_orgs('org.manage')))
  or (building_id is not null and organization_id in (select public._perm_orgs('fees.manage')) and building_id in (select public._building_ids())));
create policy billing_rules_update on public.billing_rules for update to authenticated using (
  (select public._is_platform_admin())
  or (building_id is null and organization_id in (select public._perm_orgs('org.manage')))
  or (building_id is not null and organization_id in (select public._perm_orgs('fees.manage')) and building_id in (select public._building_ids())))
  with check (
  (select public._is_platform_admin())
  or (building_id is null and organization_id in (select public._perm_orgs('org.manage')))
  or (building_id is not null and organization_id in (select public._perm_orgs('fees.manage')) and building_id in (select public._building_ids())));
create policy billing_rules_delete on public.billing_rules for delete to authenticated using (
  (select public._is_platform_admin())
  or (building_id is null and organization_id in (select public._perm_orgs('org.manage')))
  or (building_id is not null and organization_id in (select public._perm_orgs('fees.manage')) and building_id in (select public._building_ids())));

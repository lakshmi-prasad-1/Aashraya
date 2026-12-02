-- Deleting a whole organization removes its rows through several cascades. Some references without a cascade
-- (for example a fee assignment pointing at a fee plan) were checked in the middle of that process, so whether the delete
-- worked depended on the order the database happened to choose. Checking them at the end of the transaction makes
-- removing an organization (and everything in it) reliable. Normal inserts and updates still fail as before.
do $$
declare r record;
begin
  for r in
    select conrelid::regclass::text as tbl, conname
      from pg_constraint
     where contype = 'f' and connamespace = 'public'::regnamespace and confdeltype = 'a' and not condeferrable
       and conname in (
         'areas_organization_id_area_type_id_fkey',
         'complaints_organization_id_assigned_staff_id_fkey',
         'expenses_organization_id_category_id_fkey',
         'expenses_organization_id_recurring_id_fkey',
         'inventory_items_organization_id_item_type_id_fkey',
         'org_members_organization_id_role_id_fkey',
         'recurring_expenses_organization_id_category_id_fkey',
         'resident_fee_assignments_organization_id_plan_id_fkey',
         'residents_organization_id_resident_type_id_fkey',
         'rooms_organization_id_category_id_fkey')
  loop
    execute format('alter table %s alter constraint %I deferrable initially deferred', r.tbl, r.conname);
  end loop;
end $$;

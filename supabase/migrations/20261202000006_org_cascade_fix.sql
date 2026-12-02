-- Organization-wide rows (building_id is null) only reached their organization through the building, so deleting an
-- organization either left them behind (fee plans) or was blocked by them (expenses use categories that were
-- deleted first). Give these tables a direct link to the organization so a whole organization can be removed cleanly.

-- Plans that belong to organizations which no longer exist are unreachable; remove them so the link can be added.
delete from public.fee_plans fp where not exists (select 1 from public.organizations o where o.id = fp.organization_id);

alter table public.fee_plans
  add constraint fee_plans_organization_fk foreign key (organization_id) references public.organizations (id) on delete cascade;
alter table public.expenses
  add constraint expenses_organization_fk foreign key (organization_id) references public.organizations (id) on delete cascade;
alter table public.recurring_expenses
  add constraint recurring_expenses_organization_fk foreign key (organization_id) references public.organizations (id) on delete cascade;

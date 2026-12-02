-- Phase 6a: private file attachments (payment proofs, resident ID documents, expense bills, complaint photos).
-- Direct access to the storage bucket is locked down; files are served only through permission-checked
-- short-lived signed URLs generated on the server after verifying the attachment row via RLS.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'attachments',
  'attachments',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create table public.attachments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  building_id uuid,
  entity_type text not null check (entity_type in ('payment', 'resident_document', 'expense', 'complaint')),
  entity_id uuid not null,
  label text,
  file_name text not null check (length(trim(file_name)) > 0),
  mime_type text not null check (mime_type in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  size_bytes integer not null check (size_bytes > 0 and size_bytes <= 5242880),
  storage_path text not null unique,
  uploaded_by uuid default auth.uid(),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (organization_id, building_id) references public.buildings (organization_id, id) on delete cascade
);

create index attachments_entity_idx on public.attachments (organization_id, entity_type, entity_id)
  where archived_at is null;

create trigger audit_attachments after insert or update on public.attachments
  for each row execute function public.log_audit();

alter table public.attachments enable row level security;

create policy attachments_select on public.attachments for select to authenticated using (
  public.is_platform_admin()
  or (
    organization_id in (select public.my_org_ids())
    and (building_id is null or public.can_access_building(building_id))
    and (
      (entity_type = 'payment' and public.has_permission(organization_id, 'fees.view'))
      or (entity_type = 'resident_document' and public.has_permission(organization_id, 'residents.view'))
      or (entity_type = 'expense' and (public.has_permission(organization_id, 'expenses.manage') or public.has_permission(organization_id, 'reports.view')))
      or (entity_type = 'complaint' and public.has_permission(organization_id, 'complaints.manage'))
    )
  )
);

create policy attachments_insert on public.attachments for insert to authenticated with check (
  organization_id in (select public.my_org_ids())
  and (building_id is null or public.can_access_building(building_id))
  and (
    (entity_type = 'payment' and (public.has_permission(organization_id, 'payments.record') or public.has_permission(organization_id, 'fees.manage')))
    or (entity_type = 'resident_document' and public.has_permission(organization_id, 'residents.manage'))
    or (entity_type = 'expense' and public.has_permission(organization_id, 'expenses.manage'))
    or (entity_type = 'complaint' and public.has_permission(organization_id, 'complaints.manage'))
  )
);

create policy attachments_update on public.attachments for update to authenticated
  using (
    organization_id in (select public.my_org_ids())
    and (building_id is null or public.can_access_building(building_id))
    and (
      (entity_type = 'payment' and (public.has_permission(organization_id, 'payments.record') or public.has_permission(organization_id, 'fees.manage')))
      or (entity_type = 'resident_document' and public.has_permission(organization_id, 'residents.manage'))
      or (entity_type = 'expense' and public.has_permission(organization_id, 'expenses.manage'))
      or (entity_type = 'complaint' and public.has_permission(organization_id, 'complaints.manage'))
    )
  )
  with check (
    organization_id in (select public.my_org_ids())
    and (building_id is null or public.can_access_building(building_id))
  );

revoke all on public.attachments from anon, authenticated;
grant select, insert, update on public.attachments to authenticated;

create table public.resident_portal_permissions (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  field_key text not null check (field_key ~ '^[a-z][a-z0-9_.:-]{0,100}$'),
  visible boolean not null default false,
  editable boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null,
  primary key (organization_id, field_key),
  check (not editable or visible),
  check (
    not editable
    or field_key in ('full_name', 'phone', 'alt_phone', 'guardian_name', 'guardian_phone', 'address', 'notes')
    or field_key like 'custom:%'
  )
);

create table public.resident_announcements (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  building_id uuid,
  title text not null check (length(trim(title)) between 1 and 120),
  body text not null check (length(trim(body)) between 1 and 5000),
  created_by uuid references public.profiles (id) on delete set null,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (organization_id, building_id) references public.buildings (organization_id, id) on delete cascade
);
create index resident_announcements_portal_idx
  on public.resident_announcements (organization_id, building_id, created_at desc)
  where archived_at is null;

create table public.resident_bed_change_requests (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  building_id uuid not null,
  resident_id uuid not null,
  preferred_room text check (preferred_room is null or length(trim(preferred_room)) <= 100),
  reason text not null check (length(trim(reason)) between 1 and 1000),
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined')),
  manager_note text check (manager_note is null or length(trim(manager_note)) <= 1000),
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (organization_id, building_id) references public.buildings (organization_id, id) on delete cascade,
  foreign key (resident_id, building_id) references public.residents (id, building_id) on delete cascade
);
create index resident_bed_change_requests_pending_idx
  on public.resident_bed_change_requests (organization_id, building_id, created_at desc)
  where status = 'pending';
alter table public.resident_bed_change_requests enable row level security;
create policy resident_bed_change_requests_manager_select
  on public.resident_bed_change_requests for select to authenticated
  using (public.has_permission(organization_id, 'residents.manage') and public.can_access_building(building_id));
create policy resident_bed_change_requests_manager_update
  on public.resident_bed_change_requests for update to authenticated
  using (public.has_permission(organization_id, 'residents.manage') and public.can_access_building(building_id))
  with check (public.has_permission(organization_id, 'residents.manage') and public.can_access_building(building_id));
revoke all on public.resident_bed_change_requests from anon, authenticated;
grant select on public.resident_bed_change_requests to authenticated;
grant update (status, manager_note, reviewed_by, reviewed_at) on public.resident_bed_change_requests to authenticated;

alter table public.resident_announcements enable row level security;
create policy resident_announcements_manage
  on public.resident_announcements for all to authenticated
  using (
    public.has_permission(organization_id, 'org.manage')
    and (building_id is null or public.can_access_building(building_id))
  )
  with check (
    public.has_permission(organization_id, 'org.manage')
    and (building_id is null or public.can_access_building(building_id))
  );
revoke all on public.resident_announcements from anon, authenticated;
grant select, insert, update, delete on public.resident_announcements to authenticated;

create trigger resident_portal_permissions_updated_at
  before update on public.resident_portal_permissions
  for each row execute function public.set_updated_at();

alter table public.resident_portal_permissions enable row level security;

create policy resident_portal_permissions_manage
  on public.resident_portal_permissions for all to authenticated
  using (public.has_permission(organization_id, 'org.manage'))
  with check (public.has_permission(organization_id, 'org.manage'));

revoke all on public.resident_portal_permissions from anon, authenticated;
grant select, insert, update, delete on public.resident_portal_permissions to authenticated;

create or replace function public.seed_resident_portal_permissions(p_org uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.resident_portal_permissions (organization_id, field_key, visible, editable)
  values
    (p_org, 'full_name', true, false),
    (p_org, 'resident_code', true, false),
    (p_org, 'phone', true, false),
    (p_org, 'alt_phone', true, false),
    (p_org, 'guardian_name', true, false),
    (p_org, 'guardian_phone', true, false),
    (p_org, 'address', true, false),
    (p_org, 'notes', false, false),
    (p_org, 'join_date', true, false),
    (p_org, 'status', true, false),
    (p_org, 'left_on', true, false),
    (p_org, 'resident_type', true, false),
    (p_org, 'building', true, false),
    (p_org, 'room', true, false),
    (p_org, 'bed', true, false),
    (p_org, 'section:fees', true, false),
    (p_org, 'section:payments', true, false),
    (p_org, 'section:complaints', true, false),
    (p_org, 'section:documents', false, false),
    (p_org, 'section:announcements', true, false),
    (p_org, 'section:bed_changes', true, false)
  on conflict (organization_id, field_key) do nothing;
end
$$;

revoke all on function public.seed_resident_portal_permissions(uuid) from public, anon, authenticated;

do $$
declare
  v_org record;
begin
  for v_org in select id from public.organizations loop
    perform public.seed_resident_portal_permissions(v_org.id);
  end loop;
end
$$;

create function public.seed_new_org_resident_portal_permissions()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.seed_resident_portal_permissions(new.id);
  return new;
end
$$;

create trigger organizations_seed_resident_portal_permissions
  after insert on public.organizations
  for each row execute function public.seed_new_org_resident_portal_permissions();

create function public.seed_resident_custom_portal_permission()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.entity = 'resident' then
    insert into public.resident_portal_permissions (organization_id, field_key, visible, editable)
    values (new.organization_id, 'custom:' || new.key, false, false)
    on conflict (organization_id, field_key) do nothing;
  end if;
  return new;
end
$$;

create trigger custom_fields_seed_resident_portal_permission
  after insert on public.custom_field_definitions
  for each row execute function public.seed_resident_custom_portal_permission();

insert into public.resident_portal_permissions (organization_id, field_key, visible, editable)
select organization_id, 'custom:' || key, false, false
from public.custom_field_definitions
where entity = 'resident'
on conflict (organization_id, field_key) do nothing;

create or replace function public.my_portal()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  rl public.resident_logins;
  v_resident public.residents;
  v_org_name text;
  v_currency text;
  v_building text;
  v_resident_type text;
  v_room text;
  v_bed text;
  v_today date;
  v_profile jsonb;
  v_sections jsonb;
  v_result jsonb;
begin
  rl := public._my_resident_login();

  select r.*
    into v_resident
    from public.residents r
   where r.id = rl.resident_id and r.organization_id = rl.organization_id;

  select o.name, o.currency, b.name, rt.name
    into v_org_name, v_currency, v_building, v_resident_type
    from public.organizations o
    join public.buildings b on b.id = v_resident.building_id
    left join public.resident_types rt on rt.id = v_resident.resident_type_id
   where o.id = rl.organization_id;

  select (now() at time zone coalesce(o.timezone, 'Asia/Kolkata'))::date
    into v_today
    from public.organizations o
   where o.id = rl.organization_id;

  select bd.room_label, bd.bed_label
    into v_room, v_bed
    from public.bed_directory bd
   where bd.resident_id = rl.resident_id and bd.bed_status = 'active'
   limit 1;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'key', p.field_key,
        'label', cf.label,
        'type', coalesce(
          cf.field_type,
          case p.field_key when 'join_date' then 'date' when 'left_on' then 'date' else 'text' end
        ),
        'value',
          case p.field_key
            when 'full_name' then to_jsonb(v_resident.full_name)
            when 'resident_code' then to_jsonb(v_resident.code)
            when 'phone' then to_jsonb(v_resident.phone)
            when 'alt_phone' then to_jsonb(v_resident.alt_phone)
            when 'guardian_name' then to_jsonb(v_resident.guardian_name)
            when 'guardian_phone' then to_jsonb(v_resident.guardian_phone)
            when 'address' then to_jsonb(v_resident.address)
            when 'notes' then to_jsonb(v_resident.notes)
            when 'join_date' then to_jsonb(v_resident.join_date)
            when 'status' then to_jsonb(v_resident.status)
            when 'left_on' then to_jsonb(v_resident.left_on)
            when 'resident_type' then to_jsonb(v_resident_type)
            when 'building' then to_jsonb(v_building)
            when 'room' then to_jsonb(v_room)
            when 'bed' then to_jsonb(v_bed)
            else v_resident.custom -> cf.key
          end,
        'editable', p.editable,
        'options', coalesce(cf.options, '[]'::jsonb),
        'required', coalesce(cf.required, p.field_key = 'full_name')
      )
      order by
        case p.field_key
          when 'full_name' then 1
          when 'resident_code' then 2
          when 'phone' then 3
          when 'alt_phone' then 4
          when 'guardian_name' then 5
          when 'guardian_phone' then 6
          when 'address' then 7
          when 'notes' then 8
          when 'join_date' then 9
          when 'status' then 10
          when 'left_on' then 11
          when 'resident_type' then 12
          when 'building' then 13
          when 'room' then 14
          when 'bed' then 15
          else 100
        end,
        coalesce(cf.sort_order, 0),
        p.field_key
    ),
    '[]'::jsonb
  )
    into v_profile
    from public.resident_portal_permissions p
    left join public.custom_field_definitions cf
      on p.field_key = 'custom:' || cf.key
     and cf.organization_id = rl.organization_id
     and cf.entity = 'resident'
     and cf.archived_at is null
   where p.organization_id = rl.organization_id
     and p.visible
     and (
       p.field_key in (
         'full_name', 'resident_code', 'phone', 'alt_phone', 'guardian_name', 'guardian_phone',
         'address', 'notes', 'join_date', 'status', 'left_on', 'resident_type', 'building', 'room', 'bed'
       )
       or cf.id is not null
     );

  select coalesce(
    jsonb_object_agg(substr(field_key, 9), visible),
    '{}'::jsonb
  )
    into v_sections
    from public.resident_portal_permissions
   where organization_id = rl.organization_id
     and field_key like 'section:%';

  v_result := jsonb_build_object(
    'today', v_today,
    'resident', jsonb_build_object(
      'organization', v_org_name,
      'currency', v_currency,
      'fields', v_profile
    ),
    'sections', v_sections
  );

  if coalesce((v_sections ->> 'fees')::boolean, false) then
    v_result := v_result || jsonb_build_object(
      'balance', (
        select jsonb_build_object(
          'outstanding', rb.outstanding,
          'credit', rb.credit,
          'deposit', rb.deposit_balance,
          'overdue', (
            select coalesce(sum(d.outstanding), 0)
              from public.due_balances d
             where d.resident_id = rl.resident_id and d.outstanding > 0 and d.due_date < v_today
          ),
          'upcoming', (
            select coalesce(sum(d.outstanding), 0)
              from public.due_balances d
             where d.resident_id = rl.resident_id and d.outstanding > 0 and d.due_date >= v_today
          )
        )
          from public.resident_balances rb
         where rb.resident_id = rl.resident_id
      ),
      'dues', coalesce((
        select jsonb_agg(jsonb_build_object(
          'label', d.label, 'due_date', d.due_date, 'amount', d.amount, 'adjustment', d.adjustment,
          'paid', d.paid, 'outstanding', d.outstanding
        ) order by d.due_date desc)
          from public.due_balances d
         where d.resident_id = rl.resident_id
      ), '[]'::jsonb)
    );
  end if;

  if coalesce((v_sections ->> 'payments')::boolean, false) then
    v_result := v_result || jsonb_build_object(
      'payments', coalesce((
        select jsonb_agg(jsonb_build_object(
          'receipt_no', p.receipt_no, 'paid_on', p.paid_on, 'amount', p.amount, 'method', p.method,
          'reversed', p.reversed_at is not null
        ) order by p.paid_on desc, p.created_at desc)
          from public.payments p
         where p.resident_id = rl.resident_id
      ), '[]'::jsonb)
    );
  end if;

  if coalesce((v_sections ->> 'complaints')::boolean, false) then
    v_result := v_result || jsonb_build_object(
      'complaints', coalesce((
        select jsonb_agg(jsonb_build_object(
          'no', c.complaint_no, 'title', c.title, 'status', c.status, 'category', c.category,
          'created_at', c.created_at, 'resolved_at', c.resolved_at
        ) order by c.created_at desc)
          from public.complaints c
         where c.resident_id = rl.resident_id
      ), '[]'::jsonb)
    );
  end if;

  if coalesce((v_sections ->> 'documents')::boolean, false) then
    v_result := v_result || jsonb_build_object(
      'documents', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', a.id,
          'label', a.label,
          'file_name', a.file_name,
          'mime_type', a.mime_type,
          'size_bytes', a.size_bytes,
          'created_at', a.created_at
        ) order by a.created_at desc)
          from public.attachments a
         where a.organization_id = rl.organization_id
           and a.entity_type = 'resident_document'
           and a.entity_id = rl.resident_id
           and a.archived_at is null
      ), '[]'::jsonb)
    );
  end if;

  if coalesce((v_sections ->> 'announcements')::boolean, false) then
    v_result := v_result || jsonb_build_object(
      'announcements', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', a.id,
          'title', a.title,
          'body', a.body,
          'created_at', a.created_at
        ) order by a.created_at desc)
          from public.resident_announcements a
         where a.organization_id = rl.organization_id
           and (a.building_id is null or a.building_id = rl.building_id)
           and a.archived_at is null
      ), '[]'::jsonb)
    );
  end if;

  if coalesce((v_sections ->> 'bed_changes')::boolean, false) then
    v_result := v_result || jsonb_build_object(
      'bed_change_requests', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', r.id,
          'preferred_room', r.preferred_room,
          'reason', r.reason,
          'status', r.status,
          'manager_note', r.manager_note,
          'created_at', r.created_at,
          'reviewed_at', r.reviewed_at
        ) order by r.created_at desc)
          from (
            select *
              from public.resident_bed_change_requests
             where organization_id = rl.organization_id
               and resident_id = rl.resident_id
             order by created_at desc
             limit 20
          ) r
      ), '[]'::jsonb)
    );
  end if;

  return v_result;
end
$$;

create function public.resident_request_bed_change(p_preferred_room text, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  rl public.resident_logins;
  v_id uuid;
  v_slug text;
begin
  rl := public._my_resident_login();
  if not exists (
    select 1
      from public.resident_portal_permissions p
     where p.organization_id = rl.organization_id
       and p.field_key = 'section:bed_changes'
       and p.visible
  ) then
    raise exception 'Room-change requests are disabled for the resident portal' using errcode = '42501';
  end if;
  if length(trim(coalesce(p_reason, ''))) = 0 or length(trim(p_reason)) > 1000 then
    raise exception 'Add a reason (up to 1000 characters)' using errcode = '22023';
  end if;
  if length(trim(coalesce(p_preferred_room, ''))) > 100 then
    raise exception 'Room preference must be 100 characters or fewer' using errcode = '22023';
  end if;
  if exists (
    select 1
      from public.resident_bed_change_requests r
     where r.resident_id = rl.resident_id
       and r.status = 'pending'
  ) then
    raise exception 'You already have a pending room-change request' using errcode = '23514';
  end if;

  insert into public.resident_bed_change_requests (
    organization_id, building_id, resident_id, preferred_room, reason
  ) values (
    rl.organization_id, rl.building_id, rl.resident_id,
    nullif(trim(coalesce(p_preferred_room, '')), ''), trim(p_reason)
  ) returning id into v_id;

  select slug into v_slug from public.organizations where id = rl.organization_id;
  perform public._notify_members(
    rl.organization_id, rl.building_id, 'residents.manage', 'bed_change_request',
    'Resident requested a room change', trim(p_reason),
    '/o/' || v_slug || '/requests', null, auth.uid()
  );
  return v_id;
end
$$;

create function public.resident_can_read_document(p_attachment uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  rl public.resident_logins;
begin
  rl := public._my_resident_login();
  return exists (
    select 1
      from public.resident_portal_permissions p
     where p.organization_id = rl.organization_id
       and p.field_key = 'section:documents'
       and p.visible
  ) and exists (
    select 1
      from public.attachments a
     where a.id = p_attachment
       and a.organization_id = rl.organization_id
       and a.entity_type = 'resident_document'
       and a.entity_id = rl.resident_id
       and a.archived_at is null
  );
end
$$;

create or replace function public.resident_update_my_profile(p_fields jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  rl public.resident_logins;
  v_resident public.residents;
  v_item record;
  v_text text;
  v_key text;
  v_custom_key text;
  v_custom_field public.custom_field_definitions;
  v_custom_value jsonb;
begin
  rl := public._my_resident_login();

  if p_fields is null or jsonb_typeof(p_fields) <> 'object' or p_fields = '{}'::jsonb then
    raise exception 'Submit at least one profile field' using errcode = '22023';
  end if;

  select r.* into v_resident
    from public.residents r
   where r.id = rl.resident_id and r.organization_id = rl.organization_id
   for update;
  if not found then
    raise exception 'Resident profile not found' using errcode = '42501';
  end if;

  for v_item in select key, value from jsonb_each(p_fields) loop
    v_key := v_item.key;
    if jsonb_typeof(v_item.value) is distinct from 'string' then
      raise exception 'Invalid profile value' using errcode = '22023';
    end if;
    v_text := v_item.value #>> '{}';

    if not exists (
      select 1
        from public.resident_portal_permissions p
       where p.organization_id = rl.organization_id
         and p.field_key = v_key
         and p.visible
         and p.editable
    ) then
      raise exception 'This profile field is not editable' using errcode = '42501';
    end if;

    case v_key
      when 'full_name' then
        v_text := btrim(v_text);
        if length(v_text) < 1 or length(v_text) > 100 then
          raise exception 'Name must be between 1 and 100 characters' using errcode = '22023';
        end if;
        v_resident.full_name := v_text;
      when 'phone', 'alt_phone', 'guardian_phone' then
        v_text := nullif(btrim(v_text), '');
        if v_text is not null and (length(v_text) > 20 or v_text !~ '^[0-9+() -]{6,20}$') then
          raise exception 'Enter a valid phone number' using errcode = '22023';
        end if;
        if v_key = 'phone' then v_resident.phone := v_text;
        elsif v_key = 'alt_phone' then v_resident.alt_phone := v_text;
        else v_resident.guardian_phone := v_text;
        end if;
      when 'guardian_name' then
        v_text := nullif(btrim(v_text), '');
        if length(coalesce(v_text, '')) > 100 then
          raise exception 'Guardian name must be 100 characters or fewer' using errcode = '22023';
        end if;
        v_resident.guardian_name := v_text;
      when 'address' then
        v_text := nullif(btrim(v_text), '');
        if length(coalesce(v_text, '')) > 300 then
          raise exception 'Address must be 300 characters or fewer' using errcode = '22023';
        end if;
        v_resident.address := v_text;
      when 'notes' then
        v_text := nullif(btrim(v_text), '');
        if length(coalesce(v_text, '')) > 500 then
          raise exception 'Notes must be 500 characters or fewer' using errcode = '22023';
        end if;
        v_resident.notes := v_text;
      else
        if left(v_key, 7) <> 'custom:' then
          raise exception 'Unsupported profile field' using errcode = '22023';
        end if;

        v_custom_key := substr(v_key, 8);
        select d.* into v_custom_field
          from public.custom_field_definitions d
         where d.organization_id = rl.organization_id
           and d.entity = 'resident'
           and d.key = v_custom_key
           and d.archived_at is null;
        if not found then
          raise exception 'Custom profile field no longer exists' using errcode = '22023';
        end if;
        if v_custom_field.required and btrim(v_text) = '' and v_custom_field.field_type <> 'boolean' then
          raise exception '% is required', v_custom_field.label using errcode = '22023';
        end if;

        if btrim(v_text) = '' and not v_custom_field.required and v_custom_field.field_type in ('number', 'date', 'select') then
          v_custom_value := 'null'::jsonb;
        else
          case v_custom_field.field_type
            when 'text' then
              if length(v_text) > 500 then
                raise exception '% must be 500 characters or fewer', v_custom_field.label using errcode = '22023';
              end if;
              v_custom_value := coalesce(to_jsonb(nullif(btrim(v_text), '')), 'null'::jsonb);
            when 'number' then
              if v_text !~ '^-?[0-9]+([.][0-9]+)?$' then
                raise exception '% must be a number', v_custom_field.label using errcode = '22023';
              end if;
              v_custom_value := to_jsonb(v_text::numeric);
            when 'date' then
              if v_text !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
                raise exception '% must be a valid date', v_custom_field.label using errcode = '22023';
              end if;
              v_custom_value := to_jsonb(v_text::date);
            when 'boolean' then
              if v_text not in ('true', 'false') or (v_custom_field.required and v_text <> 'true') then
                raise exception '% must be yes or no', v_custom_field.label using errcode = '22023';
              end if;
              v_custom_value := to_jsonb(v_text::boolean);
            when 'select' then
              if not (v_custom_field.options ? v_text) then
                raise exception '% must be selected from the available options', v_custom_field.label using errcode = '22023';
              end if;
              v_custom_value := to_jsonb(v_text);
            else
              raise exception 'Unsupported custom field type' using errcode = '22023';
          end case;
        end if;

        v_resident.custom := jsonb_set(coalesce(v_resident.custom, '{}'::jsonb), array[v_custom_key], v_custom_value, true);
    end case;
  end loop;

  update public.residents
     set full_name = v_resident.full_name,
         phone = v_resident.phone,
         alt_phone = v_resident.alt_phone,
         guardian_name = v_resident.guardian_name,
         guardian_phone = v_resident.guardian_phone,
         address = v_resident.address,
         notes = v_resident.notes,
         custom = v_resident.custom
   where id = rl.resident_id and organization_id = rl.organization_id;
end
$$;

create or replace function public.resident_raise_complaint(p_title text, p_description text, p_category text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  rl public.resident_logins;
  v_id uuid;
  v_no text;
  v_recent integer;
begin
  rl := public._my_resident_login();
  if not exists (
    select 1
      from public.resident_portal_permissions p
     where p.organization_id = rl.organization_id
       and p.field_key = 'section:complaints'
       and p.visible
  ) then
    raise exception 'Complaint submissions are disabled for the resident portal' using errcode = '42501';
  end if;

  if length(trim(coalesce(p_title, ''))) = 0 then
    raise exception 'Give your complaint a short title' using errcode = '23514';
  end if;
  select count(*) into v_recent
    from public.complaints
   where resident_id = rl.resident_id and created_at > now() - interval '1 day';
  if v_recent >= 10 then
    raise exception 'You have raised many complaints today. Please wait until tomorrow.' using errcode = '23514';
  end if;

  v_no := 'C-' || lpad(public.next_sequence(rl.organization_id, 'complaint')::text, 5, '0');
  perform set_config('app.complaint_fn', 'on', true);
  insert into public.complaints (organization_id, building_id, complaint_no, resident_id, category, priority, title, description, raised_by, raised_via)
    values (
      rl.organization_id, rl.building_id, v_no, rl.resident_id, coalesce(p_category, 'other'), 'normal',
      trim(p_title), nullif(trim(coalesce(p_description, '')), ''), auth.uid(), 'resident'
    )
    returning id into v_id;
  insert into public.complaint_events (organization_id, building_id, complaint_id, kind, to_status, note)
    values (rl.organization_id, rl.building_id, v_id, 'created', 'open', nullif(trim(coalesce(p_description, '')), ''));
  perform public._notify_members(
    rl.organization_id, rl.building_id, 'complaints.manage', 'complaint_new',
    'New complaint ' || v_no || ' from a resident', trim(p_title), '/complaints/' || v_id, null, null
  );
  return v_id;
end
$$;

revoke all on function public.my_portal() from public, anon;
grant execute on function public.my_portal() to authenticated;
revoke all on function public.resident_update_my_profile(jsonb) from public, anon;
grant execute on function public.resident_update_my_profile(jsonb) to authenticated;
revoke all on function public.resident_can_read_document(uuid) from public, anon;
grant execute on function public.resident_can_read_document(uuid) to authenticated;
revoke all on function public.resident_request_bed_change(text, text) from public, anon;
grant execute on function public.resident_request_bed_change(text, text) to authenticated;
revoke all on function public.resident_raise_complaint(text, text, text) from public, anon;
grant execute on function public.resident_raise_complaint(text, text, text) to authenticated;

create function public.sync_resident_login_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.full_name is distinct from old.full_name or new.phone is distinct from old.phone then
    update public.profiles p
       set full_name = new.full_name,
           phone = new.phone
      from public.resident_logins rl
     where rl.resident_id = new.id
       and p.id = rl.profile_id;
  end if;
  return new;
end
$$;

create trigger residents_sync_login_profile
  after update of full_name, phone on public.residents
  for each row execute function public.sync_resident_login_profile();

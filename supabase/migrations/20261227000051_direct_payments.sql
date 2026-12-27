-- Direct payments: the resident pays the PG themselves (UPI, bank), sends the UTR, and the owner or manager checks it.
--
--   * payment_accounts      where residents can pay. building_id null = shared by every building; otherwise only for that building.
--   * payment_settings      one switch per building: does it also show the shared ones? No row = yes. This is the ONLY rule, so the
--                           two levels can never contradict each other:  shown = its own + (the shared ones, unless switched off).
--   * payment_submissions   what residents say they paid. It is NOT money: no balance, report or dashboard reads this table.
--                           Approving one calls record_payment, the same function staff use, and that creates the only money row.
--
-- Safety, in one place:
--   * every step on a resident's money locks the resident row first (as record_payment, check_out and reverse_payment already do);
--   * a UTR can be on ONE live payment and ONE waiting submission per organization (unique indexes, plus a clear message);
--   * the payment made by an approval carries the submission's id as its idempotency key, so it can never be made twice;
--   * amount, UTR, date and resident of a submission can never be edited, and a decided one can never change again.

-- ---------------------------------------------------------------------------------------------------------------- permission
insert into public.permissions (key, description) values ('payment_methods.manage', 'Set where residents pay (UPI, QR code, bank)') on conflict (key) do nothing;
insert into public.role_permissions (organization_id, role_id, permission_key)
  select r.organization_id, r.id, 'payment_methods.manage' from public.roles r where r.is_owner or r.name = 'Manager'
  on conflict do nothing;

-- new organizations: managers can set it too
CREATE OR REPLACE FUNCTION public.create_default_roles()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
      'expenses.manage','reports.view','complaints.manage','mess.manage','payment_methods.manage']) as k;

  insert into public.role_permissions (organization_id, role_id, permission_key)
    select new.id, staff_role, k from unnest(array[
      'buildings.view','residents.view','fees.view','complaints.manage']) as k;

  return new;
end $function$;

-- ---------------------------------------------------------------------------------------------------------------- the UTR
/** The bank's transaction number in one spelling, or null when the text is not one. UPI/IMPS: 12 digits. NEFT: 16, RTGS: 22 letters and digits. */
create or replace function public._utr(p text) returns text language sql immutable parallel safe set search_path = '' as $$
  select case when x ~ '^[0-9]{12}$' and x !~ '^(.)\1+$' then x
              when x ~ '^([A-Z0-9]{16}|[A-Z0-9]{22})$' and x ~ '^[A-Z]{4}' and x ~ '[0-9]{6}' then x end
    from (select upper(regexp_replace(coalesce(p, ''), '[\s-]', '', 'g')) as x) t
$$;

create unique index payments_live_utr on public.payments (organization_id, public._utr(reference))
  where reversed_at is null and method not in ('cash', 'cheque') and public._utr(reference) is not null;

/** One transaction may be counted once. The lock makes two people typing the same UTR at the same moment take turns, so the second gets the clear message. */
create or replace function public.guard_payment_utr() returns trigger language plpgsql security definer set search_path = '' as $$
declare v text := public._utr(new.reference); v_receipt text;
begin
  if v is null or new.method in ('cash', 'cheque') then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended('utr:' || new.organization_id || ':' || v, 0));
  select p.receipt_no into v_receipt from public.payments p
   where p.organization_id = new.organization_id and p.reversed_at is null and p.method not in ('cash', 'cheque') and public._utr(p.reference) = v limit 1;
  if found then
    raise exception 'This UTR is already on receipt %. The same transfer cannot be counted twice.', v_receipt using errcode = '23514';
  end if;
  return new;
end $$;
create trigger payments_utr_once before insert on public.payments for each row execute function public.guard_payment_utr();

-- ---------------------------------------------------------------------------------------------------------------- where to pay
create table public.payment_accounts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  building_id uuid,
  kind text not null check (kind in ('upi', 'qr', 'phone', 'bank', 'other')),
  label text not null check (length(trim(label)) between 1 and 60),
  holder_name text check (holder_name is null or length(holder_name) <= 80),
  upi_id text check (upi_id is null or upi_id ~ '^[a-z0-9._-]{2,64}@[a-z][a-z0-9.]{1,31}$'),
  phone text check (phone is null or phone ~ '^[6-9][0-9]{9}$'),
  bank_name text check (bank_name is null or length(bank_name) <= 60),
  account_number text check (account_number is null or account_number ~ '^[0-9]{6,18}$'),
  ifsc text check (ifsc is null or ifsc ~ '^[A-Z]{4}0[A-Z0-9]{6}$'),
  instructions text check (instructions is null or length(instructions) <= 300),
  qr_version uuid,
  enabled boolean not null default true,
  sort_order integer not null default 0,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  unique (organization_id, id),
  foreign key (organization_id, building_id) references public.buildings(organization_id, id) on delete cascade,
  -- a method always has what is needed to pay with it
  constraint payment_accounts_complete check (case kind
    when 'upi' then upi_id is not null
    when 'qr' then qr_version is not null
    when 'phone' then phone is not null
    when 'bank' then account_number is not null and ifsc is not null and holder_name is not null
    else instructions is not null end)
);
create index payment_accounts_org_idx on public.payment_accounts (organization_id, building_id, sort_order) where archived_at is null;

create table public.payment_settings (
  building_id uuid primary key,
  organization_id uuid not null,
  use_shared boolean not null default true,
  updated_at timestamptz not null default now(),
  foreign key (organization_id, building_id) references public.buildings(organization_id, id) on delete cascade
);

-- ---------------------------------------------------------------------------------------------------------------- what residents sent
create table public.payment_submissions (
  id uuid primary key,                                   -- made by the form, so sending the same form twice is one submission
  organization_id uuid not null,
  building_id uuid not null,
  resident_id uuid not null,
  account_id uuid not null,
  account_info jsonb not null,                           -- the method as it was that day; editing the method later does not rewrite history
  method text not null check (method in ('upi', 'bank_transfer', 'other')),
  purpose text not null check (purpose in ('month', 'pending', 'custom')),
  amount numeric(12,2) not null check (amount > 0),
  utr text not null check (utr = public._utr(utr)),
  paid_on date not null,
  note text check (note is null or length(note) <= 300),
  proof_id uuid,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'withdrawn')),
  submitted_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  reviewed_by uuid,
  reviewed_at timestamptz,
  reject_reason text check (reject_reason is null or length(trim(reject_reason)) between 3 and 300),
  payment_id uuid,
  foreign key (organization_id, building_id) references public.buildings(organization_id, id) on delete cascade,
  foreign key (organization_id, resident_id) references public.residents(organization_id, id) on delete cascade,
  foreign key (organization_id, account_id) references public.payment_accounts(organization_id, id) deferrable initially deferred,
  foreign key (organization_id, payment_id) references public.payments(organization_id, id) deferrable initially deferred,
  constraint payment_submissions_state check (
    (status in ('pending', 'withdrawn') and reviewed_by is null and payment_id is null and reject_reason is null)
    or (status = 'approved' and reviewed_by is not null and reviewed_at is not null and payment_id is not null and reject_reason is null)
    or (status = 'rejected' and reviewed_by is not null and reviewed_at is not null and payment_id is null and reject_reason is not null))
);
create unique index payment_submissions_one_waiting on public.payment_submissions (organization_id, utr) where status = 'pending';
create unique index payment_submissions_payment_key on public.payment_submissions (payment_id) where payment_id is not null;
create index payment_submissions_utr_idx on public.payment_submissions (organization_id, utr);
create index payment_submissions_list_idx on public.payment_submissions (organization_id, status, created_at desc);
create index payment_submissions_resident_idx on public.payment_submissions (resident_id, created_at desc);

create or replace function public.guard_payment_submission() returns trigger language plpgsql set search_path = '' as $$
begin
  if (new.id, new.organization_id, new.resident_id, new.account_id, new.account_info, new.method, new.purpose, new.amount, new.utr, new.paid_on, new.note, new.proof_id, new.submitted_by, new.created_at)
     is distinct from
     (old.id, old.organization_id, old.resident_id, old.account_id, old.account_info, old.method, old.purpose, old.amount, old.utr, old.paid_on, old.note, old.proof_id, old.submitted_by, old.created_at) then
    raise exception 'A sent payment cannot be edited' using errcode = '23514';
  end if;
  if old.status <> 'pending' then raise exception 'This payment was already decided' using errcode = '23514'; end if;
  return new;
end $$;
create trigger payment_submissions_guard before update on public.payment_submissions for each row execute function public.guard_payment_submission();
create trigger payment_submissions_resident_building before insert on public.payment_submissions for each row execute function public.guard_row_in_resident_building();
create trigger audit_payment_submissions after insert or update on public.payment_submissions for each row execute function public.log_audit();
create trigger audit_payment_accounts after insert or update on public.payment_accounts for each row execute function public.log_audit();

-- ---------------------------------------------------------------------------------------------------------------- who may read
alter table public.payment_accounts enable row level security;
alter table public.payment_settings enable row level security;
alter table public.payment_submissions enable row level security;
revoke all on public.payment_accounts, public.payment_settings, public.payment_submissions from anon, authenticated;
grant select on public.payment_accounts, public.payment_settings, public.payment_submissions to authenticated;

create policy payment_accounts_select on public.payment_accounts for select to authenticated using (
  (select public._is_platform_admin()) or (
    (organization_id in (select public._perm_orgs('payment_methods.manage')) or organization_id in (select public._perm_orgs('payments.record')))
    and (building_id is null or building_id in (select public._building_ids()))));
create policy payment_settings_select on public.payment_settings for select to authenticated using (
  (select public._is_platform_admin()) or building_id in (select public._building_ids()));
create policy payment_submissions_select on public.payment_submissions for select to authenticated using (
  (select public._is_platform_admin()) or (
    organization_id in (select public._perm_orgs('payments.record')) and building_id in (select public._building_ids())));

-- the screenshot of a payment that is still being checked: only people who may check it. Once approved it belongs to the receipt.
alter table public.attachments drop constraint attachments_entity_type_check;
alter table public.attachments add constraint attachments_entity_type_check
  check (entity_type in ('payment', 'resident_document', 'expense', 'complaint', 'payment_submission'));
create policy attachments_select_submission on public.attachments for select to authenticated using (
  entity_type = 'payment_submission' and organization_id in (select public._perm_orgs('payments.record')) and building_id in (select public._building_ids()));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('payment-qr', 'payment-qr', false, 2097152, array['image/jpeg'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- ---------------------------------------------------------------------------------------------------------------- the person
/** Moving to another building: what is still waiting goes along, so the manager who now looks after them can decide it. */
create or replace function public.payment_submissions_follow_resident() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.attachments a set building_id = new.building_id from public.payment_submissions s
   where s.resident_id = new.id and s.status = 'pending' and a.id = s.proof_id;
  update public.payment_submissions set building_id = new.building_id where resident_id = new.id and status = 'pending';
  return null;
end $$;
create trigger residents_payments_follow after update of building_id on public.residents for each row when (old.building_id is distinct from new.building_id)
  execute function public.payment_submissions_follow_resident();

/** Money that may already have been sent must be decided before the account is settled or the person is deleted. */
create or replace function public.guard_waiting_payment() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if exists (select 1 from public.organizations o where o.id = old.organization_id)
       and exists (select 1 from public.payment_submissions s where s.resident_id = old.id) then
      raise exception 'This resident has sent payments, so they cannot be deleted. Check them out instead; their history is kept.' using errcode = '23514';
    end if;
    return old;
  end if;
  if exists (select 1 from public.payment_submissions s where s.resident_id = new.id and s.status = 'pending') then
    raise exception 'A payment they sent is still waiting to be checked. Approve or reject it first.' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger residents_waiting_payment_leave before update of status on public.residents for each row when (old.status <> 'left' and new.status = 'left')
  execute function public.guard_waiting_payment();
create trigger residents_waiting_payment_delete before delete on public.residents for each row execute function public.guard_waiting_payment();

-- ---------------------------------------------------------------------------------------------------------------- set up where to pay
/** Shared methods are the owner's to change (they decide where every building's money goes); a building's own need access to that building. */
create or replace function public._payment_methods_guard(p_org uuid, p_building uuid) returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_permission(p_org, 'payment_methods.manage')
     or (p_building is null and not public.has_permission(p_org, 'org.manage'))
     or (p_building is not null and (not public.can_access_building(p_building)
         or not exists (select 1 from public.buildings b where b.id = p_building and b.organization_id = p_org))) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
end $$;

/** Tells the owners when somebody else changes where money goes. */
create or replace function public._payment_method_changed(a public.payment_accounts, p_what text) returns void language sql security definer set search_path = '' as $$
  select public._notify_members(a.organization_id, null, 'org.manage', 'payment_method',
    'Payment method ' || p_what || ': ' || a.label,
    coalesce((select b.name from public.buildings b where b.id = a.building_id), 'All buildings') || ' · by ' || coalesce((select p.full_name from public.profiles p where p.id = auth.uid()), 'someone'),
    '/payment-methods', null, auth.uid());
$$;

create or replace function public.save_payment_account(p_org uuid, p_building uuid, p_id uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  a public.payment_accounts; v_kind text := p ->> 'kind'; v_new boolean;
  v_upi text := nullif(lower(trim(coalesce(p ->> 'upi_id', ''))), '');
  v_phone text := nullif(right(regexp_replace(coalesce(p ->> 'phone', ''), '\D', '', 'g'), 10), '');
  v_acc text := nullif(regexp_replace(coalesce(p ->> 'account_number', ''), '[\s-]', '', 'g'), '');
  v_ifsc text := nullif(upper(regexp_replace(coalesce(p ->> 'ifsc', ''), '\s', '', 'g')), '');
  v_holder text := nullif(trim(coalesce(p ->> 'holder_name', '')), '');
  v_note text := nullif(trim(coalesce(p ->> 'instructions', '')), '');
  v_qr uuid := nullif(p ->> 'qr_version', '')::uuid;
begin
  if p_id is null then raise exception 'Missing id' using errcode = '22023'; end if;
  perform 1 from public.organizations where id = p_org for no key update;              -- one change at a time: order numbers and repeats stay right
  select * into a from public.payment_accounts where id = p_id for update;
  v_new := not found;
  if v_new then perform public._payment_methods_guard(p_org, p_building);
  else
    perform public._payment_methods_guard(a.organization_id, a.building_id);
    if a.organization_id <> p_org then raise exception 'Not allowed' using errcode = '42501'; end if;
    if a.archived_at is not null then raise exception 'This payment method was removed' using errcode = '23514'; end if;
    v_kind := a.kind; v_qr := coalesce(v_qr, a.qr_version);                     -- the type and the building never change
    if a.kind <> 'qr' and coalesce((p ->> 'remove_qr')::boolean, false) then v_qr := nullif(p ->> 'qr_version', '')::uuid; end if;
  end if;
  if v_kind is null or v_kind not in ('upi', 'qr', 'phone', 'bank', 'other') then raise exception 'Choose the type of payment method' using errcode = '23514'; end if;
  if length(trim(coalesce(p ->> 'label', ''))) not between 1 and 60 then raise exception 'Give it a name (up to 60 characters)' using errcode = '23514'; end if;
  if v_kind = 'upi' and v_upi is null then raise exception 'Enter the UPI ID' using errcode = '23514'; end if;
  if v_upi is not null and v_upi !~ '^[a-z0-9._-]{2,64}@[a-z][a-z0-9.]{1,31}$' then raise exception 'A UPI ID looks like name@bank' using errcode = '23514'; end if;
  if v_kind = 'phone' and v_phone is null then raise exception 'Enter the phone number' using errcode = '23514'; end if;
  if v_phone is not null and v_phone !~ '^[6-9][0-9]{9}$' then raise exception 'Enter a 10-digit mobile number' using errcode = '23514'; end if;
  if v_kind = 'qr' and v_qr is null then raise exception 'Add the picture of the QR code' using errcode = '23514'; end if;
  if v_kind = 'bank' then
    if v_holder is null then raise exception 'Enter the account holder''s name' using errcode = '23514'; end if;
    if coalesce(v_acc, '') !~ '^[0-9]{6,18}$' then raise exception 'Enter the account number (6 to 18 digits)' using errcode = '23514'; end if;
    if coalesce(v_ifsc, '') !~ '^[A-Z]{4}0[A-Z0-9]{6}$' then raise exception 'An IFSC code looks like HDFC0001234' using errcode = '23514'; end if;
  end if;
  if v_kind = 'other' and v_note is null then raise exception 'Write how to pay' using errcode = '23514'; end if;
  if length(coalesce(v_note, '')) > 300 then raise exception 'Keep the instructions under 300 characters' using errcode = '23514'; end if;
  if exists (select 1 from public.payment_accounts x where x.organization_id = p_org and x.building_id is not distinct from (case when v_new then p_building else a.building_id end)
              and x.id <> p_id and x.archived_at is null and x.kind = v_kind
              and ((v_kind = 'upi' and x.upi_id = v_upi) or (v_kind = 'phone' and x.phone = v_phone) or (v_kind = 'bank' and x.account_number = v_acc and x.ifsc = v_ifsc))) then
    raise exception 'This payment method is already in the list' using errcode = '23514';
  end if;
  if v_new then
    insert into public.payment_accounts (id, organization_id, building_id, kind, label, holder_name, upi_id, phone, bank_name, account_number, ifsc, instructions, qr_version, sort_order)
      values (p_id, p_org, p_building, v_kind, trim(p ->> 'label'), left(v_holder, 80), case when v_kind in ('upi', 'qr') then v_upi end, case when v_kind = 'phone' then v_phone end,
              case when v_kind = 'bank' then left(nullif(trim(coalesce(p ->> 'bank_name', '')), ''), 60) end, case when v_kind = 'bank' then v_acc end, case when v_kind = 'bank' then v_ifsc end,
              v_note, v_qr, coalesce((select max(sort_order) + 1 from public.payment_accounts x where x.organization_id = p_org and x.building_id is not distinct from p_building), 0))
      returning * into a;
  else
    update public.payment_accounts set label = trim(p ->> 'label'), holder_name = left(v_holder, 80), upi_id = case when kind in ('upi', 'qr') then v_upi end, phone = case when kind = 'phone' then v_phone end,
           bank_name = case when kind = 'bank' then left(nullif(trim(coalesce(p ->> 'bank_name', '')), ''), 60) end, account_number = case when kind = 'bank' then v_acc end,
           ifsc = case when kind = 'bank' then v_ifsc end, instructions = v_note, qr_version = v_qr, updated_at = now()
     where id = a.id returning * into a;
  end if;
  perform public._payment_method_changed(a, case when v_new then 'added' else 'changed' end);
  return a.id;
end $$;

/** p_do: 'on' | 'off' | 'remove' | 'up' | 'down' */
create or replace function public.change_payment_account(p_id uuid, p_do text) returns void language plpgsql security definer set search_path = '' as $$
declare a public.payment_accounts; b public.payment_accounts;
begin
  select * into a from public.payment_accounts where id = p_id;
  if not found then raise exception 'Payment method not found' using errcode = '23503'; end if;
  perform public._payment_methods_guard(a.organization_id, a.building_id);
  perform 1 from public.organizations where id = a.organization_id for no key update;
  select * into a from public.payment_accounts where id = p_id for update;
  if a.archived_at is not null then raise exception 'This payment method was removed' using errcode = '23514'; end if;
  if p_do in ('on', 'off') then
    if a.enabled = (p_do = 'on') then return; end if;
    update public.payment_accounts set enabled = (p_do = 'on'), updated_at = now() where id = a.id;
    perform public._payment_method_changed(a, case p_do when 'on' then 'turned on' else 'turned off' end);
  elsif p_do = 'remove' then
    update public.payment_accounts set archived_at = now(), enabled = false, updated_at = now() where id = a.id;
    perform public._payment_method_changed(a, 'removed');
  elsif p_do in ('up', 'down') then
    select * into b from public.payment_accounts x
     where x.organization_id = a.organization_id and x.building_id is not distinct from a.building_id and x.archived_at is null
       and (case when p_do = 'up' then x.sort_order < a.sort_order else x.sort_order > a.sort_order end)
     order by case when p_do = 'up' then -x.sort_order else x.sort_order end limit 1 for update;
    if found then
      update public.payment_accounts set sort_order = b.sort_order where id = a.id;
      update public.payment_accounts set sort_order = a.sort_order where id = b.id;
    end if;
  else raise exception 'Unknown change' using errcode = '22023';
  end if;
end $$;

create or replace function public.set_building_shared_methods(p_building uuid, p_on boolean) returns void language plpgsql security definer set search_path = '' as $$
declare v_org uuid; v_name text;
begin
  select organization_id, name into v_org, v_name from public.buildings where id = p_building;
  if not found then raise exception 'Building not found' using errcode = '23503'; end if;
  perform public._payment_methods_guard(v_org, p_building);
  insert into public.payment_settings (building_id, organization_id, use_shared) values (p_building, v_org, p_on)
    on conflict (building_id) do update set use_shared = excluded.use_shared, updated_at = now();
  perform public._notify_members(v_org, null, 'org.manage', 'payment_method',
    v_name || case when p_on then ' now shows the shared payment methods too' else ' now shows only its own payment methods' end,
    'By ' || coalesce((select full_name from public.profiles where id = auth.uid()), 'someone'), '/payment-methods', null, auth.uid());
end $$;

/** THE rule for what a building's residents see. Everything that needs the list asks this. */
create or replace function public._building_payment_accounts(p_org uuid, p_building uuid) returns setof public.payment_accounts language sql stable security definer set search_path = '' as $$
  select a.* from public.payment_accounts a
   where a.organization_id = p_org and a.archived_at is null and a.enabled
     and (a.building_id = p_building
          or (a.building_id is null and coalesce((select s.use_shared from public.payment_settings s where s.building_id = p_building), true)))
   order by a.building_id is null, a.sort_order, a.created_at;
$$;

/** The UPI ID printed on a building's receipts: the first one its residents see. Before any method is set up: the old one from Settings. */
create or replace function public._receipt_upi(p_org uuid, p_building uuid) returns text language sql stable security definer set search_path = '' as $$
  select case when exists (select 1 from public.payment_accounts a where a.organization_id = p_org)
    then (select a.upi_id from public._building_payment_accounts(p_org, p_building) with ordinality a where a.upi_id is not null order by a.ordinality limit 1)
    else (select o.upi_id from public.organizations o where o.id = p_org) end;
$$;
create or replace function public.receipt_upi(p_building uuid) returns text language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.can_access_building(p_building) then return null; end if;
  return (select public._receipt_upi(b.organization_id, b.id) from public.buildings b where b.id = p_building);
end $$;

-- ---------------------------------------------------------------------------------------------------------------- the resident's side
create or replace function public._portal_pay_enabled(p_org uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select count(*) = 2 from public.resident_portal_permissions p
   where p.organization_id = p_org and p.visible and p.field_key in ('section:fees', 'section:payments');
$$;

/** Everything the Pay page needs, in one read: what is pending (oldest first, as it will be paid), where to pay, and what was sent. */
create or replace function public.my_payments_page() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare rl public.resident_logins; r public.residents;
begin
  rl := public._my_resident_login();
  if not public._portal_pay_enabled(rl.organization_id) then return null; end if;
  select * into r from public.residents where id = rl.resident_id;
  return jsonb_build_object(
    'org_id', r.organization_id, 'org_name', (select name from public.organizations where id = r.organization_id),
    'currency', (select currency from public.organizations where id = r.organization_id),
    'today', public._org_today(r.organization_id), 'resident_code', r.code,
    'dues', coalesce((select jsonb_agg(jsonb_build_object('label', d.label, 'due_date', d.due_date, 'outstanding', d.outstanding) order by d.due_date, f.created_at)
                        from public.due_balances d join public.fee_dues f on f.id = d.due_id where d.resident_id = r.id and d.outstanding > 0), '[]'::jsonb),
    'methods', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'kind', a.kind, 'label', a.label, 'holder_name', a.holder_name, 'upi_id', a.upi_id, 'phone', a.phone, 'bank_name', a.bank_name,
                           'account_number', a.account_number, 'ifsc', a.ifsc, 'instructions', a.instructions, 'qr_version', a.qr_version) order by a.ordinality)
                          from public._building_payment_accounts(r.organization_id, r.building_id) with ordinality a), '[]'::jsonb),
    'waiting', coalesce((select sum(s.amount) from public.payment_submissions s where s.resident_id = r.id and s.status = 'pending'), 0),
    'submissions', coalesce((select jsonb_agg(x.j order by x.created_at desc) from (
        select s.created_at, jsonb_build_object('id', s.id, 'amount', s.amount, 'utr', s.utr, 'paid_on', s.paid_on, 'status', s.status, 'method', s.account_info ->> 'label',
                 'created_at', s.created_at, 'reviewed_at', s.reviewed_at, 'reject_reason', s.reject_reason, 'has_proof', s.proof_id is not null,
                 'receipt_no', p.receipt_no, 'reversed', p.reversed_at is not null, 'reverse_reason', p.reverse_reason) as j
          from public.payment_submissions s left join public.payments p on p.id = s.payment_id
         where s.resident_id = r.id order by s.created_at desc limit 50) x), '[]'::jsonb));
end $$;

/** p_proof: {id, ext, mime, size, name} of a file the server has already stored. The path is built here, so nobody can point at another file. */
create or replace function public.submit_my_payment(p_id uuid, p_account uuid, p_amount numeric, p_utr text, p_paid_on date, p_purpose text, p_note text, p_advance_ok boolean, p_proof jsonb default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  rl public.resident_logins; r public.residents; a public.payment_accounts; s public.payment_submissions;
  v_utr text := public._utr(p_utr); v_today date; v_left numeric; v_waiting numeric; v_mine boolean; v_receipt text; v_cur text; v_proof uuid;
begin
  rl := public._my_resident_login();
  if not public._portal_pay_enabled(rl.organization_id) then raise exception 'Payments are turned off for the resident portal' using errcode = '42501'; end if;
  if p_id is null then raise exception 'Refresh the page and try again' using errcode = '22023'; end if;
  select * into r from public.residents where id = rl.resident_id for update;    -- the same lock every other step on this person's money takes
  select * into s from public.payment_submissions where id = p_id;
  if found then
    if s.resident_id <> r.id then raise exception 'Refresh the page and try again' using errcode = '22023'; end if;
    return s.id;                                                                 -- a double tap, or a retry after a lost connection
  end if;
  v_today := public._org_today(r.organization_id);

  -- The method may have been switched off after they paid to it, so that is no reason to refuse. The reviewer sees which one it was.
  select * into a from public.payment_accounts x where x.id = p_account and x.organization_id = r.organization_id and (x.building_id is null or x.building_id = r.building_id);
  if not found then raise exception 'Choose how you paid' using errcode = '23514'; end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) or p_amount > 9999999 then raise exception 'Enter an amount above 0 with at most 2 decimals' using errcode = '23514'; end if;
  if p_purpose is null or p_purpose not in ('month', 'pending', 'custom') then raise exception 'Choose what you are paying' using errcode = '23514'; end if;
  if p_paid_on is null or p_paid_on > v_today then raise exception 'The payment date cannot be in the future' using errcode = '23514'; end if;
  if p_paid_on < v_today - 90 then raise exception 'That date is more than 90 days ago. Please contact your manager.' using errcode = '23514'; end if;
  if length(coalesce(p_note, '')) > 300 then raise exception 'Keep the note under 300 characters' using errcode = '23514'; end if;
  if a.kind in ('upi', 'qr', 'phone') and (v_utr is null or v_utr !~ '^[0-9]{12}$') then
    raise exception 'The UTR is the 12-digit number in your UPI app. Please check it.' using errcode = '23514';
  end if;
  if v_utr is null then raise exception 'Enter the UTR of the transfer: 12 digits, or 16 or 22 letters and digits' using errcode = '23514'; end if;

  perform pg_advisory_xact_lock(hashtextextended('utr:' || r.organization_id || ':' || v_utr, 0));
  select x.resident_id = r.id into v_mine from public.payment_submissions x where x.organization_id = r.organization_id and x.utr = v_utr and x.status = 'pending';
  if found then
    if v_mine then raise exception 'You already sent this UTR. It is waiting to be checked.' using errcode = '23514'; end if;
    raise exception 'This UTR was already used. Check the number, or contact your manager.' using errcode = '23514';
  end if;
  select p.resident_id = r.id, p.receipt_no into v_mine, v_receipt from public.payments p
   where p.organization_id = r.organization_id and p.reversed_at is null and p.method not in ('cash', 'cheque') and public._utr(p.reference) = v_utr;
  if found then
    if v_mine then raise exception 'This payment is already recorded. See receipt %.', v_receipt using errcode = '23514'; end if;
    raise exception 'This UTR was already used. Check the number, or contact your manager.' using errcode = '23514';
  end if;

  if (select count(*) from public.payment_submissions x where x.resident_id = r.id and x.status = 'pending') >= 5 then
    raise exception 'You have 5 payments waiting to be checked. Please wait for your manager.' using errcode = '23514';
  end if;
  if (select count(*) from public.payment_submissions x where x.resident_id = r.id and x.created_at > now() - interval '1 day') >= 15 then
    raise exception 'You have sent many payments today. Please contact your manager.' using errcode = '23514';
  end if;

  -- paying more than is left is allowed (it becomes an advance), but only when they said so
  select coalesce(sum(d.outstanding), 0) into v_left from public.due_balances d where d.resident_id = r.id and d.outstanding > 0;
  select coalesce(sum(x.amount), 0) into v_waiting from public.payment_submissions x where x.resident_id = r.id and x.status = 'pending';
  if p_amount > greatest(v_left - v_waiting, 0) and not coalesce(p_advance_ok, false) then
    raise exception 'This is more than what is left to pay. Tick the box to keep the extra as advance.' using errcode = '23514';
  end if;

  if p_proof is not null then
    v_proof := (p_proof ->> 'id')::uuid;
    insert into public.attachments (id, organization_id, building_id, entity_type, entity_id, label, file_name, mime_type, size_bytes, storage_path)
      values (v_proof, r.organization_id, r.building_id, 'payment_submission', p_id, 'Payment proof', left(p_proof ->> 'name', 120), p_proof ->> 'mime', (p_proof ->> 'size')::integer,
              r.organization_id || '/payment_submission/' || p_id || '/' || v_proof || '.'
              || case p_proof ->> 'mime' when 'image/jpeg' then 'jpg' when 'image/png' then 'png' when 'image/webp' then 'webp' else 'pdf' end);
  end if;
  insert into public.payment_submissions (id, organization_id, building_id, resident_id, account_id, account_info, method, purpose, amount, utr, paid_on, note, proof_id)
    values (p_id, r.organization_id, r.building_id, r.id, a.id,
            jsonb_strip_nulls(jsonb_build_object('label', a.label, 'kind', a.kind, 'holder_name', a.holder_name, 'upi_id', a.upi_id, 'phone', a.phone, 'bank_name', a.bank_name,
              'account_end', right(a.account_number, 4))),
            case when a.kind in ('upi', 'qr', 'phone') then 'upi' when a.kind = 'bank' then 'bank_transfer' else 'other' end,
            p_purpose, p_amount, v_utr, p_paid_on, nullif(trim(coalesce(p_note, '')), ''), v_proof);
  select currency into v_cur from public.organizations where id = r.organization_id;
  perform public._notify_members(r.organization_id, r.building_id, 'payments.record', 'payment_sent',
    'Payment to check: ' || case when v_cur = 'INR' then '₹' else v_cur || ' ' end || trim(to_char(p_amount, 'FM99999990.00')) || ' from ' || r.full_name,
    'UTR ' || v_utr || ' · ' || a.label, '/payments', 'paysent:' || p_id, null);
  return p_id;
end $$;

create or replace function public.withdraw_my_payment(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare rl public.resident_logins; s public.payment_submissions;
begin
  rl := public._my_resident_login();
  perform 1 from public.residents where id = rl.resident_id for update;
  select * into s from public.payment_submissions where id = p_id and resident_id = rl.resident_id for update;
  if not found then raise exception 'Payment not found' using errcode = '23503'; end if;
  if s.status = 'withdrawn' then return; end if;
  if s.status <> 'pending' then raise exception 'This payment was already checked' using errcode = '23514'; end if;
  update public.payment_submissions set status = 'withdrawn' where id = s.id;
end $$;

/** The attachment id of the resident's own proof, or null. */
create or replace function public.my_payment_proof(p_id uuid) returns uuid language plpgsql stable security definer set search_path = '' as $$
declare rl public.resident_logins;
begin
  rl := public._my_resident_login();
  return (select a.id from public.payment_submissions s join public.attachments a on a.id = s.proof_id and a.archived_at is null
           where s.id = p_id and s.resident_id = rl.resident_id);
end $$;

/** May the signed-in person see this method's QR picture? Staff who work with payments, and residents who can pay to it. Returns the picture's version. */
create or replace function public.payment_qr_version(p_account uuid) returns uuid language plpgsql stable security definer set search_path = '' as $$
declare a public.payment_accounts; rl public.resident_logins;
begin
  select * into a from public.payment_accounts where id = p_account;
  if not found or a.qr_version is null then return null; end if;
  if (public.has_permission(a.organization_id, 'payment_methods.manage') or public.has_permission(a.organization_id, 'payments.record'))
     and (a.building_id is null or public.can_access_building(a.building_id)) then return a.qr_version; end if;
  select l.* into rl from public.resident_logins l join public.profiles p on p.id = l.profile_id and p.status = 'active'
    join public.organizations o on o.id = l.organization_id and o.status = 'active' where l.profile_id = auth.uid();
  if found and exists (select 1 from public.residents r, public._building_payment_accounts(r.organization_id, r.building_id) x where r.id = rl.resident_id and x.id = a.id) then
    return a.qr_version;
  end if;
  return null;
end $$;

-- ---------------------------------------------------------------------------------------------------------------- the manager's side
/** Locks the person, then the submission (the same order everywhere), and checks who is asking. */
create or replace function public._submission_for_review(p_id uuid) returns public.payment_submissions language plpgsql security definer set search_path = '' as $$
declare s public.payment_submissions; r public.residents;
begin
  select * into s from public.payment_submissions where id = p_id;
  if not found then raise exception 'Payment not found' using errcode = '23503'; end if;
  select * into r from public.residents where id = s.resident_id for update;
  if not public.has_permission(r.organization_id, 'payments.record') or not public.can_access_building(r.building_id) then raise exception 'Not allowed' using errcode = '42501'; end if;
  select * into s from public.payment_submissions where id = p_id for update;
  if s.submitted_by = auth.uid() then raise exception 'You cannot check your own payment' using errcode = '42501'; end if;
  return s;
end $$;

create or replace function public.approve_payment_submission(p_id uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.payment_submissions; p public.payments; v_id uuid; v_linked boolean := false;
begin
  s := public._submission_for_review(p_id);
  if s.status = 'approved' then                                                  -- a second click, or a colleague was first: nothing is added
    select * into p from public.payments where id = s.payment_id;
    return jsonb_build_object('payment_id', p.id, 'receipt_no', p.receipt_no, 'already', true);
  end if;
  if s.status = 'rejected' then raise exception 'This payment was already rejected' using errcode = '23514'; end if;
  if s.status = 'withdrawn' then raise exception 'The resident took this payment back' using errcode = '23514'; end if;

  -- Somebody may have typed it in by hand meanwhile. The same transfer is then linked to that receipt, never counted again.
  -- (If they do it at this very moment, the check on the payments table stops the second one, and approving again links it.)
  select * into p from public.payments x where x.organization_id = s.organization_id and x.reversed_at is null and x.method not in ('cash', 'cheque') and public._utr(x.reference) = s.utr;
  if found then
    if p.resident_id <> s.resident_id or p.amount <> s.amount then
      raise exception 'This UTR is already on receipt % with a different %. Reject this one, or reverse that receipt first.', p.receipt_no, case when p.resident_id <> s.resident_id then 'resident' else 'amount' end using errcode = '23514';
    end if;
    v_linked := true;
  else
    v_id := public.record_payment(s.resident_id, s.amount, s.method, s.utr, s.paid_on, s.note, s.id, null);
    select * into p from public.payments where id = v_id;
  end if;
  update public.payment_submissions set status = 'approved', reviewed_by = auth.uid(), reviewed_at = now(), payment_id = p.id where id = s.id;
  if s.proof_id is not null then
    update public.attachments set entity_type = 'payment', entity_id = p.id, building_id = p.building_id where id = s.proof_id;
  end if;
  return jsonb_build_object('payment_id', p.id, 'receipt_no', p.receipt_no, 'linked', v_linked, 'advance',
    p.amount - coalesce((select sum(x.amount) from public.payment_allocations x where x.payment_id = p.id), 0));
end $$;

create or replace function public.reject_payment_submission(p_id uuid, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
declare s public.payment_submissions; v text := trim(coalesce(p_reason, ''));
begin
  s := public._submission_for_review(p_id);
  if length(v) not between 3 and 300 then raise exception 'Write why it is rejected (the resident sees this)' using errcode = '23514'; end if;
  if s.status = 'rejected' then return; end if;
  if s.status = 'approved' then raise exception 'This payment was already approved. Reverse its receipt instead.' using errcode = '23514'; end if;
  if s.status = 'withdrawn' then raise exception 'The resident took this payment back' using errcode = '23514'; end if;
  update public.payment_submissions set status = 'rejected', reviewed_by = auth.uid(), reviewed_at = now(), reject_reason = v where id = s.id;
end $$;

/** One page of the list, with what a reviewer needs to decide. Waiting: oldest first. */
create or replace function public.payment_submissions_page(p_org uuid, p_status text, p_building uuid default null, p_resident uuid default null, p_limit integer default 20, p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_all boolean := public.is_platform_admin();
begin
  if not public.has_permission(p_org, 'payments.record') then raise exception 'Not allowed' using errcode = '42501'; end if;
  return (with mine as materialized (
      select s.* from public.payment_submissions s
       where s.organization_id = p_org and (p_building is null or s.building_id = p_building) and (p_resident is null or s.resident_id = p_resident)
         and (v_all or s.building_id in (select public._building_ids()))),
    pick as (select * from mine where status = p_status
              order by case when p_status = 'pending' then created_at end, coalesce(reviewed_at, created_at) desc limit least(greatest(p_limit, 1), 100) offset greatest(p_offset, 0))
    select jsonb_build_object(
      'counts', (select jsonb_build_object('pending', count(*) filter (where status = 'pending'), 'approved', count(*) filter (where status = 'approved'), 'rejected', count(*) filter (where status = 'rejected'),
                   'pending_amount', coalesce(sum(amount) filter (where status = 'pending'), 0)) from mine),
      'rows', coalesce((select jsonb_agg(jsonb_build_object(
          'id', s.id, 'resident_id', s.resident_id, 'resident', r.full_name, 'code', r.code, 'building', b.name, 'amount', s.amount, 'utr', s.utr, 'paid_on', s.paid_on, 'note', s.note,
          'account', s.account_info, 'account_off', not a.enabled or a.archived_at is not null, 'proof_id', s.proof_id, 'status', s.status, 'created_at', s.created_at,
          'reviewed_at', s.reviewed_at, 'reviewer', (select full_name from public.profiles where id = s.reviewed_by), 'reject_reason', s.reject_reason,
          'payment_id', s.payment_id, 'receipt_no', p.receipt_no, 'reversed', p.reversed_at is not null,
          'pending_fees', (select coalesce(sum(d.outstanding), 0) from public.due_balances d where d.resident_id = s.resident_id and d.outstanding > 0),
          'recorded', case when s.status = 'pending' then (select jsonb_build_object('receipt_no', x.receipt_no, 'same', x.resident_id = s.resident_id and x.amount = s.amount) from public.payments x
              where x.organization_id = s.organization_id and x.reversed_at is null and x.method not in ('cash', 'cheque') and public._utr(x.reference) = s.utr) end,
          'before', case when s.status = 'pending' then (select jsonb_build_object('same_resident', x.resident_id = s.resident_id, 'reason', x.reject_reason) from public.payment_submissions x
              where x.organization_id = s.organization_id and x.utr = s.utr and x.id <> s.id and x.status = 'rejected' order by x.created_at desc limit 1) end)
        order by case when p_status = 'pending' then s.created_at end, coalesce(s.reviewed_at, s.created_at) desc)
        from pick s join public.residents r on r.id = s.resident_id join public.buildings b on b.id = s.building_id
        join public.payment_accounts a on a.id = s.account_id left join public.payments p on p.id = s.payment_id), '[]'::jsonb)));
end $$;

-- the UPI ID already typed in Settings becomes the first shared method
insert into public.payment_accounts (organization_id, kind, label, upi_id)
  select id, 'upi', 'UPI', lower(upi_id) from public.organizations where upi_id is not null and lower(upi_id) ~ '^[a-z0-9._-]{2,64}@[a-z][a-z0-9.]{1,31}$';

-- ---------------------------------------------------------------------------------------------------------------- existing screens
-- the count in the menu
CREATE OR REPLACE FUNCTION public.nav_signals(p_slug text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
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
        (select count(*) from public.resident_bed_change_requests q where q.organization_id = c.id and q.status = 'pending')
        + (select count(*) from public.stay_renewals w where w.organization_id = c.id and w.status = 'pending') end,
    'pending_payments', case when 'payments.record' = any (c.perms) then
        (select count(*) from public.payment_submissions y where y.organization_id = c.id and y.status = 'pending') end,
    'new_enquiries', case when 'residents.manage' = any (c.perms) then
        (select count(*) from public.enquiries e where e.organization_id = c.id and e.status = 'new') end,
    'overdue', case when 'fees.view' = any (c.perms) then
        (select jsonb_build_object('residents', count(distinct d.resident_id), 'amount', coalesce(sum(d.outstanding), 0))
           from public.due_balances d
          where d.organization_id = c.id and d.due_date < c.today and d.outstanding > 0) end
  )
  from ctx c;
$function$;

-- the resident's receipt prints the UPI ID their building uses now
CREATE OR REPLACE FUNCTION public.resident_receipt(p_receipt_no text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  rl public.resident_logins;
  p public.payments;
  v jsonb;
begin
  rl := public._my_resident_login();
  if not (public.my_portal() ? 'payments') then
    return null;
  end if;

  select * into p
    from public.payments
   where organization_id = rl.organization_id and resident_id = rl.resident_id and receipt_no = p_receipt_no;
  if not found then
    return null;
  end if;

  select jsonb_build_object(
    'org', jsonb_build_object('name', o.name, 'currency', o.currency, 'timezone', coalesce(o.timezone, 'Asia/Kolkata'),
             'address', o.address, 'phone', o.phone, 'upi_id', public._receipt_upi(o.id, b.id), 'note', o.receipt_note),
    'payment', jsonb_build_object('receipt_no', p.receipt_no, 'paid_on', p.paid_on, 'amount', p.amount, 'method', p.method,
             'reference', p.reference, 'note', p.note, 'reversed_at', p.reversed_at, 'reverse_reason', p.reverse_reason),
    'resident', jsonb_build_object('name', r.full_name, 'code', r.code),
    'building', jsonb_build_object('name', b.name, 'address', b.address),
    'received_by', (select pr.full_name from public.profiles pr where pr.id = p.received_by),
    'lines', coalesce((
      select jsonb_agg(jsonb_build_object('label', d.label, 'amount', a.amount) order by d.due_date)
        from public.payment_allocations a
        join public.fee_dues d on d.id = a.due_id
       where a.payment_id = p.id), '[]'::jsonb)
  ) into v
    from public.organizations o
    join public.residents r on r.id = p.resident_id
    join public.buildings b on b.id = p.building_id
   where o.id = p.organization_id;

  return v;
end
$function$;

-- ---------------------------------------------------------------------------------------------------------------- who may call what
revoke execute on function public.guard_payment_utr(), public.guard_payment_submission(), public.payment_submissions_follow_resident(), public.guard_waiting_payment(),
  public._payment_methods_guard(uuid, uuid), public._payment_method_changed(public.payment_accounts, text), public._building_payment_accounts(uuid, uuid), public._receipt_upi(uuid, uuid),
  public._portal_pay_enabled(uuid), public._submission_for_review(uuid) from public, anon, authenticated;
revoke execute on function public.save_payment_account(uuid, uuid, uuid, jsonb), public.change_payment_account(uuid, text), public.set_building_shared_methods(uuid, boolean), public.receipt_upi(uuid),
  public.my_payments_page(), public.submit_my_payment(uuid, uuid, numeric, text, date, text, text, boolean, jsonb), public.withdraw_my_payment(uuid), public.my_payment_proof(uuid),
  public.payment_qr_version(uuid), public.approve_payment_submission(uuid), public.reject_payment_submission(uuid, text), public.payment_submissions_page(uuid, text, uuid, uuid, integer, integer) from public, anon;
grant execute on function public.save_payment_account(uuid, uuid, uuid, jsonb), public.change_payment_account(uuid, text), public.set_building_shared_methods(uuid, boolean), public.receipt_upi(uuid),
  public.my_payments_page(), public.submit_my_payment(uuid, uuid, numeric, text, date, text, text, boolean, jsonb), public.withdraw_my_payment(uuid), public.my_payment_proof(uuid),
  public.payment_qr_version(uuid), public.approve_payment_submission(uuid), public.reject_payment_submission(uuid, text), public.payment_submissions_page(uuid, text, uuid, uuid, integer, integer) to authenticated;

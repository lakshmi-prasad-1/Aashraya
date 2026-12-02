-- Phase 6b: staff profiles, building assignments, pay rate history, advances and monthly salaries.

create table public.staff (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  profile_id uuid references public.profiles (id) on delete set null,
  full_name text not null check (length(trim(full_name)) > 0),
  phone text,
  job_title text not null check (length(trim(job_title)) > 0),
  joining_date date not null default current_date,
  leaving_date date,
  status text not null default 'active' check (status in ('active', 'left')),
  notes text,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (leaving_date is null or leaving_date >= joining_date),
  unique (organization_id, id)
);
create index staff_org_idx on public.staff (organization_id, status) where archived_at is null;
create trigger staff_updated_at before update on public.staff
  for each row execute function public.set_updated_at();

create table public.staff_buildings (
  organization_id uuid not null,
  staff_id uuid not null,
  building_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (staff_id, building_id),
  foreign key (organization_id, staff_id) references public.staff (organization_id, id) on delete cascade,
  foreign key (organization_id, building_id) references public.buildings (organization_id, id) on delete cascade
);
create index staff_buildings_building_idx on public.staff_buildings (building_id);

-- Pay rate history: append-only so raises never rewrite past salaries.
create table public.staff_pay_rates (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  staff_id uuid not null,
  monthly_salary numeric(12, 2) not null check (monthly_salary >= 0),
  effective_from date not null,
  note text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  foreign key (organization_id, staff_id) references public.staff (organization_id, id) on delete cascade,
  unique (staff_id, effective_from)
);
create index staff_pay_rates_staff_idx on public.staff_pay_rates (staff_id, effective_from desc);
create trigger staff_pay_rates_no_update before update on public.staff_pay_rates
  for each row execute function public.forbid_update();

-- Monthly salary payments: one active (non-reversed) payment per staff member per month.
create table public.salary_payments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  staff_id uuid not null,
  salary_month date not null check (date_trunc('month', salary_month)::date = salary_month),
  gross_amount numeric(12, 2) not null check (gross_amount >= 0),
  deductions numeric(12, 2) not null default 0 check (deductions >= 0),
  advance_recovered numeric(12, 2) not null default 0 check (advance_recovered >= 0),
  net_amount numeric(12, 2) not null check (net_amount >= 0),
  check (net_amount = gross_amount - deductions - advance_recovered),
  method text not null check (method in ('cash', 'upi', 'bank_transfer', 'card', 'cheque', 'other')),
  reference text,
  paid_on date not null,
  note text,
  paid_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  reversed_at timestamptz,
  reversed_by uuid,
  reverse_reason text,
  check ((reversed_at is null) = (reverse_reason is null)),
  foreign key (organization_id, staff_id) references public.staff (organization_id, id) on delete cascade,
  unique (organization_id, id)
);
create unique index salary_payments_one_per_month on public.salary_payments (staff_id, salary_month)
  where reversed_at is null;
create index salary_payments_org_month_idx on public.salary_payments (organization_id, salary_month desc);

create or replace function public.guard_salary_update()
returns trigger language plpgsql as $$
begin
  if old.reversed_at is not null
     or (new.organization_id, new.staff_id, new.salary_month, new.gross_amount, new.deductions,
         new.advance_recovered, new.net_amount, new.method, new.reference, new.paid_on,
         new.note, new.paid_by, new.created_at)
        is distinct from
        (old.organization_id, old.staff_id, old.salary_month, old.gross_amount, old.deductions,
         old.advance_recovered, old.net_amount, old.method, old.reference, old.paid_on,
         old.note, old.paid_by, old.created_at) then
    raise exception 'A salary payment cannot be edited. Reverse it and record a new one.' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger salary_payments_guard_update before update on public.salary_payments
  for each row execute function public.guard_salary_update();

-- Advances ledger: append-only; recoveries linked to a reversed salary are ignored automatically.
create table public.staff_advances (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  staff_id uuid not null,
  kind text not null check (kind in ('given', 'recovery', 'adjustment')),
  amount numeric(12, 2) not null check (amount > 0),
  txn_date date not null,
  method text check (method is null or method in ('cash', 'upi', 'bank_transfer', 'card', 'cheque', 'other')),
  reference text,
  note text,
  salary_payment_id uuid,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  foreign key (organization_id, staff_id) references public.staff (organization_id, id) on delete cascade,
  foreign key (organization_id, salary_payment_id) references public.salary_payments (organization_id, id) on delete cascade
);
create index staff_advances_staff_idx on public.staff_advances (staff_id, txn_date desc);
create trigger staff_advances_no_update before update on public.staff_advances
  for each row execute function public.forbid_update();

create or replace function public._staff_advance_balance(p_staff uuid)
returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce((
    select sum(case a.kind when 'given' then a.amount else -a.amount end)
    from public.staff_advances a
    left join public.salary_payments sp on sp.id = a.salary_payment_id
    where a.staff_id = p_staff
      and (a.salary_payment_id is null or sp.reversed_at is null)
  ), 0);
$$;
revoke execute on function public._staff_advance_balance(uuid) from public, anon, authenticated;

create or replace function public.guard_staff_advance()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_balance numeric;
begin
  perform 1 from public.staff where id = new.staff_id for update;
  v_balance := public._staff_advance_balance(new.staff_id);
  if new.kind in ('recovery', 'adjustment') and new.amount > v_balance then
    raise exception 'Advance recovery (%) exceeds the outstanding advance balance (%)', new.amount, v_balance using errcode = '23514';
  end if;
  return new;
end $$;
create trigger staff_advances_guard before insert on public.staff_advances
  for each row execute function public.guard_staff_advance();

-- ---------------------------------------------------------------------------
-- Building-scoped visibility helper for staff
-- ---------------------------------------------------------------------------
create or replace function public.can_access_staff(p_staff uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_platform_admin()
    or exists (
      select 1 from public.staff s
      where s.id = p_staff
        and s.organization_id in (select public.my_org_ids())
        and (
          public.is_org_owner(s.organization_id)
          or not exists (select 1 from public.staff_buildings sb where sb.staff_id = s.id)
          or exists (select 1 from public.staff_buildings sb
                     where sb.staff_id = s.id and public.can_access_building(sb.building_id))
        )
    );
$$;
grant execute on function public.can_access_staff(uuid) to authenticated;
revoke execute on function public.can_access_staff(uuid) from anon, public;

-- ---------------------------------------------------------------------------
-- Staff summary view (latest pay rate + current advance balance)
-- ---------------------------------------------------------------------------
create view public.staff_summary with (security_invoker = true) as
select
  s.id as staff_id,
  s.organization_id,
  s.full_name,
  s.phone,
  s.job_title,
  s.joining_date,
  s.leaving_date,
  s.status,
  s.profile_id,
  coalesce(
    (select r.monthly_salary from public.staff_pay_rates r
     where r.staff_id = s.id and r.effective_from <= current_date
     order by r.effective_from desc limit 1),
    (select r.monthly_salary from public.staff_pay_rates r
     where r.staff_id = s.id order by r.effective_from desc limit 1),
    0
  ) as current_salary,
  coalesce((
    select sum(case a.kind when 'given' then a.amount else -a.amount end)
    from public.staff_advances a
    left join public.salary_payments sp on sp.id = a.salary_payment_id
    where a.staff_id = s.id and (a.salary_payment_id is null or sp.reversed_at is null)
  ), 0) as advance_balance
from public.staff s
where s.archived_at is null;

-- ---------------------------------------------------------------------------
-- Transactional RPCs
-- ---------------------------------------------------------------------------
create or replace function public.create_staff(
  p_org uuid,
  p_full_name text,
  p_phone text,
  p_job_title text,
  p_joining_date date,
  p_monthly_salary numeric,
  p_building_ids uuid[],
  p_profile_id uuid default null,
  p_notes text default null
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_bid uuid;
begin
  if not public.has_permission(p_org, 'staff.manage') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if length(trim(coalesce(p_full_name, ''))) = 0 then
    raise exception 'Staff name is required' using errcode = '23514';
  end if;
  if length(trim(coalesce(p_job_title, ''))) = 0 then
    raise exception 'Job title is required' using errcode = '23514';
  end if;
  if p_monthly_salary is null or p_monthly_salary < 0 or p_monthly_salary <> round(p_monthly_salary, 2) then
    raise exception 'Monthly salary must be 0 or more with at most 2 decimals' using errcode = '23514';
  end if;
  if p_profile_id is not null and not exists (
    select 1 from public.org_members m where m.organization_id = p_org and m.profile_id = p_profile_id
  ) then
    raise exception 'Linked login does not belong to this organization' using errcode = '42501';
  end if;

  if p_building_ids is not null then
    foreach v_bid in array p_building_ids loop
      if not exists (select 1 from public.buildings b where b.id = v_bid and b.organization_id = p_org)
         or not public.can_access_building(v_bid) then
        raise exception 'Invalid building assignment' using errcode = '42501';
      end if;
    end loop;
  end if;

  insert into public.staff (organization_id, profile_id, full_name, phone, job_title, joining_date, notes)
    values (
      p_org,
      p_profile_id,
      trim(p_full_name),
      nullif(trim(coalesce(p_phone, '')), ''),
      trim(p_job_title),
      coalesce(p_joining_date, current_date),
      nullif(trim(coalesce(p_notes, '')), '')
    )
    returning id into v_id;

  if p_building_ids is not null and cardinality(p_building_ids) > 0 then
    insert into public.staff_buildings (organization_id, staff_id, building_id)
      select distinct p_org, v_id, b from unnest(p_building_ids) as b;
  end if;

  insert into public.staff_pay_rates (organization_id, staff_id, monthly_salary, effective_from, note)
    values (p_org, v_id, p_monthly_salary, coalesce(p_joining_date, current_date), 'Initial salary');

  return v_id;
end $$;

create or replace function public.update_staff_profile(
  p_staff uuid,
  p_full_name text,
  p_phone text,
  p_job_title text,
  p_joining_date date,
  p_leaving_date date,
  p_status text,
  p_building_ids uuid[],
  p_notes text default null
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  s public.staff;
  v_bid uuid;
begin
  select * into s from public.staff where id = p_staff for update;
  if not found or s.archived_at is not null then raise exception 'Staff member not found' using errcode = '23503'; end if;
  if not public.has_permission(s.organization_id, 'staff.manage') or not public.can_access_staff(s.id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;

  if p_building_ids is not null then
    foreach v_bid in array p_building_ids loop
      if not exists (select 1 from public.buildings b where b.id = v_bid and b.organization_id = s.organization_id)
         or not public.can_access_building(v_bid) then
        raise exception 'Invalid building assignment' using errcode = '42501';
      end if;
    end loop;
  end if;

  update public.staff set
    full_name = trim(p_full_name),
    phone = nullif(trim(coalesce(p_phone, '')), ''),
    job_title = trim(p_job_title),
    joining_date = p_joining_date,
    leaving_date = case when p_status = 'left' then coalesce(p_leaving_date, current_date) else null end,
    status = p_status,
    notes = nullif(trim(coalesce(p_notes, '')), '')
  where id = s.id;

  delete from public.staff_buildings where staff_id = s.id;
  if p_building_ids is not null and cardinality(p_building_ids) > 0 then
    insert into public.staff_buildings (organization_id, staff_id, building_id)
      select distinct s.organization_id, s.id, b from unnest(p_building_ids) as b;
  end if;
end $$;

create or replace function public.add_staff_pay_rate(
  p_staff uuid, p_monthly_salary numeric, p_effective_from date, p_note text default null
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  s public.staff;
begin
  select * into s from public.staff where id = p_staff for update;
  if not found or s.archived_at is not null then raise exception 'Staff member not found' using errcode = '23503'; end if;
  if not public.has_permission(s.organization_id, 'staff.manage') or not public.can_access_staff(s.id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_monthly_salary is null or p_monthly_salary < 0 or p_monthly_salary <> round(p_monthly_salary, 2) then
    raise exception 'Monthly salary must be 0 or more with at most 2 decimals' using errcode = '23514';
  end if;

  insert into public.staff_pay_rates (organization_id, staff_id, monthly_salary, effective_from, note)
    values (s.organization_id, s.id, p_monthly_salary, p_effective_from, nullif(trim(coalesce(p_note, '')), ''));
end $$;

create or replace function public.record_staff_advance(
  p_staff uuid, p_kind text, p_amount numeric, p_method text, p_reference text, p_date date, p_note text
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  s public.staff;
begin
  select * into s from public.staff where id = p_staff for update;
  if not found or s.archived_at is not null then raise exception 'Staff member not found' using errcode = '23503'; end if;
  if not public.has_permission(s.organization_id, 'staff.manage') or not public.can_access_staff(s.id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then
    raise exception 'Enter an amount above 0 with at most 2 decimals' using errcode = '23514';
  end if;

  insert into public.staff_advances (organization_id, staff_id, kind, amount, txn_date, method, reference, note)
    values (
      s.organization_id,
      s.id,
      p_kind,
      p_amount,
      coalesce(p_date, current_date),
      p_method,
      nullif(trim(coalesce(p_reference, '')), ''),
      nullif(trim(coalesce(p_note, '')), '')
    );
end $$;

create or replace function public.pay_salary(
  p_staff uuid,
  p_month date,
  p_gross numeric,
  p_deductions numeric,
  p_advance_recovered numeric,
  p_method text,
  p_reference text,
  p_paid_on date,
  p_note text
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  s public.staff;
  v_month date := date_trunc('month', p_month)::date;
  v_month_end date := (date_trunc('month', p_month) + interval '1 month - 1 day')::date;
  v_gross numeric;
  v_ded numeric := coalesce(p_deductions, 0);
  v_rec numeric := coalesce(p_advance_recovered, 0);
  v_net numeric;
  v_adv_bal numeric;
  v_id uuid;
begin
  select * into s from public.staff where id = p_staff for update;
  if not found or s.archived_at is not null then raise exception 'Staff member not found' using errcode = '23503'; end if;
  if not public.has_permission(s.organization_id, 'staff.manage') or not public.can_access_staff(s.id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;

  if p_gross is null then
    select r.monthly_salary into v_gross
    from public.staff_pay_rates r
    where r.staff_id = s.id and r.effective_from <= v_month_end
    order by r.effective_from desc limit 1;
    v_gross := coalesce(v_gross, 0);
  else
    v_gross := p_gross;
  end if;

  if v_gross < 0 or v_gross <> round(v_gross, 2)
     or v_ded < 0 or v_ded <> round(v_ded, 2)
     or v_rec < 0 or v_rec <> round(v_rec, 2) then
    raise exception 'Amounts must be 0 or more with at most 2 decimals' using errcode = '23514';
  end if;

  v_net := v_gross - v_ded - v_rec;
  if v_net < 0 then
    raise exception 'Deductions and advance recovery exceed gross salary' using errcode = '23514';
  end if;

  v_adv_bal := public._staff_advance_balance(s.id);
  if v_rec > v_adv_bal then
    raise exception 'Advance recovery (%) exceeds the outstanding advance balance (%)', v_rec, v_adv_bal using errcode = '23514';
  end if;

  insert into public.salary_payments (
    organization_id, staff_id, salary_month, gross_amount, deductions, advance_recovered,
    net_amount, method, reference, paid_on, note
  )
  values (
    s.organization_id, s.id, v_month, v_gross, v_ded, v_rec,
    v_net, p_method, nullif(trim(coalesce(p_reference, '')), ''), coalesce(p_paid_on, current_date),
    nullif(trim(coalesce(p_note, '')), '')
  )
  returning id into v_id;

  if v_rec > 0 then
    insert into public.staff_advances (
      organization_id, staff_id, kind, amount, txn_date, method, reference, note, salary_payment_id
    )
    values (
      s.organization_id, s.id, 'recovery', v_rec, coalesce(p_paid_on, current_date), p_method,
      nullif(trim(coalesce(p_reference, '')), ''),
      'Recovered from ' || to_char(v_month, 'Mon YYYY') || ' salary',
      v_id
    );
  end if;

  return v_id;
end $$;

create or replace function public.pay_month_salaries(
  p_org uuid,
  p_month date,
  p_method text,
  p_paid_on date,
  p_items jsonb
)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_item jsonb;
  v_count integer := 0;
  v_staff_id uuid;
begin
  if not public.has_permission(p_org, 'staff.manage') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;

  for v_item in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    v_staff_id := (v_item->>'staff_id')::uuid;
    if not exists (select 1 from public.staff s where s.id = v_staff_id and s.organization_id = p_org) then
      raise exception 'Staff member does not belong to this organization' using errcode = '42501';
    end if;
    perform public.pay_salary(
      v_staff_id,
      p_month,
      (v_item->>'gross')::numeric,
      coalesce((v_item->>'deductions')::numeric, 0),
      coalesce((v_item->>'advance_recovered')::numeric, 0),
      coalesce(nullif(v_item->>'method', ''), p_method),
      v_item->>'reference',
      p_paid_on,
      v_item->>'note'
    );
    v_count := v_count + 1;
  end loop;

  return v_count;
end $$;

create or replace function public.reverse_salary(p_salary uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  sp public.salary_payments;
begin
  select * into sp from public.salary_payments where id = p_salary for update;
  if not found then raise exception 'Salary payment not found' using errcode = '23503'; end if;
  perform 1 from public.staff where id = sp.staff_id for update;
  if not public.has_permission(sp.organization_id, 'staff.manage') or not public.can_access_staff(sp.staff_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if sp.reversed_at is not null then raise exception 'This salary payment was already reversed' using errcode = '23514'; end if;
  if length(trim(coalesce(p_reason, ''))) = 0 then raise exception 'Give a reason for the reversal' using errcode = '23514'; end if;

  update public.salary_payments
    set reversed_at = now(), reversed_by = auth.uid(), reverse_reason = trim(p_reason)
    where id = p_salary;
end $$;

revoke execute on function public.create_staff(uuid, text, text, text, date, numeric, uuid[], uuid, text) from public, anon;
revoke execute on function public.update_staff_profile(uuid, text, text, text, date, date, text, uuid[], text) from public, anon;
revoke execute on function public.add_staff_pay_rate(uuid, numeric, date, text) from public, anon;
revoke execute on function public.record_staff_advance(uuid, text, numeric, text, text, date, text) from public, anon;
revoke execute on function public.pay_salary(uuid, date, numeric, numeric, numeric, text, text, date, text) from public, anon;
revoke execute on function public.pay_month_salaries(uuid, date, text, date, jsonb) from public, anon;
revoke execute on function public.reverse_salary(uuid, text) from public, anon;

grant execute on function public.create_staff(uuid, text, text, text, date, numeric, uuid[], uuid, text) to authenticated;
grant execute on function public.update_staff_profile(uuid, text, text, text, date, date, text, uuid[], text) to authenticated;
grant execute on function public.add_staff_pay_rate(uuid, numeric, date, text) to authenticated;
grant execute on function public.record_staff_advance(uuid, text, numeric, text, text, date, text) to authenticated;
grant execute on function public.pay_salary(uuid, date, numeric, numeric, numeric, text, text, date, text) to authenticated;
grant execute on function public.pay_month_salaries(uuid, date, text, date, jsonb) to authenticated;
grant execute on function public.reverse_salary(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Audit triggers & Row Level Security
-- ---------------------------------------------------------------------------
create trigger audit_staff after insert or update on public.staff
  for each row execute function public.log_audit();
create trigger audit_staff_pay_rates after insert on public.staff_pay_rates
  for each row execute function public.log_audit();
create trigger audit_salary_payments after insert or update on public.salary_payments
  for each row execute function public.log_audit();
create trigger audit_staff_advances after insert on public.staff_advances
  for each row execute function public.log_audit();

alter table public.staff            enable row level security;
alter table public.staff_buildings  enable row level security;
alter table public.staff_pay_rates  enable row level security;
alter table public.salary_payments  enable row level security;
alter table public.staff_advances   enable row level security;

create policy staff_select on public.staff for select to authenticated using (
  public.has_permission(organization_id, 'staff.view') and public.can_access_staff(id)
);

create policy staff_buildings_select on public.staff_buildings for select to authenticated using (
  public.has_permission(organization_id, 'staff.view') and public.can_access_staff(staff_id)
);

create policy staff_pay_rates_select on public.staff_pay_rates for select to authenticated using (
  public.has_permission(organization_id, 'staff.view') and public.can_access_staff(staff_id)
);

create policy salary_payments_select on public.salary_payments for select to authenticated using (
  public.has_permission(organization_id, 'staff.view') and public.can_access_staff(staff_id)
);

create policy staff_advances_select on public.staff_advances for select to authenticated using (
  public.has_permission(organization_id, 'staff.view') and public.can_access_staff(staff_id)
);

revoke all on public.staff, public.staff_buildings, public.staff_pay_rates,
              public.salary_payments, public.staff_advances, public.staff_summary from anon, authenticated;
grant select on public.staff, public.staff_buildings, public.staff_pay_rates,
                public.salary_payments, public.staff_advances, public.staff_summary to authenticated;

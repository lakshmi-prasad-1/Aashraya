-- Phase 6c: expense categories, immutable expenses (voidable with reason), recurring expenses,
-- and a unified spending ledger view that counts salaries automatically without double entry.

create table public.expense_categories (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  sort_order integer not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  unique (organization_id, id)
);
create unique index expense_categories_unique_name on public.expense_categories (organization_id, lower(name))
  where archived_at is null;

create or replace function public.seed_expense_categories(p_org uuid)
returns void language sql security definer set search_path = '' as $$
  insert into public.expense_categories (organization_id, name, sort_order)
  select p_org, v.name, v.ord
  from (values
    ('Electricity', 1),
    ('Water', 2),
    ('Internet', 3),
    ('Groceries', 4),
    ('Repairs & Maintenance', 5),
    ('Cleaning', 6),
    ('Rent', 7),
    ('Gas / Fuel', 8),
    ('Other', 9)
  ) as v(name, ord)
  where not exists (select 1 from public.expense_categories c where c.organization_id = p_org);
$$;
revoke execute on function public.seed_expense_categories(uuid) from public, anon, authenticated;

create or replace function public.seed_expense_categories_on_org_create()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.seed_expense_categories(new.id);
  return new;
end $$;
create trigger organizations_seed_expense_categories after insert on public.organizations
  for each row execute function public.seed_expense_categories_on_org_create();

select public.seed_expense_categories(id) from public.organizations;

create table public.recurring_expenses (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  building_id uuid,
  category_id uuid not null,
  title text not null check (length(trim(title)) > 0),
  amount numeric(12, 2) not null check (amount > 0),
  vendor text,
  method text not null default 'bank_transfer' check (method in ('cash', 'upi', 'bank_transfer', 'card', 'cheque', 'other')),
  day_of_month integer not null default 1 check (day_of_month between 1 and 28),
  active boolean not null default true,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (organization_id, building_id) references public.buildings (organization_id, id) on delete cascade,
  foreign key (organization_id, category_id) references public.expense_categories (organization_id, id),
  unique (organization_id, id)
);
create trigger recurring_expenses_updated_at before update on public.recurring_expenses
  for each row execute function public.set_updated_at();

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  building_id uuid,
  category_id uuid not null,
  recurring_id uuid,
  recurring_month date check (recurring_month is null or date_trunc('month', recurring_month)::date = recurring_month),
  title text not null check (length(trim(title)) > 0),
  amount numeric(12, 2) not null check (amount > 0),
  expense_date date not null,
  vendor text,
  method text not null check (method in ('cash', 'upi', 'bank_transfer', 'card', 'cheque', 'other')),
  reference text,
  note text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  voided_at timestamptz,
  voided_by uuid,
  void_reason text,
  check ((voided_at is null) = (void_reason is null)),
  foreign key (organization_id, building_id) references public.buildings (organization_id, id) on delete cascade,
  foreign key (organization_id, category_id) references public.expense_categories (organization_id, id),
  foreign key (organization_id, recurring_id) references public.recurring_expenses (organization_id, id),
  unique (organization_id, id)
);
create index expenses_org_date_idx on public.expenses (organization_id, expense_date desc);
create unique index expenses_recurring_month_uniq on public.expenses (recurring_id, recurring_month)
  where recurring_id is not null and voided_at is null;

create or replace function public.guard_expense_update()
returns trigger language plpgsql as $$
begin
  if old.voided_at is not null
     or (new.organization_id, new.building_id, new.category_id, new.recurring_id, new.recurring_month,
         new.title, new.amount, new.expense_date, new.vendor, new.method, new.reference, new.note,
         new.created_by, new.created_at)
        is distinct from
        (old.organization_id, old.building_id, old.category_id, old.recurring_id, old.recurring_month,
         old.title, old.amount, old.expense_date, old.vendor, old.method, old.reference, old.note,
         old.created_by, old.created_at) then
    raise exception 'Expenses cannot be edited. Void it with a reason and enter a new one.' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger expenses_guard_update before update on public.expenses
  for each row execute function public.guard_expense_update();

-- ---------------------------------------------------------------------------
-- Transactional RPCs
-- ---------------------------------------------------------------------------
create or replace function public.record_expense(
  p_org uuid,
  p_building uuid,
  p_category uuid,
  p_title text,
  p_amount numeric,
  p_date date,
  p_vendor text,
  p_method text,
  p_reference text,
  p_note text
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if not public.has_permission(p_org, 'expenses.manage') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_building is not null and not public.can_access_building(p_building) then
    raise exception 'Not allowed for this building' using errcode = '42501';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then
    raise exception 'Enter an amount above 0 with at most 2 decimals' using errcode = '23514';
  end if;
  if length(trim(coalesce(p_title, ''))) = 0 then
    raise exception 'Enter an expense description' using errcode = '23514';
  end if;

  insert into public.expenses (
    organization_id, building_id, category_id, title, amount, expense_date, vendor, method, reference, note
  )
  values (
    p_org,
    p_building,
    p_category,
    trim(p_title),
    p_amount,
    coalesce(p_date, current_date),
    nullif(trim(coalesce(p_vendor, '')), ''),
    p_method,
    nullif(trim(coalesce(p_reference, '')), ''),
    nullif(trim(coalesce(p_note, '')), '')
  )
  returning id into v_id;

  return v_id;
end $$;

create or replace function public.void_expense(p_expense uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  e public.expenses;
begin
  select * into e from public.expenses where id = p_expense for update;
  if not found then raise exception 'Expense not found' using errcode = '23503'; end if;
  if not public.has_permission(e.organization_id, 'expenses.manage')
     or (e.building_id is not null and not public.can_access_building(e.building_id)) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if e.voided_at is not null then raise exception 'This expense was already voided' using errcode = '23514'; end if;
  if length(trim(coalesce(p_reason, ''))) = 0 then raise exception 'Give a reason for voiding' using errcode = '23514'; end if;

  update public.expenses
    set voided_at = now(), voided_by = auth.uid(), void_reason = trim(p_reason)
    where id = p_expense;
end $$;

create or replace function public.create_monthly_recurring_expenses(p_org uuid, p_month date)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_month date := date_trunc('month', coalesce(p_month, current_date))::date;
  rec record;
  v_created integer := 0;
begin
  if not public.has_permission(p_org, 'expenses.manage') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;

  for rec in
    select * from public.recurring_expenses r
    where r.organization_id = p_org
      and r.active = true
      and (r.building_id is null or public.can_access_building(r.building_id))
    order by r.day_of_month, r.title
  loop
    if not exists (
      select 1 from public.expenses e
      where e.recurring_id = rec.id and e.recurring_month = v_month and e.voided_at is null
    ) then
      insert into public.expenses (
        organization_id, building_id, category_id, recurring_id, recurring_month,
        title, amount, expense_date, vendor, method, note
      )
      values (
        rec.organization_id,
        rec.building_id,
        rec.category_id,
        rec.id,
        v_month,
        rec.title,
        rec.amount,
        (v_month + (rec.day_of_month - 1))::date,
        rec.vendor,
        rec.method,
        coalesce(rec.notes, 'Recurring expense for ' || to_char(v_month, 'Mon YYYY'))
      );
      v_created := v_created + 1;
    end if;
  end loop;

  return v_created;
end $$;

revoke execute on function public.record_expense(uuid, uuid, uuid, text, numeric, date, text, text, text, text) from public, anon;
revoke execute on function public.void_expense(uuid, text) from public, anon;
revoke execute on function public.create_monthly_recurring_expenses(uuid, date) from public, anon;
grant execute on function public.record_expense(uuid, uuid, uuid, text, numeric, date, text, text, text, text) to authenticated;
grant execute on function public.void_expense(uuid, text) to authenticated;
grant execute on function public.create_monthly_recurring_expenses(uuid, date) to authenticated;

-- ---------------------------------------------------------------------------
-- Unified spending view (cash basis: non-voided expenses + non-reversed salaries + staff advances given)
-- ---------------------------------------------------------------------------
create view public.spending_entries with (security_invoker = true) as
  select
    e.id,
    e.organization_id,
    e.building_id,
    'expense'::text as source,
    e.expense_date as spent_on,
    e.amount,
    e.title as label,
    ec.name as category,
    e.method,
    e.vendor as counterparty
  from public.expenses e
  join public.expense_categories ec on ec.id = e.category_id
  where e.voided_at is null

  union all

  select
    sp.id,
    sp.organization_id,
    null::uuid as building_id,
    'salary'::text as source,
    sp.paid_on as spent_on,
    sp.net_amount as amount,
    s.full_name || ' (' || to_char(sp.salary_month, 'Mon YYYY') || ')' as label,
    'Staff salary'::text as category,
    sp.method,
    s.job_title as counterparty
  from public.salary_payments sp
  join public.staff s on s.id = sp.staff_id
  where sp.reversed_at is null and sp.net_amount > 0

  union all

  select
    sa.id,
    sa.organization_id,
    null::uuid as building_id,
    'staff_advance'::text as source,
    sa.txn_date as spent_on,
    sa.amount,
    s.full_name || ' (Advance)' as label,
    'Staff advance'::text as category,
    coalesce(sa.method, 'cash') as method,
    s.job_title as counterparty
  from public.staff_advances sa
  join public.staff s on s.id = sa.staff_id
  where sa.kind = 'given';

-- ---------------------------------------------------------------------------
-- Audit triggers & Row Level Security
-- ---------------------------------------------------------------------------
create trigger audit_expenses after insert or update on public.expenses
  for each row execute function public.log_audit();
create trigger audit_recurring_expenses after insert or update on public.recurring_expenses
  for each row execute function public.log_audit();

alter table public.expense_categories  enable row level security;
alter table public.recurring_expenses  enable row level security;
alter table public.expenses            enable row level security;

create policy expense_categories_select on public.expense_categories for select to authenticated using (
  public.is_platform_admin() or organization_id in (select public.my_org_ids())
);
create policy expense_categories_write on public.expense_categories for all to authenticated
  using (public.has_permission(organization_id, 'expenses.manage'))
  with check (public.has_permission(organization_id, 'expenses.manage'));

create policy recurring_expenses_select on public.recurring_expenses for select to authenticated using (
  (public.has_permission(organization_id, 'expenses.manage') or public.has_permission(organization_id, 'reports.view'))
  and (building_id is null or public.can_access_building(building_id))
);
create policy recurring_expenses_write on public.recurring_expenses for all to authenticated
  using (public.has_permission(organization_id, 'expenses.manage')
         and (building_id is null or public.can_access_building(building_id)))
  with check (public.has_permission(organization_id, 'expenses.manage')
              and (building_id is null or public.can_access_building(building_id)));

create policy expenses_select on public.expenses for select to authenticated using (
  (public.has_permission(organization_id, 'expenses.manage') or public.has_permission(organization_id, 'reports.view'))
  and (building_id is null or public.can_access_building(building_id))
);

revoke all on public.expense_categories, public.recurring_expenses, public.expenses, public.spending_entries
  from anon, authenticated;
grant select, insert, update on public.expense_categories, public.recurring_expenses to authenticated;
grant select on public.expenses, public.spending_entries to authenticated;

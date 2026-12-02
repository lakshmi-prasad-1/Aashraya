-- Phase 5: fees, payments, receipts, deposits, checkout settlement and an audit log.
--
-- Principles
--  * Money records are never edited or deleted. Mistakes are fixed by adjustments (waiver/discount/penalty) or by
--    reversing a payment, and the original rows stay forever.
--  * Nothing derived is stored. "Outstanding", "paid" and "credit" are computed from the rows by views and functions.
--  * Every money change happens inside one function = one transaction, serialized per resident (row lock).

-- ---------------------------------------------------------------------------
-- Audit log (written by triggers so application code cannot skip it)
-- ---------------------------------------------------------------------------
create table public.audit_logs (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  table_name text not null,
  row_id uuid,
  action text not null,
  actor uuid default auth.uid(),
  old_data jsonb,
  new_data jsonb,
  at timestamptz not null default now()
);
create index audit_logs_org_idx on public.audit_logs (organization_id, at desc);

create or replace function public.log_audit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_row jsonb := to_jsonb(case when tg_op = 'DELETE' then old else new end);
begin
  insert into public.audit_logs (organization_id, table_name, row_id, action, old_data, new_data)
  values ((v_row->>'organization_id')::uuid, tg_table_name, (v_row->>'id')::uuid, tg_op,
          case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
          case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end);
  return null;
end $$;

create or replace function public.forbid_update()
returns trigger language plpgsql as $$
begin
  raise exception 'Records in % cannot be edited. Use an adjustment or a reversal instead.', tg_table_name
    using errcode = '23514';
end $$;

-- ---------------------------------------------------------------------------
-- Fee plans (templates) and what each resident is charged
-- ---------------------------------------------------------------------------
create table public.fee_plans (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  building_id uuid,                              -- null = usable in every building
  name text not null check (length(trim(name)) > 0),
  service text not null default 'stay' check (service in ('stay', 'food', 'other')),
  amount numeric(12, 2) not null check (amount >= 0),
  period_months integer check (period_months is null or period_months between 1 and 60), -- null = one-time
  notes text,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (organization_id, building_id) references public.buildings (organization_id, id) on delete cascade,
  unique (organization_id, id)
);
create unique index fee_plans_unique_name on public.fee_plans (organization_id, lower(name)) where archived_at is null;
create trigger fee_plans_updated_at before update on public.fee_plans
  for each row execute function public.set_updated_at();

create table public.resident_fee_assignments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  building_id uuid not null,
  resident_id uuid not null,
  plan_id uuid,
  label text not null,                            -- snapshot: later plan edits never change history
  service text not null default 'stay',
  amount numeric(12, 2) not null check (amount > 0),
  period_months integer check (period_months is null or period_months between 1 and 60),
  start_date date not null,
  due_offset_days integer not null default 0 check (due_offset_days between -60 and 365),
  status text not null default 'active' check (status in ('active', 'ended')),
  ended_on date,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  foreign key (resident_id, building_id) references public.residents (id, building_id) on delete cascade,
  foreign key (organization_id, plan_id) references public.fee_plans (organization_id, id),
  unique (organization_id, id),
  unique (id, building_id)
);
create index fee_assignments_resident_idx on public.resident_fee_assignments (resident_id);

create table public.fee_dues (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  building_id uuid not null,
  resident_id uuid not null,
  assignment_id uuid,
  label text not null,
  period_start date not null,
  period_end date,
  due_date date not null,
  amount numeric(12, 2) not null check (amount > 0),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  foreign key (resident_id, building_id) references public.residents (id, building_id) on delete cascade,
  foreign key (assignment_id, building_id) references public.resident_fee_assignments (id, building_id) on delete cascade,
  unique (organization_id, id),
  unique (id, building_id),
  unique (assignment_id, period_start)
);
create index fee_dues_resident_idx on public.fee_dues (resident_id, due_date);
create trigger fee_dues_no_update before update on public.fee_dues
  for each row execute function public.forbid_update();

create table public.fee_adjustments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  building_id uuid not null,
  resident_id uuid not null,
  due_id uuid not null,
  kind text not null check (kind in ('discount', 'waiver', 'penalty')),
  amount numeric(12, 2) not null check (amount > 0),
  reason text not null check (length(trim(reason)) > 0),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  foreign key (resident_id, building_id) references public.residents (id, building_id) on delete cascade,
  foreign key (due_id, building_id) references public.fee_dues (id, building_id) on delete cascade
);
create index fee_adjustments_due_idx on public.fee_adjustments (due_id);
create trigger fee_adjustments_no_update before update on public.fee_adjustments
  for each row execute function public.forbid_update();

-- ---------------------------------------------------------------------------
-- Payments and how they are applied to dues
-- ---------------------------------------------------------------------------
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  building_id uuid not null,
  resident_id uuid not null,
  amount numeric(12, 2) not null check (amount > 0),
  method text not null check (method in ('cash', 'upi', 'bank_transfer', 'card', 'cheque', 'other')),
  reference text,
  paid_on date not null,
  note text,
  receipt_no text not null,
  idempotency_key uuid,
  received_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  reversed_at timestamptz,
  reversed_by uuid,
  reverse_reason text,
  check ((reversed_at is null) = (reverse_reason is null)),
  foreign key (resident_id, building_id) references public.residents (id, building_id) on delete cascade,
  unique (organization_id, id),
  unique (id, building_id),
  unique (organization_id, receipt_no),
  unique (organization_id, idempotency_key)
);
create index payments_resident_idx on public.payments (resident_id, paid_on);

create or replace function public.guard_payment_update()
returns trigger language plpgsql as $$
begin
  if old.reversed_at is not null
     or (new.organization_id, new.building_id, new.resident_id, new.amount, new.method, new.reference,
         new.paid_on, new.note, new.receipt_no, new.idempotency_key, new.received_by, new.created_at)
        is distinct from
        (old.organization_id, old.building_id, old.resident_id, old.amount, old.method, old.reference,
         old.paid_on, old.note, old.receipt_no, old.idempotency_key, old.received_by, old.created_at) then
    raise exception 'A payment cannot be edited. Reverse it and record a new one.' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger payments_guard_update before update on public.payments
  for each row execute function public.guard_payment_update();

create table public.payment_allocations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  building_id uuid not null,
  payment_id uuid not null,
  due_id uuid not null,
  amount numeric(12, 2) not null check (amount > 0),
  created_at timestamptz not null default now(),
  foreign key (payment_id, building_id) references public.payments (id, building_id) on delete cascade,
  foreign key (due_id, building_id) references public.fee_dues (id, building_id) on delete cascade
);
create index payment_allocations_due_idx on public.payment_allocations (due_id);
create index payment_allocations_payment_idx on public.payment_allocations (payment_id);
create trigger payment_allocations_no_update before update on public.payment_allocations
  for each row execute function public.forbid_update();

-- ---------------------------------------------------------------------------
-- Deposits (kept apart from fees)
-- ---------------------------------------------------------------------------
create table public.deposit_transactions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  building_id uuid not null,
  resident_id uuid not null,
  kind text not null check (kind in ('received', 'deduction', 'refund')),
  amount numeric(12, 2) not null check (amount > 0),
  method text check (method is null or method in ('cash', 'upi', 'bank_transfer', 'card', 'cheque', 'other')),
  reference text,
  txn_date date not null,
  note text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  foreign key (resident_id, building_id) references public.residents (id, building_id) on delete cascade
);
create index deposit_resident_idx on public.deposit_transactions (resident_id);
create trigger deposit_transactions_no_update before update on public.deposit_transactions
  for each row execute function public.forbid_update();

-- ---------------------------------------------------------------------------
-- Computation helpers (the single definition of "how much is still due")
-- ---------------------------------------------------------------------------
create or replace function public._due_outstanding(p_due uuid)
returns numeric language sql stable security definer set search_path = '' as $$
  select d.amount
    + coalesce((select sum(case when a.kind = 'penalty' then a.amount else -a.amount end)
                from public.fee_adjustments a where a.due_id = d.id), 0)
    - coalesce((select sum(pa.amount)
                from public.payment_allocations pa join public.payments p on p.id = pa.payment_id
                where pa.due_id = d.id and p.reversed_at is null), 0)
  from public.fee_dues d where d.id = p_due;
$$;
revoke execute on function public._due_outstanding(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Guards that make impossible states impossible
-- ---------------------------------------------------------------------------
create or replace function public.guard_allocation()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  pay public.payments;
  due public.fee_dues;
  allocated numeric;
begin
  select * into pay from public.payments where id = new.payment_id for update;
  select * into due from public.fee_dues where id = new.due_id for update;
  if pay.resident_id <> due.resident_id then
    raise exception 'A payment can only be applied to its own resident''s dues' using errcode = '23514';
  end if;
  if pay.reversed_at is not null then
    raise exception 'A reversed payment cannot be applied to dues' using errcode = '23514';
  end if;
  select coalesce(sum(amount), 0) into allocated from public.payment_allocations where payment_id = new.payment_id;
  if allocated + new.amount > pay.amount then
    raise exception 'That would apply more money than the payment contains' using errcode = '23514';
  end if;
  if new.amount > public._due_outstanding(new.due_id) then
    raise exception 'That is more than what is still due' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger payment_allocations_guard before insert on public.payment_allocations
  for each row execute function public.guard_allocation();

create or replace function public.guard_adjustment()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  due public.fee_dues;
begin
  select * into due from public.fee_dues where id = new.due_id for update;
  if new.resident_id <> due.resident_id then
    raise exception 'Adjustment and due belong to different residents' using errcode = '23514';
  end if;
  if new.kind in ('discount', 'waiver') and new.amount > public._due_outstanding(new.due_id) then
    raise exception 'The reduction is larger than what is still due' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger fee_adjustments_guard before insert on public.fee_adjustments
  for each row execute function public.guard_adjustment();

create or replace function public.guard_deposit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_balance numeric;
begin
  perform 1 from public.residents where id = new.resident_id for update;
  select coalesce(sum(case kind when 'received' then amount else -amount end), 0) into v_balance
    from public.deposit_transactions where resident_id = new.resident_id;
  if new.kind <> 'received' and new.amount > v_balance then
    raise exception 'The deposit balance is only %', v_balance using errcode = '23514';
  end if;
  return new;
end $$;
create trigger deposit_transactions_guard before insert on public.deposit_transactions
  for each row execute function public.guard_deposit();

-- ---------------------------------------------------------------------------
-- Auto-apply advance money to dues, oldest first
-- ---------------------------------------------------------------------------
create or replace function public._apply_credit(p_resident uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  p record;
  d record;
  v_free numeric;
  v_out numeric;
  v_take numeric;
begin
  for p in
    select id, building_id, organization_id, amount from public.payments
    where resident_id = p_resident and reversed_at is null order by paid_on, created_at
  loop
    v_free := p.amount - coalesce((select sum(amount) from public.payment_allocations where payment_id = p.id), 0);
    continue when v_free <= 0;
    for d in select id from public.fee_dues where resident_id = p_resident order by due_date, created_at loop
      v_out := public._due_outstanding(d.id);
      if v_out > 0 then
        v_take := least(v_out, v_free);
        insert into public.payment_allocations (organization_id, building_id, payment_id, due_id, amount)
          values (p.organization_id, p.building_id, p.id, d.id, v_take);
        v_free := v_free - v_take;
        exit when v_free <= 0;
      end if;
    end loop;
  end loop;
end $$;
revoke execute on function public._apply_credit(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Assign a fee to a resident: creates the assignment and its dues
-- ---------------------------------------------------------------------------
create or replace function public._generate_dues(p_assignment uuid, p_from date, p_terms integer)
returns void language plpgsql security definer set search_path = '' as $$
declare
  a public.resident_fee_assignments;
  i integer;
  ps date;
  pe date;
  v_label text;
begin
  select * into a from public.resident_fee_assignments where id = p_assignment;
  for i in 0 .. p_terms - 1 loop
    if a.period_months is null then
      ps := p_from;
      pe := null;
      v_label := a.label;
    else
      ps := (p_from + make_interval(months => i * a.period_months))::date;
      pe := (p_from + make_interval(months => (i + 1) * a.period_months))::date - 1;
      v_label := a.label || case when a.period_months = 1
        then ' - ' || to_char(ps, 'Mon YYYY')
        else ' (' || to_char(ps, 'DD Mon YYYY') || ' to ' || to_char(pe, 'DD Mon YYYY') || ')' end;
    end if;
    insert into public.fee_dues (organization_id, building_id, resident_id, assignment_id, label,
                                 period_start, period_end, due_date, amount)
      values (a.organization_id, a.building_id, a.resident_id, a.id, v_label,
              ps, pe, ps + a.due_offset_days, a.amount);
  end loop;
end $$;
revoke execute on function public._generate_dues(uuid, date, integer) from public, anon, authenticated;

create or replace function public.assign_fee(
  p_resident uuid, p_plan uuid, p_label text, p_amount numeric, p_period_months integer,
  p_start date, p_terms integer, p_due_offset_days integer default 0)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  r public.residents;
  plan public.fee_plans;
  v_label text;
  v_amount numeric;
  v_period integer;
  v_service text := 'other';
  v_id uuid;
  v_terms integer;
begin
  select * into r from public.residents where id = p_resident for update;
  if not found then raise exception 'Resident not found' using errcode = '23503'; end if;
  if not public.has_permission(r.organization_id, 'fees.manage') or not public.can_access_building(r.building_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if r.status <> 'active' then raise exception 'This resident has already left' using errcode = '23514'; end if;

  if p_plan is not null then
    select * into plan from public.fee_plans
      where id = p_plan and organization_id = r.organization_id and archived_at is null
        and (building_id is null or building_id = r.building_id);
    if not found then raise exception 'That fee plan is not available for this resident' using errcode = '23514'; end if;
    v_label := coalesce(nullif(trim(p_label), ''), plan.name);
    v_amount := coalesce(p_amount, plan.amount);
    v_period := coalesce(p_period_months, plan.period_months);
    v_service := plan.service;
  else
    v_label := trim(coalesce(p_label, ''));
    v_amount := p_amount;
    v_period := p_period_months;
  end if;

  if v_label = '' then raise exception 'Give the fee a name' using errcode = '23514'; end if;
  if v_amount is null or v_amount <= 0 then raise exception 'The amount must be more than 0' using errcode = '23514'; end if;
  v_terms := case when v_period is null then 1 else coalesce(p_terms, 1) end;
  if v_terms < 1 or v_terms > 60 then raise exception 'Choose between 1 and 60 terms' using errcode = '23514'; end if;

  insert into public.resident_fee_assignments
      (organization_id, building_id, resident_id, plan_id, label, service, amount, period_months, start_date, due_offset_days)
    values (r.organization_id, r.building_id, r.id, p_plan, v_label, v_service, round(v_amount, 2), v_period,
            p_start, coalesce(p_due_offset_days, 0))
    returning id into v_id;

  perform public._generate_dues(v_id, p_start, v_terms);
  perform public._apply_credit(r.id);
  return v_id;
end $$;

-- Term renewal: add the next N terms after the last generated one
create or replace function public.renew_assignment(p_assignment uuid, p_terms integer)
returns void language plpgsql security definer set search_path = '' as $$
declare
  a public.resident_fee_assignments;
  r public.residents;
  v_last date;
  v_next date;
begin
  select * into a from public.resident_fee_assignments where id = p_assignment for update;
  if not found then raise exception 'Fee not found' using errcode = '23503'; end if;
  select * into r from public.residents where id = a.resident_id for update;
  if not public.has_permission(a.organization_id, 'fees.manage') or not public.can_access_building(a.building_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if a.status <> 'active' or r.status <> 'active' then raise exception 'This fee has ended' using errcode = '23514'; end if;
  if a.period_months is null then raise exception 'A one-time fee cannot be renewed' using errcode = '23514'; end if;
  if p_terms < 1 or p_terms > 60 then raise exception 'Choose between 1 and 60 terms' using errcode = '23514'; end if;

  select max(period_end) into v_last from public.fee_dues where assignment_id = a.id;
  v_next := coalesce(v_last + 1, a.start_date);
  -- generate relative to the original start so month-end dates stay stable
  perform public._generate_dues(a.id, v_next, p_terms);
  perform public._apply_credit(a.resident_id);
end $$;

-- ---------------------------------------------------------------------------
-- Payments
-- ---------------------------------------------------------------------------
create or replace function public.record_payment(
  p_resident uuid, p_amount numeric, p_method text, p_reference text, p_paid_on date,
  p_note text, p_idempotency uuid, p_due_ids uuid[] default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  r public.residents;
  v_id uuid;
  v_receipt text;
  v_due uuid;
  v_dd public.fee_dues;
  v_free numeric;
  v_out numeric;
  v_take numeric;
begin
  select * into r from public.residents where id = p_resident for update;   -- serializes all money work per resident
  if not found then raise exception 'Resident not found' using errcode = '23503'; end if;
  if not public.has_permission(r.organization_id, 'payments.record') or not public.can_access_building(r.building_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;

  if p_idempotency is not null then
    select id into v_id from public.payments where organization_id = r.organization_id and idempotency_key = p_idempotency;
    if found then return v_id; end if;   -- a double click / retry returns the same payment
  end if;

  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then
    raise exception 'Enter an amount above 0 with at most 2 decimals' using errcode = '23514';
  end if;
  if p_paid_on is null or p_paid_on > current_date + 1 then
    raise exception 'The payment date cannot be in the future' using errcode = '23514';
  end if;

  v_receipt := 'R-' || lpad(public.next_sequence(r.organization_id, 'receipt')::text, 6, '0');
  insert into public.payments (organization_id, building_id, resident_id, amount, method, reference, paid_on, note,
                               receipt_no, idempotency_key)
    values (r.organization_id, r.building_id, r.id, p_amount, p_method, nullif(trim(coalesce(p_reference, '')), ''),
            p_paid_on, nullif(trim(coalesce(p_note, '')), ''), v_receipt, p_idempotency)
    returning id into v_id;

  if p_due_ids is not null and cardinality(p_due_ids) > 0 then
    v_free := p_amount;
    foreach v_due in array p_due_ids loop
      exit when v_free <= 0;
      select * into v_dd from public.fee_dues where id = v_due and resident_id = r.id;
      if not found then raise exception 'A selected due does not belong to this resident' using errcode = '23514'; end if;
      v_out := public._due_outstanding(v_due);
      v_take := least(v_out, v_free);
      if v_take > 0 then
        insert into public.payment_allocations (organization_id, building_id, payment_id, due_id, amount)
          values (r.organization_id, r.building_id, v_id, v_due, v_take);
        v_free := v_free - v_take;
      end if;
    end loop;
  else
    perform public._apply_credit(r.id);
  end if;

  return v_id;
end $$;

create or replace function public.reverse_payment(p_payment uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  pay public.payments;
begin
  select * into pay from public.payments where id = p_payment for update;
  if not found then raise exception 'Payment not found' using errcode = '23503'; end if;
  perform 1 from public.residents where id = pay.resident_id for update;
  if not public.has_permission(pay.organization_id, 'payments.reverse') or not public.can_access_building(pay.building_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if pay.reversed_at is not null then raise exception 'This payment was already reversed' using errcode = '23514'; end if;
  if length(trim(coalesce(p_reason, ''))) = 0 then raise exception 'Give a reason for the reversal' using errcode = '23514'; end if;

  update public.payments set reversed_at = now(), reversed_by = auth.uid(), reverse_reason = trim(p_reason)
    where id = p_payment;
end $$;

create or replace function public.add_adjustment(p_due uuid, p_kind text, p_amount numeric, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  d public.fee_dues;
begin
  select * into d from public.fee_dues where id = p_due;
  if not found then raise exception 'Due not found' using errcode = '23503'; end if;
  perform 1 from public.residents where id = d.resident_id for update;
  if not public.has_permission(d.organization_id, 'fees.waive') or not public.can_access_building(d.building_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then
    raise exception 'Enter an amount above 0 with at most 2 decimals' using errcode = '23514';
  end if;
  insert into public.fee_adjustments (organization_id, building_id, resident_id, due_id, kind, amount, reason)
    values (d.organization_id, d.building_id, d.resident_id, d.id, p_kind, p_amount, p_reason);
end $$;

create or replace function public.record_deposit(
  p_resident uuid, p_kind text, p_amount numeric, p_method text, p_reference text, p_date date, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.residents;
begin
  select * into r from public.residents where id = p_resident for update;
  if not found then raise exception 'Resident not found' using errcode = '23503'; end if;
  if not public.has_permission(r.organization_id, 'payments.record') or not public.can_access_building(r.building_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then
    raise exception 'Enter an amount above 0 with at most 2 decimals' using errcode = '23514';
  end if;
  insert into public.deposit_transactions (organization_id, building_id, resident_id, kind, amount, method, reference, txn_date, note)
    values (r.organization_id, r.building_id, r.id, p_kind, p_amount, p_method,
            nullif(trim(coalesce(p_reference, '')), ''), p_date, nullif(trim(coalesce(p_note, '')), ''));
end $$;

-- ---------------------------------------------------------------------------
-- Check-out: ends the stay and fees, cancels not-yet-started dues, and refuses to leave unpaid money
-- unless the user explicitly waives it (needs fees.waive and a reason).
-- ---------------------------------------------------------------------------
create or replace function public.check_out(p_resident uuid, p_date date, p_waive_remaining boolean, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.residents;
  s public.stays;
  d record;
  v_out numeric;
  v_total numeric := 0;
begin
  select * into r from public.residents where id = p_resident for update;
  if not found then raise exception 'Resident not found' using errcode = '23503'; end if;
  if not public.has_permission(r.organization_id, 'residents.manage') or not public.can_access_building(r.building_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if r.status <> 'active' then raise exception 'This resident has already left' using errcode = '23514'; end if;

  select * into s from public.stays where resident_id = r.id and end_date is null for update;
  if found then
    if p_date <= s.start_date then
      raise exception 'The check-out date must be after the check-in date (%).', s.start_date using errcode = '23514';
    end if;
    update public.stays set end_date = p_date where id = s.id;
  end if;

  update public.resident_fee_assignments set status = 'ended', ended_on = p_date
    where resident_id = r.id and status = 'active';

  -- dues for periods that had not started yet and have no payment applied are simply cancelled
  for d in select id from public.fee_dues where resident_id = r.id and period_start > p_date loop
    v_out := public._due_outstanding(d.id);
    if v_out > 0 and not exists (select 1 from public.payment_allocations pa
                                 join public.payments p on p.id = pa.payment_id
                                 where pa.due_id = d.id and p.reversed_at is null)
       and not exists (select 1 from public.fee_adjustments a where a.due_id = d.id) then
      insert into public.fee_adjustments (organization_id, building_id, resident_id, due_id, kind, amount, reason)
        values (r.organization_id, r.building_id, r.id, d.id, 'waiver', v_out, 'Cancelled: resident checked out before this period');
    end if;
  end loop;

  select coalesce(sum(greatest(public._due_outstanding(id), 0)), 0) into v_total
    from public.fee_dues where resident_id = r.id;

  if v_total > 0 then
    if not p_waive_remaining then
      raise exception 'This resident still owes %. Collect it first, or choose to waive it.', v_total using errcode = '23514';
    end if;
    if not public.has_permission(r.organization_id, 'fees.waive') then
      raise exception 'You are not allowed to waive dues' using errcode = '42501';
    end if;
    if length(trim(coalesce(p_reason, ''))) = 0 then
      raise exception 'Give a reason for waiving the remaining dues' using errcode = '23514';
    end if;
    for d in select id from public.fee_dues where resident_id = r.id loop
      v_out := public._due_outstanding(d.id);
      if v_out > 0 then
        insert into public.fee_adjustments (organization_id, building_id, resident_id, due_id, kind, amount, reason)
          values (r.organization_id, r.building_id, r.id, d.id, 'waiver', v_out, 'Waived at check-out: ' || trim(p_reason));
      end if;
    end loop;
  end if;

  update public.residents set status = 'left', left_on = p_date where id = r.id;
end $$;

revoke execute on function public.assign_fee(uuid, uuid, text, numeric, integer, date, integer, integer) from public, anon;
revoke execute on function public.renew_assignment(uuid, integer) from public, anon;
revoke execute on function public.record_payment(uuid, numeric, text, text, date, text, uuid, uuid[]) from public, anon;
revoke execute on function public.reverse_payment(uuid, text) from public, anon;
revoke execute on function public.add_adjustment(uuid, text, numeric, text) from public, anon;
revoke execute on function public.record_deposit(uuid, text, numeric, text, text, date, text) from public, anon;
revoke execute on function public.check_out(uuid, date, boolean, text) from public, anon;
grant execute on function public.assign_fee(uuid, uuid, text, numeric, integer, date, integer, integer) to authenticated;
grant execute on function public.renew_assignment(uuid, integer) to authenticated;
grant execute on function public.record_payment(uuid, numeric, text, text, date, text, uuid, uuid[]) to authenticated;
grant execute on function public.reverse_payment(uuid, text) to authenticated;
grant execute on function public.add_adjustment(uuid, text, numeric, text) to authenticated;
grant execute on function public.record_deposit(uuid, text, numeric, text, text, date, text) to authenticated;
grant execute on function public.check_out(uuid, date, boolean, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Balances (always computed from the rows)
-- ---------------------------------------------------------------------------
create view public.due_balances with (security_invoker = true) as
select
  d.id as due_id, d.organization_id, d.building_id, d.resident_id, d.assignment_id,
  d.label, d.period_start, d.period_end, d.due_date, d.amount,
  coalesce(adj.net, 0) as adjustment,
  coalesce(pay.paid, 0) as paid,
  d.amount + coalesce(adj.net, 0) - coalesce(pay.paid, 0) as outstanding
from public.fee_dues d
left join lateral (
  select sum(case when a.kind = 'penalty' then a.amount else -a.amount end) as net
  from public.fee_adjustments a where a.due_id = d.id) adj on true
left join lateral (
  select sum(pa.amount) as paid
  from public.payment_allocations pa join public.payments p on p.id = pa.payment_id
  where pa.due_id = d.id and p.reversed_at is null) pay on true;

create view public.resident_balances with (security_invoker = true) as
select
  r.id as resident_id, r.organization_id, r.building_id,
  coalesce((select sum(b.outstanding) from public.due_balances b where b.resident_id = r.id), 0) as outstanding,
  coalesce((select sum(p.amount) from public.payments p where p.resident_id = r.id and p.reversed_at is null), 0)
    - coalesce((select sum(pa.amount) from public.payment_allocations pa
                join public.payments p on p.id = pa.payment_id
                where p.resident_id = r.id and p.reversed_at is null), 0) as credit,
  coalesce((select sum(case t.kind when 'received' then t.amount else -t.amount end)
            from public.deposit_transactions t where t.resident_id = r.id), 0) as deposit_balance
from public.residents r;

-- ---------------------------------------------------------------------------
-- Audit triggers
-- ---------------------------------------------------------------------------
create trigger audit_payments after insert or update on public.payments
  for each row execute function public.log_audit();
create trigger audit_payment_allocations after insert on public.payment_allocations
  for each row execute function public.log_audit();
create trigger audit_fee_adjustments after insert on public.fee_adjustments
  for each row execute function public.log_audit();
create trigger audit_deposit_transactions after insert on public.deposit_transactions
  for each row execute function public.log_audit();
create trigger audit_fee_dues after insert on public.fee_dues
  for each row execute function public.log_audit();
create trigger audit_assignments after insert or update on public.resident_fee_assignments
  for each row execute function public.log_audit();
create trigger audit_residents after insert or update on public.residents
  for each row execute function public.log_audit();
create trigger audit_stays after insert or update on public.stays
  for each row execute function public.log_audit();
create trigger audit_org_members after insert or update on public.org_members
  for each row execute function public.log_audit();
create trigger audit_building_access after insert or delete on public.building_access
  for each row execute function public.log_audit();

-- ---------------------------------------------------------------------------
-- Row Level Security: money tables are readable (with fees.view), never writable by clients directly
-- ---------------------------------------------------------------------------
alter table public.fee_plans                enable row level security;
alter table public.resident_fee_assignments enable row level security;
alter table public.fee_dues                 enable row level security;
alter table public.fee_adjustments          enable row level security;
alter table public.payments                 enable row level security;
alter table public.payment_allocations      enable row level security;
alter table public.deposit_transactions     enable row level security;
alter table public.audit_logs               enable row level security;

create policy fee_plans_select on public.fee_plans for select to authenticated using (
  public.is_platform_admin()
  or (organization_id in (select public.my_org_ids()) and (building_id is null or public.can_access_building(building_id))));
create policy fee_plans_insert on public.fee_plans for insert to authenticated
  with check (public.has_permission(organization_id, 'fees.manage')
              and (building_id is null or public.can_access_building(building_id)));
create policy fee_plans_update on public.fee_plans for update to authenticated
  using (public.has_permission(organization_id, 'fees.manage') and (building_id is null or public.can_access_building(building_id)))
  with check (public.has_permission(organization_id, 'fees.manage') and (building_id is null or public.can_access_building(building_id)));

create policy assignments_select on public.resident_fee_assignments for select to authenticated
  using (public.can_access_building(building_id) and public.has_permission(organization_id, 'fees.view'));
create policy dues_select on public.fee_dues for select to authenticated
  using (public.can_access_building(building_id) and public.has_permission(organization_id, 'fees.view'));
create policy adjustments_select on public.fee_adjustments for select to authenticated
  using (public.can_access_building(building_id) and public.has_permission(organization_id, 'fees.view'));
create policy payments_select on public.payments for select to authenticated
  using (public.can_access_building(building_id) and public.has_permission(organization_id, 'fees.view'));
create policy allocations_select on public.payment_allocations for select to authenticated
  using (public.can_access_building(building_id) and public.has_permission(organization_id, 'fees.view'));
create policy deposits_select on public.deposit_transactions for select to authenticated
  using (public.can_access_building(building_id) and public.has_permission(organization_id, 'fees.view'));
create policy audit_select on public.audit_logs for select to authenticated
  using (public.is_platform_admin() or public.is_org_owner(organization_id));

revoke all on public.fee_plans, public.resident_fee_assignments, public.fee_dues, public.fee_adjustments,
              public.payments, public.payment_allocations, public.deposit_transactions, public.audit_logs,
              public.due_balances, public.resident_balances from anon, authenticated;
grant select, insert, update on public.fee_plans to authenticated;
grant select on public.resident_fee_assignments, public.fee_dues, public.fee_adjustments, public.payments,
                public.payment_allocations, public.deposit_transactions, public.audit_logs,
                public.due_balances, public.resident_balances to authenticated;

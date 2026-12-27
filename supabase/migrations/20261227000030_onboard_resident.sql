-- Part 1 of the booking work: add a resident together with their bed, rent, deposit and first payment, all in one step.
--
-- Before, adding a person was several separate saves (resident, bed, rent...). If one failed the others stayed, so a
-- resident could be left half set up. add_resident_full() does everything inside one database transaction: either the
-- whole thing is saved or nothing is. Every step still goes through the existing functions, so every existing rule
-- (permissions, bed availability, billing rules, append-only money rows) applies exactly as before.
--
-- Also adds residents.stay_until: the end of the agreed stay period (used by renewals, part 3). Optional.

alter table public.residents
  add column stay_until date,
  add constraint residents_stay_until_after_join check (stay_until is null or stay_until > join_date);

create or replace function public.add_resident_full(
  p_building uuid, p_resident jsonb, p_bed uuid default null,
  p_fee jsonb default null, p_deposit jsonb default null, p_payment jsonb default null, p_enquiry uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  b public.buildings;
  v_id uuid;
  v_org uuid;
  v_join date;
  v_until date;
  v_today date;
  v_amount numeric;
  v_existing uuid;
  v_key uuid;
begin
  select * into b from public.buildings where id = p_building;
  if not found then raise exception 'Building not found' using errcode = '23503'; end if;
  v_org := b.organization_id;
  if not public.has_permission(v_org, 'residents.manage') or not public.can_access_building(b.id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  v_today := public._org_today(v_org);

  -- a double click or a retry must not add the person twice: the payment's key identifies the attempt
  if p_payment is not null and nullif(p_payment ->> 'idempotency', '') is not null then
    v_key := (p_payment ->> 'idempotency')::uuid;
    select p.resident_id into v_existing from public.payments p where p.organization_id = v_org and p.idempotency_key = v_key;
    if found then return v_existing; end if;
  end if;

  v_join := coalesce(nullif(p_resident ->> 'join_date', '')::date, v_today);
  if v_join > v_today then
    raise exception 'The joining date cannot be in the future. To keep a bed for a future date, reserve it instead.' using errcode = '23514';
  end if;
  v_until := nullif(p_resident ->> 'stay_until', '')::date;
  if v_until is not null and (v_until <= v_join or v_until > v_join + 3660) then
    raise exception 'The stay period must end after the joining date (and within 10 years)' using errcode = '23514';
  end if;

  insert into public.residents (organization_id, building_id, resident_type_id, full_name, phone, alt_phone, guardian_name,
                                guardian_phone, address, notes, join_date, stay_until, custom)
    values (v_org, b.id, (p_resident ->> 'resident_type_id')::uuid, trim(p_resident ->> 'full_name'),
            nullif(p_resident ->> 'phone', ''), nullif(p_resident ->> 'alt_phone', ''), nullif(p_resident ->> 'guardian_name', ''),
            nullif(p_resident ->> 'guardian_phone', ''), nullif(p_resident ->> 'address', ''), nullif(p_resident ->> 'notes', ''),
            v_join, v_until, coalesce(p_resident -> 'custom', '{}'::jsonb))
    returning id into v_id;

  if p_bed is not null then
    perform public.check_in(v_id, p_bed, v_join);
  end if;

  if p_fee is not null then
    v_amount := nullif(p_fee ->> 'amount', '')::numeric;
    perform public.create_fee_assignment(
      v_id, nullif(p_fee ->> 'plan_id', '')::uuid, coalesce(p_fee ->> 'label', ''), v_amount, v_join,
      nullif(p_fee ->> 'terms', '')::integer,
      jsonb_build_object('cycle', coalesce(nullif(p_fee ->> 'cycle', ''), 'rule'),
                         'cycle_unit', p_fee ->> 'cycle_unit', 'cycle_every', p_fee ->> 'cycle_every'));
  end if;

  if p_deposit is not null then
    perform public.record_deposit(v_id, 'received', (p_deposit ->> 'amount')::numeric, coalesce(p_deposit ->> 'method', 'cash'),
      p_deposit ->> 'reference', coalesce(nullif(p_deposit ->> 'date', '')::date, v_join), p_deposit ->> 'note');
  end if;

  -- money received now (rent, an advance, anything). More than what is due stays as credit and is applied to the
  -- dues as they are created, which is how an advance payment works.
  if p_payment is not null then
    perform public.record_payment(v_id, (p_payment ->> 'amount')::numeric, coalesce(p_payment ->> 'method', 'cash'),
      p_payment ->> 'reference', coalesce(nullif(p_payment ->> 'paid_on', '')::date, v_join), p_payment ->> 'note', v_key, null);
  end if;

  -- coming from an enquiry: mark it joined. A problem here must never lose the resident that was just saved.
  if p_enquiry is not null then
    begin
      perform public.link_enquiry_resident(p_enquiry, v_id);
    exception when others then
      null;
    end;
  end if;

  return v_id;
end $$;
revoke execute on function public.add_resident_full(uuid, jsonb, uuid, jsonb, jsonb, jsonb, uuid) from public, anon;
grant execute on function public.add_resident_full(uuid, jsonb, uuid, jsonb, jsonb, jsonb, uuid) to authenticated;

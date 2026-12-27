-- The relaxed keys of 20261227000040 let OLD rows keep their building. New rows must still be in the building the resident
-- lives in now: before, the key refused a complaint, login, payment or bed in another building; this check does it again.
-- (Fees, dues and adjustments are left out on purpose: a late electricity share belongs to the old building. They can only
-- be written by the fee functions, which choose the building themselves.)
create or replace function public.guard_row_in_resident_building()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.resident_id is not null
     and not exists (select 1 from public.residents r where r.id = new.resident_id and r.building_id = new.building_id) then
    raise exception 'This resident is in a different building' using errcode = '23514';
  end if;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['stays', 'payments', 'deposit_transactions', 'complaints', 'resident_logins', 'resident_bed_change_requests', 'stay_renewals'] loop
    execute format('create trigger %I before insert on public.%I for each row execute function public.guard_row_in_resident_building()', t || '_resident_building', t);
  end loop;
end $$;

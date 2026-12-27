-- One receipt for the signed-in resident, so they can download it from the portal.
-- Residents have no direct access to the payments tables; this function returns only a payment that is their own,
-- and only while their property shares payments with them (the same rule the portal list follows).
create or replace function public.resident_receipt(p_receipt_no text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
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
             'address', o.address, 'phone', o.phone, 'upi_id', o.upi_id, 'note', o.receipt_note),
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
$$;

revoke all on function public.resident_receipt(text) from public, anon;
grant execute on function public.resident_receipt(text) to authenticated;

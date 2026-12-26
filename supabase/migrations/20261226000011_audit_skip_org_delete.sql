-- Deleting an organization deletes its rows one table at a time; an audit trigger that logs those deletes would point at an
-- organization that no longer exists and block the whole delete. Nothing is audited for an organization that is being removed.
create or replace function public.log_audit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_row jsonb := to_jsonb(case when tg_op = 'DELETE' then old else new end);
begin
  if tg_op = 'DELETE' and not exists (select 1 from public.organizations o where o.id = (v_row ->> 'organization_id')::uuid) then
    return null;
  end if;
  -- an update that changes nothing except updated_at is not worth a row
  if tg_op = 'UPDATE' and (to_jsonb(new) - 'updated_at') = (to_jsonb(old) - 'updated_at') then
    return null;
  end if;
  insert into public.audit_logs (organization_id, table_name, row_id, action, old_data, new_data)
  values ((v_row->>'organization_id')::uuid, tg_table_name, (v_row->>'id')::uuid, tg_op,
          case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
          case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end);
  return null;
end $$;

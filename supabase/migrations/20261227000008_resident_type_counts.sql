-- Residents page header: how many people are staying now, split by resident type (the page groups the types into
-- "Stay + Food", "Stay only" and "Food only"). One tiny grouped count instead of loading rows.
-- security invoker: it runs as the caller, so row-level security still limits it to the buildings they may see.
create or replace function public.resident_type_counts(p_org uuid, p_building uuid default null)
returns table (resident_type_id uuid, n bigint)
language sql stable security invoker set search_path = '' as $$
  select r.resident_type_id, count(*)
    from public.residents r
   where r.organization_id = p_org
     and r.status = 'active'
     and r.archived_at is null
     and (p_building is null or r.building_id = p_building)
   group by r.resident_type_id;
$$;

revoke execute on function public.resident_type_counts(uuid, uuid) from public, anon;
grant execute on function public.resident_type_counts(uuid, uuid) to authenticated;

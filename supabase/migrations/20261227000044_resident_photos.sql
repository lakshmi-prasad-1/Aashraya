-- A profile photo for each resident.
--
-- Works like the logos (20261227000007): the picture is in a private bucket that only the server reads, one small square
-- file per resident. residents.photo_updated_at says whether there is a photo and is the version in its address, so a new
-- photo shows at once. Who may change it is decided by the existing update rule on residents (residents.manage and access
-- to the building): the app updates this column as the signed-in user BEFORE any file is stored.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('resident-photos', 'resident-photos', false, 524288, array['image/webp'])
on conflict (id) do update set
  public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

alter table public.residents add column photo_updated_at timestamptz;

-- The residents list gets the photo version from the search it already makes, so photos need no extra query.
-- (A new result column needs the function to be dropped first; everything else is unchanged.)
drop function public.search_residents(uuid, text, uuid, text, integer, integer, date);
create function public.search_residents(
  p_org uuid, p_query text default null, p_building uuid default null, p_status text default 'active',
  p_limit integer default 50, p_offset integer default 0, p_today date default null
) returns table (
  id uuid, code text, full_name text, phone text, status text, building_id uuid, resident_type_id uuid,
  join_date date, left_on date, room_label text, bed_label text, overdue numeric, upcoming numeric, total_count bigint, photo_updated_at timestamptz
)
language plpgsql stable security invoker set search_path = '' as $$
#variable_conflict use_column
declare
  v_tokens text[];
  v_fees boolean;
  v_today date := coalesce(p_today, current_date);
begin
  if p_status not in ('active', 'left', 'all') then raise exception 'Invalid status' using errcode = '22023'; end if;
  v_fees := public.has_permission(p_org, 'fees.view');
  v_tokens := array(select lower(t) from unnest(regexp_split_to_array(trim(coalesce(p_query, '')), '\s+')) as t where t <> '');
  if cardinality(v_tokens) > 8 then v_tokens := v_tokens[1:8]; end if;

  return query
  with base as (
    select r.id as rid, r.code as rcode, r.full_name as rname, r.phone as rphone, r.status as rstatus, r.building_id as rbuilding,
           r.resident_type_id as rtype, r.join_date as rjoin, r.left_on as rleft, r.photo_updated_at as rphoto,
           bd.room_label as room, bd.bed_label as bed,
           lower(concat_ws(' ', r.full_name, r.code, r.phone, r.alt_phone, r.guardian_name, r.guardian_phone, b.name, rt.name, r.address,
                           case when bd.room_label is not null then 'room ' || bd.room_label || ' ' || bd.room_label || ' bed ' || bd.bed_label end)) as hay,
           regexp_replace(concat_ws(' ', r.phone, r.alt_phone, r.guardian_phone), '\D', '', 'g') as digits
      from public.residents r
      join public.buildings b on b.id = r.building_id
      left join public.resident_types rt on rt.id = r.resident_type_id
      left join public.bed_directory bd on bd.resident_id = r.id
     where r.organization_id = p_org and r.archived_at is null
       and (p_building is null or r.building_id = p_building)
       and (p_status = 'all' or r.status = p_status)
  ), hits as (
    select base.*,
           case when cardinality(v_tokens) = 0 then 3
                when lower(base.rcode) = v_tokens[1] then 0
                when left(lower(base.rname), length(v_tokens[1])) = v_tokens[1] then 1
                when lower(base.room) = v_tokens[1] then 2
                else 3 end as rnk
      from base
     where not exists (
       select 1 from unnest(v_tokens) as tok
        where position(tok in base.hay) = 0
          -- a long number also matches phone numbers stored with spaces/dashes, with or without +91
          and not (
            length(regexp_replace(tok, '\D', '', 'g')) >= 5
            and tok ~ '^[+0-9\-()]+$'
            and position(regexp_replace(regexp_replace(tok, '\D', '', 'g'), '^91(?=\d{10}$)', '') in base.digits) > 0))
  )
  select h.rid, h.rcode, h.rname, h.rphone, h.rstatus, h.rbuilding, h.rtype, h.rjoin, h.rleft, h.room, h.bed,
         case when v_fees then (select coalesce(sum(d.outstanding), 0) from public.due_balances d
                                 where d.resident_id = h.rid and d.outstanding > 0 and d.due_date < v_today) end,
         case when v_fees then (select coalesce(sum(d.outstanding), 0) from public.due_balances d
                                 where d.resident_id = h.rid and d.outstanding > 0 and d.due_date >= v_today) end,
         count(*) over (), h.rphoto
    from hits h
   order by h.rnk, lower(h.rname), h.rid
   limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0);
end $$;
revoke execute on function public.search_residents(uuid, text, uuid, text, integer, integer, date) from public, anon;
grant execute on function public.search_residents(uuid, text, uuid, text, integer, integer, date) to authenticated;

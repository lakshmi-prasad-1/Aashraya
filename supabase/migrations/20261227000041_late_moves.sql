-- A planned move whose new bed became free later than planned: the stay starts on the day the bed was really free.
-- (Before, it kept the planned day, which overlapped the previous person's stay, so the move could never happen.)
create or replace function public._run_move(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare x public.bed_reservations; s public.stays; v_changes jsonb; v_free date;
begin
  select * into x from public.bed_reservations where id = p_id and kind = 'move' and status = 'active' for update;
  if not found then return; end if;
  perform 1 from public.residents where id = x.resident_id for update;
  select * into s from public.stays where resident_id = x.resident_id and end_date is null;
  select max(o.end_date) into v_free from public.stays o where o.bed_id = x.bed_id and o.end_date is not null;
  -- a fee that ended since the move was planned is simply no longer part of it
  select coalesce(jsonb_agg(c), '[]'::jsonb) into v_changes from jsonb_array_elements(coalesce(x.move_plan -> 'changes', '[]'::jsonb)) c
   where exists (select 1 from public.resident_fee_assignments f where f.id::text = c ->> 'assignment' and f.status = 'active');
  perform public._do_move(x.resident_id, x.building_id, x.bed_id, greatest(x.from_date, s.start_date, v_free), v_changes,
                          coalesce(x.move_plan ->> 'timing', 'next'), x.note);          -- the trigger on stays marks the plan as done
end $$;

-- Everyone who may see residents may see where they moved (it is shown on the resident page).
drop policy resident_moves_select on public.resident_moves;
create policy resident_moves_select on public.resident_moves for select to authenticated using (
  (select public._is_platform_admin())
  or (organization_id in (select public._perm_orgs('residents.view'))
      and (from_building_id in (select public._building_ids()) or to_building_id in (select public._building_ids()))));

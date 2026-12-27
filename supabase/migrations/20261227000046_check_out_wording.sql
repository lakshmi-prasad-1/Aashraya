-- Simpler wording when a check-out is refused because fees are pending. Only the sentence changes: the function is
-- taken as it is now and saved again with the new text, so every rule in it stays exactly the same.
do $$
declare
  v_def text := pg_get_functiondef('public.check_out(uuid, date, boolean, text)'::regprocedure);
  v_old constant text := 'This resident still owes %. Collect it first, or choose to waive it.';
begin
  if position(v_old in v_def) = 0 then raise exception 'check_out does not contain the expected text'; end if;
  execute replace(v_def, v_old, '% in fees pending. Collect or waive it first.');
end $$;

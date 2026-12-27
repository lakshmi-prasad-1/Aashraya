-- What a payment method asks the resident for, besides the amount, date and UTR (which are always asked):
--   * the screenshot: required, optional, or not asked;
--   * the property's own questions, any type, each required or optional.
-- The answers are kept with the question as it was asked, so changing the questions later never changes what somebody answered.

alter table public.payment_accounts
  add column proof_rule text not null default 'optional' check (proof_rule in ('required', 'optional', 'off')),
  add column questions jsonb not null default '[]'::jsonb check (jsonb_typeof(questions) = 'array');
alter table public.payment_submissions add column answers jsonb not null default '[]'::jsonb check (jsonb_typeof(answers) = 'array');

/** Checks the questions and returns them in one shape: [{id, label, type, required, options}]. */
create or replace function public._clean_payment_questions(p jsonb) returns jsonb language plpgsql immutable set search_path = '' as $$
declare q jsonb; v_out jsonb := '[]'::jsonb; v_label text; v_type text; v_options jsonb; v_names text[] := '{}'; v_ids text[] := '{}'; v_id text;
begin
  if p is null or jsonb_typeof(p) = 'null' then return v_out; end if;
  if jsonb_typeof(p) <> 'array' then raise exception 'Check the questions' using errcode = '23514'; end if;
  if jsonb_array_length(p) > 20 then raise exception 'Ask at most 20 questions' using errcode = '23514'; end if;
  for q in select value from jsonb_array_elements(p) loop
    v_label := trim(coalesce(q ->> 'label', '')); v_type := q ->> 'type'; v_options := '[]'::jsonb; v_id := q ->> 'id';
    if length(v_label) not between 1 and 80 then raise exception 'Write each question (up to 80 characters)' using errcode = '23514'; end if;
    if lower(v_label) = any (v_names) then raise exception 'The question "%" is there twice', v_label using errcode = '23514'; end if;
    if v_type is null or v_type not in ('text', 'textarea', 'number', 'date', 'boolean', 'select') then raise exception 'Choose the kind of answer for "%"', v_label using errcode = '23514'; end if;
    if coalesce(v_id, '') !~ '^[0-9a-f-]{36}$' or v_id = any (v_ids) then raise exception 'Refresh the page and try again' using errcode = '22023'; end if;
    if v_type = 'select' then
      select coalesce(jsonb_agg(o order by n), '[]'::jsonb) into v_options from (
        select trim(value) as o, min(ordinality) as n from jsonb_array_elements_text(case when jsonb_typeof(q -> 'options') = 'array' then q -> 'options' else '[]'::jsonb end) with ordinality
         where trim(value) <> '' group by trim(value)) x;
      if jsonb_array_length(v_options) not between 2 and 30 or exists (select 1 from jsonb_array_elements_text(v_options) x where length(x) > 80) then
        raise exception 'Give "%" 2 to 30 choices (up to 80 characters each)', v_label using errcode = '23514';
      end if;
    end if;
    v_names := v_names || lower(v_label); v_ids := v_ids || v_id;
    v_out := v_out || jsonb_build_array(jsonb_build_object('id', v_id, 'label', v_label, 'type', v_type, 'required', coalesce((q ->> 'required')::boolean, false), 'options', v_options));
  end loop;
  return v_out;
end $$;

/** p_answers: {question id: text}. Returns [{label, type, value}] for what was answered; anything that was not asked is ignored. */
create or replace function public._check_payment_answers(p_questions jsonb, p_answers jsonb, p_enforce boolean) returns jsonb language plpgsql stable set search_path = '' as $$
declare q jsonb; v text; v_out jsonb := '[]'::jsonb; v_label text; v_type text;
begin
  for q in select value from jsonb_array_elements(p_questions) loop
    v_label := q ->> 'label'; v_type := q ->> 'type';
    v := trim(coalesce(case when jsonb_typeof(p_answers) = 'object' then p_answers ->> (q ->> 'id') end, ''));
    if v = '' then
      if p_enforce and (q ->> 'required')::boolean then raise exception 'Please answer: %', v_label using errcode = '23514'; end if;
      continue;
    end if;
    if length(v) > (case v_type when 'textarea' then 1000 else 200 end) then raise exception 'The answer is too long: %', v_label using errcode = '23514'; end if;
    if v_type = 'number' and v !~ '^-?[0-9]{1,15}([.][0-9]{1,6})?$' then raise exception 'Enter a number: %', v_label using errcode = '23514'; end if;
    if v_type = 'date' then
      begin
        if v !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'x' using errcode = '22007'; end if;
        perform v::date;
      exception when invalid_datetime_format or datetime_field_overflow then raise exception 'Enter a date: %', v_label using errcode = '23514';
      end;
    end if;
    if v_type = 'boolean' and v not in ('Yes', 'No') then raise exception 'Choose yes or no: %', v_label using errcode = '23514'; end if;
    if v_type = 'select' and not (q -> 'options') ? v then raise exception 'Choose one from the list: %', v_label using errcode = '23514'; end if;
    v_out := v_out || jsonb_build_array(jsonb_build_object('label', v_label, 'type', v_type, 'value', v));
  end loop;
  return v_out;
end $$;

CREATE OR REPLACE FUNCTION public.save_payment_account(p_org uuid, p_building uuid, p_id uuid, p jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  a public.payment_accounts; v_kind text := p ->> 'kind'; v_new boolean;
  v_upi text := nullif(lower(trim(coalesce(p ->> 'upi_id', ''))), '');
  v_phone text := nullif(right(regexp_replace(coalesce(p ->> 'phone', ''), '\D', '', 'g'), 10), '');
  v_acc text := nullif(regexp_replace(coalesce(p ->> 'account_number', ''), '[\s-]', '', 'g'), '');
  v_ifsc text := nullif(upper(regexp_replace(coalesce(p ->> 'ifsc', ''), '\s', '', 'g')), '');
  v_holder text := nullif(trim(coalesce(p ->> 'holder_name', '')), '');
  v_note text := nullif(trim(coalesce(p ->> 'instructions', '')), '');
  v_qr uuid := nullif(p ->> 'qr_version', '')::uuid;
  v_ask text := coalesce(nullif(p ->> 'proof_rule', ''), 'optional'); v_questions jsonb;
begin
  if p_id is null then raise exception 'Missing id' using errcode = '22023'; end if;
  perform 1 from public.organizations where id = p_org for no key update;              -- one change at a time: order numbers and repeats stay right
  select * into a from public.payment_accounts where id = p_id for update;
  v_new := not found;
  if v_new then perform public._payment_methods_guard(p_org, p_building);
  else
    perform public._payment_methods_guard(a.organization_id, a.building_id);
    if a.organization_id <> p_org then raise exception 'Not allowed' using errcode = '42501'; end if;
    if a.archived_at is not null then raise exception 'This payment method was removed' using errcode = '23514'; end if;
    v_kind := a.kind; v_qr := coalesce(v_qr, a.qr_version);                     -- the type and the building never change
    if a.kind <> 'qr' and coalesce((p ->> 'remove_qr')::boolean, false) then v_qr := nullif(p ->> 'qr_version', '')::uuid; end if;
  end if;
  if v_kind is null or v_kind not in ('upi', 'qr', 'phone', 'bank', 'other') then raise exception 'Choose the type of payment method' using errcode = '23514'; end if;
  if length(trim(coalesce(p ->> 'label', ''))) not between 1 and 60 then raise exception 'Give it a name (up to 60 characters)' using errcode = '23514'; end if;
  if v_kind = 'upi' and v_upi is null then raise exception 'Enter the UPI ID' using errcode = '23514'; end if;
  if v_upi is not null and v_upi !~ '^[a-z0-9._-]{2,64}@[a-z][a-z0-9.]{1,31}$' then raise exception 'A UPI ID looks like name@bank' using errcode = '23514'; end if;
  if v_kind = 'phone' and v_phone is null then raise exception 'Enter the phone number' using errcode = '23514'; end if;
  if v_phone is not null and v_phone !~ '^[6-9][0-9]{9}$' then raise exception 'Enter a 10-digit mobile number' using errcode = '23514'; end if;
  if v_kind = 'qr' and v_qr is null then raise exception 'Add the picture of the QR code' using errcode = '23514'; end if;
  if v_kind = 'bank' then
    if v_holder is null then raise exception 'Enter the account holder''s name' using errcode = '23514'; end if;
    if coalesce(v_acc, '') !~ '^[0-9]{6,18}$' then raise exception 'Enter the account number (6 to 18 digits)' using errcode = '23514'; end if;
    if coalesce(v_ifsc, '') !~ '^[A-Z]{4}0[A-Z0-9]{6}$' then raise exception 'An IFSC code looks like HDFC0001234' using errcode = '23514'; end if;
  end if;
  if v_kind = 'other' and v_note is null then raise exception 'Write how to pay' using errcode = '23514'; end if;
  if v_ask not in ('required', 'optional', 'off') then raise exception 'Choose whether a screenshot is needed' using errcode = '23514'; end if;
  v_questions := public._clean_payment_questions(p -> 'questions');
  if length(coalesce(v_note, '')) > 300 then raise exception 'Keep the instructions under 300 characters' using errcode = '23514'; end if;
  if exists (select 1 from public.payment_accounts x where x.organization_id = p_org and x.building_id is not distinct from (case when v_new then p_building else a.building_id end)
              and x.id <> p_id and x.archived_at is null and x.kind = v_kind
              and ((v_kind = 'upi' and x.upi_id = v_upi) or (v_kind = 'phone' and x.phone = v_phone) or (v_kind = 'bank' and x.account_number = v_acc and x.ifsc = v_ifsc))) then
    raise exception 'This payment method is already in the list' using errcode = '23514';
  end if;
  if v_new then
    insert into public.payment_accounts (id, organization_id, building_id, kind, label, holder_name, upi_id, phone, bank_name, account_number, ifsc, instructions, qr_version, proof_rule, questions, sort_order)
      values (p_id, p_org, p_building, v_kind, trim(p ->> 'label'), left(v_holder, 80), case when v_kind in ('upi', 'qr') then v_upi end, case when v_kind = 'phone' then v_phone end,
              case when v_kind = 'bank' then left(nullif(trim(coalesce(p ->> 'bank_name', '')), ''), 60) end, case when v_kind = 'bank' then v_acc end, case when v_kind = 'bank' then v_ifsc end,
              v_note, v_qr, v_ask, v_questions, coalesce((select max(sort_order) + 1 from public.payment_accounts x where x.organization_id = p_org and x.building_id is not distinct from p_building), 0))
      returning * into a;
  else
    update public.payment_accounts set label = trim(p ->> 'label'), holder_name = left(v_holder, 80), upi_id = case when kind in ('upi', 'qr') then v_upi end, phone = case when kind = 'phone' then v_phone end,
           bank_name = case when kind = 'bank' then left(nullif(trim(coalesce(p ->> 'bank_name', '')), ''), 60) end, account_number = case when kind = 'bank' then v_acc end,
           ifsc = case when kind = 'bank' then v_ifsc end, instructions = v_note, qr_version = v_qr, proof_rule = v_ask, questions = v_questions, updated_at = now()
     where id = a.id returning * into a;
  end if;
  perform public._payment_method_changed(a, case when v_new then 'added' else 'changed' end);
  return a.id;
end $function$;

-- one more argument (the answers), so the old version goes
drop function public.submit_my_payment(uuid, uuid, numeric, text, date, text, text, boolean, jsonb);
CREATE OR REPLACE FUNCTION public.submit_my_payment(p_id uuid, p_account uuid, p_amount numeric, p_utr text, p_paid_on date, p_purpose text, p_note text, p_advance_ok boolean, p_proof jsonb DEFAULT NULL::jsonb, p_answers jsonb DEFAULT NULL::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  rl public.resident_logins; r public.residents; a public.payment_accounts; s public.payment_submissions;
  v_utr text := public._utr(p_utr); v_today date; v_left numeric; v_waiting numeric; v_mine boolean; v_receipt text; v_cur text; v_proof uuid; v_answers jsonb;
begin
  rl := public._my_resident_login();
  if not public._portal_pay_enabled(rl.organization_id) then raise exception 'Payments are turned off for the resident portal' using errcode = '42501'; end if;
  if p_id is null then raise exception 'Refresh the page and try again' using errcode = '22023'; end if;
  select * into r from public.residents where id = rl.resident_id for update;    -- the same lock every other step on this person's money takes
  select * into s from public.payment_submissions where id = p_id;
  if found then
    if s.resident_id <> r.id then raise exception 'Refresh the page and try again' using errcode = '22023'; end if;
    return s.id;                                                                 -- a double tap, or a retry after a lost connection
  end if;
  v_today := public._org_today(r.organization_id);

  -- The method may have been switched off after they paid to it, so that is no reason to refuse. The reviewer sees which one it was.
  select * into a from public.payment_accounts x where x.id = p_account and x.organization_id = r.organization_id and (x.building_id is null or x.building_id = r.building_id);
  if not found then raise exception 'Choose how you paid' using errcode = '23514'; end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) or p_amount > 9999999 then raise exception 'Enter an amount above 0 with at most 2 decimals' using errcode = '23514'; end if;
  if p_purpose is null or p_purpose not in ('month', 'pending', 'custom') then raise exception 'Choose what you are paying' using errcode = '23514'; end if;
  if p_paid_on is null or p_paid_on > v_today then raise exception 'The payment date cannot be in the future' using errcode = '23514'; end if;
  if p_paid_on < v_today - 90 then raise exception 'That date is more than 90 days ago. Please contact your manager.' using errcode = '23514'; end if;
  if length(coalesce(p_note, '')) > 300 then raise exception 'Keep the note under 300 characters' using errcode = '23514'; end if;
  if a.kind in ('upi', 'qr', 'phone') and (v_utr is null or v_utr !~ '^[0-9]{12}$') then
    raise exception 'The UTR is the 12-digit number in your UPI app. Please check it.' using errcode = '23514';
  end if;
  if v_utr is null then raise exception 'Enter the UTR of the transfer: 12 digits, or 16 or 22 letters and digits' using errcode = '23514'; end if;

  perform pg_advisory_xact_lock(hashtextextended('utr:' || r.organization_id || ':' || v_utr, 0));
  select x.resident_id = r.id into v_mine from public.payment_submissions x where x.organization_id = r.organization_id and x.utr = v_utr and x.status = 'pending';
  if found then
    if v_mine then raise exception 'You already sent this UTR. It is waiting to be checked.' using errcode = '23514'; end if;
    raise exception 'This UTR was already used. Check the number, or contact your manager.' using errcode = '23514';
  end if;
  select p.resident_id = r.id, p.receipt_no into v_mine, v_receipt from public.payments p
   where p.organization_id = r.organization_id and p.reversed_at is null and p.method not in ('cash', 'cheque') and public._utr(p.reference) = v_utr;
  if found then
    if v_mine then raise exception 'This payment is already recorded. See receipt %.', v_receipt using errcode = '23514'; end if;
    raise exception 'This UTR was already used. Check the number, or contact your manager.' using errcode = '23514';
  end if;

  if (select count(*) from public.payment_submissions x where x.resident_id = r.id and x.status = 'pending') >= 5 then
    raise exception 'You have 5 payments waiting to be checked. Please wait for your manager.' using errcode = '23514';
  end if;
  if (select count(*) from public.payment_submissions x where x.resident_id = r.id and x.created_at > now() - interval '1 day') >= 15 then
    raise exception 'You have sent many payments today. Please contact your manager.' using errcode = '23514';
  end if;

  -- paying more than is left is allowed (it becomes an advance), but only when they said so
  select coalesce(sum(d.outstanding), 0) into v_left from public.due_balances d where d.resident_id = r.id and d.outstanding > 0;
  select coalesce(sum(x.amount), 0) into v_waiting from public.payment_submissions x where x.resident_id = r.id and x.status = 'pending';
  if p_amount > greatest(v_left - v_waiting, 0) and not coalesce(p_advance_ok, false) then
    raise exception 'This is more than what is left to pay. Tick the box to keep the extra as advance.' using errcode = '23514';
  end if;

  -- what the property asks with this method. If it was switched off after they paid, missing answers are no reason to refuse.
  if p_proof is null and a.proof_rule = 'required' and a.enabled and a.archived_at is null then
    raise exception 'Add the screenshot of your payment' using errcode = '23514';
  end if;
  v_answers := public._check_payment_answers(a.questions, p_answers, a.enabled and a.archived_at is null);

  if p_proof is not null then
    v_proof := (p_proof ->> 'id')::uuid;
    insert into public.attachments (id, organization_id, building_id, entity_type, entity_id, label, file_name, mime_type, size_bytes, storage_path)
      values (v_proof, r.organization_id, r.building_id, 'payment_submission', p_id, 'Payment proof', left(p_proof ->> 'name', 120), p_proof ->> 'mime', (p_proof ->> 'size')::integer,
              r.organization_id || '/payment_submission/' || p_id || '/' || v_proof || '.'
              || case p_proof ->> 'mime' when 'image/jpeg' then 'jpg' when 'image/png' then 'png' when 'image/webp' then 'webp' else 'pdf' end);
  end if;
  insert into public.payment_submissions (id, organization_id, building_id, resident_id, account_id, account_info, method, purpose, amount, utr, paid_on, note, proof_id, answers)
    values (p_id, r.organization_id, r.building_id, r.id, a.id,
            jsonb_strip_nulls(jsonb_build_object('label', a.label, 'kind', a.kind, 'holder_name', a.holder_name, 'upi_id', a.upi_id, 'phone', a.phone, 'bank_name', a.bank_name,
              'account_end', right(a.account_number, 4))),
            case when a.kind in ('upi', 'qr', 'phone') then 'upi' when a.kind = 'bank' then 'bank_transfer' else 'other' end,
            p_purpose, p_amount, v_utr, p_paid_on, nullif(trim(coalesce(p_note, '')), ''), v_proof, v_answers);
  select currency into v_cur from public.organizations where id = r.organization_id;
  perform public._notify_members(r.organization_id, r.building_id, 'payments.record', 'payment_sent',
    'Payment to check: ' || case when v_cur = 'INR' then '₹' else v_cur || ' ' end || trim(to_char(p_amount, 'FM99999990.00')) || ' from ' || r.full_name,
    'UTR ' || v_utr || ' · ' || a.label, '/payments', 'paysent:' || p_id, null);
  return p_id;
end $function$;

CREATE OR REPLACE FUNCTION public.guard_payment_submission()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if (new.id, new.organization_id, new.resident_id, new.account_id, new.account_info, new.method, new.purpose, new.amount, new.utr, new.paid_on, new.note, new.proof_id, new.answers, new.submitted_by, new.created_at)
     is distinct from
     (old.id, old.organization_id, old.resident_id, old.account_id, old.account_info, old.method, old.purpose, old.amount, old.utr, old.paid_on, old.note, old.proof_id, old.answers, old.submitted_by, old.created_at) then
    raise exception 'A sent payment cannot be edited' using errcode = '23514';
  end if;
  if old.status <> 'pending' then raise exception 'This payment was already decided' using errcode = '23514'; end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.my_payments_page()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare rl public.resident_logins; r public.residents;
begin
  rl := public._my_resident_login();
  if not public._portal_pay_enabled(rl.organization_id) then return null; end if;
  select * into r from public.residents where id = rl.resident_id;
  return jsonb_build_object(
    'org_id', r.organization_id, 'org_name', (select name from public.organizations where id = r.organization_id),
    'currency', (select currency from public.organizations where id = r.organization_id),
    'today', public._org_today(r.organization_id), 'resident_code', r.code,
    'dues', coalesce((select jsonb_agg(jsonb_build_object('label', d.label, 'due_date', d.due_date, 'outstanding', d.outstanding) order by d.due_date, f.created_at)
                        from public.due_balances d join public.fee_dues f on f.id = d.due_id where d.resident_id = r.id and d.outstanding > 0), '[]'::jsonb),
    'methods', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'kind', a.kind, 'label', a.label, 'holder_name', a.holder_name, 'upi_id', a.upi_id, 'phone', a.phone, 'bank_name', a.bank_name,
                           'account_number', a.account_number, 'ifsc', a.ifsc, 'instructions', a.instructions, 'qr_version', a.qr_version, 'proof_rule', a.proof_rule, 'questions', a.questions) order by a.ordinality)
                          from public._building_payment_accounts(r.organization_id, r.building_id) with ordinality a), '[]'::jsonb),
    'waiting', coalesce((select sum(s.amount) from public.payment_submissions s where s.resident_id = r.id and s.status = 'pending'), 0),
    'submissions', coalesce((select jsonb_agg(x.j order by x.created_at desc) from (
        select s.created_at, jsonb_build_object('id', s.id, 'amount', s.amount, 'utr', s.utr, 'paid_on', s.paid_on, 'status', s.status, 'method', s.account_info ->> 'label',
                 'created_at', s.created_at, 'reviewed_at', s.reviewed_at, 'reject_reason', s.reject_reason, 'has_proof', s.proof_id is not null, 'answers', s.answers,
                 'receipt_no', p.receipt_no, 'reversed', p.reversed_at is not null, 'reverse_reason', p.reverse_reason) as j
          from public.payment_submissions s left join public.payments p on p.id = s.payment_id
         where s.resident_id = r.id order by s.created_at desc limit 50) x), '[]'::jsonb));
end $function$;

CREATE OR REPLACE FUNCTION public.payment_submissions_page(p_org uuid, p_status text, p_building uuid DEFAULT NULL::uuid, p_resident uuid DEFAULT NULL::uuid, p_limit integer DEFAULT 20, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_all boolean := public.is_platform_admin();
begin
  if not public.has_permission(p_org, 'payments.record') then raise exception 'Not allowed' using errcode = '42501'; end if;
  return (with mine as materialized (
      select s.* from public.payment_submissions s
       where s.organization_id = p_org and (p_building is null or s.building_id = p_building) and (p_resident is null or s.resident_id = p_resident)
         and (v_all or s.building_id in (select public._building_ids()))),
    pick as (select * from mine where status = p_status
              order by case when p_status = 'pending' then created_at end, coalesce(reviewed_at, created_at) desc limit least(greatest(p_limit, 1), 100) offset greatest(p_offset, 0))
    select jsonb_build_object(
      'counts', (select jsonb_build_object('pending', count(*) filter (where status = 'pending'), 'approved', count(*) filter (where status = 'approved'), 'rejected', count(*) filter (where status = 'rejected'),
                   'pending_amount', coalesce(sum(amount) filter (where status = 'pending'), 0)) from mine),
      'rows', coalesce((select jsonb_agg(jsonb_build_object(
          'id', s.id, 'resident_id', s.resident_id, 'resident', r.full_name, 'code', r.code, 'building', b.name, 'amount', s.amount, 'utr', s.utr, 'paid_on', s.paid_on, 'note', s.note,
          'account', s.account_info, 'account_off', not a.enabled or a.archived_at is not null, 'proof_id', s.proof_id, 'answers', s.answers, 'status', s.status, 'created_at', s.created_at,
          'reviewed_at', s.reviewed_at, 'reviewer', (select full_name from public.profiles where id = s.reviewed_by), 'reject_reason', s.reject_reason,
          'payment_id', s.payment_id, 'receipt_no', p.receipt_no, 'reversed', p.reversed_at is not null,
          'pending_fees', (select coalesce(sum(d.outstanding), 0) from public.due_balances d where d.resident_id = s.resident_id and d.outstanding > 0),
          'recorded', case when s.status = 'pending' then (select jsonb_build_object('receipt_no', x.receipt_no, 'same', x.resident_id = s.resident_id and x.amount = s.amount) from public.payments x
              where x.organization_id = s.organization_id and x.reversed_at is null and x.method not in ('cash', 'cheque') and public._utr(x.reference) = s.utr) end,
          'before', case when s.status = 'pending' then (select jsonb_build_object('same_resident', x.resident_id = s.resident_id, 'reason', x.reject_reason) from public.payment_submissions x
              where x.organization_id = s.organization_id and x.utr = s.utr and x.id <> s.id and x.status = 'rejected' order by x.created_at desc limit 1) end)
        order by case when p_status = 'pending' then s.created_at end, coalesce(s.reviewed_at, s.created_at) desc)
        from pick s join public.residents r on r.id = s.resident_id join public.buildings b on b.id = s.building_id
        join public.payment_accounts a on a.id = s.account_id left join public.payments p on p.id = s.payment_id), '[]'::jsonb)));
end $function$;

revoke execute on function public._clean_payment_questions(jsonb), public._check_payment_answers(jsonb, jsonb, boolean) from public, anon, authenticated;
revoke execute on function public.submit_my_payment(uuid, uuid, numeric, text, date, text, text, boolean, jsonb, jsonb) from public, anon;
grant execute on function public.submit_my_payment(uuid, uuid, numeric, text, date, text, text, boolean, jsonb, jsonb) to authenticated;

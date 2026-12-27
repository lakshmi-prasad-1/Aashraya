-- The helper that puts a UTR in one spelling is only used inside the payment functions, so nobody signed in or anonymous needs to call it.
-- The server's own key keeps it: a check on payment_submissions uses it when the row is written.
revoke execute on function public._utr(text) from public, anon, authenticated;
grant execute on function public._utr(text) to service_role;

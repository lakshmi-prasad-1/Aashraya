-- PG details shown on receipts: contact phone, UPI ID to pay to, and a short note (rules, bank details, thanks).
-- Address already exists on organizations. These are plain text for display; nothing here moves money.
alter table public.organizations
  add column phone text check (phone is null or length(phone) <= 20),
  add column upi_id text check (upi_id is null or upi_id ~ '^[A-Za-z0-9._-]{2,64}@[A-Za-z][A-Za-z0-9]{1,31}$'),
  add column receipt_note text check (receipt_note is null or length(receipt_note) <= 300);

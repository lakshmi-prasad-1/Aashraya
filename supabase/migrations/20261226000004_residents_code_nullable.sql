-- residents.code is always filled in by the before-insert trigger. NOT NULL (added in the previous migration) made the
-- generated insert type demand a value the application must not send, so the column goes back to nullable.
alter table public.residents alter column code drop not null;

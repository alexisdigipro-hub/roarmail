-- roar-connect, the web way (30 Dec 2026): apps on another address opened from the account's home. Safe to run again.
-- web: the row was made by "web-start"; ticket_hash: the one-time ticket's SHA-256. The old rows and codes stay as they are.
alter table public.roar_connect add column if not exists web boolean not null default false;
alter table public.roar_connect add column if not exists ticket_hash text;
alter table public.roar_connect enable row level security;
-- only the Edge Function (service role) touches it: the grants every new table gets are taken away too
revoke all on public.roar_connect from anon, authenticated;

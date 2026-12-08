-- RoarMail Archive (Alex, 8 Dec 2026: "keep everything before 2026 of Outlook in pCloud, leave only 2026 inside").
-- Run in RoarMe's Supabase project (bzmjhbnwhdwmncxkqkdl). Safe to run again. Applied 8 Dec 2026.
-- The shared key between RoarMe and the TML Hub's roarmail-vault lives in Vault as roarmail_archive_key in BOTH projects
-- (the same value; it was made once by hand and is never written in this repository). The hub project also needs the
-- function public.roarmail_archive_key() below (the same body), so roarmail-vault can read it.

create or replace function public.roarmail_archive_key() returns text language sql security definer set search_path = ''
as $$ select decrypted_secret from vault.decrypted_secrets where name = 'roarmail_archive_key' limit 1 $$;
revoke all on function public.roarmail_archive_key() from public, anon, authenticated;
grant execute on function public.roarmail_archive_key() to service_role;

create table if not exists public.roarmail_archive_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  account_id text not null,
  email text not null,
  before date not null,
  state text not null default 'count', -- count, copy, ready, delete, done, error
  delete_ok boolean not null default false, -- set by hand only after Alex's yes
  folders jsonb not null default '[]'::jsonb,
  note text,
  stats jsonb not null default '{}'::jsonb,
  locked_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.roarmail_archive_jobs add column if not exists stats jsonb not null default '{}'::jsonb;
alter table public.roarmail_archive_jobs add column if not exists locked_until timestamptz;

create table if not exists public.roarmail_archive (
  id bigserial primary key,
  job_id uuid references public.roarmail_archive_jobs(id) on delete set null,
  user_id uuid not null references auth.users(id) on delete cascade,
  account_id text not null,
  email text not null,
  folder text not null,
  uid bigint not null,
  msgid text, subject text, from_name text, from_addr text, to_addr text,
  sent_at timestamptz, size bigint, has_files boolean default false, seen boolean default false,
  pc_fileid bigint, pc_path text, sha1 text,
  state text not null default 'pending', -- pending, saved, deleted (from the server; the copy stays), failed
  error text,
  created_at timestamptz not null default now(),
  unique (user_id, account_id, folder, uid)
);
create index if not exists roarmail_archive_list on public.roarmail_archive (user_id, email, folder, sent_at desc);
create index if not exists roarmail_archive_job on public.roarmail_archive (job_id, state);

alter table public.roarmail_archive_jobs enable row level security;
alter table public.roarmail_archive enable row level security;
drop policy if exists "own archive jobs" on public.roarmail_archive_jobs;
create policy "own archive jobs" on public.roarmail_archive_jobs for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "own archive" on public.roarmail_archive;
create policy "own archive" on public.roarmail_archive for select to authenticated using (user_id = (select auth.uid()));

-- Counts by account, folder and year, for the Mail Archive's filters (TML Hub, RoarMail). The hub asks with the service role (everything); a signed-in owner (RoarMail) gets only their own.
create or replace function public.roarmail_archive_years()
returns table (email text, folder text, year int, n bigint)
language sql stable security definer set search_path = public as $$
  select email, folder, coalesce(extract(year from sent_at)::int, 0) as year, count(*)
  from public.roarmail_archive where state in ('saved', 'deleted') and pc_fileid is not null
    and (auth.role() = 'service_role' or user_id = auth.uid())
  group by 1, 2, 3 order by 1, 2, 3 desc
$$;
revoke all on function public.roarmail_archive_years() from public, anon, authenticated;
grant execute on function public.roarmail_archive_years() to authenticated, service_role;

-- starred on the server when it was copied (8 Dec 2026, for the Starred filter)
alter table public.roarmail_archive add column if not exists flagged boolean not null default false;

-- where a mail shows after it was moved in the archive (8 Dec 2026). folder stays the server's own folder, which the
-- delete step needs (uid is per folder); vfolder is only where it is shown and kept in pCloud.
alter table public.roarmail_archive add column if not exists vfolder text;
create or replace function public.roarmail_archive_years()
returns table (email text, folder text, year int, n bigint)
language sql stable security definer set search_path = public as $$
  select email, coalesce(vfolder, folder), coalesce(extract(year from sent_at)::int, 0) as year, count(*)
  from public.roarmail_archive where state in ('saved', 'deleted') and pc_fileid is not null
    and (auth.role() = 'service_role' or user_id = auth.uid())
  group by 1, 2, 3 order by 1, 2, 3 desc
$$;
revoke all on function public.roarmail_archive_years() from public, anon, authenticated;
grant execute on function public.roarmail_archive_years() to authenticated, service_role;

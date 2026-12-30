-- Mail that waits for its time (Alex, 30 Dec 2026), made by the Roar connector after the person's yes. The mail itself
-- stays in the account's own Drafts: here is only where it is, the print of what was shown, and when it goes. Every minute
-- pg_cron calls the Edge Function roarmail-draft, only when one is due; a draft changed since then is not sent, and the
-- person hears of it. Only that function writes here. Safe to run again.
create table if not exists public.roarmail_later (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  account_id text not null,
  path text not null,
  uid bigint not null,
  print text not null check (length(print) = 64),
  reply_path text,
  reply_uid bigint,
  send_at timestamptz not null,
  status text not null default 'waiting' check (status in ('waiting', 'sending', 'sent', 'failed')),
  tries int not null default 0,
  try_at timestamptz not null default now(),
  taken_at timestamptz,
  error text,
  created_at timestamptz not null default now(),
  foreign key (user_id, account_id) references public.roarmail_cloud (user_id, account_id) on delete cascade
);
create index if not exists roarmail_later_due on public.roarmail_later (send_at) where status in ('waiting', 'sending');
create index if not exists roarmail_later_account on public.roarmail_later (user_id, account_id);
alter table public.roarmail_later enable row level security;
revoke all on public.roarmail_later from public, anon, authenticated;
grant select, insert, update, delete on public.roarmail_later to service_role;

select cron.unschedule('roarmail-later') where exists (select 1 from cron.job where jobname = 'roarmail-later');
select cron.schedule('roarmail-later', '* * * * *', $$
  select net.http_post(url := 'https://bzmjhbnwhdwmncxkqkdl.supabase.co/functions/v1/roarmail-draft', headers := public.roar_cron_headers(), body := '{}'::jsonb, timeout_milliseconds := 120000)
  where exists (select 1 from public.roarmail_later where (status = 'waiting' and send_at <= now() and try_at <= now()) or (status = 'sending' and taken_at < now() - interval '10 minutes'))
$$);
select cron.unschedule('roarmail-later-tidy') where exists (select 1 from cron.job where jobname = 'roarmail-later-tidy');
select cron.schedule('roarmail-later-tidy', '17 3 * * *', $$delete from public.roarmail_later where status in ('sent', 'failed') and send_at < now() - interval '30 days'$$);

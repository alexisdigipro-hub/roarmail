-- Service of 28 Dec 2026 (Alex: "do them all"). Safe to run again.
-- Two-step sign in and suspended accounts hold for RoarMail's own tables too, as they do for RoarMe's (roar_aal_ok:
-- true for whoever has no second step). The check is wrapped in a select so it runs once a query, not once a row.
do $$ declare t text; begin
  foreach t in array array['roarmail_sync','roarmail_watch','roarmail_cloud','roarmail_cloud_asks','roarmail_cloud_blocks',
                           'roarmail_devices','roarmail_ai_usage','roarmail_archive','roarmail_archive_jobs','roar_drafts'] loop
    execute format('drop policy if exists roar_mfa on public.%I', t);
    execute format('create policy roar_mfa on public.%I as restrictive for all to authenticated using ((select public.roar_aal_ok())) with check ((select public.roar_aal_ok()))', t);
  end loop;
end $$;

create or replace function public.roar_calendar_new_token() returns text
language plpgsql security definer set search_path = public as $$
declare k text;
begin
  if auth.uid() is null or not roar_aal_ok() then raise exception 'Finish signing in first.'; end if;
  insert into roar_calendar_feeds (user_id) values (auth.uid())
    on conflict (user_id) do update set token = encode(extensions.gen_random_bytes(24), 'hex')
  returning token into k;
  return k;
end $$;

create or replace function public.roarmail_archive_years()
returns table (email text, folder text, year integer, n bigint)
language sql stable security definer set search_path = public as $$
  select email, coalesce(vfolder, folder), coalesce(extract(year from sent_at)::int, 0) as year, count(*)
  from public.roarmail_archive where state in ('saved', 'deleted') and pc_fileid is not null
    and (auth.role() = 'service_role' or (user_id = auth.uid() and (select roar_aal_ok())))
  group by 1, 2, 3 order by 1, 2, 3 desc
$$;

-- RoarMail Live's front door: signed in all the way, and with a mail account in RoarMe. Without one there is nothing to
-- open, so no container is woken (there are at most max_instances of them, live/wrangler.jsonc).
create or replace function public.roarmail_live_ok() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and roar_aal_ok() and exists (select 1 from roarmail_cloud where user_id = auth.uid())
$$;
revoke all on function public.roarmail_live_ok() from public, anon;
grant execute on function public.roarmail_live_ok() to authenticated;

-- The shared spam list: three made-up ids were enough to put any sender on everyone's list. A block now counts for the
-- others only when it came from a signed-in Roar Account, one voice a person whatever the number of computers.
-- `voice` is a fingerprint of the account made with a key kept in the Vault.
-- RoarMail sends its blocks signed in only once the privacy policy says so; until then the list stays empty.
do $$ begin
  if not exists (select 1 from vault.secrets where name = 'roarmail_voice_key') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'roarmail_voice_key', 'one voice per person in the shared spam list');
  end if;
end $$;
alter table public.roarmail_spam_reports add column if not exists voice text;

create or replace function public.roarmail_spam_report(p_reporter text, p_items jsonb, p_on boolean default true)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer := 0; it jsonb; today integer; v text;
begin
  if p_reporter !~ '^[0-9a-f]{64}$' or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 50 then return 0; end if;
  if auth.uid() is not null and roar_aal_ok() then
    select encode(extensions.hmac(auth.uid()::text, decrypted_secret, 'sha256'), 'hex') into v from vault.decrypted_secrets where name = 'roarmail_voice_key';
  end if;
  if p_on then
    select count(*) into today from roarmail_spam_reports where (reporter = p_reporter or voice = v) and created_at > now() - interval '1 day';
    if today >= 300 then return 0; end if;
  end if;
  for it in select * from jsonb_array_elements(p_items) loop
    if coalesce(it->>'hash', '') !~ '^[0-9a-f]{64}$' or coalesce(it->>'kind', '') not in ('email', 'domain', 'name') then continue; end if;
    if p_on then
      insert into roarmail_spam_reports (hash, kind, reporter, voice) values (it->>'hash', it->>'kind', p_reporter, v)
        on conflict (hash, reporter) do update set voice = coalesce(excluded.voice, roarmail_spam_reports.voice);
    else
      delete from roarmail_spam_reports where hash = it->>'hash' and (reporter = p_reporter or voice = v);
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function public.roarmail_spam_list() returns table (hash text, kind text)
language sql stable security definer set search_path = public as $$
  select r.hash, min(r.kind) from roarmail_spam_reports r
  where r.created_at > now() - interval '365 days' and r.voice is not null
  group by r.hash
  having count(distinct r.voice) >= case when min(r.kind) = 'name' then 5 else 3 end
$$;

-- 1.0.21 (28 Dec 2026). The conversations opened last (Recently seen); the invitations as they were read; what was taken
-- off the "Waiting for you" card
create table if not exists seen_log (key text primary key, at integer not null);
create table if not exists invites (message_id text primary key references messages(id) on delete cascade, uid text not null default '', starts integer not null, ends integer, asks integer not null default 0);
create table if not exists needs_done (key text primary key, at integer not null);
-- who has chosen which of All accounts' folders show gets the new one shown too; Edit takes it off
update settings set value = value || ',recent' where key = 'unifiedShown' and value not like '%recent%';

-- 1.0.15 (22 Dec 2026): what was taken away or put back by hand (rules, signatures, templates, aliases, blocks) and when,
-- so a deletion travels to the other computers of the Roar Account and does not come back from them
create table if not exists sync_marks (
  kind text not null,
  id text not null,
  gone integer not null,
  at integer not null,
  primary key (kind, id)
);

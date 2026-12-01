-- 0.40.11 (1 Dec 2026): when a folder's flags and deletions were last read in full, kept with the folder, so the pass
-- that brings read state and deletions of older mail across is not lost each time RoarMail is quit
alter table folders add column flag_pass integer not null default 0;

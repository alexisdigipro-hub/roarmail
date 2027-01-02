# RoarMail

A desktop mail client for Mac and Windows, in the THEMADLIONS look. TheMadlions Lab, Experiment 03.

- Talks IMAP and SMTP straight from your computer to your own mail servers. No RoarMail server sees your mail.
- Passwords live in the system key store (Keychain on Mac, DPAPI on Windows).
- Mail is cached in a local SQLite database for offline reading and fast search.

## Layout

- `src/main` the mail engine (imapflow, nodemailer, mailparser, better-sqlite3), window, updater
- `src/preload` the desktop implementation of `MailApi`
- `src/shared/api.ts` `MailApi`, the only door between the screens and mail (a Hub version can implement it later)
- `src/renderer` the screens (React)
- `src/main/rules.ts`, `src/main/ics.ts`, `src/renderer/templates.ts` plain functions (rules, calendar invitations and their iMIP replies, template placeholders), tested in `test/`
- `src/main/schema*.sql` the database steps, run in order by `store.ts`; an `add column` whose column is already there is skipped
- `docs`: the feature list and architecture are kept outside the repo

## Build

`npm install`, then `npm start` to run, `npm test` for the tests of the plain parts (rules, calendar invitations, templates; Node 22's own test runner), `npm run dist:mac` / `npm run dist:win` for installers.
Releases: bump `version` in package.json, push, then push a tag `desktop-vX.Y.Z`.

1.0.0 (Alex, 4 Dec 2026): out of beta. From 1.0 on changes are gathered and released together only when Alex says so; merge them to main, never run desktop.yml on your own. Every change people will notice adds a line, in English and Greek, to the newest release in `src/renderer/whatsnew.tsx` NEWS (its id the version, sections everywhere / Mac / Windows; a new release gets a new entry at the top with the version it will go out as). After an update that entry shows once in a small window (localStorage roarmail-news-seen); Settings > What's New lists every release, as RoarMe's. The installers no longer say beta; desktop.yml also uploads copies under the old `-beta-` names because the updater of 0.40.x asks for those.

A sample first (Alex, 4 Dec 2026: "every change you make you must show me"): before a change of look goes into the app, show it to Alex (a live sample or screenshots of the demo) and put it in only after he says so. 1.0.0 also brought: Settings in groups (You, Mail, App) with a line under every title, Notifications and Sending on pages of their own; windows of their own (Settings, Contacts, Files, Statistics, New message) on the theme's backdrop with the main window's glass; choosing mail by dragging the mouse from the empty part of the list (App.tsx useRubberBand); the + in To (Composer.tsx ContactPick) and the header-fields menu (Cc, Bcc, Reply-To, Priority; localStorage roarmail.composeFields); Reply-To is sent and kept in drafts; Tasks taken out.

Signed with Developer ID and notarized by Apple since 0.40.16 (3 Dec 2026): scripts/devid.py in desktop.yml finds the account's Developer ID Application certificate (its key is derived from the ASC_KEY_P8 secret, never stored) and hands it to electron-builder; the updater only swaps in a new app whose signature holds.

1.0.21 (28 Dec 2026, the service): Repair (src/main/safety.ts): every 15 minutes and at quit the accounts, settings, drafts and the outbox go into `safety.json`; when the mail file is damaged the rescue page offers Repair, which sets the old file aside in `damaged-<date>/` for 30 days and starts a new one from that copy. Waiting for you (src/main/needs.ts, mail.ts needsYou; Settings > General): invitations, mail that asks something, questions with no answer, worked out on the computer. Recently seen: the role `recent`, from `seen_log`. Under 1060px the folders open from a button in the rail. Trash is made on the server when an account has none, so a delete can be taken back. Settings sync never changes an account's servers.

The server's side of the same service is `supabase/service-dec28.sql` (applied 28 Dec): two-step verification is asked by every RoarMail table, and the shared spam list counts only reports with a Roar Account, one voice each. The privacy policy says so since 28 Dec. The app sends reports as the signed-in person from 1.0.22 (mail.ts roarToken); the list stays empty until three people with that version block the same sender.

New mail at once (26 Dec 2026, 1.0.19: a mail the server had showed minutes later): mail.ts checkInbox runs on the server's notice, retries after 1, 5 and 15 s and never runs twice side by side; IDLE is renewed every 4 minutes; a connection quiet for a minute is asked first if it stands (alive); lookNow checks when the app comes to the front; App Nap is off (NSAppSleepDisabled). since 1.0.21 (28 Dec 2026) syncFolder asks the server for UIDs newer than the last one kept, never trusting the library's `mailbox.uidNext`, which stays as it was when the folder was opened; mail-log.txt in the data folder says when each inbox was told, checked and how late a mail came: account and times only, never a word of a mail.

0.34.4: new icon (the Lab's one family of icons, 10 Nov 2026). 1.0.18 (Alex, 26 Dec 2026): the envelope is as wide as RoarMe's bubble (478 of 1024), and while RoarMail is open it draws its own Dock icon (assets/dock.png, src/main/index.ts drawDock) so it stands as big as RoarMe's; keep the two alike.

0.37.0 (Alex, 19 Nov 2026): swipe, slide and glass everywhere. `src/renderer/swipe.ts` `useSwipeTabs` moves between tabs
and pages with a two-finger sideways swipe on the trackpad or a finger on a touch screen (Settings pages and their tabs,
an account's tabs, Contacts groups and a contact's tabs, Files kinds, Statistics accounts, the list's filter bar); never on
the message rows, in text fields or over something that scrolls sideways. New content slides in from its side
(`data-slide`), the sliding glass lens is on every choice group, lists and cards rise in, cards and menus have the glass
light (look.css, last block). All of it rests under Motion off, Power saving and Reduce motion.

0.38.0 (Alex, 19 Nov 2026: "it is quite heavy, make it not heavy at all"): the same app and look, lighter. Measured on a
made-up mailbox of 9 accounts and 50,000 messages: the 5-minute sweep of blocked senders held the window for 1.9 s and now
does nothing when no rule changed and no mail came (the first one after the update judges everything once, in small steps);
Junk is judged once per message (`shield_judged`, schema017), not on every sync (38 ms to 2 ms); Waiting for a reply is
counted only when mail came or went (56 ms to 0.1 ms on every count change) and its query uses an index (56 ms to 5 ms);
the list and the Promotions numbers are kept while nothing in the database changed; a folder check that found nothing new
tells the window nothing; "the list changed" events go to the window at most every 400 ms per account; compiled SQL is kept
(`store.ts keepStatements`); after sleep the accounts reconnect two at a time; rows out of sight are not drawn
(`content-visibility`); Settings, Files and Statistics load when first opened. Waiting for a reply is now a switch in
Settings > General > Inboxes, off until turned on.

## App Store

RoarMail is not on the Mac App Store (Alex, 4 Dec 2026: "take it out completely"). On a computer it is given only from the website (themadlions.com/lab/roarmail/), signed and self-updating. The Mac App Store build, its workflow and script were removed; the version Apple approved on 20 Nov 2026 was never released. The ASC_* secrets stay, for Developer ID signing in desktop.yml.

## Mail in RoarMe (0.39.0, 24 Nov 2026)

Settings > Roar Account > My mail in RoarMe: Send to RoarMe hands one account's password (for Sign in with Microsoft, its
refresh token) to the Edge Function `roarmail-cloud` in RoarMe's Supabase project (`supabase/functions/roarmail-cloud`),
which checks it against the IMAP server and keeps it in Supabase Vault (`supabase/roarmail-cloud.sql`: `roarmail_cloud`,
read only by its owner and never with the secret). RoarMe's ROARMAIL folder then reads that account's mail over IMAP
through the function, on any device. Mail is not stored in the cloud. Remove from RoarMe deletes the secret.

Since 2 Jan 2027 an opened mail there also carries `bcc`, `inReplyTo`, `references`, `auth` (Authentication-Results) and `unsub`
(List-Unsubscribe), from `roarmail-cloud` and from RoarMail Live alike, and a draft saved from the phone keeps its files: the
phone goes on with drafts, warns of dangerous mail and offers Unsubscribe with them.

## The old mail (8 Dec 2026)

The old mail RoarMail Archive took off the servers (everything before 2026) lives in Alex's pCloud, one checked .eml
each, under "/RoarMail Archive/<account>/<folder>/<year>/". It is read and managed in the TML Hub (Mail Archive).
Backups kept as files go in the same way (8 Dec 2026): put them in pCloud under /RoarMail Archive/Import (loose .eml, a zip
of .eml, or a zip of mails printed as PDF with their "(attachments)" folders), then add a roarmail_archive_jobs row with
state 'import' and stats.import.sources [{file, folder} | {zip} | {pdfzip}]. RoarMail Live reads them through the hub's
roarmail-vault (range reads, since pCloud links work only from the hub), leaves out what is already archived (Message-ID,
date + sender + subject + size, or date + subject) and keeps each one checked. A PDF becomes an .eml with the PDF and its
attachments inside. The BU Emails import of 8 Dec: themadlions 115 new, Various 450 new, Gmail PDFs 3,659 new.
RoarMail had a Vault window for it in 1.0.2; Alex took it out on 8 Dec ("not needed, the hub is enough").

# RoarMail · instructions for Claude Code

RoarMail is a mail app for Mac and Windows (Electron, React, SQLite), The Mad Lions Lab. Owner: Alex Konstantinidis, film
director, not a developer. Talk to him in Greek, friendly and concrete, no em dashes; the app's own text is English with a
Greek translation. The desktop app is what he cares about most. README.md is the history and the reasons: read it first.

- **How we work.** Only what he asked: an idea of your own goes in the reply as a question. "This button" means that
  button, never a new one beside it, and never two buttons for one thing. A change of look: a sample first (day and night),
  into the app only after he says so. A fix of something broken he points at is made at once.
- **Releases only when he says so**, each time anew. Changes gather on main. A release: `version` in package.json, a new
  entry at the top of NEWS (src/renderer/whatsnew.tsx, English and Greek), PR, green check, merge, then run desktop.yml on
  main; check releases/latest (10 assets) and, in the Mac log, "accepted ... Notarized Developer ID" and "The validate
  action worked!" for both Macs.
- Work on a branch, open a PR, wait for the green check, merge it yourself. No force push, no empty commits. GitHub through
  `gh api` (REST) only.
- **This repository is public**: no credentials, no private addresses, no description of an open weakness in it.
- **Nothing is lost.** Mail, drafts and accounts go only with a clear yes. A delete can always be taken back.
- **Privacy**: mail goes from the computer straight to the person's servers. Anything new that leaves the computer needs the
  privacy policy (themadlions.com/legal/roarmail/, source in themadlions-projects) changed first, approved by Alex.
- Never test on his accounts anything that changes mail, and never send to real people.

## Checks before every PR
- `npx tsc --noEmit -p .` · `npm test` · `npm run build`
- `bash test/e2e/run.sh`: the real app from end to end against a made-up mail server on this computer (what it needs is at
  the top of the file). Run it for anything that touches src/main and before a release.
- For the look: serve dist/renderer (demo mail, src/renderer/demo.ts), `?dark` for the night, English and Greek, wide and
  under 1060px; `node scripts/screens.mjs` walks the screens. A Mac, Touch ID, the Keychain and notifications cannot be
  seen from the cloud: say so.

## Where things are
- src/main: the engine (mail.ts sync, send, queue, undo; shield.ts; needs.ts; safety.ts; schema*.sql in order).
  src/renderer: the screens (App.tsx, components/, look.css, i18n.ts). src/shared/api.ts: the only door between them.
- supabase/: tables and Edge Functions in RoarMe's Supabase project. Back up (roar_backup_make) before a change; every .sql
  can be run again. live/: RoarMail Live on Cloudflare (live.yml). connector/: Roar for Claude (deploys itself from main).
- The page: public/site/lab/roarmail/ in themadlions-projects, copied to themadlions-site. The mail inside RoarMe:
  src/mail.jsx in roarme.

## The look
Simba: dark graphite glass, red #d40000, rounded cards with equal gaps on every side (the search card and the mail's card
18px from their column, 88px tall, their middle lines level). Menus and windows are solid by day and night. No ring round
what is chosen or typed in (only the Tab ring), no shadow or glow on tool buttons, no hover hints on drag handles.

## Settled: do not bring back unless he asks
The Mac App Store, a Vault window (the old mail is in the TML Hub), Tasks, size sliders in Settings (sizes are dragged),
Send to RoarMe among a mail's buttons.

// RoarMail Archive, the heavy part (Alex, 8 Dec 2026: "take everything before 2026 out of Outlook into pCloud, leave
// only 2026"). The job, the account's sign-in and the archive key come from RoarMe's Edge Function roarmail-archive;
// every mail before the job's date is read whole from the server, kept in Alex's pCloud as one .eml through the TML
// Hub's roarmail-vault, and counted as saved only when pCloud's SHA-1 and size equal the mail's own. Deleting from the
// server happens only for a job whose delete_ok was set by hand, and only for mails counted as saved.
import crypto from 'node:crypto'
import { ImapFlow } from 'imapflow'

const SUPABASE_URL = process.env.SUPABASE_URL
const LIVE_KEY = process.env.LIVE_KEY
const SKIP = /^(calendar|contacts|tasks|notes|journal|outbox|sync issues|conversation history|rss)/i
const clean = (s, n) => String(s || '').replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n)
const sha1 = (b) => crypto.createHash('sha1').update(b).digest('hex')
// Gmail shows every label as a folder, so one mail sits in many of them: only All Mail (\\All) is archived, which holds
// every mail but Spam and Trash (those empty themselves), and a mail is deleted by moving it to Trash and expunging it
// there; an expunge from All Mail alone would leave it in Trash or under its labels, depending on the account's setting.
const isGmail = (cfg) => /(^|\.)(gmail|googlemail)\.com$/i.test(String(cfg.imap_host || ''))

async function ask(body) {
  const r = await fetch(`${SUPABASE_URL}/functions/v1/roarmail-archive`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-live-key': LIVE_KEY }, body: JSON.stringify(body) })
  const j = await r.json().catch(() => ({}))
  if (!r.ok || j.error) throw new Error(`archive: ${j.error || r.status}`)
  return j
}

let running = false
export const archiveState = { running: false, at: 0, last: '' }

/** runs the oldest open job until it is done or waits for Alex; called by the Worker every five minutes */
export function archiveKick() {
  if (running) return { running: true, last: archiveState.last }
  running = true; archiveState.running = true
  ;(async () => {
    try {
      for (;;) {
        const n = await ask({ op: 'next' })
        if (!n.job) { archiveState.last = 'idle'; break }
        await runJob(n)
        const after = await ask({ op: 'next' })
        if (!after.job || after.job.id !== n.job.id || after.job.state === n.job.state) break
      }
    } catch (e) { archiveState.last = String(e?.message || e).slice(0, 300); console.error('archive', archiveState.last) }
    finally { running = false; archiveState.running = false; archiveState.at = Date.now() }
  })()
  return { started: true }
}

async function runJob({ job, cfg, cred, key, vault }) {
  const c = new ImapFlow({
    host: cfg.imap_host, port: cfg.imap_port, secure: cfg.imap_tls === 'tls', doSTARTTLS: cfg.imap_tls === 'starttls' ? true : undefined,
    auth: cred.access ? { user: cfg.username, accessToken: cred.access } : { user: cfg.username, pass: cred.pass || '' },
    logger: false, emitLogs: false, tls: { servername: cfg.imap_host }, connectionTimeout: 20e3, greetingTimeout: 15e3, socketTimeout: 300e3,
  })
  c.on('error', () => {})
  await c.connect()
  const before = new Date(job.before + 'T00:00:00Z')
  const save = (patch) => ask({ op: 'job', job: job.id, ...patch })
  try {
    if (job.state === 'count') {
      const folders = []
      const gmail = isGmail(cfg)
      for (const f of await c.list()) {
        if (gmail && f.specialUse !== '\\All') continue
        if (f.flags?.has?.('\\Noselect') || f.flags?.has?.('\\NonExistent') || SKIP.test(f.path)) continue
        const box = await c.mailboxOpen(f.path, { readOnly: true })
        const uids = box.exists ? ((await c.search({ before }, { uid: true })) || []) : []
        let size = 0
        for (let i = 0; i < uids.length; i += 2000) for await (const m of c.fetch(uids.slice(i, i + 2000).join(','), { uid: true, size: true }, { uid: true })) size += m.size || 0
        folders.push({ path: f.path, name: f.name || f.path, role: f.specialUse || '', all: box.exists || 0, total: uids.length, size, done: 0, failed: 0, last: 0, uv: String(box.uidValidity || '') })
      }
      // Gmail with All Mail hidden from IMAP (Settings > Labels > Show in IMAP) lists no \\All: wait, say why, never 'done'
      // with nothing copied (8 Dec 2026, the first Gmail job closed empty this way)
      if (gmail && !folders.length) { await save({ note: 'All Mail is hidden from IMAP. In Gmail: Settings > Labels > All Mail > Show in IMAP.' }); return }
      await save({ folders, state: 'copy', note: null })
      return
    }
    if (job.state === 'copy') {
      const folders = job.folders || []
      let since = Date.now()
      for (const f of folders) {
        if (f.left === 0 || f.skip) continue
        const box = await c.mailboxOpen(f.path, { readOnly: true })
        if (String(box.uidValidity || '') !== f.uv) { f.skip = 'The folder changed on the server; count it again.'; await save({ folders }); continue }
        const all = ((await c.search({ before }, { uid: true })) || []).sort((a, b) => a - b)
        const todo = all.filter((u) => u > (f.last || 0))
        // sizes first, so a batch is at most ~40 MB in memory
        const sizes = new Map()
        for (let i = 0; i < todo.length; i += 2000) for await (const m of c.fetch(todo.slice(i, i + 2000).join(','), { uid: true, size: true }, { uid: true })) sizes.set(m.uid, m.size || 0)
        for (let i = 0; i < todo.length;) {
          const part = []; let bytes = 0
          while (i < todo.length && part.length < 25 && (part.length === 0 || bytes + (sizes.get(todo[i]) || 0) < 40e6)) { bytes += sizes.get(todo[i]) || 0; part.push(todo[i++]) }
          const mails = []
          for await (const m of c.fetch(part.join(','), { uid: true, source: true, envelope: true, internalDate: true, flags: true, bodyStructure: true }, { uid: true })) mails.push(m)
          const rows = []
          let next = 0
          const work = async () => {
            while (next < mails.length) {
              const m = mails[next++]
              const src = m.source, d = new Date(m.internalDate || m.envelope?.date || 0), fr = m.envelope?.from?.[0] || {}
              const valid = !isNaN(d.getTime())
              const name = `${valid ? d.toISOString().slice(0, 16).replace('T', ' ').replace(':', '') : 'undated'} ${clean(fr.name || fr.address, 40)} - ${clean(m.envelope?.subject, 70) || 'No subject'} [${m.uid}].eml`
              const parts = [job.email, f.path.replace(/\//g, ' › '), valid ? String(d.getUTCFullYear()) : 'Undated']
              const sum = sha1(src)
              let g = null, err = ''
              for (let t = 0; t < 3 && !g; t++) {
                try {
                  const u = new URL(vault); u.searchParams.set('action', 'put'); u.searchParams.set('parts', JSON.stringify(parts)); u.searchParams.set('name', name)
                  const r = await fetch(u, { method: 'POST', headers: { 'x-archive-key': key, 'Content-Type': 'message/rfc822' }, body: src })
                  const j = await r.json().catch(() => ({}))
                  if (r.ok && j.ok) g = j; else { err = j.error || `vault ${r.status}`; await new Promise((ok) => setTimeout(ok, 1500 * (t + 1))) }
                } catch (e) { err = String(e?.message || e); await new Promise((ok) => setTimeout(ok, 1500 * (t + 1))) }
              }
              const ok = !!g && g.sha1 === sum && Number(g.size) === src.length
              rows.push({
                folder: f.path, uid: m.uid, msgid: m.envelope?.messageId || null, subject: m.envelope?.subject || '', from_name: fr.name || '', from_addr: fr.address || '',
                to_addr: (m.envelope?.to || []).slice(0, 6).map((a) => a.address).filter(Boolean).join(', '), sent_at: valid ? d.toISOString() : null, size: src.length,
                has_files: /"disposition":"attachment"/.test(JSON.stringify(m.bodyStructure || {})), seen: m.flags?.has('\\Seen') || false, flagged: m.flags?.has('\\Flagged') || false,
                pc_fileid: g?.fileid || null, pc_path: g?.path || null, sha1: sum, state: ok ? 'saved' : 'failed',
                error: ok ? null : (err || `check failed (pCloud ${g?.sha1 || '?'} / ${g?.size || '?'} bytes)`),
              })
            }
          }
          await Promise.all([work(), work(), work(), work()])
          await ask({ op: 'rows', job: job.id, rows })
          f.done = (f.done || 0) + rows.filter((r) => r.state === 'saved').length
          f.failed = (f.failed || 0) + rows.filter((r) => r.state === 'failed').length
          f.last = Math.max(f.last || 0, ...part)
          archiveState.last = `${f.path}: ${f.done}/${f.total}`
          if (Date.now() - since > 15e3) { await save({ folders }); since = Date.now() }
        }
        f.left = 0
        await save({ folders })
      }
      const { failed } = await ask({ op: 'failed', job: job.id })
      await save({ folders, state: 'ready', note: failed ? `${failed} mails could not be copied; they stay on the server.` : null })
      return
    }
    if (job.state === 'delete' && job.delete_ok) {
      const folders = job.folders || []
      const trash = isGmail(cfg) ? (await c.list()).find((x) => x.specialUse === '\\Trash')?.path : null
      if (isGmail(cfg) && !trash) throw new Error('No Trash folder on this Gmail account.')
      for (const f of folders) {
        if (f.deleted) continue
        const box = await c.mailboxOpen(f.path)
        if (String(box.uidValidity || '') !== f.uv) { f.deleted = 'skipped: the folder changed'; await save({ folders }); continue }
        for (;;) {
          const { rows } = await ask({ op: 'saved', job: job.id, folder: f.path })
          if (!rows.length) break
          if (trash) {
            const mv = await c.messageMove(rows.map((r) => r.uid).join(','), trash, { uid: true })
            const there = [...(mv?.uidMap?.values?.() || [])]
            if (there.length) {
              await c.mailboxOpen(trash)
              await c.messageDelete(there.join(','), { uid: true })
              await c.mailboxOpen(f.path)
            }
          } else await c.messageDelete(rows.map((r) => r.uid).join(','), { uid: true })
          await ask({ op: 'deleted', job: job.id, ids: rows.map((r) => r.id) })
          archiveState.last = `deleting ${f.path}`
        }
        f.deleted = true
        await save({ folders })
      }
      await save({ folders, state: 'done', note: null })
    }
  } finally { try { await c.logout() } catch { try { c.close() } catch { /* gone */ } } }
}

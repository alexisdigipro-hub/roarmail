// RoarMail Archive, the heavy part (Alex, 8 Dec 2026: "take everything before 2026 out of Outlook into pCloud, leave
// only 2026"). The job, the account's sign-in and the archive key come from RoarMe's Edge Function roarmail-archive;
// every mail before the job's date is read whole from the server, kept in Alex's pCloud as one .eml through the TML
// Hub's roarmail-vault, and counted as saved only when pCloud's SHA-1 and size equal the mail's own. Deleting from the
// server happens only for a job whose delete_ok was set by hand, and only for mails counted as saved.
import crypto from 'node:crypto'
import { ImapFlow } from 'imapflow'
import zlib from 'node:zlib'
import PostalMime from 'postal-mime'

const SUPABASE_URL = process.env.SUPABASE_URL
const LIVE_KEY = process.env.LIVE_KEY
const SKIP = /^(calendar|contacts|tasks|notes|journal|outbox|sync issues|conversation history|rss)/i
const clean = (s, n) => String(s || '').replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n)
const sha1 = (b) => crypto.createHash('sha1').update(b).digest('hex')
// Gmail shows every label as a folder, so one mail sits in many of them: only All Mail (\\All) is archived, which holds
// every mail but Spam and Trash (those empty themselves), and a mail is deleted by moving it to Trash and expunging it
// there; an expunge from All Mail alone would leave it in Trash or under its labels, depending on the account's setting.
// imapflow's own words ("Command failed") say nothing: the server's answer is in responseText (never the command, which
// can carry the sign-in token)
const imapErr = (e) => [e?.message || e, e?.responseText, e?.serverResponseCode].filter(Boolean).join(' | ').slice(0, 300)
const isGmail = (cfg) => /(^|\.)(gmail|googlemail)\.com$/i.test(String(cfg.imap_host || ''))

// ---- a zip with a password (PKWARE's classic encryption, stored, no compression), for the few mails pCloud's own
// filter turns away (Alex, 8 Dec 2026: five "Malware Abuse" mails of 2019): the files go in sealed, so no filter on the
// way can read them; the password opens them in any zip tool, Finder included. No library: the format is small.
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0 } return t })()
const crcByte = (c, b) => (CRC[(c ^ b) & 0xff] ^ (c >>> 8)) >>> 0
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcByte(c, b); return (c ^ 0xffffffff) >>> 0 }
function zipCrypt(data, password, crc) {
  let k0 = 0x12345678, k1 = 0x23456789, k2 = 0x34567890
  const upd = (b) => { k0 = crcByte(k0, b); k1 = (k1 + (k0 & 0xff)) >>> 0; k1 = (Math.imul(k1, 134775813) + 1) >>> 0; k2 = crcByte(k2, k1 >>> 24) }
  const key = () => { const t = (k2 | 2) & 0xffff; return ((t * (t ^ 1)) >>> 8) & 0xff }
  for (const b of Buffer.from(password, 'utf8')) upd(b)
  const head = crypto.randomBytes(12); head[11] = crc >>> 24
  const plain = Buffer.concat([head, data]), out = Buffer.alloc(plain.length)
  for (let i = 0; i < plain.length; i++) { const p = plain[i]; out[i] = p ^ key(); upd(p) }
  return out
}
export function makeZip(files, password) {
  const locals = [], centrals = []
  let off = 0
  const now = new Date(), time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8'), crc = crc32(f.data), enc = zipCrypt(f.data, password, crc)
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0801, 6); lh.writeUInt16LE(0, 8)
    lh.writeUInt16LE(time, 10); lh.writeUInt16LE(date, 12); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(enc.length, 18); lh.writeUInt32LE(f.data.length, 22)
    lh.writeUInt16LE(name.length, 26); lh.writeUInt16LE(0, 28)
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0801, 8); ch.writeUInt16LE(0, 10)
    ch.writeUInt16LE(time, 12); ch.writeUInt16LE(date, 14); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(enc.length, 20); ch.writeUInt32LE(f.data.length, 24)
    ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(off, 42)
    locals.push(lh, name, enc); centrals.push(ch, name)
    off += 30 + name.length + enc.length
  }
  const cd = Buffer.concat(centrals), end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16)
  return Buffer.concat([...locals, cd, end])
}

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
    } catch (e) { archiveState.last = imapErr(e); console.error('archive', archiveState.last) }
    finally { running = false; archiveState.running = false; archiveState.at = Date.now() }
  })()
  return { started: true }
}

async function runJob({ job, cfg, cred, key, vault }) {
  if (job.state === 'import') return runImport({ job, key, vault })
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
        // a folder the server will not open or search (Outlook's own special folders) is left out, not the whole job
        // (12 Dec 2026: digipro@hotmail.gr stood at 'count' with "Command failed")
        let box, uids
        try {
          box = await c.mailboxOpen(f.path, { readOnly: true })
          uids = box.exists ? ((await c.search({ before }, { uid: true })) || []) : []
        } catch (e) { console.error('archive count', f.path, imapErr(e)); continue }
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
    // the mails that failed (pCloud's filter turned them away) go up together in one zip with a password, are checked
    // as the others (SHA-1 and size), and only then leave the server
    if (job.state === 'zip') {
      const pass = String(job.stats?.zipPass || '')
      if (!pass) { await save({ state: 'done', note: 'No password for the zip.' }); return }
      const { rows } = await ask({ op: 'failedRows', job: job.id })
      const files = [], got = []
      for (const folder of [...new Set(rows.map((r) => r.folder))]) {
        await c.mailboxOpen(folder, { readOnly: true })
        for (const r of rows.filter((x) => x.folder === folder)) {
          const m = await c.fetchOne(String(r.uid), { uid: true, source: true, envelope: true }, { uid: true })
          // the same mail as the index says, or it is left alone
          if (!m?.source || String(m.envelope?.subject || '') !== String(r.subject || '')) continue
          const d = r.sent_at ? new Date(r.sent_at) : null
          files.push({ name: `${folder.replace(/\//g, ' › ')}/${d ? d.toISOString().slice(0, 10) : 'undated'} ${clean(r.subject, 70) || 'No subject'} [${r.uid}].eml`, data: m.source })
          got.push(r)
        }
      }
      if (!files.length) { await save({ state: 'done', note: 'The failed mails were not found on the server.' }); return }
      const zip = makeZip(files, pass), sum = sha1(zip)
      const u = new URL(vault); u.searchParams.set('action', 'put'); u.searchParams.set('parts', JSON.stringify([job.email, 'Kept in a zip'])); u.searchParams.set('name', String(job.stats?.zipName || 'Mails in a zip.zip'))
      const r = await fetch(u, { method: 'POST', headers: { 'x-archive-key': key, 'Content-Type': 'application/zip' }, body: zip })
      const g = await r.json().catch(() => ({}))
      if (!r.ok || !g.ok || g.sha1 !== sum || Number(g.size) !== zip.length) { await save({ state: 'done', note: `The zip did not go up (${g.error || r.status}); the mails stay on the server.` }); return }
      if (job.delete_ok) {
        for (const folder of [...new Set(got.map((x) => x.folder))]) {
          await c.mailboxOpen(folder)
          await c.messageDelete(got.filter((x) => x.folder === folder).map((x) => x.uid).join(','), { uid: true })
        }
      }
      await ask({ op: 'zipped', job: job.id, ids: got.map((x) => x.id), path: g.path, deleted: !!job.delete_ok })
      await save({ state: 'done', note: null })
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

// ---- importing mail Alex had kept as .eml files (8 Dec 2026: "BU Emails" from his Mac, put in pCloud under
// /RoarMail Archive/Import, some loose, some zipped). The job's stats.import lists the sources: { zip: fileid } (its .eml
// entries read one by one by range requests, nothing downloaded whole) or { file: fileid, folder }. Every mail is read,
// left out when the archive already holds it (the same Message-ID, or the same date, sender, subject and size), kept as
// its own .eml under <email>/<folder>/<year>/, checked by SHA-1 and size, and indexed as the server's mails are.
const FOLDER_NAMES = { inbox: 'INBOX', send: 'Sent', sent: 'Sent' }
async function vaultCall(vault, key, action, q = {}) {
  const u = new URL(vault); u.searchParams.set('action', action)
  for (const [k, v] of Object.entries(q)) u.searchParams.set(k, String(v))
  const r = await fetch(u, { method: 'POST', headers: { 'x-archive-key': key } })
  if (action === 'get') { if (!r.ok) throw new Error(`vault ${r.status}`); return Buffer.from(await r.arrayBuffer()) }
  const j = await r.json().catch(() => ({}))
  if (!r.ok || j.error) throw new Error(j.error || `vault ${r.status}`)
  return j
}
async function zipEntries(range, size, all = false) {
  const tail = await range(Math.max(0, size - 65558), size)
  let e = -1
  for (let i = tail.length - 22; i >= 0; i--) if (tail.readUInt32LE(i) === 0x06054b50) { e = i; break }
  if (e < 0) throw new Error('not a zip')
  let cdSize = tail.readUInt32LE(e + 12), cdOff = tail.readUInt32LE(e + 16)
  if (cdOff === 0xffffffff && e >= 20 && tail.readUInt32LE(e - 20) === 0x07064b50) {
    const z = Number(tail.readBigUInt64LE(e - 12)), r = await range(z, z + 56)
    cdSize = Number(r.readBigUInt64LE(40)); cdOff = Number(r.readBigUInt64LE(48))
  }
  const cd = await range(cdOff, cdOff + cdSize), out = []
  for (let p = 0; p + 46 <= cd.length && cd.readUInt32LE(p) === 0x02014b50;) {
    const method = cd.readUInt16LE(p + 10), nl = cd.readUInt16LE(p + 28), xl = cd.readUInt16LE(p + 30), cl = cd.readUInt16LE(p + 32)
    let comp = cd.readUInt32LE(p + 20), plain = cd.readUInt32LE(p + 24), off = cd.readUInt32LE(p + 42)
    const name = cd.subarray(p + 46, p + 46 + nl).toString('utf8')
    // ZIP64: the real sizes and offset in the extra field, in this order, for the ones marked 0xffffffff
    for (let q = p + 46 + nl; q + 4 <= p + 46 + nl + xl;) {
      const id = cd.readUInt16LE(q), sz = cd.readUInt16LE(q + 2)
      if (id === 1) { let r = q + 4; if (plain === 0xffffffff) { plain = Number(cd.readBigUInt64LE(r)); r += 8 } if (comp === 0xffffffff) { comp = Number(cd.readBigUInt64LE(r)); r += 8 } if (off === 0xffffffff) { off = Number(cd.readBigUInt64LE(r)) } }
      q += 4 + sz
    }
    if ((all ? !name.endsWith('/') : /\.eml$/i.test(name)) && !/(^|\/)__MACOSX\/|(^|\/)\._|\.DS_Store$|(^|\/)Icon\r$/.test(name)) out.push({ name, method, comp, plain, off })
    p += 46 + nl + xl + cl
  }
  return { range, entries: out }
}
/** a zip in pCloud read by byte ranges through the vault (its download links work only from the hub) */
const zipRange = (vault, key, fileid) => async (a, b) => {
  for (let t = 0; ; t++) {
    try {
      const u = new URL(vault); u.searchParams.set('action', 'range'); u.searchParams.set('fileid', String(fileid)); u.searchParams.set('a', String(a)); u.searchParams.set('b', String(b))
      const r = await fetch(u, { method: 'POST', headers: { 'x-archive-key': key } })
      if (!r.ok) throw new Error(`vault ${r.status}`)
      const buf = Buffer.from(await r.arrayBuffer())
      if (buf.length !== b - a) throw new Error(`short read ${buf.length}/${b - a}`)
      return buf
    } catch (e) { if (t >= 3) throw e; await new Promise((ok) => setTimeout(ok, 2000 * (t + 1))) }
  }
}
async function zipRead(range, en) {
  const h = await range(en.off, en.off + 30)
  const start = en.off + 30 + h.readUInt16LE(26) + h.readUInt16LE(28)
  const raw = await range(start, start + en.comp)
  return en.method === 8 ? zlib.inflateRawSync(raw) : raw
}
async function runImport({ job, key, vault }) {
  const save = (patch) => ask({ op: 'job', job: job.id, ...patch })
  const imp = job.stats?.import || {}
  const st = { at: 0, uid: 0, saved: 0, dup: 0, failed: 0, ...(imp.progress || {}) }
  const { keys } = await ask({ op: 'knownKeys', job: job.id })
  const known = new Set(keys || [])
  // every mail of every source, in one list, so the progress is one number
  const list = []
  let zipCtx = {}
  for (const [si, src] of (imp.sources || []).entries()) {
    if (src.zip) {
      const l = await vaultCall(vault, key, 'link', { fileid: src.zip })
      zipCtx[si] = zipRange(vault, key, src.zip)
      const z = await zipEntries(zipCtx[si], Number(l.size))
      for (const en of z.entries) {
        const parts = en.name.split('/').filter(Boolean)
        const dir = parts.length > 2 ? parts[parts.length - 2] : (src.folder || parts[0] || 'INBOX')
        list.push({ si, en, folder: FOLDER_NAMES[dir.toLowerCase()] || dir, name: parts[parts.length - 1] })
      }
    } else if (src.pdfzip) {
      // Gmail kept as PDFs (8 Dec 2026, Alex's alexisdigipro@gmail.com backup): <account>/<folder…>/YYYY/MM/"YYYY-MM-DD HH.MM.SSZ  Subject.pdf",
      // its attachments in "<same name> (attachments)/". Each PDF becomes one .eml with the PDF and its attachments inside.
      const l = await vaultCall(vault, key, 'link', { fileid: src.pdfzip })
      zipCtx[si] = zipRange(vault, key, src.pdfzip)
      const z = await zipEntries(zipCtx[si], Number(l.size), true)
      const att = new Map()
      for (const en of z.entries) {
        const m = en.name.match(/^(.*) \(attachments\)\/(.+)$/)
        if (m) { if (!att.has(m[1])) att.set(m[1], []); att.get(m[1]).push(en) }
      }
      for (const en of z.entries) {
        if (!/\.pdf$/i.test(en.name) || / \(attachments\)\//.test(en.name)) continue
        const parts = en.name.split('/')
        const fparts = parts.slice(1, -3)
        const dir = fparts.join('/')
        const folder = /sent/i.test(dir) ? 'Sent' : /^inbox$/i.test(dir) ? 'INBOX' : (fparts[fparts.length - 1] || 'INBOX').replace(/^\[Gmail\]\/?/, '')
        list.push({ si, en, pdf: true, att: att.get(en.name.replace(/\.pdf$/i, '')) || [], folder, name: parts[parts.length - 1] })
      }
    } else if (src.file) list.push({ si, file: src.file, folder: FOLDER_NAMES[String(src.folder || '').toLowerCase()] || src.folder || 'INBOX', name: src.name || '' })
  }
  const total = list.length
  let rows = [], since = Date.now()
  const flush = async (done) => {
    if (rows.length) { await ask({ op: 'rows', job: job.id, rows }); rows = [] }
    await save({ stats: { ...job.stats, import: { ...imp, progress: st, total } }, ...(done ? { state: 'done', note: `${st.saved} kept, ${st.dup} already in the archive, ${st.failed} could not be kept` } : {}) })
  }
  for (; st.at < total; st.at++) {
    const it = list[st.at]
    try {
      let src
      if (it.en) {
        src = await zipRead(zipCtx[it.si], it.en)
      } else src = await vaultCall(vault, key, 'get', { fileid: it.file })
      if (it.pdf) {
        const read = (en) => zipRead(zipCtx[it.si], en)
        const m = it.name.match(/^(\d{4})-(\d\d)-(\d\d) (\d\d)\.(\d\d)\.(\d\d)Z\s+(.*)\.pdf$/i)
        const d = m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6])) : null
        let subj = (m ? m[7] : it.name.replace(/\.pdf$/i, '')).trim()
        // the backup turned "Re: Fwd: X" into "Re  Fwd  X": put the colons back on the usual prefixes
        for (let k = 0; k < 4; k++) subj = subj.replace(/^((?:(?:re|fwd?|απ|σχετ|ynt|aw|wg|tr): )*)(re|fwd?|απ|σχετ|ynt|aw|wg|tr)\s{1,2}(?=\S)/iu, '$1$2: ')
        const sent = it.folder === 'Sent'
        const att = []
        for (const a of it.att) { let fn = a.name.split('/').pop(); try { fn = decodeURIComponent(fn) } catch {} att.push({ fn, bytes: await read(a) }) }
        src = pdfMail({ subject: subj, date: d, sent, account: job.email, pdfName: it.name, pdf: await read(it.en), att })
      }
      const p = await PostalMime.parse(src)
      const d = p.date ? new Date(p.date) : null
      const valid = !!d && !isNaN(d.getTime())
      const from = p.from || {}
      const k1 = p.messageId ? `m:${String(p.messageId).trim().toLowerCase()}` : null
      const k2 = `f:${valid ? d.toISOString().slice(0, 19) : ''}|${String(from.address || '').toLowerCase()}|${String(p.subject || '').trim().toLowerCase()}|${src.length}`
      const k3 = valid ? `d:${d.toISOString().slice(0, 19)}|${normSubj(p.subject)}` : null
      if ((k1 && known.has(k1)) || known.has(k2) || (k3 && known.has(k3))) { st.dup++; continue }
      if (k1) known.add(k1)
      known.add(k2)
      if (k3) known.add(k3)
      const parts = [job.email, it.folder, valid ? String(d.getUTCFullYear()) : 'Undated']
      const name = `${valid ? d.toISOString().slice(0, 16).replace('T', ' ').replace(':', '') : 'undated'} ${clean(from.name || from.address, 40)} - ${clean(p.subject, 70) || 'No subject'} [i${st.uid + 1}].eml`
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
      st.uid++
      rows.push({
        folder: it.folder, uid: st.uid, msgid: p.messageId || null, subject: p.subject || '', from_name: from.name || '', from_addr: from.address || '',
        to_addr: (p.to || []).slice(0, 6).map((a) => a.address).filter(Boolean).join(', '), sent_at: valid ? d.toISOString() : null, size: src.length,
        has_files: (p.attachments || []).some((a) => a.disposition === 'attachment' || (a.filename && !a.contentId)), seen: true, flagged: false,
        pc_fileid: g?.fileid || null, pc_path: g?.path || null, sha1: sum, state: ok ? 'saved' : 'failed',
        error: ok ? null : (err || `check failed (pCloud ${g?.sha1 || '?'} / ${g?.size || '?'} bytes)`),
      })
      if (ok) st.saved++; else st.failed++
    } catch (e) { st.failed++; console.error('import', it.name, String(e?.message || e).slice(0, 200)) }
    archiveState.last = `import ${job.email}: ${st.at + 1}/${total}`
    if (rows.length >= 25 || Date.now() - since > 20e3) { await flush(false); since = Date.now() }
  }
  await flush(true)
}

const normSubj = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '')
const b64lines = (buf) => buf.toString('base64').replace(/.{76}/g, '$&\r\n')
const encWord = (s) => /^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s).toString('base64')}?=`
const MIME = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', tif: 'image/tiff', tiff: 'image/tiff', mp3: 'audio/mpeg', mp4: 'video/mp4', mov: 'video/quicktime', wav: 'audio/wav', zip: 'application/zip', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', txt: 'text/plain', ics: 'text/calendar', htm: 'text/html' }
/** an .eml made from a mail kept as a PDF: the PDF and the mail's attachments ride inside it */
function pdfMail({ subject, date, sent, account, pdfName, pdf, att }) {
  const B = 'rm-' + crypto.randomBytes(12).toString('hex')
  const id = crypto.createHash('sha1').update(account + '|' + pdfName).digest('hex')
  const me = `Alex Konstantinidis <${account}>`
  const lines = [
    `From: ${sent ? me : encWord('Gmail backup (PDF)') + ' <>'}`,
    ...(sent ? [] : [`To: ${me}`]),
    `Subject: ${encWord(subject || 'No subject')}`,
    ...(date ? [`Date: ${date.toUTCString().replace('GMT', '+0000')}`] : []),
    `Message-ID: <pdf-${id}@roarmail.import>`,
    'X-RoarMail-Import: pdf',
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${B}"`, '',
    `--${B}`, 'Content-Type: text/html; charset=utf-8', 'Content-Transfer-Encoding: base64', '',
    b64lines(Buffer.from(`<p style="font:15px system-ui,sans-serif;color:#555">This mail was kept as a PDF in Gmail's backup. Open <b>${pdfName.replace(/[<>&]/g, '')}</b> below to read it${att.length ? `, with its ${att.length} attachment${att.length > 1 ? 's' : ''}` : ''}.</p>`)),
  ]
  const part = (fn, bytes) => {
    const ext = (fn.match(/\.([a-z0-9]+)$/i)?.[1] || '').toLowerCase()
    const n = encWord(fn).replace(/"/g, '')
    lines.push(`--${B}`, `Content-Type: ${MIME[ext] || 'application/octet-stream'}; name="${n}"`, `Content-Disposition: attachment; filename="${n}"`, 'Content-Transfer-Encoding: base64', '', b64lines(bytes))
  }
  part(pdfName, pdf)
  for (const a of att) part(a.fn, a.bytes)
  lines.push(`--${B}--`, '')
  return Buffer.from(lines.join('\r\n'))
}

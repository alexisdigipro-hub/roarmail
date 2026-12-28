// The safety copy (28 Dec 2026): when the database cannot be opened, the rescue page had nothing to offer but Try again.
// What cannot come back from the mail servers (accounts with their sealed passwords, settings, signatures, rules, blocks,
// contacts, drafts, mail scheduled for later) is kept in one small file beside the database, and Repair starts a new
// database from it; the mail itself is fetched again. The damaged files are set aside for 30 days, never deleted at once.
import fs from 'fs'
import path from 'path'
import { createHash } from 'crypto'
type Row = Record<string, any>
interface Sql { prepare(sql: string): { run(...a: any[]): unknown; all(...a: any[]): unknown[] }; transaction(fn: () => void): () => void }

// parents before children: the order they are put back in
const TABLES = ['signatures', 'accounts', 'identities', 'folders', 'templates', 'rules', 'smart_folders', 'settings', 'contacts', 'block_rules', 'sync_marks', 'snoozed', 'reminders', 'drafts', 'outbox', 'waiting_done', 'needs_done']
const file = (dir: string) => path.join(dir, 'safety.json')
const flag = (dir: string) => path.join(dir, 'restore-safety')
let last = ''

const pack = (_k: string, v: any) => (v && v.type === 'Buffer' && Array.isArray(v.data) ? { $b: Buffer.from(v.data).toString('base64') } : v)
const unpack = (_k: string, v: any) => (v && typeof v === 'object' && typeof v.$b === 'string' ? Buffer.from(v.$b, 'base64') : v)

/** written whole or not at all, and only when something changed; a database with no account never replaces a good copy */
export function saveSafety(db: Sql, dir: string): boolean {
  const T: Record<string, Row[]> = {}
  for (const t of TABLES) { try { T[t] = db.prepare(t === 'folders' ? 'select id, account_id, path, name, delimiter, role, special, color, hidden from folders' : `select * from ${t}`).all() as Row[] } catch { /* a table this version does not have */ } }
  if (!T.accounts?.length) return false
  const text = JSON.stringify({ format: 'roarmail-safety', version: 1, tables: T }, pack)
  const print = createHash('sha256').update(text).digest('hex')
  if (print === last) return false
  const part = `${file(dir)}.part`
  try { fs.writeFileSync(part, text, { mode: 0o600 }); fs.renameSync(part, file(dir)); last = print; return true } catch { try { fs.rmSync(part, { force: true }) } catch { /* nothing written */ } return false }
}

export const hasSafety = (dir: string) => fs.existsSync(file(dir))

/** the damaged database and its mail files aside, and a mark for the next start to put the safety copy into a new one */
export function setAside(dir: string, at = new Date()): string {
  const to = path.join(dir, `damaged-${at.toISOString().slice(0, 16).replace(/[:T]/g, '-')}`)
  fs.mkdirSync(to, { recursive: true })
  for (const f of ['roarmail.db', 'roarmail.db-wal', 'roarmail.db-shm', 'mail']) if (fs.existsSync(path.join(dir, f))) fs.renameSync(path.join(dir, f), path.join(to, f))
  if (hasSafety(dir)) { fs.copyFileSync(file(dir), path.join(to, 'safety.json')); fs.writeFileSync(flag(dir), '1') }
  return to
}

/** after Repair: the safety copy into the new, empty database */
export function restoreSafety(db: Sql, dir: string, now = Date.now()): boolean {
  for (const f of fs.readdirSync(dir)) if (/^damaged-\d{4}-/.test(f)) { try { if (now - fs.statSync(path.join(dir, f)).ctimeMs > 30 * 864e5) fs.rmSync(path.join(dir, f), { recursive: true, force: true }) } catch { /* in use */ } }
  if (!fs.existsSync(flag(dir))) return false
  if ((db.prepare('select id from accounts').all() as Row[]).length) { fs.rmSync(flag(dir), { force: true }); return false }
  const T = (JSON.parse(fs.readFileSync(file(dir), 'utf8'), unpack) as { tables: Record<string, Row[]> }).tables
  db.transaction(() => {
    for (const t of TABLES) {
      const have = new Set((db.prepare(`pragma table_info(${t})`).all() as Row[]).map((c) => c.name as string))
      for (const r of T[t] || []) {
        if (t === 'drafts') r.reply_to_message = null
        // what was already due may have gone out after this copy was made: it stays a draft, never sent twice
        if (t === 'outbox' && !(r.status === 'queued' && Number(r.send_at) > now + 60e3)) continue
        const keys = Object.keys(r).filter((k) => have.has(k))
        try { db.prepare(`insert or replace into ${t} (${keys.join(',')}) values (${keys.map(() => '?').join(',')})`).run(...keys.map((k) => r[k])) } catch (e) { if (t === 'accounts') throw e }
      }
    }
  })()
  fs.rmSync(flag(dir), { force: true })
  return true
}

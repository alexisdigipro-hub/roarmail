// Deletions that travel (Alex, 22 Dec 2026: a rule deleted, or a sender unblocked, on one computer came back from the
// other). The Roar Account's sync only ever added: a bundle said what is there, never what was taken away. Now each
// deletion and each putting back leaves a mark with its time; the newest mark for a thing wins on every computer.
type Row = Record<string, any>
/** what this needs of the database (better-sqlite3 in the app, node:sqlite in the tests) */
interface Sql { prepare(sql: string): { run(...a: any[]): unknown; get(...a: any[]): unknown; all(...a: any[]): unknown[] } }

export type MarkKind = 'rule' | 'signature' | 'template' | 'alias' | 'email' | 'name' | 'domain' | 'brand'
export interface Mark { kind: MarkKind; id: string; gone: number; at: number }

const KINDS = new Set<string>(['rule', 'signature', 'template', 'alias', 'email', 'name', 'domain', 'brand'])
const TABLE: Partial<Record<MarkKind, string>> = { rule: 'rules', signature: 'signatures', template: 'templates' }
/** a mark older than this is let go: every computer has long seen it */
const KEEP = 400 * 864e5

const put = (db: Sql, m: Mark) => db.prepare(`insert into sync_marks (kind, id, gone, at) values (?,?,?,?)
  on conflict(kind, id) do update set gone = excluded.gone, at = excluded.at where excluded.at > sync_marks.at`).run(m.kind, m.id, m.gone ? 1 : 0, m.at)

/** taken away (gone) or put back by hand, now */
export function mark(db: Sql, kind: MarkKind, id: string, gone: boolean, at = Date.now()) {
  if (id) put(db, { kind, id, gone: gone ? 1 : 0, at })
}

export function marks(db: Sql, at = Date.now()): Mark[] {
  db.prepare('delete from sync_marks where at < ?').run(at - KEEP)
  return db.prepare('select kind, id, gone, at from sync_marks order by kind, id').all() as Mark[]
}

/** the other computer's marks join these, the newer of each two stays (never one from the future: a wrong clock there
 *  would win for ever) */
export function takeMarks(db: Sql, theirs: Row[] | undefined, at = Date.now()) {
  for (const m of theirs || []) {
    if (KINDS.has(String(m.kind)) && m.id && Number(m.at) > 0) put(db, { kind: m.kind, id: String(m.id), gone: m.gone ? 1 : 0, at: Math.min(Number(m.at), at) })
  }
}

/** what is marked as gone goes from the tables, whatever a bundle just put back */
export function applyMarks(db: Sql) {
  for (const m of db.prepare('select kind, id from sync_marks where gone = 1').all() as Mark[]) {
    const table = TABLE[m.kind]
    if (table) db.prepare(`delete from ${table} where id = ?`).run(m.id)
    else if (m.kind === 'email') db.prepare('update contacts set blocked = 0 where email = ? and blocked <> 0').run(m.id)
    else if (m.kind === 'alias') {
      const [acc, alias] = m.id.split('|')
      db.prepare(`delete from identities where is_default = 0 and lower(email) = ? and account_id in (select id from accounts where lower(email) = ?)`).run(alias || '', acc)
    } else db.prepare('delete from block_rules where kind = ? and value = ?').run(m.kind, m.id)
  }
}

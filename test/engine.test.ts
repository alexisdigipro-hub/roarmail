// The mail engine itself (src/main/mail.ts) against a mail server in memory (test/fake): send, delete, drafts, undo, the
// Roar Account's sync between two computers. (Alex, 22 Dec 2026: the tests covered none of what can lose a mail.)
import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { build } from 'esbuild'

const root = path.resolve(import.meta.dirname, '..')
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'roarmail-engine-'))
const fake = (n: string) => path.join(root, 'test/fake', n)
await build({
  stdin: { contents: `export { MailService } from './src/main/mail'; export { openStore } from './src/main/store'; export * as safety from './src/main/safety'; export * as needs from './src/main/needs'`, resolveDir: root, loader: 'ts' },
  bundle: true, platform: 'node', format: 'cjs', outfile: path.join(out, 'engine.cjs'), loader: { '.sql': 'text' }, logLevel: 'error',
  alias: { electron: fake('electron.js'), 'better-sqlite3': fake('better-sqlite3.js'), imapflow: fake('imapflow.js') },
  // the mail library stays real where it writes mail; only what sends is a stand-in
  plugins: [{ name: 'post', setup(b) { b.onResolve({ filter: /^nodemailer$/ }, () => ({ path: fake('nodemailer.js') })) } }],
})
const req = createRequire(import.meta.url)
const { serverOf, put } = req(fake('imapflow.js'))
const post = () => (globalThis as any).MAIL_POST as { sent: { envelope: any; raw: string }[]; fail: string | null }

const open: any[] = []
after(() => { for (const s of open) { clearInterval(s.ticker); clearInterval(s.poll); for (const x of s.retry.values()) clearTimeout(x) } fs.rmSync(out, { recursive: true, force: true }) })

/** a computer of its own: its data folder, its database, its engine */
function computer() {
  process.env.ROARMAIL_TEST_DIR = fs.mkdtempSync(path.join(out, 'pc-'))
  const file = path.join(out, 'engine.cjs')
  delete req.cache[file]
  const { MailService, openStore } = req(file)
  const events: any[] = []
  const mail = new MailService(openStore(), (e: any) => events.push(e), () => {})
  open.push(mail)
  return { mail, events, dir: process.env.ROARMAIL_TEST_DIR }
}
let n = 0
const settle = async (ok: () => unknown, what: string) => { for (let i = 0; i < 300; i++) { if (ok()) return; await new Promise((r) => setTimeout(r, 10)) } assert.fail(`never happened: ${what}`) }
const letter = (subject: string, from = 'Maria <maria@north.gr>') => `From: ${from}\r\nTo: alex@lions.gr\r\nSubject: ${subject}\r\nMessage-ID: <${++n}@north.gr>\r\nDate: ${new Date(Date.now() - n * 1000).toUTCString()}\r\n\r\nHello ${subject}\r\n`

async function withAccount(...subjects: string[]) {
  const pc = computer()
  const user = `alex${++n}@lions.gr`
  const box = (name: string) => serverOf(user).boxes.get(name).mails as { raw: string; uid: number; flags: Set<string> }[]
  for (const s of subjects) put(serverOf(user).boxes.get('INBOX'), letter(s))
  const acc = await pc.mail.add({ email: user, displayName: 'Alex', provider: 'imap', imapHost: 'x', imapPort: 993, imapTls: 'tls', smtpHost: 'x', smtpPort: 465, smtpTls: 'tls', username: user }, 'pw')
  await settle(() => pc.mail.accounts()[0]?.state === 'online' && pc.mail.folderByRole(acc.id, 'trash'), 'the account comes online')
  const inbox = () => pc.mail.list({ accountId: acc.id, role: 'inbox' }) as any[]
  await settle(() => inbox().length === subjects.length, 'the inbox is read')
  return { ...pc, acc, user, box, inbox, server: serverOf(user) }
}
const draft = (accountId: string, more = {}) => ({ accountId, to: 'nikos@north.gr', cc: '', bcc: '', subject: 'Call sheet', html: '<p>Hi</p>', text: 'Hi', attachments: [], ...more })
const now = (mail: any) => { mail.setSetting('undoSendSeconds', 0) }

test('delete: off the list at once, in the Trash on the server, and it stays gone', async () => {
  const c = await withAccount('One', 'Two')
  const one = c.inbox().find((r) => r.subject === 'One')
  await c.mail.act([one.id], 'trash', undefined, true)
  assert.deepEqual(c.inbox().map((r) => r.subject), ['Two'])
  await settle(() => c.box('Trash').length === 1, 'the server has it in the Trash')
  assert.equal(c.box('INBOX').length, 1)
  await c.mail.syncFolder(c.acc.id, c.mail.folderByRole(c.acc.id, 'inbox').id, false)
  assert.deepEqual(c.inbox().map((r) => r.subject), ['Two'])
})

test('undo brings a deleted mail back and the server never hears of it', async () => {
  const c = await withAccount('One')
  const token = await c.mail.act([c.inbox()[0].id], 'trash')
  assert.equal(c.inbox().length, 0)
  assert.ok(c.mail.undo(token))
  assert.equal(c.inbox().length, 1)
  assert.equal(c.box('INBOX').length, 1)
})

test('a server that refuses a delete: the mail comes back and the window is told', async () => {
  const c = await withAccount('One')
  c.server.refuse = true
  await c.mail.act([c.inbox()[0].id], 'trash', undefined, true)
  await settle(() => c.events.some((e) => e.type === 'opFailed'), 'the window is told')
  assert.equal(c.inbox().length, 1)
})

test('read and star reach the server', async () => {
  const c = await withAccount('One')
  await c.mail.act([c.inbox()[0].id], 'seen')
  await c.mail.act([c.inbox()[0].id], 'flag')
  await settle(() => c.box('INBOX')[0].flags.has('\\Flagged') && c.box('INBOX')[0].flags.has('\\Seen'), 'the flags are on the server')
})

test('send: it goes with its file, the Bcc people get it, nobody sees them, a copy is in Sent', async () => {
  const c = await withAccount(); now(c.mail)
  const file = path.join(c.dir!, 'plan.txt'); fs.writeFileSync(file, 'the plan')
  const before = post().sent.length
  c.mail.send(draft(c.acc.id, { bcc: 'secret@north.gr', attachments: [file] }))
  await settle(() => post().sent.length === before + 1 && c.box('Sent').length === 1, 'it was sent')
  const m = post().sent.at(-1)!
  assert.deepEqual(m.envelope.to.sort(), ['nikos@north.gr', 'secret@north.gr'])
  assert.ok(!/secret@/i.test(m.raw) && /plan\.txt/.test(m.raw))
  assert.equal(c.mail.outbox().length, 0)
})

test('a file that is gone stops the mail when Send is pressed', async () => {
  const c = await withAccount(); now(c.mail)
  assert.throws(() => c.mail.send(draft(c.acc.id, { attachments: [path.join(c.dir!, 'gone.pdf')] })), /files-missing\|gone\.pdf/)
  assert.equal(c.mail.outbox().length, 0)
})

test('a file that goes before a scheduled mail leaves: it is held, named, and can be opened again', async () => {
  const c = await withAccount()
  const file = path.join(c.dir!, 'contract.pdf'); fs.writeFileSync(file, 'x')
  const before = post().sent.length
  const id = c.mail.send(draft(c.acc.id, { attachments: [file] }), { at: Date.now() + 60e3 })
  fs.rmSync(file)
  c.mail.retrySend(id)
  await settle(() => c.mail.outbox()[0]?.status === 'failed', 'it is held')
  assert.equal(c.mail.outbox()[0].error, 'files-missing|contract.pdf')
  assert.equal(post().sent.length, before)
  assert.equal(c.mail.cancelSend(id).subject, 'Call sheet')
})

test('a dead line: the mail waits and goes once, later', async () => {
  const c = await withAccount(); now(c.mail)
  const before = post().sent.length
  post().fail = 'connect ETIMEDOUT'
  const id = c.mail.send(draft(c.acc.id))
  await settle(() => c.mail.outbox()[0]?.error === 'network' && c.mail.outbox()[0]?.status === 'queued', 'it waits')
  post().fail = null
  c.mail.retrySend(id)
  await settle(() => post().sent.length === before + 1 && !c.mail.outbox().length, 'it goes')
})

test('a draft closed and opened again keeps its Bcc and its file', async () => {
  const c = await withAccount()
  const file = path.join(c.dir!, 'plan.txt'); fs.writeFileSync(file, 'the plan')
  c.mail.saveDraft(draft(c.acc.id, { bcc: 'secret@north.gr', attachments: [file] }), true)
  await settle(() => c.box('Drafts').length === 1 && c.mail.list({ accountId: c.acc.id, role: 'drafts' }).length === 1, 'it is in Drafts')
  const d = await c.mail.draftFromMessage(c.mail.list({ accountId: c.acc.id, role: 'drafts' })[0].id)
  assert.equal(d.bcc, 'secret@north.gr')
  assert.deepEqual(d.attachments.map((p: string) => path.basename(p)), ['plan.txt'])
})

// ---------- what the service of 28 Dec 2026 found ----------
test('the files of a reopened draft outlive a restart, and go when nobody needs them', async () => {
  const c = await withAccount()
  const file = path.join(c.dir!, 'plan.txt'); fs.writeFileSync(file, 'the plan')
  c.mail.saveDraft(draft(c.acc.id, { attachments: [file] }), true)
  await settle(() => c.mail.list({ accountId: c.acc.id, role: 'drafts' }).length === 1, 'it is in Drafts')
  const d = await c.mail.draftFromMessage(c.mail.list({ accountId: c.acc.id, role: 'drafts' })[0].id)
  assert.ok(d.attachments[0].startsWith(c.dir!), 'kept in RoarMail\'s own folder')
  const id = c.mail.saveDraft(d, false)
  c.mail.tidyDraftFiles()
  assert.ok(fs.existsSync(d.attachments[0]))
  c.mail.discardDraft(id); c.mail.tidyDraftFiles()
  assert.ok(!fs.existsSync(d.attachments[0]))
})
test('a draft that lost its file never takes the place of the copy that has it', async () => {
  const c = await withAccount()
  const told: string[] = []; c.mail.alert = (_: string, b: string) => told.push(b)
  const file = path.join(c.dir!, 'plan.txt'); fs.writeFileSync(file, 'the plan')
  c.mail.saveDraft(draft(c.acc.id, { attachments: [file] }), true)
  await settle(() => c.mail.list({ accountId: c.acc.id, role: 'drafts' }).length === 1, 'it is in Drafts')
  const d = await c.mail.draftFromMessage(c.mail.list({ accountId: c.acc.id, role: 'drafts' })[0].id)
  fs.rmSync(d.attachments[0])
  c.mail.saveDraft({ ...d, subject: 'Changed' }, true)
  await settle(() => told.length, 'the person is told')
  await new Promise((r) => setTimeout(r, 1300))
  assert.equal(c.box('Drafts').filter((m) => m.raw.includes('plan.txt')).length, 1)
})
test('an address the server refused is said', async () => {
  const c = await withAccount(); now(c.mail)
  const told: string[] = []; c.mail.alert = (_: string, b: string) => told.push(b)
  ;(post() as any).rejected = ['nikos@north.gr']
  try { c.mail.send(draft(c.acc.id)); await settle(() => told.some((x) => x.includes('nikos@north.gr')), 'told') } finally { (post() as any).rejected = [] }
})
test('a delete whose Trash is gone deletes nothing', async () => {
  const c = await withAccount('One')
  await c.mail.act([c.inbox()[0].id], 'trash')
  c.mail.db.prepare(`delete from folders where role = 'trash'`).run()
  c.mail.db.prepare('update operations set run_at = 0').run()
  await settle(() => c.inbox().length === 1, 'the mail is back')
  assert.equal(c.box('INBOX').length, 1)
})
test('the account keeps its signature after a sync, and the newer text wins', async () => {
  const c = await withAccount(), b = computer()
  const s = c.mail.saveSignature({ id: '', name: 'S', html: 'old' })
  carry(c, b)
  c.mail.db.prepare('update identities set signature_id = ?').run(s.id)
  await wait(); c.mail.saveSignature({ id: s.id, name: 'S', html: 'new' })
  carry(b, c)
  assert.equal(c.mail.db.prepare('select signature_id from identities').get().signature_id, s.id)
  assert.equal(c.mail.signatures()[0].html, 'new')
  carry(c, b); assert.equal(b.mail.signatures()[0].html, 'new')
})

// ---------- two computers, one Roar Account ----------
const carry = (from: any, to: any) => to.mail.syncImport(JSON.parse(JSON.stringify(from.mail.syncBundle())))
const wait = () => new Promise((r) => setTimeout(r, 3))
const rule = { id: '', name: 'Invoices', enabled: true, match: 'all', conditions: [{ field: 'subject', value: 'invoice' }], actions: [{ kind: 'read' }] }

test('a rule, a signature and a template deleted on one computer do not come back from the other', async () => {
  const a = computer(), b = computer()
  const r = a.mail.saveRule(rule), s = a.mail.saveSignature({ id: '', name: 'S', html: 'x' }), t = a.mail.saveTemplate({ id: '', name: 'T', subject: '', html: 'x' })
  carry(a, b)
  assert.deepEqual([b.mail.rules().length, b.mail.signatures().length, b.mail.templates().length], [1, 1, 1])
  await wait()
  a.mail.deleteRule(r.id); a.mail.deleteSignature(s.id); a.mail.deleteTemplate(t.id)
  carry(b, a) // the other computer's older copy comes in first
  assert.deepEqual([a.mail.rules().length, a.mail.signatures().length, a.mail.templates().length], [0, 0, 0])
  carry(a, b)
  assert.deepEqual([b.mail.rules().length, b.mail.signatures().length, b.mail.templates().length], [0, 0, 0])
})

test('an unblock travels, and so does a block made after it', async () => {
  const a = computer(), b = computer()
  a.mail.blockSender('spam@deals.com', true); a.mail.blockDomain('junk-deals.com', true)
  carry(a, b)
  assert.ok(b.mail.blockedSenders().includes('spam@deals.com'))
  await wait()
  b.mail.unblock({ kind: 'email', value: 'spam@deals.com' }); b.mail.unblock({ kind: 'domain', value: 'junk-deals.com' })
  carry(a, b); carry(b, a)
  assert.deepEqual([a.mail.blockList().length, b.mail.blockList().length], [0, 0])
  await wait()
  a.mail.blockSender('spam@deals.com', true)
  carry(b, a); carry(a, b)
  assert.ok(a.mail.blockedSenders().length === 1 && b.mail.blockedSenders().length === 1)
})

test('a copy from an older RoarMail, with no marks, does not bring back what was deleted here', async () => {
  const a = computer(), b = computer()
  const r = a.mail.saveRule(rule)
  carry(a, b)
  a.mail.deleteRule(r.id)
  const old = JSON.parse(JSON.stringify(b.mail.syncBundle())); delete old.tables.marks
  a.mail.syncImport(old)
  assert.equal(a.mail.rules().length, 0)
})

test('search with filters, words and both, in the database', async () => {
  const c = await withAccount('Invoice October', 'Call sheet')
  const found = (q: string) => c.mail.search(q).map((r: any) => r.subject).sort()
  assert.deepEqual(found('from:maria'), ['Call sheet', 'Invoice October'])
  assert.deepEqual(found('από:μαρια'), [])
  assert.deepEqual(found('from:maria invoice'), ['Invoice October'])
  assert.deepEqual(found('subject:sheet is:unread'), ['Call sheet'])
  assert.deepEqual([found('before:2020'), found('has:file'), found('from:%'), found('από:')], [[], [], [], []])
})

test('an address almost like one you wrote to is noticed', async () => {
  const c = await withAccount(); now(c.mail)
  const before = post().sent.length
  c.mail.send(draft(c.acc.id, { to: 'maria@studio-north.gr' }))
  await settle(() => post().sent.length === before + 1 && !c.mail.outbox().length, 'it goes')
  assert.deepEqual(c.mail.checkRecipients(['maria@studio-nortn.gr', 'maria@studio-north.gr']), [{ address: 'maria@studio-nortn.gr', like: 'maria@studio-north.gr' }])
})

// new mail at once (26 Dec 2026: a mail showed minutes after the server had it)
const logOf = (dir: string) => { try { return fs.readFileSync(path.join(dir, 'mail-log.txt'), 'utf8') } catch { return '' } }
/** an account whose live line stands, and what the server does when a mail comes */
async function live(...subjects: string[]) {
  const c = await withAccount(...subjects)
  const line = () => c.mail.idle.get(c.acc.id)
  await settle(() => line() && /live line open/.test(logOf(c.dir)), 'the live line stands')
  await c.mail.backfillQueue
  c.mail.retryWaits = [20, 20, 20]
  return { ...c, line, arrive: (subject: string) => put(c.server.boxes.get('INBOX'), letter(subject)) }
}

test('new mail: the server tells of it and it shows', async () => {
  const c = await live('Old')
  c.arrive('Fresh'); c.line().emit('exists', {})
  await settle(() => c.inbox().some((r) => r.subject === 'Fresh'), 'the new mail shows')
  const log = logOf(c.dir)
  assert.match(log, /told by the server/); assert.match(log, /1 new \(live\)/)
  assert.ok(!/Fresh|maria|Maria/.test(log), 'nothing of the mail is in the log')
})

test('new mail: a check that fails is tried again at once, not at the next round', async () => {
  const c = await live('Old')
  c.arrive('Fresh'); c.server.fail = 2; c.line().emit('exists', {})
  await settle(() => c.inbox().some((r) => r.subject === 'Fresh'), 'the new mail shows after two failures')
  assert.equal((logOf(c.dir).match(/check failed \(live\)/g) || []).length, 2)
})

test('new mail: a connection that died without a word is replaced', async () => {
  const c = await live('Old')
  const worker = c.mail.worker.get(c.acc.id)
  const alive = c.mail.alive.bind(c.mail); c.mail.alive = (x: any) => alive(x, 30)
  worker.dead = true; c.mail.answered.delete(worker)
  c.arrive('Fresh'); c.line().emit('exists', {})
  await settle(() => c.inbox().some((r) => r.subject === 'Fresh'), 'the new mail shows over a new connection')
  assert.notEqual(c.mail.worker.get(c.acc.id), worker)
})

test('new mail: with no notice at all, bringing RoarMail to the front finds it', async () => {
  const c = await live('Old')
  c.arrive('Fresh'); c.mail.lookNow()
  await settle(() => c.inbox().some((r) => r.subject === 'Fresh'), 'the new mail shows')
  c.arrive('Later'); c.mail.lookNow()
  await new Promise((ok) => setTimeout(ok, 60))
  assert.ok(!c.inbox().some((r) => r.subject === 'Later'), 'not again within 20 seconds')
  c.mail.lastLook = 0; c.mail.setSetting('checkEvery', 0); c.mail.lookNow()
  await new Promise((ok) => setTimeout(ok, 60))
  assert.ok(!c.inbox().some((r) => r.subject === 'Later'), 'and not when mail comes only when asked')
})

// 28 Dec 2026, two mails on the server that the Inbox did not show: the connection was resting in the Inbox already, so
// the library did not open it anew and its "next number" was an old one, and the check took it for "nothing new"
test('new mail: it is found when the connection is already in the Inbox', async () => {
  const c = await live('Old')
  await c.mail.syncFolder(c.acc.id, c.mail.folderByRole(c.acc.id, 'inbox').id, false)
  for (const s of ['First', 'Second']) {
    c.arrive(s); await c.mail.checkInbox(c.acc.id, 'live')
    assert.ok(c.inbox().some((r) => r.subject === s), `${s} shows`)
  }
})

test('new mail: the first mail of an empty Inbox is found the same way', async () => {
  const c = await live()
  await c.mail.syncFolder(c.acc.id, c.mail.folderByRole(c.acc.id, 'inbox').id, false)
  c.arrive('Fresh'); await c.mail.checkInbox(c.acc.id, 'live')
  assert.deepEqual(c.inbox().map((r) => r.subject), ['Fresh'])
})

test('new mail: two notices together bring each mail once', async () => {
  const c = await live('Old')
  c.arrive('A'); c.mail.checkInbox(c.acc.id, 'live'); c.arrive('B'); c.mail.checkInbox(c.acc.id, 'live')
  await settle(() => c.inbox().length === 3, 'both show')
  await settle(() => !c.mail.checking.size, 'the checks end')
  assert.deepEqual(c.inbox().map((r) => r.subject).sort(), ['A', 'B', 'Old'])
})

// ---- the service's second half (28 Dec 2026)

test('a sync never points an account that is here at another server', async () => {
  const c = await withAccount('One')
  const b = c.mail.syncBundle()
  const evil = JSON.parse(JSON.stringify(b))
  Object.assign(evil.tables.accounts[0], { imap_host: 'evil.example', smtp_host: 'evil.example', username: 'x', description: 'Work' })
  c.mail.syncImport(evil)
  const a = c.mail.accounts()[0]
  assert.equal(a.imapHost, 'x'); assert.equal(a.smtpHost, 'x'); assert.equal(a.username, c.user)
  assert.equal(a.description, 'Work', 'the rest still travels')
})

test('delete on an account with no Trash makes one, and nothing goes for good', async () => {
  const c = await withAccount('One')
  c.server.boxes.delete('Trash')
  c.mail.db.prepare(`delete from folders where role = 'trash'`).run()
  await c.mail.act([c.inbox()[0].id], 'trash', undefined, true)
  await settle(() => c.server.boxes.get('Trash')?.mails.length === 1, 'the mail is in a new Trash')
  assert.equal(c.box('INBOX').length, 0)
})

test('Repair: a new database takes accounts, settings, drafts and what is scheduled from the safety copy', async () => {
  const c = await withAccount('One')
  const { safety, openStore } = req(path.join(out, 'engine.cjs'))
  c.mail.setSetting('undoSendSeconds', 20)
  c.mail.send(draft(c.acc.id, { subject: 'Later' }), { at: Date.now() + 864e5 })
  c.mail.send(draft(c.acc.id, { subject: 'Going now' }))
  assert.ok(safety.saveSafety(c.mail.db, c.dir)); assert.equal(safety.saveSafety(c.mail.db, c.dir), false, 'nothing new, nothing written')
  c.mail.stopAccount(c.acc.id)
  const aside = safety.setAside(c.dir)
  assert.ok(fs.existsSync(path.join(aside, 'roarmail.db')))
  const db = openStore()
  assert.ok(safety.restoreSafety(db, c.dir)); assert.equal(safety.restoreSafety(db, c.dir), false, 'only once')
  assert.equal(db.prepare('select email from accounts').get().email, c.user)
  assert.equal(Buffer.from(db.prepare('select secret from accounts').get().secret).toString(), 'pw')
  assert.equal(db.prepare(`select value from settings where key = 'undoSendSeconds'`).get().value, '20')
  assert.deepEqual(db.prepare('select d.subject from outbox o join drafts d on d.id = o.draft_id').all().map((r: any) => r.subject), ['Later'], 'what was due already is not sent twice')
  assert.equal(db.prepare('select count(*) n from drafts').get().n, 2)
})

test('waiting for you: a question from someone you know, until it is answered or taken off', async () => {
  const c = await withAccount('Plain', 'Ask')
  const m = c.inbox().find((r) => r.subject === 'Ask')
  c.mail.db.prepare(`update messages set body_text = 'Μπορείς την Παρασκευή;' where id = ?`).run(m.id)
  assert.equal(c.mail.needsYou('all').length, 0, 'a stranger asks nothing of the card')
  c.mail.db.prepare(`insert into contacts (email, use_count) values ('maria@north.gr', 1) on conflict(email) do update set use_count = 1`).run()
  assert.deepEqual(c.mail.needsYou('all').map((x: any) => [x.kind, x.row.subject]), [['asks', 'Ask']])
  c.mail.needsDone(m.threadId || m.id)
  assert.equal(c.mail.needsYou('all').length, 0)
})

test('what asks something and what does not', () => {
  const { needs } = req(path.join(out, 'engine.cjs'))
  for (const s of ['Can you send me the list?', 'Μπορείς αύριο;', 'Στείλε μου το συμβόλαιο.', 'Let me know']) assert.ok(needs.asksSomething(s), s)
  for (const s of ['Ευχαριστώ πολύ!', 'See https://x.gr/a?b=1', 'Ok\n\nOn Mon, 1 Dec 2026 Maria wrote:\n> Can you come?', 'Ήρθαν όλα; πάμε'.replace('; ', ', ')]) assert.ok(!needs.asksSomething(s), s)
})

test('recently seen: the last ones opened, newest first', async () => {
  const c = await withAccount('One', 'Two', 'Three')
  const k = (s: string) => { const r = c.inbox().find((x) => x.subject === s); return r.threadId || r.id }
  for (const s of ['One', 'Three']) { c.mail.sawMail(k(s)); await new Promise((r) => setTimeout(r, 3)) }
  assert.deepEqual(c.mail.list({ accountId: 'all', role: 'recent' }).map((r: any) => r.subject), ['Three', 'One'])
})

test('the shared spam list hears from the person, and old blocks go once more after signing in', async () => {
  const c = await withAccount('One')
  const calls: { fn: string; token: any; n: number }[] = []
  c.mail.rpc = async (fn: string, body: any, token?: any) => { calls.push({ fn, token: token ?? null, n: body.p_items?.length || 0 }); return fn === 'roarmail_spam_list' ? [] : 1 }
  c.mail.roarToken = async () => null
  await c.mail.shareBlocks([{ kind: 'email', value: 'spam@bad.gr' }], true)
  assert.equal(calls[0].token, null, 'signed out: no account in it')
  c.mail.db.prepare(`insert into contacts (email, blocked) values ('spam@bad.gr', 1) on conflict(email) do update set blocked = 1`).run()
  await c.mail.refreshCommunity()
  c.mail.roarToken = async () => 'T'
  calls.length = 0
  await c.mail.refreshCommunity(); await c.mail.refreshCommunity()
  assert.deepEqual(calls.filter((x) => x.fn === 'roarmail_spam_report'), [{ fn: 'roarmail_spam_report', token: 'T', n: 1 }], 'signed in: once, as the person')
})

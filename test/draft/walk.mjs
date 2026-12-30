import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import { randomUUID } from 'node:crypto'
const require = createRequire(import.meta.url)
const { ImapFlow } = require('imapflow'), MC = require('nodemailer/lib/mail-composer'), { simpleParser } = await import('mailparser').catch(() => ({}))
const D = process.env.E2E_DIR, F = (n) => fs.readFileSync(`${D}/files/${n}`), U = '11111111-1111-1111-1111-111111111111'
const ask = async (body, who = 'alex', h = {}) => (await fetch('http://localhost:8000', { method: 'POST', headers: { Authorization: `Bearer ${who}`, ...h }, body: JSON.stringify(body) })).json()
const tick = () => ask({}, '', { 'x-roar-cron': 'tick' })
const tables = async (b) => (await fetch('http://localhost:4801/tables', b ? { method: 'POST', body: JSON.stringify(b) } : {})).json()
const box = async (fn, user = 'alex') => { const c = new ImapFlow({ host: 'localhost', port: 4993, secure: true, auth: { user, pass: user === 'alex' ? 'pw1' : 'pw2' }, logger: false, tls: { rejectUnauthorized: false } }); await c.connect(); try { return await fn(c) } finally { await c.logout() } }
const all = (path, user) => box(async (c) => { await c.mailboxOpen(path); const o = []; for await (const m of c.fetch('1:*', { uid: true, source: true, flags: true, envelope: true })) o.push(m); return o }, user)
const has = (src, name) => src.toString().replace(/\s/g, '').includes(F(name).toString('base64'))
const ok = (n) => console.log('ok', n)

// a mail with every kind of file
const names = ['text.pdf', 'scan.pdf', 'w.docx', 'x.xlsx', 'p.pptx', 'old.csv', 'long.txt', 'old.doc', 'page.jpg']
const raw = await new Promise((y, n) => new MC({ from: 'Μαρία <maria@test.example>', to: 'alex@test.example', subject: 'Τιμολόγιο', messageId: '<orig@x>', text: 'Γεια', html: '<p>Γεια <b>σου</b></p><img src="cid:logo">', attachments: [...names.map((f) => ({ filename: f, content: F(f) })), { filename: 'logo.png', content: Buffer.from('logo'), cid: 'logo' }] }).compile().build((e, m) => (e ? n(e) : y(m))))
const uid = (await box((c) => c.append('INBOX', raw))).uid
const small = (await box((c) => c.append('INBOX', 'From: a@b.example\r\nTo: alex@test.example\r\nSubject: small\r\nContent-Type: multipart/mixed; boundary=x\r\n\r\n--x\r\nContent-Type: text/html\r\n\r\n<p>hello</p>\r\n--x\r\nContent-Type: image/png; name=pic.png\r\nContent-Disposition: attachment; filename=pic.png\r\nContent-Transfer-Encoding: base64\r\n\r\niVBORw0KGgo=\r\n--x--\r\n'))).uid
const at = (n, u = uid) => ({ account: 'a1', path: 'INBOX', uid: u, i: names.indexOf(n) + 1 }) // the picture in the text comes first
const open = (n, start) => ask({ action: 'open', file: { mail: { ...at(n), name: n } }, start })

let r = await open('text.pdf'); assert.equal(r.pages, 3, JSON.stringify(r)); assert.match(r.text, /--- page 3 ---\nInvoice page 3, total 1\.234,50/); assert.ok(!r.next)
r = await open('text.pdf', 3); assert.ok(!/page 1 /.test(r.text))
r = await open('scan.pdf'); assert.equal(r.pictures?.length, 4, JSON.stringify(r).slice(0, 300)); assert.equal(r.next, 5); assert.equal(r.pictures[0].data, F('p0.jpg').toString('base64'))
r = await open('scan.pdf', 5); assert.equal(r.pictures.length, 2); assert.equal(r.next, undefined); assert.equal(r.pictures[1].data, F('p5.jpg').toString('base64'))
r = await open('w.docx'); assert.match(r.text, /Συμφωνητικό γυρίσματος & όροι\nΑμοιβή\t500 €/)
r = await open('x.xlsx'); assert.match(r.text, /--- sheet Έξοδα ---\nΜέρα\tΕίδος\tΠοσό\n2026-12-31\tΓερανός\t350\.5\n\t\t\t\tμακριά/)
assert.match((await open('p.pptx')).text, /slide 1 ---\nTreatment/)
assert.match((await open('old.csv')).text, /Μαρία;Κάμερα/)
r = await open('long.txt'); assert.equal(r.next, 2); assert.equal((await open('long.txt', 2)).text, 'THE END')
assert.match((await open('old.doc')).error, /can not be read/)
assert.equal((await open('page.jpg')).pictures[0].data, F('page.jpg').toString('base64'))
assert.match((await ask({ action: 'open', file: { mail: { ...at('w.docx'), name: 'other.docx' } } })).error, /not in its mail/)
assert.match((await ask({ action: 'open', file: { chat: `${U}/w.docx`, name: 'w.docx' } })).text, /Αμοιβή/)
assert.match((await ask({ action: 'open', file: { chat: `${U}/../../x`, name: 'x' } })).error, /not a file of a chat/)
assert.match((await ask({ action: 'open', file: { chat: `${U}/w.docx`, name: 'w.docx' } }, 'maria')).error, /not there/)
assert.equal((await ask({ action: 'open', file: { mail: at('w.docx') } }, 'maria')).error, 'missing')
assert.equal((await ask({ action: 'waiting' }, 'nobody')).error, 'Sign in first')
assert.equal((await ask({}, '', { 'x-roar-cron': 'wrong' })).error, 'Not allowed')
ok('open')

// a mail of the archive: read, its file opened, fetched and passed on; its owner's alone
fs.writeFileSync(`${D}/kept.eml`, raw)
r = await ask({ action: 'archived', id: 5 }); assert.equal(r.subject, 'Τιμολόγιο'); assert.equal(r.text.trim(), 'Γεια'); assert.equal(r.account, 'old@test.example'); assert.equal(r.files.filter((f) => !f.inline).length, names.length)
const w5 = r.files.find((f) => f.name === 'w.docx'), ref5 = { mail: { archive: 5, i: w5.i, name: 'w.docx' } }
assert.match((await ask({ action: 'open', file: ref5 })).text, /Αμοιβή/)
const bin = await fetch('http://localhost:8000', { method: 'POST', headers: { Authorization: 'Bearer alex' }, body: JSON.stringify({ action: 'file', file: ref5 }) })
assert.equal(bin.headers.get('X-File-Name'), 'w.docx'); assert.ok(Buffer.from(await bin.arrayBuffer()).equals(F('w.docx')))
for (const b of [{ action: 'archived', id: 5 }, { action: 'open', file: ref5 }, { action: 'draft', account: 'm1', to: [{ address: 'x@y.example' }], text: 'x', files: [ref5] }]) assert.match((await ask(b, 'maria')).error, /not in the archive/)
r = await ask({ action: 'draft', account: 'a1', to: [{ address: 'maria@test.example' }], text: 'Παλιό', forward: { archive: 5 }, files: [ref5] }); assert.equal(r.subject, 'Fwd: Τιμολόγιο'); assert.equal(r.files.length, names.length + 1)
await box(async (c) => { await c.mailboxOpen('Drafts'); await c.messageDelete('1:*') }); ok('archive')

// a mail with files, of a mail and of a chat; nothing goes before the yes; sent once, as it was shown
const to = [{ name: 'Maria', address: 'maria@test.example' }]
const files = [{ mail: { ...at('w.docx'), name: 'w.docx' } }, { chat: `${U}/x.xlsx`, name: 'Έξοδα.xlsx', type: 'application/x' }]
let d = await ask({ action: 'draft', account: 'a1', to, bcc: [{ address: 'hidden@test.example' }], subject: 'Αρχεία', text: 'Σου τα στέλνω', files })
assert.deepEqual(d.files.map((f) => f.name), ['w.docx', 'Έξοδα.xlsx']); assert.equal(d.from_shown, 'Alex Test <alex@test.example>'); assert.equal(d.new_people.length, 2)
assert.equal((await all('Drafts')).length, 1); assert.equal((await all('INBOX', 'maria')).length, 0)
const k = (x) => ({ account: 'a1', path: x.path, uid: x.uid, print: x.print })
assert.match((await ask({ action: 'send', ...k(d), print: '0'.repeat(64) })).error, /changed after/)
const two = await Promise.all([ask({ action: 'send', ...k(d), replyOf: { path: 'INBOX', uid } }), ask({ action: 'send', ...k(d) })])
assert.equal(two.filter((x) => x.ok).length, 1, JSON.stringify(two))
let got = await all('INBOX', 'maria')
assert.equal(got.length, 1); assert.ok(has(got[0].source, 'w.docx') && has(got[0].source, 'x.xlsx')); assert.ok(!/hidden@/.test(got[0].source))
assert.match(fs.readFileSync(`${D}/smtp.log`, 'utf8'), /hidden@test/)
assert.equal((await all('Drafts')).length, 0); assert.equal((await all('Sent')).length, 1)
if (two[0].ok) assert.ok((await all('INBOX')).find((m) => m.uid === uid).flags.has('\\Answered'))
ok('files')

// one byte of a file changed in the draft: not sent
d = await ask({ action: 'draft', account: 'a1', to, subject: 'x', text: 'y', files: files.slice(0, 1) })
const swapped = await box(async (c) => { await c.mailboxOpen('Drafts'); const s = (await c.fetchOne(String(d.uid), { source: true }, { uid: true })).source.toString(); await c.messageDelete(String(d.uid), { uid: true }); return (await c.append('Drafts', s.replace(/UEsDB(.)/, (_, x) => `UEsDB${x === 'B' ? 'C' : 'B'}`), ['\\Draft'])).uid })
assert.match((await ask({ action: 'send', ...k(d), uid: swapped })).error, /changed after/); ok('swap')

// forward, with everything of the original
d = await ask({ action: 'draft', account: 'a1', to, text: 'Δες το', forward: { account: 'a1', path: 'INBOX', uid } })
assert.equal(d.subject, 'Fwd: Τιμολόγιο'); assert.deepEqual(d.files.map((f) => f.name), names); assert.match(d.forwarded.from, /Μαρία/)
assert.ok((await ask({ action: 'send', ...k(d) })).ok)
got = (await all('INBOX', 'maria')).at(-1); for (const n of names) assert.ok(has(got.source, n), n)
assert.match(got.source.toString(), /Content-Id: <logo>/i); ok('forward')

// mail that waits
d = await ask({ action: 'draft', account: 'a1', to, subject: 'Αργότερα', text: 'z', files: files.slice(0, 1) })
const id = randomUUID(), soon = new Date(Date.now() + 3600e3).toISOString()
assert.match((await ask({ action: 'later', id, ...k(d), at: '2020-01-01T00:00:00Z' })).error, /passed/)
assert.ok((await ask({ action: 'later', id, ...k(d), at: soon })).ok); assert.ok((await ask({ action: 'later', id, ...k(d), at: soon })).had)
let w = (await ask({ action: 'waiting' })).waiting; assert.equal(w.length, 1); assert.equal(w[0].subject, 'Αργότερα'); assert.deepEqual(w[0].to, ['maria@test.example'])
assert.equal((await ask({ action: 'waiting' }, 'maria')).waiting.length, 0); assert.equal((await ask({ action: 'cancel', id }, 'maria')).cancelled, false)
await tick(); const before = (await all('INBOX', 'maria')).length
const past = { send_at: new Date(Date.now() - 1000).toISOString() }
await tables([['roarmail_later', id, past]]); await Promise.all([tick(), tick()])
assert.equal((await all('INBOX', 'maria')).length, before + 1); assert.equal((await tables()).roarmail_later[0].status, 'sent'); assert.equal((await ask({ action: 'cancel', id })).cancelled, false)
await tick(); assert.equal((await all('INBOX', 'maria')).length, before + 1); ok('later')

// taken back: the draft stays; changed or gone: not sent, and they hear of it
const wait = async (text) => { const x = await ask({ action: 'draft', account: 'a1', to, subject: text, text }); const i = randomUUID(); assert.ok((await ask({ action: 'later', id: i, ...k(x), at: soon })).ok); return [i, x] }
const [c1, x1] = await wait('cancel'); assert.equal((await ask({ action: 'cancel', id: c1 })).cancelled, true); assert.ok((await all('Drafts')).some((m) => m.uid === x1.uid))
const [c2, x2] = await wait('gone'); await box(async (c) => { await c.mailboxOpen('Drafts'); await c.messageDelete(String(x2.uid), { uid: true }) })
await tables([['roarmail_later', c2, past]]); await tick()
let t = await tables(); assert.equal(t.roarmail_later.find((r) => r.id === c2).status, 'failed'); assert.equal(t.roar_messages.length, 1); assert.equal(t.roar_messages[0].room_id, 'saved-room'); assert.equal(t.roar_reminders.length, 1); assert.ok(!/gone/.test(t.roar_messages[0].body)); console.log(t.roar_messages[0].body)
// a run that stopped half way: never tried again
const [c3] = await wait('stuck'); await tables([['roarmail_later', c3, { ...past, status: 'sending', taken_at: new Date(Date.now() - 11 * 60e3).toISOString() }]]); await tick()
t = await tables(); assert.equal(t.roarmail_later.find((r) => r.id === c3).status, 'failed'); assert.equal((await all('INBOX', 'maria')).length, before + 1)
// the sending server away: said when it is scheduled; at its time it is tried again, the draft untouched
const [c4, x4] = await wait('away'); const dead = { ...k(x4), account: 'dead' }
assert.match((await ask({ action: 'send', ...dead })).error, /Nothing was sent.*can not reach localhost/)
assert.match((await ask({ action: 'later', id: randomUUID(), ...dead, at: soon })).error, /not scheduled.*can not reach/)
await tables([['roarmail_later', c4, { ...past, account_id: 'dead' }]]); await tick()
t = (await tables()).roarmail_later.find((r) => r.id === c4); assert.equal(t.status, 'waiting'); assert.equal(t.tries, 1); assert.ok(t.try_at > new Date().toISOString()); assert.ok((await all('Drafts')).some((m) => m.uid === x4.uid))
ok('waits, failures'); console.log('roarmail-draft: all good')

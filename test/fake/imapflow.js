// a mail server in memory: folders of mails with UIDs, one per user name. `SERVERS` is what the tests look into.
const { EventEmitter } = require('events')
const SERVERS = (globalThis.MAIL_SERVERS ||= new Map())
const USE = { INBOX: '\\Inbox', Sent: '\\Sent', Drafts: '\\Drafts', Trash: '\\Trash', Junk: '\\Junk', Archive: '\\Archive' }
function serverOf(user) {
  if (!SERVERS.has(user)) SERVERS.set(user, { refuse: false, boxes: new Map(Object.keys(USE).map((k) => [k, { next: 1, mails: [] }])) })
  return SERVERS.get(user)
}
const head = (raw, name) => (raw.match(new RegExp(`^${name}:\\s*(.*(?:\\r?\\n[ \\t].*)*)`, 'im'))?.[1] || '').replace(/\r?\n\s+/g, ' ').trim()
const people = (v) => v.split(/,(?![^<]*>)/).map((x) => x.trim()).filter(Boolean).map((x) => { const m = x.match(/^(.*?)<([^>]+)>$/); return { name: (m ? m[1] : '').replace(/"/g, '').trim(), address: m ? m[2] : x } })
function put(box, raw, flags = []) { const text = String(raw); const m = { uid: box.next++, raw: text, flags: new Set(flags), date: new Date(head(text, 'date') || Date.now()) }; box.mails.push(m); return m }
class ImapFlow extends EventEmitter {
  constructor(o) { super(); this.server = serverOf(o.auth.user); (this.server.lines ||= []).push(this); this.usable = true; this.namespace = { prefix: '' } }
  async connect() {} async logout() { this.usable = false } close() { this.usable = false } async noop() { if (this.dead) await new Promise(() => {}); if (this.mailbox) this.mailbox.exists = this.box.mails.length } async idle() { return true }
  async list() { return [...this.server.boxes.keys()].map((p) => ({ path: p, name: p, delimiter: '/', specialUse: USE[p], flags: new Set(), listed: true })) }
  async status(p) { const b = this.server.boxes.get(p); return { messages: b.mails.length, unseen: b.mails.filter((m) => !m.flags.has('\\Seen')).length, uidNext: b.next } }
  async getMailboxLock(p, anew) { if (this.dead) await new Promise(() => {}); if (this.server.fail > 0) { this.server.fail--; throw new Error('Connection not available') } const b = this.server.boxes.get(p); if (!b) throw new Error('no such mailbox'); 
    // as the real library: a folder already open is not opened anew, and its uidNext stays what it was then
    if (this.box === b && this.mailbox?.path === p && !anew) return { release() {} }
    this.box = b; this.mailbox = { path: p, exists: b.mails.length, uidValidity: 1n, uidNext: b.next }; return { release() {} } }
  async mailboxOpen(p) { await this.getMailboxLock(p, true); return this.mailbox }
  pick(range) {
    const parts = Array.isArray(range) ? range.map(String) : String(range).split(',')
    return this.box.mails.filter((m) => parts.some((q) => { const [a, b] = q.split(':'); return b === undefined ? m.uid === +a : m.uid >= +a && (b === '*' || m.uid <= +b) }))
  }
  async search(q) { return (q.uid ? this.pick(q.uid) : this.box.mails).map((m) => m.uid) }
  view(m) {
    return { uid: m.uid, flags: m.flags, internalDate: m.date, size: m.raw.length, source: Buffer.from(m.raw), headers: Buffer.from(m.raw.split(/\r?\n\r?\n/)[0]), bodyStructure: { type: 'text/plain' },
      envelope: { messageId: head(m.raw, 'message-id'), inReplyTo: head(m.raw, 'in-reply-to'), subject: head(m.raw, 'subject'), date: m.date, from: people(head(m.raw, 'from')), to: people(head(m.raw, 'to')), cc: people(head(m.raw, 'cc')), replyTo: [] } }
  }
  async *fetch(range) { for (const m of this.pick(range)) yield this.view(m) }
  async fetchOne(uid) { const m = this.pick(uid)[0]; return m ? this.view(m) : false }
  async messageFlagsAdd(r, f) { for (const m of this.pick(r)) f.forEach((x) => m.flags.add(x)); return true }
  async messageFlagsRemove(r, f) { for (const m of this.pick(r)) f.forEach((x) => m.flags.delete(x)); return true }
  async messageDelete(r) { if (this.server.refuse) return false; const out = new Set(this.pick(r)); this.box.mails = this.box.mails.filter((m) => !out.has(m)); return true }
  async messageMove(r, to) { if (this.server.refuse) return false; const out = this.pick(r); for (const m of out) put(this.server.boxes.get(to), m.raw, [...m.flags]); this.box.mails = this.box.mails.filter((m) => !out.includes(m)); return {} }
  async append(p, raw, flags) { const m = put(this.server.boxes.get(p), raw, flags); return { uid: m.uid } }
  async mailboxCreate(p) { this.server.boxes.set(p, { next: 1, mails: [] }); return { path: p } }
}
module.exports = { ImapFlow, SERVERS, serverOf, put }

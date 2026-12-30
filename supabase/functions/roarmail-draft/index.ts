// Drafts with files, forwards and mail that waits for its time, for the Roar connector (Alex, 30 Dec 2026: "make it do
// them all"). Beside roarmail-cloud, which RoarMe's own mail runs on and which stays as it is: the same accounts, the same
// Vault. A draft is kept in the account's own Drafts and is sent only if it still says what was shown, its files too.
// Mail that waits is that same draft in Drafts: roarmail_later (supabase/roarmail-later.sql) holds only where it is, its
// print and the time, nothing of what it says. `open` gives what a file of a mail or a chat says (open.ts).
// `archived` reads a mail of the Mail Archive (roarmail_archive, kept in the owner's pCloud) and nothing here changes it:
// Alex, 30 Dec 2026, "whenever I ask for a mail, look in the archive too". verify_jwt off: the function checks the sign-in, or pg_cron's secret, itself.
// Deployed as one line, so that it is exactly what is here: import 'https://raw.githubusercontent.com/<repo>/<commit>/<this file>'
import { createClient } from 'npm:@supabase/supabase-js@2.45.4'
import { ImapFlow } from 'npm:imapflow@2.5.8'
import PostalMime from 'npm:postal-mime@2.4.4'
import nodemailer from 'npm:nodemailer@6.9.16'
import MailComposer from 'npm:nodemailer@6.9.16/lib/mail-composer/index.js'
import { encodeBase64 } from 'jsr:@std/encoding@1.0.10/base64'
import { openFile } from './open.ts'

const URL_ = Deno.env.get('SUPABASE_URL')!
const sb = createClient(URL_, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const str = (v: unknown, n = 300) => String(v ?? '').slice(0, n)
const no = (m: string) => Object.assign(new Error(m), { plain: true })
const MOST = 12e6 // all the files of a mail together
const MS_CLIENT = '1449effc-2b8b-443b-9523-e2f84dd6b677' // a public client, as in roarmail-cloud
const MS_SCOPE = 'offline_access openid email profile https://outlook.office.com/IMAP.AccessAsUser.All https://outlook.office.com/SMTP.Send'

const authFail = (e: any) => !!(e?.authenticationFailed || e?.auth || /auth|login|credentials|invalid/i.test(String(e?.responseText || e?.message || '')))
const say = (e: any) => e?.plain ? String(e.message).slice(0, 400) : authFail(e) ? 'The mail server did not take the password. Add this account again in RoarMe (or send it again from RoarMail).'
  : /timeout|ETIMEDOUT/i.test(String(e?.code || e?.message)) ? 'The mail server took too long to answer.'
  : String(e?.responseText || e?.message || e).slice(0, 200)

async function creds(user: string, account: string) {
  const { data: row } = await sb.from('roarmail_cloud').select('cfg, email').eq('user_id', user).eq('account_id', account).maybeSingle()
  const { data: secret } = row ? await sb.rpc('roarmail_cloud_secret', { p_user: user, p_account: account }) : { data: null }
  if (!row || !secret) throw Object.assign(no('This mail account is not in RoarMe any more.'), { missing: true })
  const cfg = row.cfg as any
  let cred: { pass?: string; access?: string } = { pass: secret }
  if (cfg.kind === 'microsoft') {
    const r = await fetch('https://login.microsoftonline.com/common/oauth2/v2.0/token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: MS_CLIENT, scope: MS_SCOPE, grant_type: 'refresh_token', refresh_token: secret }).toString(),
    })
    const j = await r.json().catch(() => ({}))
    if (!r.ok || !j.access_token) throw Object.assign(new Error('Microsoft sign-in expired.'), { auth: true })
    if (j.refresh_token && j.refresh_token !== secret) await sb.rpc('roarmail_cloud_put', { p_user: user, p_account: account, p_email: row.email, p_cfg: cfg, p_secret: j.refresh_token })
    cred = { access: j.access_token }
  }
  return { cfg, cred, email: row.email as string }
}
type Acc = Awaited<ReturnType<typeof creds>>

async function open({ cfg, cred }: Acc) {
  const c = new ImapFlow({
    host: cfg.imap_host, port: cfg.imap_port, secure: cfg.imap_tls === 'tls', doSTARTTLS: cfg.imap_tls === 'starttls' ? true : undefined,
    auth: cred.access ? { user: cfg.username, accessToken: cred.access } : { user: cfg.username, pass: cred.pass || '' },
    logger: false, emitLogs: false, tls: { servername: cfg.imap_host }, connectionTimeout: 15e3, greetingTimeout: 12e3, socketTimeout: 60e3,
  } as any)
  c.on('error', () => {})
  await c.connect()
  return c as any
}
const close = async (c: any) => { try { await c.logout() } catch { try { c.close() } catch { /* gone */ } } }
async function using<T>(acc: Acc, fn: (c: any) => Promise<T>) { const c = await open(acc); try { return await fn(c) } finally { await close(c) } }

async function foldersOf(c: any) {
  const l = (await c.list()).filter((f: any) => !(f.flags && (f.flags.has?.('\\Noselect') || f.flags.has?.('\\NonExistent'))))
  const of = (use: string, re: RegExp) => (l.find((f: any) => f.specialUse === use) || l.find((f: any) => re.test(f.path)))?.path as string | undefined
  return { drafts: of('\\Drafts', /draft/i) || 'Drafts', sent: of('\\Sent', /sent/i), trash: of('\\Trash', /trash|deleted/i) }
}
async function source(c: any, path: string, uid: number) {
  await c.mailboxOpen(path, { readOnly: true })
  const m = await c.fetchOne(String(uid), { uid: true, source: true, size: true }, { uid: true })
  if (!m?.source) throw no('This mail is not there any more.')
  return m.source as Uint8Array
}

/** a mail kept in the Mail Archive, whole, for its owner alone; the hub's roarmail-vault reads it from pCloud */
const VAULT = Deno.env.get('ARCHIVE_VAULT') || 'https://naibamqexcqnqhbbqafa.supabase.co/functions/v1/roarmail-vault'
async function kept(user: string, id: number) {
  const { data: row } = await sb.from('roarmail_archive').select('id, email, folder, vfolder, size, pc_fileid').eq('id', id || 0).eq('user_id', user).in('state', ['saved', 'deleted']).maybeSingle()
  if (!row?.pc_fileid) throw no('This mail is not in the archive.')
  if (Number(row.size) > 30e6) throw no('This mail is too big to open from here. The person can open it in the TML Hub, Mail Archive.')
  const { data: key } = await sb.rpc('roarmail_archive_key')
  const r = await fetch(`${VAULT}?action=get&fileid=${row.pc_fileid}`, { method: 'POST', headers: { 'x-archive-key': String(key || '') } })
  if (!r.ok) { await r.body?.cancel(); throw no('The archive did not answer. Try again in a moment.') }
  return { row, raw: new Uint8Array(await r.arrayBuffer()) }
}
const mailOf = async (user: string, m: any, acc?: Acc) => PostalMime.parse(m.archive ? (await kept(user, Number(m.archive))).raw
  : await using(acc || await creds(user, str(m.account, 80)), (c) => source(c, str(m.path, 500), Number(m.uid))))
async function archived(user: string, id: number) {
  const { row, raw } = await kept(user, id)
  const p: any = await PostalMime.parse(raw)
  return {
    account: row.email, folder: row.vfolder || row.folder, subject: p.subject || '', date: p.date || '', from: p.from, to: p.to || [], cc: p.cc || [], text: (p.text || '').trim() ? p.text : '', html: (p.text || '').trim() ? '' : String(p.html || '').slice(0, 2e6),
    files: (p.attachments || []).map((a: any, i: number) => ({ i, name: a.filename || 'attachment', mime: a.mimeType || '', size: bytesOf(a).length, inline: a.disposition === 'inline' && !!a.contentId })),
  }
}

const addr = (l: any) => (Array.isArray(l) ? l : []).slice(0, 100).map((a: any) => ({ name: str(a?.name, 200), address: str(a?.address, 320).trim() }))
  .filter((a: any) => /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(a.address))
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const hex = async (b: BufferSource) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map((x) => x.toString(16).padStart(2, '0')).join('')
const bytesOf = (a: any) => (typeof a.content === 'string' ? new TextEncoder().encode(a.content) : new Uint8Array(a.content || 0))
const attached = (a: any) => {
  const cid = a.contentId ? String(a.contentId).replace(/^<|>$/g, '') : undefined
  return { filename: a.filename || 'attachment', contentType: a.mimeType || 'application/octet-stream', content: bytesOf(a), ...(cid ? { cid, contentDisposition: a.disposition === 'attachment' ? 'attachment' : 'inline' } : {}) }
}
const build = (msg: any, keepBcc: boolean): Promise<Uint8Array> => new Promise((ok, bad) => {
  const mime = new MailComposer(msg).compile()
  mime.keepBcc = keepBcc // a draft remembers its Bcc; what is sent never carries it
  mime.build((e: any, m: any) => (e ? bad(e) : ok(m)))
})

/** what a draft says, and its print: another as soon as a word, a name or a byte of a file in it is changed */
async function readDraft(raw: Uint8Array) {
  const p: any = await PostalMime.parse(raw)
  const ads = (l: any) => (l || []).map((a: any) => ({ name: a.name || '', address: a.address || '' }))
  const body = (s: any) => String(s || '').replace(/\r\n/g, '\n').trimEnd()
  const files = (p.attachments || []).map(attached)
  const d = {
    fromName: p.from?.name || '', from: p.from?.address || '', to: ads(p.to), cc: ads(p.cc), bcc: ads(p.bcc), subject: p.subject || '',
    text: body(p.text), html: body(p.html), inReplyTo: p.inReplyTo || '', references: p.references || '',
    files: await Promise.all(files.map(async (f: any) => [f.filename, f.contentType, f.cid || '', f.content.byteLength, await hex(f.content)])),
  }
  return { ...d, attachments: files, msgid: p.messageId || '', print: await hex(new TextEncoder().encode(JSON.stringify(d))) }
}

async function nameOf(user: string, account: string) {
  const { data } = await sb.from('roarmail_sync').select('accounts:data->tables->accounts').eq('user_id', user).maybeSingle()
  return str(((data as any)?.accounts || []).find((x: any) => String(x.id) === account)?.display_name, 200)
}

/** a file of RoarMe, read as the person who asks, so only what they may read */
async function chatFile(token: string, path: string) {
  if (!/^[0-9a-f-]{36}\//.test(path) || path.split('/').some((x) => x === '.' || x === '..')) throw no('That is not a file of a chat.')
  const r = await fetch(`${URL_}/storage/v1/object/authenticated/roar-files/${path.split('/').map(encodeURIComponent).join('/')}`, { headers: { apikey: Deno.env.get('SUPABASE_ANON_KEY') || '', Authorization: `Bearer ${token}` } })
  if (!r.ok || Number(r.headers.get('content-length')) > MOST) { await r.body?.cancel(); throw no(r.ok ? 'The files are too big together (12 MB at most).' : 'A file is not there any more.') }
  return new Uint8Array(await r.arrayBuffer())
}

/** one file of a mail; a name given has to be its name still */
function partOf(p: any, ref: any) {
  const a = (p.attachments || [])[Number(ref.i) || 0]
  if (!a || (ref.name && (a.filename || '') !== ref.name && a.filename)) throw no('A file is not in its mail any more.')
  return a
}
async function bytesFor(user: string, token: string, b: any) {
  const f = b.file || {}
  let name = str(f.name, 200), type = str(f.type, 120), bytes: Uint8Array
  if (f.mail) {
    const a = partOf(await mailOf(user, f.mail), f.mail)
    name = a.filename || name || 'attachment'; type = a.mimeType || type; bytes = bytesOf(a)
  } else bytes = await chatFile(token, str(f.chat, 600))
  if (bytes.length > 25e6) throw no('This file is too big to open from here.')
  return { name, type, bytes }
}
async function openOne(user: string, token: string, b: any) {
  const { name, type, bytes } = await bytesFor(user, token, b)
  const r = await openFile(name, type, bytes, Math.max(1, Math.floor(Number(b.start)) || 1))
  return { name, size: bytes.length, ...r, pictures: r.pictures?.map((p: any) => ({ type: p.type, data: encodeBase64(p.data) })) }
}

async function saveDraft(user: string, token: string, b: any) {
  const account = str(b.account, 80)
  const acc = await creds(user, account)
  const to = addr(b.to), cc = addr(b.cc), bcc = addr(b.bcc)
  const wanted = [b.to, b.cc, b.bcc].reduce((n, l) => n + (Array.isArray(l) ? l.length : 0), 0)
  if (to.length + cc.length + bcc.length !== wanted) throw no('One of these is not a mail address.')
  let text = str(b.text, 500000), html = `<div>${esc(text).replace(/\n/g, '<br>')}</div>`, subject = str(b.subject, 900)
  const attachments: any[] = []
  let forwarded: any
  // each other mail is read once, whichever account it is in
  const seen = new Map<string, any>()
  const mailAt = async (m: any) => {
    const k = JSON.stringify([Number(m.archive) || 0, str(m.account, 80), str(m.path, 500), Number(m.uid)])
    if (!seen.has(k)) seen.set(k, await mailOf(user, m, m.account === account ? acc : undefined))
    return seen.get(k)
  }
  if (b.forward?.uid || b.forward?.archive) {
    const p = await mailAt(b.forward)
    const one = (a: any) => (a ? (a.name ? `${a.name} <${a.address}>` : a.address || '') : '')
    const head = [['From', one(p.from)], ['Date', p.date ? new Date(p.date).toUTCString() : ''], ['Subject', p.subject || ''], ['To', (p.to || []).map(one).join(', ')], ['Cc', (p.cc || []).map(one).join(', ')]].filter(([, v]) => v)
    const strip = String(p.html || '').replace(/<style[\s\S]*?<\/style>|<head[\s\S]*?<\/head>/gi, ' ').replace(/<br\s*\/?>|<\/p>|<\/div>|<\/tr>/gi, '\n').replace(/<[^>]+>/g, ' ')
    const line = '---------- Forwarded message ----------'
    text += `\n\n${line}\n${head.map(([k, v]) => `${k}: ${v}`).join('\n')}\n\n${p.text || strip}`
    html += `<br><div>${line}<br>${head.map(([k, v]) => `<b>${k}:</b> ${esc(v)}`).join('<br>')}</div><br><div>${String(p.html || '').replace(/<script[\s\S]*?<\/script>/gi, '') || esc(p.text || '').replace(/\n/g, '<br>')}</div>`
    if (!subject) subject = /^(fwd?|πρθ):/i.test(p.subject || '') ? p.subject : `Fwd: ${p.subject || ''}`
    attachments.push(...(p.attachments || []).map(attached))
    forwarded = { from: one(p.from), subject: p.subject || '', date: p.date || '' }
  }
  for (const f of (Array.isArray(b.files) ? b.files : []).slice(0, 10)) {
    if (f?.mail) {
      const a = partOf(await mailAt(f.mail), f.mail)
      attachments.push({ filename: str(a.filename, 200) || 'attachment', contentType: a.mimeType || 'application/octet-stream', content: bytesOf(a) })
    } else attachments.push({ filename: str(f?.name, 200) || 'file', contentType: str(f?.type, 120) || 'application/octet-stream', content: await chatFile(token, str(f?.chat, 600)) })
    if (attachments.reduce((n, a) => n + a.content.byteLength, 0) > MOST) break
  }
  if (attachments.reduce((n, a) => n + a.content.byteLength, 0) > MOST) throw no('The files are too big together (12 MB at most). Send them with RoarTransfer.')
  const fromName = await nameOf(user, account).catch(() => '')
  const raw = await build({
    from: fromName ? { name: fromName, address: acc.email } : acc.email, to, cc, bcc, subject, text, html: html.slice(0, 2e6), attachments,
    inReplyTo: str(b.inReplyTo, 900) || undefined, references: str(b.references, 4000) || undefined,
  }, true)
  const d = await readDraft(raw)
  return await using(acc, async (c) => {
    const box = await foldersOf(c)
    let uid = Number((await c.append(box.drafts, raw, ['\\Draft', '\\Seen']))?.uid) || 0
    if (!uid && d.msgid) {
      await c.mailboxOpen(box.drafts, { readOnly: true })
      uid = Number(((await c.search({ header: { 'message-id': d.msgid } }, { uid: true })) || []).pop()) || 0
    }
    const new_people: string[] = []
    if (box.sent) {
      try {
        await c.mailboxOpen(box.sent, { readOnly: true })
        for (const a of [...to, ...cc, ...bcc].slice(0, 20)) if (!(await c.search({ or: [{ to: a.address }, { cc: a.address }] }, { uid: true }))?.length) new_people.push(a.address)
      } catch { /* a nicety */ }
    }
    return {
      ok: true, path: box.drafts, uid, print: d.print, subject: d.subject, from_shown: fromName ? `${fromName} <${acc.email}>` : acc.email, new_people, forwarded,
      files: d.attachments.filter((f: any) => f.contentDisposition !== 'inline').map((f: any) => ({ name: f.filename, size: f.content.byteLength })),
    }
  })
}

/** the draft as it is now, if it is the one that was shown */
async function shown(c: any, acc: Acc, path: string, uid: number, print: string) {
  await c.mailboxOpen(path)
  const m = await c.fetchOne(String(uid), { uid: true, source: true, flags: true }, { uid: true })
  if (!m?.source || m.flags?.has('\\Deleted')) throw no('Nothing was sent now: the draft is not in Drafts any more. It was sent already, moved or deleted. Look in Sent first.')
  const d = await readDraft(m.source)
  if (d.print !== print || d.from.toLowerCase() !== acc.email.toLowerCase()) throw no('Nothing was sent: the draft was changed after it was shown. Draft it again and show it again.')
  return { raw: m.source as Uint8Array, d }
}
const known = (b: any) => {
  const k = { account: str(b.account, 80), path: str(b.path, 500), uid: Number(b.uid), print: str(b.print, 64) }
  if (!k.account || !k.path || !k.uid || !/^[0-9a-f]{64}$/.test(k.print)) throw no('Nothing was sent: this draft is not known.')
  return k
}

const smtp = (cfg: any) => cfg.smtp_host || cfg.imap_host.replace(/^imap\./, 'smtp.')
function door({ cfg, cred }: Acc) {
  const host = smtp(cfg), port = !cfg.smtp_port || cfg.smtp_port === 587 || cfg.smtp_port === 25 ? 465 : cfg.smtp_port // Supabase closes 25 and 587
  return nodemailer.createTransport({
    host, port, secure: port === 465 || cfg.smtp_tls === 'tls', requireTLS: port !== 465 && cfg.smtp_tls !== 'tls', connectionTimeout: 15e3, greetingTimeout: 12e3, socketTimeout: 60e3,
    auth: cred.access ? { type: 'OAuth2', user: cfg.username, accessToken: cred.access } : { user: cfg.username, pass: cred.pass }, tls: { servername: host },
  } as any)
}
const cant = (e: any, acc?: Acc) => (acc && /ETIMEDOUT|ECONNREFUSED|timeout/i.test(`${e?.code} ${e?.message}`) ? `The cloud can not reach ${smtp(acc.cfg)} to send for ${acc.email}: this one goes from RoarMail on the computer.` : say(e))
const FOREIGN_SENT = /(^|\.)(gmail\.com|googlemail\.com|office365\.com|outlook\.com|hotmail\.com|live\.com)$/
// taken out of Drafts before it is sent, so that one yes never sends twice; what can not be sent goes back there
async function sendDraft(user: string, b: any) {
  const k = known(b)
  let acc: Acc | undefined, c: any
  let tr: any
  // nothing has been touched until here: whoever waits may try again. Both servers answer before the draft leaves Drafts
  try { acc = await creds(user, k.account); tr = door(acc); await tr.verify(); c = await open(acc) } catch (e: any) { throw Object.assign(no(`Nothing was sent, the draft is still in Drafts. ${cant(e, acc)}`), { early: !authFail(e) && !e?.missing }) }
  let raw: Uint8Array, d: any, box: any
  try {
    box = await foldersOf(c)
    ;({ raw, d } = await shown(c, acc, k.path, k.uid, k.print))
    const move = box.trash && box.trash !== k.path
    const gone = move ? await c.messageMove(String(k.uid), box.trash, { uid: true }) : await c.messageDelete(String(k.uid), { uid: true })
    // two at once: only the one that really moved it goes on
    if (!gone || (move && c.capabilities?.has('UIDPLUS') && !gone.uidMap?.size)) throw no('Nothing was sent: the draft could not be taken out of Drafts.')
  } finally { await close(c) }
  const { email } = acc as Acc
  let out: Uint8Array
  try {
    out = await build({ from: d.fromName ? { name: d.fromName, address: email } : email, to: d.to, cc: d.cc, subject: d.subject, text: d.text, html: d.html || undefined, attachments: d.attachments, inReplyTo: d.inReplyTo || undefined, references: d.references || undefined }, false)
    await tr.sendMail({ envelope: { from: email, to: [...d.to, ...d.cc, ...d.bcc].map((a: any) => a.address) }, raw: out as any })
  } catch (e: any) {
    const back = await using(acc, (x) => x.append(k.path, raw, ['\\Draft', '\\Seen'])).then((r) => !!r, () => false)
    throw no(`The mail was not confirmed as sent: ${authFail(e) ? 'the mail server did not take the password' : str(e?.message || e, 110)}. ${back ? 'It is back in Drafts.' : 'It is in Trash.'} Look in Sent first.`)
  }
  // sent: the rest are niceties. Gmail and Outlook keep their own copy
  await using(acc, async (x) => {
    if (box.sent && !FOREIGN_SENT.test(smtp(acc.cfg))) await x.append(box.sent, out, ['\\Seen']).catch(() => {})
    if (b.replyOf?.path && b.replyOf?.uid) { await x.mailboxOpen(str(b.replyOf.path, 500)); await x.messageFlagsAdd(String(Number(b.replyOf.uid)), ['\\Answered'], { uid: true }) }
  }).catch(() => {})
  return { ok: true, to: d.to, cc: d.cc, bcc: d.bcc, subject: d.subject, files: d.attachments.filter((f: any) => f.contentDisposition !== 'inline').map((f: any) => f.filename) }
}

// ---- mail that waits ---------------------------------------------------------------------------------------------------
async function later(user: string, b: any) {
  const k = known(b), id = str(b.id, 36), at = new Date(String(b.at))
  if (!/^[0-9a-f-]{36}$/.test(id) || Number.isNaN(at.getTime())) throw no('Say when it goes.')
  const mine = () => sb.from('roarmail_later').select('id, send_at, status').eq('id', id).eq('user_id', user).maybeSingle()
  const had = (await mine()).data
  if (had) return { ok: true, had: true, at: had.send_at, status: had.status }
  if (at.getTime() < Date.now() + 5000) throw no('Its time has passed, so it was not scheduled. It waits in Drafts.')
  const { count } = await sb.from('roarmail_later').select('id', { count: 'exact', head: true }).eq('user_id', user).eq('status', 'waiting')
  if ((count || 0) >= 100) throw no('100 mails wait already.')
  const acc = await creds(user, k.account)
  await using(acc, (c) => shown(c, acc, k.path, k.uid, k.print))
  // an account that can not send from here is known now, not at its time
  await door(acc).verify().catch((e: any) => { throw no(`It was not scheduled, it waits in Drafts. ${cant(e, acc)}`) })
  const { error } = await sb.from('roarmail_later').insert({
    id, user_id: user, account_id: k.account, path: k.path, uid: k.uid, print: k.print, send_at: at.toISOString(),
    reply_path: b.replyOf?.uid ? str(b.replyOf.path, 500) : null, reply_uid: Number(b.replyOf?.uid) || null,
  })
  if (error && error.code !== '23505') throw no('RoarMe could not keep it. It waits in Drafts, not scheduled.')
  return { ok: true, at: at.toISOString() }
}
async function waiting(user: string) {
  const { data } = await sb.from('roarmail_later').select('id, account_id, path, uid, send_at, status, error').eq('user_id', user).neq('status', 'sent').order('send_at').limit(100)
  const rows = data || [], out: any[] = []
  for (const account of new Set(rows.map((r) => r.account_id))) {
    const of = rows.filter((r) => r.account_id === account)
    let acc: Acc | undefined
    const heads = new Map<string, any>()
    try {
      acc = await creds(user, account)
      await using(acc, async (c) => {
        for (const path of new Set(of.map((r) => r.path))) {
          await c.mailboxOpen(path, { readOnly: true })
          for await (const m of c.fetch(of.filter((r) => r.path === path).map((r) => r.uid).join(','), { uid: true, envelope: true }, { uid: true })) heads.set(`${path}|${m.uid}`, m.envelope)
        }
      })
    } catch { /* the times are said all the same */ }
    for (const r of of) {
      const e = heads.get(`${r.path}|${r.uid}`)
      out.push({ id: r.id, account: acc?.email || account, goes_at: r.send_at, status: r.status, error: r.error || undefined, subject: e?.subject, to: e?.to?.map((a: any) => a.address) })
    }
  }
  return { waiting: out.sort((a, b) => String(a.goes_at).localeCompare(String(b.goes_at))) }
}
/** the person hears of a mail that did not go: a line in their own Saved Messages, and a reminder on it, which rings */
async function tellThem(user: string, email: string, at: string, why: string) {
  const { data: room } = await sb.from('roar_rooms').select('id').eq('direct_key', `saved:${user}`).maybeSingle()
  if (!room) return
  const when = new Date(at).toLocaleString('el-GR', { timeZone: 'Europe/Athens', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' })
  const { data: m } = await sb.from('roar_messages').insert({ room_id: room.id, user_id: user, kind: 'text', body: `⚠️ Το mail που ήταν να φύγει ${when} από το ${email} δεν έφυγε.\n${why}`, file: { scheduled: true } }).select('id').single()
  if (m) await sb.from('roar_reminders').insert({ user_id: user, room_id: room.id, message_id: m.id, remind_at: new Date().toISOString() })
}
// why, in the words of a person
const greek = (e: any) => { const m = say(e); return /not in Drafts any more/.test(m) ? 'Το πρόχειρο δεν είναι πια στα Πρόχειρα: στάλθηκε ήδη, μετακινήθηκε ή σβήστηκε.' : /was changed after/.test(m) ? 'Το πρόχειρο άλλαξε από τότε που το είδες, οπότε δεν στάλθηκε. Είναι στα Πρόχειρα.' : /password/.test(m) ? 'Ο λογαριασμός δεν δέχεται τον κωδικό.' : m }
async function cron() {
  const end = Date.now() + 60e3
  // one that was being sent when the function stopped: nobody knows, so it is never tried again by itself
  const { data: lost } = await sb.from('roarmail_later').update({ status: 'failed', error: 'It is not known whether it went. Look in Sent.' })
    .eq('status', 'sending').lt('taken_at', new Date(Date.now() - 10 * 60e3).toISOString()).select('user_id, account_id, send_at')
  const emailOf = async (r: any) => (await sb.from('roarmail_cloud').select('email').eq('user_id', r.user_id).eq('account_id', r.account_id).maybeSingle()).data?.email || 'λογαριασμό σου'
  for (const r of lost || []) await tellThem(r.user_id, await emailOf(r), r.send_at, 'Δεν είναι σίγουρο αν έφυγε. Δες πρώτα στα Sent.')
  let n = 0
  while (Date.now() < end) {
    const { data: due } = await sb.from('roarmail_later').select('*').eq('status', 'waiting').lte('send_at', new Date().toISOString()).lte('try_at', new Date().toISOString()).order('send_at').limit(1)
    const r = due?.[0]
    if (!r) break
    const { data: took } = await sb.from('roarmail_later').update({ status: 'sending', taken_at: new Date().toISOString() }).eq('id', r.id).eq('status', 'waiting').select('id')
    if (!took?.length) continue // another run has it
    const set = (v: any) => sb.from('roarmail_later').update(v).eq('id', r.id)
    try {
      const { data: bad } = await sb.from('roar_suspended').select('user_id').eq('user_id', r.user_id).maybeSingle()
      if (bad) throw no('This account is suspended.')
      await sendDraft(r.user_id, { account: r.account_id, path: r.path, uid: r.uid, print: r.print, replyOf: r.reply_uid ? { path: r.reply_path, uid: r.reply_uid } : undefined })
      await set({ status: 'sent' }); n++
    } catch (e: any) {
      if (e?.early && r.tries < 5) { await set({ status: 'waiting', tries: r.tries + 1, try_at: new Date(Date.now() + 2 ** r.tries * 60e3).toISOString() }); continue }
      await set({ status: 'failed', error: say(e) })
      await tellThem(r.user_id, await emailOf(r), r.send_at, `Λόγος: ${greek(e)}`).catch(() => {})
    }
  }
  return { ok: true, sent: n }
}

/** signed in all the way (roar_aal_ok), as roarmail-cloud asks it. No answer counts as no */
async function through(token: string) {
  try {
    const r = await fetch(`${URL_}/rest/v1/rpc/roar_aal_ok`, { method: 'POST', body: '{}', headers: { apikey: Deno.env.get('SUPABASE_ANON_KEY') || '', Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } })
    return r.ok && (await r.json()) === true
  } catch { return false }
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return reply({ error: 'POST only' }, 405)
  const key = req.headers.get('x-roar-cron') || ''
  if (key) {
    if ((await sb.rpc('roar_cron_ok', { s: key })).data !== true) return reply({ error: 'Not allowed' }, 401)
    return reply(await cron())
  }
  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '')
  const [{ data: au }, ok] = await Promise.all([sb.auth.getUser(token), through(token)])
  const user = au?.user?.id
  if (!user || !ok) return reply({ error: 'Sign in first' }, 401)
  let b: any = {}
  try { b = await req.json() } catch { return reply({ error: 'Bad request' }, 400) }
  try {
    if (b.action === 'open') return reply(await openOne(user, token, b))
    if (b.action === 'archived') return reply(await archived(user, Number(b.id)))
    if (b.action === 'file') {
      const { name, type, bytes } = await bytesFor(user, token, b)
      return new Response(bytes as BodyInit, { headers: { 'Content-Type': /^[\w.+-]+\/[\w.+-]+$/.test(type) ? type : 'application/octet-stream', 'X-File-Name': encodeURIComponent(name) } })
    }
    if (b.action === 'draft') return reply(await saveDraft(user, token, b))
    if (b.action === 'send') return reply(await sendDraft(user, b))
    if (b.action === 'later') return reply(await later(user, b))
    if (b.action === 'waiting') return reply(await waiting(user))
    if (b.action === 'cancel') {
      // only one that still waits, or did not go; the draft stays in Drafts
      const { data } = await sb.from('roarmail_later').delete().eq('id', str(b.id, 36)).eq('user_id', user).in('status', ['waiting', 'failed']).select('send_at, status')
      return reply({ ok: true, cancelled: !!data?.length, was_for: data?.[0]?.send_at })
    }
    return reply({ error: 'Unknown action' }, 400)
  } catch (e: any) {
    if (e?.missing) return reply({ error: 'missing' }, 404)
    return reply({ error: say(e) }, 502)
  }
})

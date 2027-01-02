// The whole road with a stand-in RoarMe: a client registers, the person signs in (and with two steps), the code
// becomes tokens (PKCE), MCP answers initialize, tools/list and tools/call, a refresh gives new tokens, and what must
// be refused is refused. Run: node connector/test/test.mjs
import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import worker from '../src/index.js'

const sched = [], polls = [], stored = [], made = [], projects = []
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000002800000016008060000', 'hex')
let mailBytes = PNG, noStore = false
const env = {
  WORDS: { fetch: async (u, o) => { calls.push({ url: u, body: { bytes: o.body.byteLength }, auth: o.headers.Authorization }); return new Response(JSON.stringify({ text: 'Θα αργήσω δέκα λεπτά.' })) } },
  CONNECTOR_KEY: 'test-key-123', SUPABASE_URL: 'https://sb.test', SUPABASE_KEY: 'pk' }
const calls = []
let mfa = false
const refreshSays = [] // what the next refreshes answer, before they go well again
let locked = false, refuse = false, lose = false, waits = true
const sentRows = []
const A1 = `h.${Buffer.from(JSON.stringify({ sub: 'aaaaaaaa-0000-0000-0000-000000000001' })).toString('base64url')}.s`
globalThis.fetch = async (u, o = {}) => {
  const url = String(u), body = typeof o.body === 'string' ? JSON.parse(o.body) : {}
  const M = o.method || 'GET'
  calls.push({ url, body, auth: o.headers?.Authorization })
  const r = (x, s = 200) => new Response(JSON.stringify(x), { status: s, headers: { 'Content-Type': 'application/json' } })
  if (url.includes('grant_type=password')) return body.password === 'right' ? r({ access_token: A1, refresh_token: 'R1', expires_in: 3600, user: { email: body.email } }) : r({ msg: 'Invalid login' }, 400)
  if (url.includes('grant_type=refresh_token')) return body.refresh_token === 'R1' || body.refresh_token === 'R2' ? (refreshSays.length ? r(...refreshSays.shift()) : r({ access_token: 'A2', refresh_token: 'R2', expires_in: 3600 })) : r({}, 400)
  if (url.endsWith('/auth/v1/user')) return r({ factors: mfa ? [{ id: 'F1', status: 'verified', factor_type: 'totp' }] : [] })
  if (url.endsWith('/challenge')) return r({ id: 'C1' })
  if (url.endsWith('/verify')) return body.code === '123456' ? r({ access_token: 'A3', refresh_token: 'R3', expires_in: 3600 }) : r({}, 400)
  if (url.endsWith('/functions/v1/roarmail-cloud')) {
    if (body.action === 'state') return r({ accounts: [{ account_id: 'a1', email: 'alex@example.com', status: 'ok' }] })
    if (body.action === 'counts') return r({ counts: { 'a1|INBOX': { unseen: 3, messages: 10 } } })
    if (body.action === 'folders') return r({ folders: [{ path: 'INBOX', role: 'inbox' }, { path: 'Drafts', role: 'drafts' }, { path: 'Junk', role: 'spam' }] })
    if (body.action === 'list') return r({ items: [{ account: 'a1', path: 'INBOX', uid: 7, date: '2026-12-04', from: { name: 'Maria', address: 'm@x.gr' }, to: [], subject: 'Friday', seen: false, snippet: 'hi' }], totals: { 'a1|INBOX': 1 } })
    if (body.action === 'get') return r({ uid: 7, subject: 'Friday', from: { name: 'Maria', address: 'm@x.gr' }, to: [{ address: 'alex@example.com' }], cc: [], replyTo: [], html: '<p>See you</p>', text: '', files: body.uid === 8 ? [{ i: 0, name: 'Τιμολόγιο.png', mime: 'image/png', size: 28 }, { i: 1, name: 'terms.pdf', mime: 'application/octet-stream', size: 28 }] : [], msgid: '<id7@x>' })
    if (body.action === 'draft') return r({ ok: true, path: 'Drafts', ...(body.check ? { uid: 9, print: 'f'.repeat(64), new_people: ['m@x.gr'] } : {}) })
    if (body.action === 'sendDraft') return r({ ok: true, to: [{ address: 'm@x.gr' }], cc: [], bcc: [], subject: 'Re: Friday' })
    if (body.action === 'file') return new Response(mailBytes, { headers: { 'X-File-Name': 'x' } })
    if (body.action === 'bulk') return r({ ok: true })
  }
  if (url.endsWith('/functions/v1/roarmail-draft')) {
    if (body.action === 'draft') return r({ ok: true, path: 'Drafts', uid: 9, print: 'f'.repeat(64), subject: body.subject || 'Fwd: Friday', new_people: ['m@x.gr'], files: (body.files || []).map((f) => ({ name: f.name, size: 2500 })) })
    if (body.action === 'send') return r({ ok: true, to: [{ address: 'm@x.gr' }], cc: [], bcc: [], subject: 'Re: Friday', files: [] })
    if (body.action === 'archived') return r({ account: 'old@x.gr', folder: 'INBOX', subject: 'Παλιό', from: { address: 'k@x.gr' }, to: [], cc: [], text: 'Τα λέμε', files: [{ i: 0, name: 'logo.png', size: 4, inline: true }, { i: 1, name: 'deal.pdf', mime: 'application/pdf', size: 28 }] })
    if (body.action === 'file') return new Response(mailBytes, { headers: { 'X-File-Name': 'x' } })
    if (body.action === 'later') return r({ ok: true, at: body.at })
    if (body.action === 'waiting') return r({ waiting: [{ id: 'w1', subject: 'Later' }] })
    if (body.action === 'cancel') return r({ ok: true, cancelled: body.id === 'w1', was_for: 'x' })
    if (body.action === 'open') return r(body.file.chat ? { name: 'p.png', size: 9, pictures: [{ type: 'image/png', data: 'AAAA' }] } : { name: body.file.name, size: 9, text: 'Σύνολο 500 €' })
  }
  if (url.includes('/storage/v1/object/')) {
    if (url.includes('/authenticated/')) return new Response(new Uint8Array(50))
    if (noStore) return r({ message: 'storage is away' }, 500)
    const to = url.endsWith('/copy') ? body.destinationKey : url.split('/roar-files/')[1]
    if (stored.includes(to)) return r({ statusCode: '409', message: 'The resource already exists' }, 400)
    stored.push(to); return r({})
  }
  if (url.includes('/rest/v1/roar_scheduled')) {
    if (M === 'POST') { sched.push(body); return r([body], 201) }
    if (M === 'DELETE') return r(sched.splice(0, sched.length))
    return r(sched.filter((x) => !url.includes('&id=eq.') || url.endsWith(x.id)))
  }
  if (url.endsWith('/rpc/tml_fold')) return r({ 'Γύρισμα': 'girisma' }[body.t] || body.t.toLowerCase())
  if (url.includes('/rest/v1/roarmail_archive')) return r([1, 2, 3].map((id) => ({ id, email: 'old@x.gr', folder: 'INBOX', subject: `Παλιό ${id}`, from_name: 'K', from_addr: 'k@x.gr', sent_at: '2019-05-01' })))
  if (url.includes('/rest/v1/roar_polls')) { if (M === 'POST') { polls.push(body); return r([body], 201) } return r(polls) }
  if (url.endsWith('/rpc/roar_poll_state')) return r({ poll: { room_id: polls[0].room_id, question: polls[0].question, options: polls[0].options }, counts: { o1: 1 }, voters_total: 1, voters: { o1: ['bbbbbbbb-0000-0000-0000-000000000002'] } })
  if (url.endsWith('/rpc/roar_create_group')) { const room_id = `33333333-3333-3333-3333-33333333333${made.length}`; made.push({ room_id, kind: 'group', title: body.group_title, role: 'admin', members: ['aaaaaaaa-0000-0000-0000-000000000001', ...body.people] }); return r(room_id) }
  if (url.includes('/rest/v1/roar_pro_projects') && M === 'POST') { projects.push(body); return r([body], 201) }
  if (url.includes('/rest/v1/roar_messages') && url.includes('&deleted_at=is.null') && url.includes('&id=eq.')) return r([{ id: 'v', user_id: 'bbbbbbbb-0000-0000-0000-000000000002', created_at: 'x', ...(url.includes('eq.4') ? { kind: 'voice', file: { path: 'a/v.m4a', dur: 4, type: 'audio/mp4' } } : { kind: 'image', file: { path: 'a/p.jpg', thumb: 'a/t.jpg', name: 'p.jpg', size: 9, type: 'image/jpeg', tw: 3, th: 2 } }) }])
  if (url.endsWith('/rest/v1/rpc/roar_my_rooms')) return r([...made,
    { room_id: '11111111-1111-1111-1111-111111111111', kind: 'direct', title: null, members: ['aaaaaaaa-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000002'], unread: 2, last_body: 'Friday?', last_user: 'bbbbbbbb-0000-0000-0000-000000000002', last_message_at: '2026-12-04T10:00:00Z' },
    { room_id: '22222222-2222-2222-2222-222222222222', kind: 'group', title: 'Night Drive', project: true, role: 'admin', members: ['aaaaaaaa-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000002'], unread: 0, last_message_at: '2026-12-03T10:00:00Z' }])
  if (url.includes('/rest/v1/roar_people')) return r([{ id: 'bbbbbbbb-0000-0000-0000-000000000002', username: 'maria', display_name: 'Maria K' }])
  if (url.includes('/rest/v1/roar_contacts')) return r([])
  if (url.includes('/rest/v1/roar_msg_hides')) return r([{ message_id: 'm-hidden' }])
  if (url.includes('/rest/v1/roar_topics')) return r([])
  if (url.includes('/rest/v1/roar_e2e_sessions')) return r(locked ? [{ id: 's1' }] : [])
  if (url.includes('/rest/v1/roar_members')) return r([{ cur_channel: 'post' }])
  if (url.includes('/rest/v1/roar_messages') && o.method === 'POST') {
    if (sentRows.some((m) => m.id === body.id)) return r({ message: 'duplicate key value violates unique constraint' }, 409)
    if (refuse) return r({ message: 'You are sending too fast. Wait a moment.' }, 400)
    sentRows.push({ ...body, created_at: '2026-12-30T10:00:00Z' })
    if (lose) return r({ message: 'gateway' }, 502)
    return r([sentRows.at(-1)], 201)
  }
  if (url.includes('/rest/v1/roar_messages') && url.includes('&id=eq.')) return r(sentRows.filter((m) => url.endsWith(m.id)))
  if (url.includes('/rest/v1/roar_messages')) return r([
    { id: 'm2', user_id: 'bbbbbbbb-0000-0000-0000-000000000002', body: 'Friday?', kind: 'text', created_at: '2026-12-04T10:00:00Z' },
    { id: 'm-hidden', user_id: 'bbbbbbbb-0000-0000-0000-000000000002', body: 'gone', kind: 'text', created_at: '2026-12-04T09:30:00Z' },
    { id: 'm1', user_id: 'aaaaaaaa-0000-0000-0000-000000000001', body: 'e2e1.abc.def', kind: 'text', created_at: '2026-12-04T09:00:00Z' }])
  if (url.includes('/rest/v1/roar_drafts')) { if (o.method === 'DELETE') { const had = waits; waits = false; return r(had ? [{ body: 'Earlier words' }] : []) } if ((o.method || 'GET') === 'GET') return r([{ body: 'Earlier words' }]); return r([body]) }
  if (url.includes('/rest/v1/roar_pro_projects')) {
    if (o.method === 'PATCH') return r([body])
    return r([{ room_id: '22222222-2222-2222-2222-222222222222', status: 'shoot', fields: [{ k: 'Artist / Client', v: 'Mira Vale' }, { k: 'Title', v: 'Night Drive' }], tasks: [{ id: 'tk1', t: 'Book the crane', s: 'todo' }], scouts: [{ name: 'Pier', st: 'confirmed' }], due: '2026-12-20' }])
  }
  if (url.endsWith('/functions/v1/roar-hub')) return r({ ok: true })
  if (url.endsWith('/rest/v1/rpc/roar_my_transfers')) return r([{ name: 'cut.mov', size: 1048576 * 300, created_at: '2026-12-01', expires: '2099-01-01', token: 'tok1', opens: 4, downloads: 2 }])
  return r({ error: 'not stubbed ' + url }, 500)
}

const O = 'https://connect.test'
const call = (path, init) => worker.fetch(new Request(O + path, init), env)
const form = (o) => ({ method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(o).toString() })
const b64u = (b) => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

// discovery and a 401 that points to it
let res = await call('/mcp', { method: 'POST', body: '{}' })
assert.equal(res.status, 401)
assert.match(res.headers.get('WWW-Authenticate'), /resource_metadata="https:\/\/connect\.test\/\.well-known\/oauth-protected-resource"/)
assert.equal((await (await call('/.well-known/oauth-authorization-server')).json()).token_endpoint, O + '/token')

// registration
res = await call('/register', { method: 'POST', body: JSON.stringify({ redirect_uris: ['https://claude.ai/api/mcp/auth_callback'], client_name: 'Claude' }) })
assert.equal(res.status, 201)
const { client_id } = await res.json()
assert.equal((await call('/register', { method: 'POST', body: JSON.stringify({ redirect_uris: ['http://evil.example/cb'] }) })).status, 400)
// a stranger's https site is refused too, whatever it calls itself; Claude Code's own address is fine
for (const [u, st] of [['https://evil.example/cb', 400], ['https://claude.ai.evil.example/api/cb', 400], ['https://x@claude.ai/api/cb', 400], ['http://localhost:4312/callback', 201], ['https://claude.com/api/mcp/auth_callback', 201]]) {
  assert.equal((await call('/register', { method: 'POST', body: JSON.stringify({ redirect_uris: [u], client_name: 'Claude' }) })).status, st, u)
}

const verifier = b64u(randomBytes(32)), challenge = b64u(createHash('sha256').update(verifier).digest())
const q = { response_type: 'code', client_id, redirect_uri: 'https://claude.ai/api/mcp/auth_callback', state: 'st', code_challenge: challenge, code_challenge_method: 'S256' }

// the page, a wrong redirect, a wrong password, then the right one
res = await call('/authorize?' + new URLSearchParams(q))
assert.match(await res.text(), /ROAR<b>ACCOUNT<\/b>/)
assert.equal((await call('/authorize?' + new URLSearchParams({ ...q, redirect_uri: 'https://evil.example/cb' }))).status, 400)
assert.match(await (await call('/authorize', form({ ...q, email: 'a@b.c', password: 'wrong' }))).text(), /Wrong email or password/)
res = await call('/authorize', form({ ...q, email: 'a@b.c', password: 'right' }))
assert.equal(res.status, 302)
const loc = new URL(res.headers.get('Location'))
assert.equal(loc.searchParams.get('state'), 'st')
const code = loc.searchParams.get('code')

// cancel goes back with access_denied
assert.match((await call('/authorize', form({ ...q, cancel: '1' }))).headers.get('Location'), /error=access_denied/)

// tokens: PKCE must match
const tok = (o) => call('/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(o).toString() })
assert.equal((await tok({ grant_type: 'authorization_code', code, code_verifier: 'nope', client_id, redirect_uri: q.redirect_uri })).status, 400)
res = await tok({ grant_type: 'authorization_code', code, code_verifier: verifier, client_id, redirect_uri: q.redirect_uri })
assert.equal(res.status, 200)
const T = await res.json()
assert.ok(T.access_token && T.refresh_token && T.expires_in > 3000)
assert.ok(!T.access_token.includes(A1), 'the RoarMe token is sealed, never shown')

// MCP
const mcp = async (method, params, id = 1) => (await (await call('/mcp', { method: 'POST', headers: { Authorization: 'Bearer ' + T.access_token, 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id, method, params }) })).json())
const init = await mcp('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } })
assert.equal(init.result.serverInfo.name, 'Roar')
assert.equal((await call('/mcp', { method: 'POST', headers: { Authorization: 'Bearer ' + T.access_token }, body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) })).status, 202)
const names = (await mcp('tools/list')).result.tools.map((t) => t.name)
assert.deepEqual(names, ['mail_accounts', 'mail_folders', 'mail_list', 'mail_read', 'mail_draft', 'mail_mark', 'mail_move', 'transfers_list', 'chats_list', 'chat_read', 'chats_search', 'chat_draft', 'projects_list', 'project_read', 'project_task_add', 'project_task_update', 'roarlist_list', 'roarlist_read', 'roarlist_write', 'roarlist_frame', 'roarlist_script', 'roarlist_plan', 'roarlist_shot_update'])

const accs = (await mcp('tools/call', { name: 'mail_accounts', arguments: {} })).result.structuredContent
assert.equal(accs.accounts[0].inbox_unread, 3)
assert.equal(calls.find((c) => c.url.endsWith('roarmail-cloud')).auth, `Bearer ${A1}`, 'calls are made as the person')

const list = (await mcp('tools/call', { name: 'mail_list', arguments: { unread_only: true } })).result.structuredContent
assert.equal(list.mail[0].uid, 7)
assert.equal(list.mail[0].account, 'alex@example.com')

const read = (await mcp('tools/call', { name: 'mail_read', arguments: { uid: 7 } })).result.structuredContent
assert.equal(read.text, 'See you')

const draft = (await mcp('tools/call', { name: 'mail_draft', arguments: { body: 'Yes, see you Friday.', reply_to: { uid: 7 } } })).result.structuredContent
assert.equal(draft.sent, false)
const sentDraft = calls.filter((c) => c.body.action === 'draft').pop().body
assert.equal(sentDraft.subject, 'Re: Friday')
assert.equal(sentDraft.inReplyTo, '<id7@x>')
assert.equal(sentDraft.to[0].address, 'm@x.gr')
assert.ok(!calls.some((c) => c.body.action === 'send'), 'nothing is ever sent')

// sending: only for whoever is in SEND_FOR, only a draft made here, only with its own ticket
assert.ok(!names.includes('mail_send') && !draft.send_ticket, 'off unless SEND_FOR says so')
assert.equal((await mcp('tools/call', { name: 'mail_send', arguments: { send_ticket: 'x' } })).error.code, -32602)
env.SEND_FOR = 'someone-else, aaaaaaaa-0000-0000-0000-000000000001'
assert.ok((await mcp('tools/list')).result.tools.some((t) => t.name === 'mail_send' && t.annotations.destructiveHint))
const shown = (await mcp('tools/call', { name: 'mail_draft', arguments: { body: 'Yes.', reply_to: { uid: 7 } } })).result.structuredContent
assert.ok(shown.send_ticket && !shown.sent && shown.warnings.length === 1)
assert.ok(!calls.some((c) => ['send', 'later', 'sendDraft'].includes(c.body.action)), 'a draft alone sends nothing')
assert.equal((await mcp('tools/call', { name: 'mail_send', arguments: { send_ticket: 'made-up' } })).result.isError, true)
assert.equal((await mcp('tools/call', { name: 'mail_send', arguments: { send_ticket: shown.send_ticket } })).result.structuredContent.sent, true)
const sd = calls.filter((c) => c.body.action === 'send')
assert.equal(sd.length, 1)
assert.deepEqual([sd[0].body.uid, sd[0].body.print, sd[0].body.replyOf.uid], [9, 'f'.repeat(64), 7])
// files, a mail passed on, a set time; a file opened
const T2 = async (name, args = {}) => (await mcp('tools/call', { name, arguments: args })).result
const f8 = { uid: 8, name: 'terms.pdf' }
const full = (await T2('mail_draft', { body: 'Δες', to: ['m@x.gr'], forward_of: { uid: 7 }, files: [{ mail: f8 }], at: '2099-01-01T09:00:00+02:00' })).structuredContent
assert.equal(full.subject, 'Fwd: Friday'); assert.equal(full.files.length, 1); assert.equal(full.goes_at, '2099-01-01T07:00:00.000Z')
const asked = calls.filter((c) => c.body.action === 'draft').pop().body
assert.deepEqual(asked.forward, { account: 'a1', path: 'INBOX', uid: 7 }); assert.deepEqual([asked.files[0].mail.uid, asked.files[0].mail.i], [8, 1])
const set = (await T2('mail_send', { send_ticket: full.send_ticket })).structuredContent
assert.equal(set.sent, false); assert.equal(set.scheduled, true); assert.equal(calls.filter((c) => c.body.action === 'send').length, 1, 'a set time is not sent now')
await T2('mail_send', { send_ticket: full.send_ticket })
assert.equal(new Set(calls.filter((c) => c.body.action === 'later').map((c) => c.body.id)).size, 1, 'the same yes is the same mail')
assert.match((await T2('mail_draft', { body: 'x', to: ['m@x.gr'], at: '2020-01-01T09:00:00Z' })).content[0].text, /future/)
assert.match((await T2('mail_draft', { body: 'x', to: ['m@x.gr'], files: 'a.pdf' })).content[0].text, /list/)
assert.match((await T2('mail_draft', { body: 'x', to: ['m@x.gr'], files: [{ mail: { uid: 7 } }] })).content[0].text, /no files/)
assert.match((await T2('mail_draft', { body: 'x', reply_to: { uid: 7 }, forward_of: { uid: 7 } })).content[0].text, /not both/)
assert.equal((await T2('mail_scheduled')).structuredContent.scheduled[0].id, 'w1')
assert.equal((await T2('mail_scheduled_cancel', { id: 'w1' })).structuredContent.cancelled, true); assert.equal((await T2('mail_scheduled_cancel', { id: 'zz' })).isError, true)
assert.match((await T2('file_open', { mail: f8 })).structuredContent.text, /500 €/)
assert.match((await T2('file_open', { mail: { uid: 8 } })).content[0].text, /Say which file/)
// the Mail Archive: every search looks in it too
const wide = (await T2('mail_list', { text: 'Γύρισμα', limit: 2 })).structuredContent
assert.equal(wide.mail.length, 1); assert.equal(wide.archive.mail.length, 2); assert.equal(wide.archive.more, true); assert.equal(wide.archive.mail[0].archive_id, 1)
const asks = calls.filter((c) => c.url.includes('/roarmail_archive')); assert.match(asks.at(-1).url, /user_id=eq\.aaaaaaaa.*fold=ilike\.\*girisma\*|user_id=eq\.aaaaaaaa.*fold=ilike\.%2Agirisma%2A/)
assert.equal((await T2('mail_list', {})).structuredContent.archive, undefined)
await T2('mail_archive', { from: 'x&id=eq.9', after: '2019-01-01', before: '2019-12-31' }); assert.match(calls.at(-1).url, /sent_at=gte\.2019-01-01&sent_at=lt\.2020-01-01/); assert.ok(!/&id=eq/.test(calls.at(-1).url))
assert.deepEqual((await T2('mail_archive_read', { archive_id: 1 })).structuredContent.files, ['deal.pdf (application/pdf, 0 KB)'])
await T2('file_open', { mail: { archive_id: 1 } }); assert.deepEqual(calls.at(-1).body.file.mail, { archive: 1, i: 1, name: 'deal.pdf' })
await T2('mail_draft', { body: 'x', to: ['m@x.gr'], forward_of: { archive_id: 1 } }); assert.deepEqual(calls.filter((c) => c.body.action === 'draft').pop().body.forward, { archive: 1 })
const pic = await T2('file_open', { message_id: '55555555-5555-5555-5555-555555555555' })
assert.deepEqual(pic.content[1], { type: 'image', data: 'AAAA', mimeType: 'image/png' }); assert.ok(!/AAAA/.test(pic.content[0].text))
assert.match((await T2('file_open', { message_id: '45555555-5555-5555-5555-555555555555' })).content[0].text, /chat_voice/)
delete env.SEND_FOR
assert.match((await T2('mail_draft', { body: 'x', to: ['m@x.gr'], files: [{ mail: f8 }] })).content[0].text, /not open/); assert.equal((await mcp('tools/call', { name: 'file_open', arguments: { mail: f8 } })).error.code, -32602)

await mcp('tools/call', { name: 'mail_move', arguments: { uids: [7], to: 'junk' } })
assert.equal(calls.filter((c) => c.body.action === 'bulk').pop().body.to, 'Junk')

const tr = (await mcp('tools/call', { name: 'transfers_list', arguments: {} })).result.structuredContent
assert.equal(tr.transfers[0].link, 'https://roartransfer.com/tok1')
assert.equal(tr.transfers[0].size_mb, 300)

const bad = (await mcp('tools/call', { name: 'mail_read', arguments: { uid: 7, account: 'nobody@x.com' } })).result
assert.equal(bad.isError, true)

// RoarMe and PROjects
const chats = (await mcp('tools/call', { name: 'chats_list', arguments: {} })).result.structuredContent
assert.equal(chats.chats[0].name, 'Maria K')
assert.equal(chats.chats[1].project, true)
const read2 = (await mcp('tools/call', { name: 'chat_read', arguments: { chat: '@maria' } })).result.structuredContent
assert.deepEqual(read2.messages.map((m) => m.id), ['m1', 'm2'], 'oldest first, a message hidden for me left out')
assert.match(read2.messages[0].text, /Encrypted/)
const cd = (await mcp('tools/call', { name: 'chat_draft', arguments: { chat: 'Maria', text: 'Yes, Friday.' } })).result.structuredContent
assert.equal(cd.sent, false)
assert.equal(calls.filter((c) => c.url.includes('roar_drafts') && c.body.body).pop().body.body, 'Earlier words\n\nYes, Friday.')
const pl = (await mcp('tools/call', { name: 'projects_list', arguments: {} })).result.structuredContent
assert.equal(pl.projects[0].stage, 'Shooting')
assert.equal(pl.projects[0].artist_or_client, 'Mira Vale')
const pr = (await mcp('tools/call', { name: 'project_read', arguments: { project: 'night drive' } })).result.structuredContent
assert.equal(pr.locations[0].status, 'Confirmed')
await mcp('tools/call', { name: 'project_task_add', arguments: { project: 'Night Drive', task: 'Call the police for the permit', due: '2026-12-10', for: ['maria'] } })
const added = calls.filter((c) => c.url.includes('roar_pro_projects') && c.body.tasks).pop().body.tasks
assert.equal(added.length, 2)
assert.deepEqual(added[1].who, ['bbbbbbbb-0000-0000-0000-000000000002'])
const up = (await mcp('tools/call', { name: 'project_task_update', arguments: { project: 'Night Drive', task: 'crane', done: true } })).result.structuredContent
assert.equal(up.task.status, 'Done')
assert.ok(calls.some((c) => c.url.endsWith('roar-hub')), 'the hub hears it')
assert.ok(!calls.some((c) => c.url.includes('roar_messages') && c.body && c.body.body), 'no chat message is ever written')

// a chat message: off for everyone but SEND_FOR, only the words shown, only where they were shown, once
const tool = async (name, args) => (await mcp('tools/call', { name, arguments: args })).result
assert.ok(!cd.send_ticket && !names.includes('chat_send') && !names.includes('chat_draft_clear'))
assert.equal((await mcp('tools/call', { name: 'chat_send', arguments: { send_ticket: 'x', text: 'x' } })).error.code, -32602)
assert.ok(!(await mcp('tools/list')).result.tools.find((t) => t.name === 'chat_draft').inputSchema.properties.in_box)
env.SEND_FOR = 'aaaaaaaa-0000-0000-0000-000000000001'
const sendTools = (await mcp('tools/list')).result.tools
assert.ok(sendTools.find((t) => t.name === 'chat_send').annotations.destructiveHint)
assert.ok(sendTools.find((t) => t.name === 'chat_draft').inputSchema.properties.in_box)
const boxed = () => calls.filter((c) => c.url.includes('roar_drafts') && c.body.body).length
const boxes = boxed()
const words = 'Καλημέρα Μαρία!\n\nΤα λέμε Παρασκευή; 🎬'
const msg = (await tool('chat_draft', { chat: 'Maria', text: `${words}\n` })).structuredContent
assert.deepEqual([msg.sent, msg.to, msg.text], [false, 'Maria K (@maria)', words])
assert.ok(msg.send_ticket && boxed() === boxes, 'with a ticket it is not in the writing box too')
assert.equal(sentRows.length, 0, 'a draft alone sends nothing')
for (const bad of [{ send_ticket: 'made-up', text: words }, { send_ticket: shown.send_ticket, text: words }, { send_ticket: msg.send_ticket, text: `${words}!` }, { send_ticket: msg.send_ticket }]) assert.equal((await tool('chat_send', bad)).isError, true)
locked = true
assert.match((await tool('chat_send', { send_ticket: msg.send_ticket, text: words })).content[0].text, /Encrypted Chat is on/)
assert.equal((await tool('chat_draft', { chat: 'Maria', text: 'x' })).isError, true)
locked = false
refuse = true
assert.match((await tool('chat_send', { send_ticket: msg.send_ticket, text: words })).content[0].text, /^Nothing was sent\. You are sending too fast/)
refuse = false
assert.equal(sentRows.length, 0)
// two at the same moment, then once more: one message
const both = await Promise.all([1, 2].map(() => tool('chat_send', { send_ticket: msg.send_ticket, text: words })))
assert.ok(both.every((x) => x.structuredContent.sent))
assert.match((await tool('chat_send', { send_ticket: msg.send_ticket, text: words })).structuredContent.note, /not sent again/)
assert.equal(sentRows.length, 1)
assert.deepEqual([sentRows[0].room_id, sentRows[0].user_id, sentRows[0].body, sentRows[0].channel], ['11111111-1111-1111-1111-111111111111', 'aaaaaaaa-0000-0000-0000-000000000001', words, undefined])
// a project: the tab is settled and shown before the yes; an answer lost on the way back is not a failure
const gm = (await tool('chat_draft', { chat: 'Night Drive', text: 'Στις 7.' })).structuredContent
assert.deepEqual([gm.kind, gm.members, gm.tab], ['group', 2, 'Post Production'])
assert.equal((await tool('chat_draft', { chat: 'Night Drive', text: 'x', tab: 'production' })).structuredContent.tab, 'Production')
assert.equal((await tool('chat_draft', { chat: 'Night Drive', text: 'x', tab: 'catering' })).isError, true)
lose = true
assert.equal((await tool('chat_send', { send_ticket: gm.send_ticket, text: gm.text })).structuredContent.sent, true)
assert.deepEqual([sentRows.length, sentRows[1].channel], [2, 'post'])
lose = false
// a shown message waits a day for its yes
const late = (await tool('chat_draft', { chat: 'Maria', text: 'late' })).structuredContent
const { seal } = await import('../src/crypto.js')
const old = await seal(env.CONNECTOR_KEY, 'chat', { me: 'aaaaaaaa-0000-0000-0000-000000000001', room: '11111111-1111-1111-1111-111111111111', id: 'i', print: '', x: Math.floor(Date.now() / 1000) - 1 })
assert.match((await tool('chat_send', { send_ticket: old, text: late.text })).content[0].text, /24 hours/)
// for the person to send: the writing box, no ticket; and taken back while it still waits
const own = (await tool('chat_draft', { chat: 'Maria', text: 'Mine', in_box: true })).structuredContent
assert.ok(!own.send_ticket && boxed() === boxes + 1)
assert.deepEqual([(await tool('chat_draft_clear', { chat: 'Maria' })).structuredContent.cleared, (await tool('chat_draft_clear', { chat: 'Maria' })).structuredContent.cleared], [true, false])
assert.equal(sentRows.length, 2)

// files: of a mail and of a message, fetched again after the yes and the same as shown, in order, the words under the last
const T1 = '44444444-4444-4444-4444-444444444444', P1 = '55555555-5555-5555-5555-555555555555'
assert.match((await tool('chat_draft', { chat: 'Maria', files: [{ mail: { uid: 8 } }] })).content[0].text, /Τιμολόγιο.png, terms.pdf/)
const fd = (await tool('chat_draft', { chat: 'Maria', text: 'Τα χαρτιά', files: [{ mail: { uid: 8, name: 'Τιμολόγιο.png' } }, { mail: { uid: 8, name: 'terms.pdf' } }, { message_id: P1 }] })).structuredContent
assert.deepEqual(fd.files.map((f) => f.name), ['Τιμολόγιο.png', 'terms.pdf', 'p.jpg'])
assert.equal(stored.length, 0, 'nothing goes up before the yes')
// a list written as text is still a list, and what is not one is never left out in silence
assert.equal((await tool('chat_draft', { chat: 'Maria', text: 'x', files: JSON.stringify([{ message_id: P1 }]) })).structuredContent.files.length, 1)
assert.equal((await tool('chat_draft', { chat: 'Maria', text: 'x', files: 'p.jpg' })).isError, true)
const go = { send_ticket: fd.send_ticket, text: fd.text }
mailBytes = Buffer.from('other')
assert.match((await tool('chat_send', go)).content[0].text, /not the file that was shown/)
mailBytes = PNG
noStore = true
assert.equal((await tool('chat_send', go)).isError, true)
noStore = false
assert.equal(sentRows.length, 2)
assert.deepEqual((await tool('chat_send', go)).structuredContent.files, ['Τιμολόγιο.png', 'terms.pdf', 'p.jpg'])
assert.match((await tool('chat_send', go)).structuredContent.note, /not sent again/)
const fr = sentRows.slice(2)
assert.deepEqual(fr.map((m) => [m.kind, m.body, m.file.type, m.file.tw, m.file.th]), [['image', '', 'image/png', 640, 352], ['file', '', 'application/pdf', 640, 352], ['image', 'Τα χαρτιά', 'image/jpeg', 3, 2]])
assert.ok(fr.every((m) => stored.includes(m.file.path) && m.file.path.startsWith(`${m.room_id}/`)) && stored.includes(fr[2].file.thumb))

// later: it waits with RoarMe, once, and can be taken away
const inHour = new Date(Date.now() + 36e5).toISOString()
for (const at of ['2020-01-01T09:00:00Z', '2030-01-01T09:00:00', 'tomorrow']) assert.equal((await tool('chat_draft', { chat: 'Maria', text: 'x', at })).isError, true, at)
assert.equal((await tool('chat_draft', { chat: 'Maria', at: inHour, files: [{ message_id: P1 }] })).isError, true)
const sd1 = (await tool('chat_draft', { chat: 'Maria', text: 'Καλημέρα', at: inHour, repeat: 'week' })).structuredContent
assert.equal(sched.length, 0)
for (const n of [1, 2]) assert.equal((await tool('chat_send', { send_ticket: sd1.send_ticket, text: sd1.text })).structuredContent.scheduled, true, n)
assert.deepEqual([sched.length, sched[0].send_at, sched[0].repeat, sched[0].body, sentRows.length], [1, inHour, 'week', 'Καλημέρα', 5])
assert.equal((await tool('chat_scheduled', {})).structuredContent.scheduled[0].chat, 'Maria K')
assert.equal((await tool('chat_scheduled_cancel', { id: sched[0].id })).structuredContent.text, 'Καλημέρα')
assert.equal((await tool('chat_scheduled_cancel', { id: T1 })).structuredContent.cancelled, false)

// a poll, exactly as shown, and its votes
const pd = (await tool('chat_draft', { chat: 'Night Drive', poll: { question: 'Ποια μέρα;', options: ['Δευτέρα', 'Τρίτη'], closes_at: inHour } })).structuredContent
assert.equal((await tool('chat_send', { send_ticket: pd.send_ticket, poll: { ...pd.poll, options: ['Δευτέρα', 'Τετάρτη'] } })).isError, true)
assert.equal((await tool('chat_send', { send_ticket: pd.send_ticket, poll: pd.poll })).structuredContent.sent, true)
assert.equal((await tool('chat_send', { send_ticket: pd.send_ticket, poll: pd.poll })).structuredContent.sent, true)
assert.deepEqual([sentRows.at(-1).body, sentRows.at(-1).file, sentRows.at(-1).channel, sentRows.length, polls.length, polls[0].options[1]], ['📊 Ποια μέρα;', { poll: true }, 'post', 6, 1, { id: 'o2', text: 'Τρίτη' }])
const votes = (await tool('chat_poll', { message_id: sentRows.at(-1).id })).structuredContent
assert.deepEqual([votes.options[0].who, votes.not_yet], [['Maria K'], ['Me']])

// a voice message in writing
assert.equal((await tool('chat_voice', { message_id: T1 })).structuredContent.text, 'Θα αργήσω δέκα λεπτά.')
assert.match(calls.at(-1).url, /do=voice&secs=4/)
assert.equal((await tool('chat_voice', { message_id: P1 })).isError, true)

// a group: shown, then made once
const g1 = (await tool('chat_group_create', { title: 'Γύρισμα', people: ['maria'] })).structuredContent
assert.deepEqual([g1.made, g1.people, made.length], [false, ['Maria K (@maria)'], 0])
assert.equal((await tool('chat_group_create', { title: 'Γύρισμα 2', people: ['maria'], ticket: g1.ticket })).isError, true)
assert.equal((await tool('chat_group_create', { title: 'Γύρισμα', people: ['nobody here'] })).isError, true)
for (const n of [1, 2]) assert.equal((await tool('chat_group_create', { title: 'Γύρισμα', people: ['@maria'], ticket: g1.ticket })).structuredContent.made, true, n)
assert.equal(made.length, 1)

// a project: alone at once; a group with others in it only after the yes
const np = (await tool('project_create', { name: 'Papaki', artist_or_client: 'Papaki', shoot_day: '2027-01-15', tasks: [{ task: 'Άδεια', due: '2027-01-10', priority: 'high' }] })).structuredContent
assert.deepEqual([np.made, np.stage, projects[0].status, projects[0].fields[0].v, projects[0].tasks[0].pri, made[1].members.length], [true, 'Pre-production', 'prep', 'Papaki', 'high', 1])
const p1 = (await tool('project_create', { chat: 'Γύρισμα', tasks: [{ task: 'Άδεια' }] })).structuredContent
assert.equal(p1.made, false)
assert.equal((await tool('project_create', { chat: 'Γύρισμα', tasks: [{ task: 'Άλλη' }], ticket: p1.ticket })).isError, true)
assert.equal((await tool('project_create', { chat: 'Γύρισμα', tasks: [{ task: 'Άδεια' }], ticket: p1.ticket })).structuredContent.made, true)
assert.equal((await tool('project_create', { chat: 'Night Drive' })).isError, true)
assert.equal(projects.length, 2)
delete env.SEND_FOR
assert.ok(!(await mcp('tools/list')).result.tools.some((t) => /chat_(send|scheduled|poll|voice|group)|project_create/.test(t.name)), 'all of it only for SEND_FOR')

// refresh
res = await tok({ grant_type: 'refresh_token', refresh_token: T.refresh_token, client_id })
assert.equal(res.status, 200)
assert.ok((await res.json()).access_token)
assert.equal((await tok({ grant_type: 'refresh_token', refresh_token: T.access_token })).status, 400, 'an access token is not a refresh token')
// busy, or an answer that says nothing of the sign-in: asked again, and never "sign in again"
const again = () => tok({ grant_type: 'refresh_token', refresh_token: T.refresh_token, client_id })
refreshSays.push([{}, 503], [{ message: 'no api key' }, 401])
assert.equal((await again()).status, 200, 'it holds through a bad moment')
refreshSays.push([{}, 500], [{}, 500], [{}, 500], [{}, 500])
res = await again()
assert.deepEqual([res.status, (await res.json()).error], [503, 'temporarily_unavailable'])
// really over (signed out elsewhere): at once, the way Claude knows to ask for a sign-in
refreshSays.push([{ error_code: 'refresh_token_not_found' }, 400])
res = await again()
assert.deepEqual([res.status, (await res.json()).error], [400, 'invalid_grant'])

// two steps
mfa = true
res = await call('/authorize', form({ ...q, email: 'a@b.c', password: 'right' }))
const page2 = await res.text()
assert.match(page2, /6-digit code/)
const half = page2.match(/name="mfa" value="([^"]+)"/)[1]
assert.match(await (await call('/authorize', form({ ...q, mfa: half, code: '000000' }))).text(), /not right/)
const verifies = () => calls.filter((c) => c.url.endsWith('/verify')).length, had = verifies()
for (const code of ['', 'alexis', '123 45']) assert.match(await (await call('/authorize', form({ ...q, mfa: half, code }))).text(), /Type the 6 digits/)
assert.equal(verifies(), had, 'what is no code is not tried')
res = await call('/authorize', form({ ...q, mfa: half, code: '123 456' }))
assert.equal(res.status, 302)

console.log('connector: all good')

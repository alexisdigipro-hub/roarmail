// The whole road with a stand-in RoarMe: a client registers, the person signs in (and with two steps), the code
// becomes tokens (PKCE), MCP answers initialize, tools/list and tools/call, a refresh gives new tokens, and what must
// be refused is refused. Run: node connector/test/test.mjs
import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import worker from '../src/index.js'

const env = { CONNECTOR_KEY: 'test-key-123', SUPABASE_URL: 'https://sb.test', SUPABASE_KEY: 'pk' }
const calls = []
let mfa = false
let locked = false, refuse = false, lose = false, waits = true
const sentRows = []
const A1 = `h.${Buffer.from(JSON.stringify({ sub: 'aaaaaaaa-0000-0000-0000-000000000001' })).toString('base64url')}.s`
globalThis.fetch = async (u, o = {}) => {
  const url = String(u), body = o.body ? JSON.parse(o.body) : {}
  calls.push({ url, body, auth: o.headers?.Authorization })
  const r = (x, s = 200) => new Response(JSON.stringify(x), { status: s, headers: { 'Content-Type': 'application/json' } })
  if (url.includes('grant_type=password')) return body.password === 'right' ? r({ access_token: A1, refresh_token: 'R1', expires_in: 3600, user: { email: body.email } }) : r({ msg: 'Invalid login' }, 400)
  if (url.includes('grant_type=refresh_token')) return body.refresh_token === 'R1' || body.refresh_token === 'R2' ? r({ access_token: 'A2', refresh_token: 'R2', expires_in: 3600 }) : r({}, 400)
  if (url.endsWith('/auth/v1/user')) return r({ factors: mfa ? [{ id: 'F1', status: 'verified', factor_type: 'totp' }] : [] })
  if (url.endsWith('/challenge')) return r({ id: 'C1' })
  if (url.endsWith('/verify')) return body.code === '123456' ? r({ access_token: 'A3', refresh_token: 'R3', expires_in: 3600 }) : r({}, 400)
  if (url.endsWith('/functions/v1/roarmail-cloud')) {
    if (body.action === 'state') return r({ accounts: [{ account_id: 'a1', email: 'alex@example.com', status: 'ok' }] })
    if (body.action === 'counts') return r({ counts: { 'a1|INBOX': { unseen: 3, messages: 10 } } })
    if (body.action === 'folders') return r({ folders: [{ path: 'INBOX', role: 'inbox' }, { path: 'Drafts', role: 'drafts' }, { path: 'Junk', role: 'spam' }] })
    if (body.action === 'list') return r({ items: [{ account: 'a1', path: 'INBOX', uid: 7, date: '2026-12-04', from: { name: 'Maria', address: 'm@x.gr' }, to: [], subject: 'Friday', seen: false, snippet: 'hi' }], totals: { 'a1|INBOX': 1 } })
    if (body.action === 'get') return r({ uid: 7, subject: 'Friday', from: { name: 'Maria', address: 'm@x.gr' }, to: [{ address: 'alex@example.com' }], cc: [], replyTo: [], html: '<p>See you</p>', text: '', files: [], msgid: '<id7@x>' })
    if (body.action === 'draft') return r({ ok: true, path: 'Drafts', ...(body.check ? { uid: 9, print: 'f'.repeat(64), new_people: ['m@x.gr'] } : {}) })
    if (body.action === 'sendDraft') return r({ ok: true, to: [{ address: 'm@x.gr' }], cc: [], bcc: [], subject: 'Re: Friday' })
    if (body.action === 'bulk') return r({ ok: true })
  }
  if (url.endsWith('/rest/v1/rpc/roar_my_rooms')) return r([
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
assert.ok(!calls.some((c) => c.body.action === 'sendDraft'), 'a draft alone sends nothing')
assert.equal((await mcp('tools/call', { name: 'mail_send', arguments: { send_ticket: 'made-up' } })).result.isError, true)
assert.equal((await mcp('tools/call', { name: 'mail_send', arguments: { send_ticket: shown.send_ticket } })).result.structuredContent.sent, true)
const sd = calls.filter((c) => c.body.action === 'sendDraft')
assert.equal(sd.length, 1)
assert.deepEqual([sd[0].body.uid, sd[0].body.print, sd[0].body.replyOf.uid], [9, 'f'.repeat(64), 7])
delete env.SEND_FOR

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
delete env.SEND_FOR

// refresh
res = await tok({ grant_type: 'refresh_token', refresh_token: T.refresh_token, client_id })
assert.equal(res.status, 200)
assert.ok((await res.json()).access_token)
assert.equal((await tok({ grant_type: 'refresh_token', refresh_token: T.access_token })).status, 400, 'an access token is not a refresh token')

// two steps
mfa = true
res = await call('/authorize', form({ ...q, email: 'a@b.c', password: 'right' }))
const page2 = await res.text()
assert.match(page2, /6-digit code/)
const half = page2.match(/name="mfa" value="([^"]+)"/)[1]
assert.match(await (await call('/authorize', form({ ...q, mfa: half, code: '000000' }))).text(), /not right/)
res = await call('/authorize', form({ ...q, mfa: half, code: '123456' }))
assert.equal(res.status, 302)

console.log('connector: all good')

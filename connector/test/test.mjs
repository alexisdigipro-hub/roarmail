// The whole road with a stand-in RoarMe: a client registers, the person signs in (and with two steps), the code
// becomes tokens (PKCE), MCP answers initialize, tools/list and tools/call, a refresh gives new tokens, and what must
// be refused is refused. Run: node connector/test/test.mjs
import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import worker from '../src/index.js'

const env = { CONNECTOR_KEY: 'test-key-123', SUPABASE_URL: 'https://sb.test', SUPABASE_KEY: 'pk' }
const calls = []
let mfa = false
globalThis.fetch = async (u, o = {}) => {
  const url = String(u), body = o.body ? JSON.parse(o.body) : {}
  calls.push({ url, body, auth: o.headers?.Authorization })
  const r = (x, s = 200) => new Response(JSON.stringify(x), { status: s, headers: { 'Content-Type': 'application/json' } })
  if (url.includes('grant_type=password')) return body.password === 'right' ? r({ access_token: 'A1', refresh_token: 'R1', expires_in: 3600, user: { email: body.email } }) : r({ msg: 'Invalid login' }, 400)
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
    if (body.action === 'draft') return r({ ok: true, path: 'Drafts' })
    if (body.action === 'bulk') return r({ ok: true })
  }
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
assert.ok(!T.access_token.includes('A1'), 'the RoarMe token is sealed, never shown')

// MCP
const mcp = async (method, params, id = 1) => (await (await call('/mcp', { method: 'POST', headers: { Authorization: 'Bearer ' + T.access_token, 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id, method, params }) })).json())
const init = await mcp('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } })
assert.equal(init.result.serverInfo.name, 'Roar')
assert.equal((await call('/mcp', { method: 'POST', headers: { Authorization: 'Bearer ' + T.access_token }, body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) })).status, 202)
const names = (await mcp('tools/list')).result.tools.map((t) => t.name)
assert.deepEqual(names, ['mail_accounts', 'mail_folders', 'mail_list', 'mail_read', 'mail_draft', 'mail_mark', 'mail_move', 'transfers_list'])

const accs = (await mcp('tools/call', { name: 'mail_accounts', arguments: {} })).result.structuredContent
assert.equal(accs.accounts[0].inbox_unread, 3)
assert.equal(calls.find((c) => c.url.endsWith('roarmail-cloud')).auth, 'Bearer A1', 'calls are made as the person')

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

await mcp('tools/call', { name: 'mail_move', arguments: { uids: [7], to: 'junk' } })
assert.equal(calls.filter((c) => c.body.action === 'bulk').pop().body.to, 'Junk')

const tr = (await mcp('tools/call', { name: 'transfers_list', arguments: {} })).result.structuredContent
assert.equal(tr.transfers[0].link, 'https://roartransfer.com/tok1')
assert.equal(tr.transfers[0].size_mb, 300)

const bad = (await mcp('tools/call', { name: 'mail_read', arguments: { uid: 7, account: 'nobody@x.com' } })).result
assert.equal(bad.isError, true)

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

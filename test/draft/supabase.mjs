// a stand-in for the little of Supabase the function asks: tables in memory, the sign-in, a file of a chat
import http from 'node:http'
import fs from 'node:fs'
const U = '11111111-1111-1111-1111-111111111111', V = '22222222-2222-2222-2222-222222222222'
const cfg = (username, more) => ({ imap_host: 'localhost', imap_port: 4993, imap_tls: 'tls', smtp_host: 'localhost', smtp_port: 4465, smtp_tls: 'tls', username, ...more })
const T = {
  roarmail_cloud: [{ user_id: U, account_id: 'a1', email: 'alex@test.example', cfg: cfg('alex') }, { user_id: U, account_id: 'dead', email: 'alex@test.example', cfg: cfg('alex', { smtp_port: 4999 }) }, { user_id: V, account_id: 'm1', email: 'maria@test.example', cfg: cfg('maria') }],
  roarmail_sync: [{ user_id: U, accounts: [{ id: 'a1', display_name: 'Alex Test' }] }],
  roarmail_later: [], roarmail_archive: [{ id: 5, user_id: U, email: 'old@test.example', folder: 'INBOX', state: 'deleted', size: 9, pc_fileid: 77 }], roar_suspended: [], roar_reminders: [], roar_messages: [], roar_rooms: [{ id: 'saved-room', direct_key: `saved:${U}` }],
}
const cmp = { eq: (a, b) => String(a) === b, neq: (a, b) => String(a) !== b, lt: (a, b) => a < b, lte: (a, b) => a <= b, in: (a, b) => b.slice(1, -1).split(',').map((x) => x.replace(/"/g, '')).includes(String(a)) }
const iso = (v) => (/^\d{4}-\d\d-\d\dT/.test(v) ? new Date(v).toISOString() : v)
http.createServer(async (q, s) => {
  const u = new URL(q.url, 'http://x'), b = []
  for await (const c of q) b.push(c)
  const body = b.length ? JSON.parse(Buffer.concat(b)) : {}, who = { alex: U, maria: V }[(q.headers.authorization || '').slice(7)]
  const out = (x, st = 200, h = {}) => { s.writeHead(st, { 'content-type': 'application/json', ...h }); s.end(q.method === 'HEAD' ? '' : JSON.stringify(x)) }
  if (u.pathname === '/tables') { if (q.method === 'POST') for (const [t, id, v] of body) Object.assign(T[t].find((r) => r.id === id), v); return out(T) }
  if (u.pathname === '/auth/v1/user') return who ? out({ id: who }) : out({ msg: 'no' }, 401)
  if (u.pathname.endsWith('/rpc/roar_aal_ok')) return out(!!who)
  if (u.pathname.endsWith('/rpc/roar_cron_ok')) return out(body.s === 'tick')
  if (u.pathname.endsWith('/rpc/roarmail_cloud_secret')) return out(body.p_account === 'm1' ? 'pw2' : 'pw1')
  if (u.pathname.endsWith('/rpc/roarmail_archive_key')) return out('vault-key')
  if (u.pathname === '/vault') return q.headers['x-archive-key'] === 'vault-key' && u.searchParams.get('action') === 'get' && u.searchParams.get('fileid') === '77' ? s.end(fs.readFileSync(`${process.env.E2E_DIR}/kept.eml`)) : out({ error: 'no' }, 401)
  if (u.pathname.startsWith('/storage/')) {
    if (who !== U || !u.pathname.includes(`/roar-files/${U}/`)) return out({ message: 'not found' }, 404)
    return s.end(fs.readFileSync(`${process.env.E2E_DIR}/files/${u.pathname.split('/').pop()}`))
  }
  const t = T[u.pathname.split('/').pop()]
  if (!t) return out({ message: u.pathname }, 404)
  if (q.method === 'POST') {
    const row = { id: `r${Math.random()}`, status: 'waiting', tries: 0, try_at: new Date().toISOString(), ...body }
    if (t.some((r) => r.id === row.id)) return out({ code: '23505', message: 'duplicate' }, 409)
    t.push(row); return out(q.headers.accept?.includes('pgrst.object') ? row : [row], 201)
  }
  let rows = t
  for (const [k, v] of u.searchParams) {
    if (['select', 'order', 'limit'].includes(k)) continue
    const i = v.indexOf('.'); rows = rows.filter((r) => cmp[v.slice(0, i)](r[k], iso(v.slice(i + 1))))
  }
  if (q.method === 'PATCH') rows.forEach((r) => Object.assign(r, body))
  if (q.method === 'DELETE') T[u.pathname.split('/').pop()] = t.filter((r) => !rows.includes(r)), rows = rows.map((r) => ({ ...r })), t.length = 0, t.push(...T[u.pathname.split('/').pop()]), T[u.pathname.split('/').pop()] = t
  rows = rows.slice(0, Number(u.searchParams.get('limit')) || undefined)
  const head = { 'content-range': `0-0/${rows.length}` }
  if (q.headers.accept?.includes('pgrst.object')) return rows.length ? out(rows[0], 200, head) : out({ code: 'PGRST116', message: 'none', details: 'The result contains 0 rows' }, 406)
  out(rows, 200, head)
}).listen(Number(process.env.PORT))

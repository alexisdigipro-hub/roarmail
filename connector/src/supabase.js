// RoarMe's Supabase, reached as the signed-in person: every read and write goes through the same row rules (RLS) and
// the same Edge Functions as the apps, so the connector sees exactly what that person sees in them, nothing more.

// the only answers that mean a sign-in is really over (Supabase Auth's error codes); anything else may pass
const OVER = new Set(['refresh_token_not_found', 'refresh_token_already_used', 'session_not_found', 'session_expired', 'user_banned', 'user_not_found'])

const json = async (r) => { try { return await r.json() } catch { return {} } }

export function auth(env) {
  const base = `${env.SUPABASE_URL}/auth/v1`
  const head = { apikey: env.SUPABASE_KEY, 'Content-Type': 'application/json', 'User-Agent': 'Roar Connector for Claude' }
  return {
    async password(email, password) {
      const r = await fetch(`${base}/token?grant_type=password`, { method: 'POST', headers: head, body: JSON.stringify({ email, password }) })
      const j = await json(r)
      if (!r.ok) throw new Error(/confirm/i.test(j.msg || j.error_description || '') ? 'Confirm your email first.' : 'Wrong email or password.')
      return j
    },
    async refresh(refresh_token) {
      let r
      try {
        r = await fetch(`${base}/token?grant_type=refresh_token`, { method: 'POST', headers: head, body: JSON.stringify({ refresh_token }) })
      } catch (e) { console.log('refresh: network', String(e)); return { retry: true } }
      const j = await json(r)
      if (r.status >= 500 || r.status === 429) { console.log('refresh: upstream busy', r.status); return { retry: true } }
      if (r.ok && j.access_token) return j
      const why = j.error_code || j.error || ''
      if (OVER.has(why) || why === 'invalid_grant') { console.log('refresh: session ended upstream', r.status, why); return null }
      // not a word about this sign-in: the connection is kept and asked again, never ended by a guess
      console.log('refresh: odd answer', r.status, why)
      return { retry: true }
    },
    /** the verified two-step factors of a signed-in person (TOTP) */
    async factors(access) {
      const r = await fetch(`${base}/user`, { headers: { ...head, Authorization: `Bearer ${access}` } })
      // not known is not the same as none: without the answer nobody goes past the second step
      if (!r.ok) throw new Error('RoarMe is busy. Try again in a moment.')
      const j = await json(r)
      return (j.factors || []).filter((f) => f.status === 'verified' && f.factor_type === 'totp')
    },
    /** the 6 digits of the authenticator app: a session at the second level (aal2) */
    async verify(access, factorId, code) {
      const h = { ...head, Authorization: `Bearer ${access}` }
      const c = await json(await fetch(`${base}/factors/${factorId}/challenge`, { method: 'POST', headers: h, body: '{}' }))
      if (!c.id) throw new Error('Could not ask for the code. Try again.')
      const r = await fetch(`${base}/factors/${factorId}/verify`, { method: 'POST', headers: h, body: JSON.stringify({ challenge_id: c.id, code }) })
      const j = await json(r)
      if (!r.ok || !j.access_token) throw new Error('That code is not right.')
      return j
    },
  }
}

/** calls as the person: rpc, table reads, Edge Functions */
export function as(env, access) {
  const head = { apikey: env.SUPABASE_KEY, Authorization: `Bearer ${access}`, 'Content-Type': 'application/json' }
  const fail = async (r) => { const j = await json(r); throw new Error(String(j.error || j.message || j.msg || `RoarMe answered ${r.status}`).slice(0, 300)) }
  let me = ''
  try { me = JSON.parse(atob(access.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).sub || '' } catch { /* a test token */ }
  return {
    me,
    /** a row written (or replaced on its key, upsert) */
    async insert(table, row, upsert = false) {
      const r = await fetch(`${env.SUPABASE_URL}/rest/v1/${table}`, { method: 'POST', headers: { ...head, Prefer: `return=representation${upsert ? ',resolution=merge-duplicates' : ''}` }, body: JSON.stringify(row) })
      if (!r.ok) await fail(r)
      return json(r)
    },
    /** a file into a Storage bucket, as the signed-in person */
    async upload(bucket, path, bytes, type, over = true) {
      const r = await fetch(`${env.SUPABASE_URL}/storage/v1/object/${bucket}/${path}`, { method: 'POST', headers: { apikey: env.SUPABASE_KEY, Authorization: `Bearer ${access}`, 'Content-Type': type, 'x-upsert': String(over), 'Cache-Control': '3600' }, body: bytes })
      if (!r.ok) await fail(r)
      return json(r)
    },
    /** a file of a chat, whole */
    async file(path) {
      const r = await fetch(`${env.SUPABASE_URL}/storage/v1/object/authenticated/roar-files/${path.split('/').map(encodeURIComponent).join('/')}`, { headers: { apikey: env.SUPABASE_KEY, Authorization: head.Authorization } })
      if (!r.ok) await fail(r)
      return r.arrayBuffer()
    },
    /** a file of a chat copied to another place there */
    async copy(from, to) {
      const r = await fetch(`${env.SUPABASE_URL}/storage/v1/object/copy`, { method: 'POST', headers: head, body: JSON.stringify({ bucketId: 'roar-files', sourceKey: from, destinationKey: to }) })
      if (!r.ok) await fail(r)
    },
    /** a file of a mail: its bytes */
    async mailFile(account, path, uid, i) {
      const kept = account === 'archive' // of the Mail Archive: uid is its id there
      const r = await fetch(`${env.SUPABASE_URL}/functions/v1/${kept ? 'roarmail-draft' : 'roarmail-cloud'}`, { method: 'POST', headers: head, body: JSON.stringify(kept ? { action: 'file', file: { mail: { archive: uid, i } } } : { action: 'file', account, path, uid, i }) })
      if (!r.ok) await fail(r)
      if (!r.headers.get('X-File-Name')) throw new Error(String((await json(r)).error || 'RoarMe did not give the file.').slice(0, 300))
      return new Uint8Array(await r.arrayBuffer())
    },
    /** a voice message in writing: RoarMe Pro's own worker (roarme-ai), counted in the person's month as in the app */
    async voice(bytes, secs) {
      if (!env.WORDS) throw new Error('Voice to text is not connected.')
      const r = await env.WORDS.fetch(`https://roarme-ai/?do=voice&secs=${secs}`, { method: 'POST', headers: { Authorization: head.Authorization }, body: bytes })
      if (!r.ok) await fail(r)
      return json(r)
    },
    async patch(table, query, row) {
      const r = await fetch(`${env.SUPABASE_URL}/rest/v1/${table}?${query}`, { method: 'PATCH', headers: { ...head, Prefer: 'return=representation' }, body: JSON.stringify(row) })
      if (!r.ok) await fail(r)
      return json(r)
    },
    /** rows deleted; gives back what was there */
    async remove(table, query) {
      const r = await fetch(`${env.SUPABASE_URL}/rest/v1/${table}?${query}`, { method: 'DELETE', headers: { ...head, Prefer: 'return=representation' } })
      if (!r.ok) await fail(r)
      return json(r)
    },
    async rpc(name, args = {}) {
      const r = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${name}`, { method: 'POST', headers: head, body: JSON.stringify(args) })
      if (!r.ok) await fail(r)
      return json(r)
    },
    async select(table, query) {
      const r = await fetch(`${env.SUPABASE_URL}/rest/v1/${table}?${query}`, { headers: head })
      if (!r.ok) await fail(r)
      return json(r)
    },
    async fn(name, body) {
      const r = await fetch(`${env.SUPABASE_URL}/functions/v1/${name}`, { method: 'POST', headers: head, body: JSON.stringify(body) })
      const j = await json(r)
      if (!r.ok || j.error) throw new Error(String(j.error === 'missing' ? 'That mail account is not in RoarMe. Send it to RoarMe from RoarMail first.' : j.error || `RoarMe answered ${r.status}`).slice(0, 300))
      return j
    },
  }
}

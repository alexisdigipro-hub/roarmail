// RoarMail Archive (Edge Function roarmail-archive, in RoarMe's Supabase project). Alex, 8 Dec 2026: "take everything
// before 2026 out of Outlook, keep it backed up, leave only 2026 inside". A job (roarmail_archive_jobs) copies every mail
// of an account's folders that arrived before its date into his own pCloud, one .eml file each, through the TML Hub's
// roarmail-vault (the pCloud token never leaves the hub project), and indexes it in roarmail_archive. Each copy is
// checked: the SHA-1 and size pCloud reports must equal those of the mail read from the server. Only after every copy
// is checked, and only when the job's delete_ok is set by hand (after Alex's yes), are the copied mails deleted from
// the mail server. RoarMail Live does the work (x-live-key); the signed-in owner reads the archive (jobs, get).
// deno-lint-ignore-file no-explicit-any
import { createClient } from 'npm:@supabase/supabase-js@2.45.4'
import PostalMime from 'npm:postal-mime@2.4.4'

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }
const reply = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } })
const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
const VAULT = 'https://naibamqexcqnqhbbqafa.supabase.co/functions/v1/roarmail-vault'
const MS_CLIENT = '1449effc-2b8b-443b-9523-e2f84dd6b677'
const MS_SCOPE = 'offline_access openid email profile https://outlook.office.com/IMAP.AccessAsUser.All https://outlook.office.com/SMTP.Send'
let KEY = ''
const key = async () => { if (!KEY) { const { data } = await sb.rpc('roarmail_archive_key'); KEY = String(data || '') } return KEY }

async function msToken(refresh: string) {
  const r = await fetch('https://login.microsoftonline.com/common/oauth2/v2.0/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: MS_CLIENT, scope: MS_SCOPE, grant_type: 'refresh_token', refresh_token: refresh }).toString(),
  })
  const j = await r.json().catch(() => ({}))
  if (!r.ok || !j.access_token) throw new Error('Microsoft sign-in expired. Send this account to RoarMe again from RoarMail.')
  return { access: j.access_token as string, refresh: (j.refresh_token as string) || refresh }
}
const b64 = (u: Uint8Array) => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s) }

async function vault(action: string, body: BodyInit, q: Record<string, string> = {}) {
  const u = new URL(VAULT); u.searchParams.set('action', action)
  for (const [k, v] of Object.entries(q)) u.searchParams.set(k, v)
  const r = await fetch(u, { method: 'POST', headers: { 'x-archive-key': await key() }, body })
  if (!r.ok && action !== 'get') throw new Error(`vault ${r.status}: ${(await r.text()).slice(0, 200)}`)
  return r
}
const saveJob = (job: any, patch: any) => sb.from('roarmail_archive_jobs').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', job.id)

// ---- for RoarMail Live (live/container/server.mjs, archive.mjs): the heavy part (reading every mail, uploading it,
// checking it) runs there, since an Edge Function is stopped after two seconds of work. This side only hands over the
// job, the account's sign-in and the archive key, and keeps what Live reports. Locked by the shared LIVE_KEY.
let liveKey = ''
async function sameLive(v: string) {
  if (!liveKey) { const { data } = await sb.rpc('roarmail_live_key'); liveKey = String(data || '') }
  const sum = async (x: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(x)))
  const [a, b] = [await sum(v), await sum(liveKey)]
  let d = 0; for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i]
  return !!liveKey && d === 0
}
async function forLive(b: any) {
  if (b.op === 'next') {
    const { data: jobs } = await sb.from('roarmail_archive_jobs').select('*').in('state', ['count', 'copy', 'delete']).order('created_at').limit(5)
    const job = (jobs || []).find((j: any) => j.state !== 'delete' || j.delete_ok)
    if (!job) return { job: null }
    const { data: row } = await sb.from('roarmail_cloud').select('cfg, email').eq('user_id', job.user_id).eq('account_id', job.account_id).maybeSingle()
    const { data: secret } = await sb.rpc('roarmail_cloud_secret', { p_user: job.user_id, p_account: job.account_id })
    if (!row || !secret) { await saveJob(job, { note: 'This account is not in RoarMe.' }); return { job: null } }
    const cfg: any = row.cfg
    let cred: any = { pass: secret }
    if (cfg.kind === 'microsoft') {
      const t = await msToken(secret)
      if (t.refresh !== secret) await sb.rpc('roarmail_cloud_put', { p_user: job.user_id, p_account: job.account_id, p_email: row.email, p_cfg: cfg, p_secret: t.refresh })
      cred = { access: t.access }
    }
    return { job, cfg, cred, key: await key(), vault: VAULT }
  }
  const id = String(b.job || '')
  const { data: job } = await sb.from('roarmail_archive_jobs').select('id, user_id, account_id, email, delete_ok').eq('id', id).maybeSingle()
  if (!job) return { error: 'no job' }
  if (b.op === 'job') {
    const patch: any = {}
    for (const k of ['folders', 'state', 'note']) if (k in b) patch[k] = b[k]
    if (patch.state && !['copy', 'ready', 'done', 'error'].includes(patch.state)) return { error: 'bad state' }
    // Alex said yes before the copy ended (8 Dec: "delete them as soon as you copy them"): a job with delete_ok goes
    // straight on to deleting the checked copies; what failed the check stays on the server
    if (patch.state === 'ready' && job.delete_ok) patch.state = 'delete'
    await saveJob(job, patch)
    return { ok: true }
  }
  if (b.op === 'rows') {
    const rows = (Array.isArray(b.rows) ? b.rows : []).slice(0, 200).map((r: any) => ({
      job_id: job.id, user_id: job.user_id, account_id: job.account_id, email: job.email, folder: String(r.folder).slice(0, 500), uid: Number(r.uid),
      msgid: r.msgid ? String(r.msgid).slice(0, 900) : null, subject: String(r.subject || '').slice(0, 900), from_name: String(r.from_name || '').slice(0, 300),
      from_addr: String(r.from_addr || '').slice(0, 320), to_addr: String(r.to_addr || '').slice(0, 900), sent_at: r.sent_at || null, size: Number(r.size) || 0,
      has_files: !!r.has_files, seen: !!r.seen, flagged: !!r.flagged, pc_fileid: Number(r.pc_fileid) || null, pc_path: r.pc_path ? String(r.pc_path).slice(0, 1000) : null,
      sha1: r.sha1 ? String(r.sha1).slice(0, 40) : null, state: r.state === 'saved' ? 'saved' : 'failed', error: r.error ? String(r.error).slice(0, 300) : null,
    }))
    const { error } = await sb.from('roarmail_archive').upsert(rows, { onConflict: 'user_id,account_id,folder,uid' })
    if (error) return { error: error.message }
    return { ok: true }
  }
  if (b.op === 'saved') {
    // the copies checked in one folder, for deleting from the server
    const { data } = await sb.from('roarmail_archive').select('id, uid').eq('job_id', job.id).eq('folder', String(b.folder)).eq('state', 'saved').not('pc_fileid', 'is', null).order('uid').limit(500)
    return { rows: data || [] }
  }
  if (b.op === 'deleted') {
    const ids = (Array.isArray(b.ids) ? b.ids : []).slice(0, 500).map(Number)
    for (let i = 0; i < ids.length; i += 200) await sb.from('roarmail_archive').update({ state: 'deleted' }).eq('job_id', job.id).in('id', ids.slice(i, i + 200))
    return { ok: true }
  }
  if (b.op === 'failed') {
    const { count } = await sb.from('roarmail_archive').select('id', { count: 'exact', head: true }).eq('job_id', job.id).eq('state', 'failed')
    return { failed: count || 0 }
  }
  return { error: 'unknown op' }
}

// ---- for the TML Hub's Mail Archive page (Alex, 8 Dec: "in the hub, a tab in the menu, search it and manage it there"):
// the hub's own function mail-archive checks that the caller is a hub administrator and asks here for the index with
// the shared archive key; the mails themselves it reads from pCloud on its own side.
async function forHub(b: any) {
  if (b.action === 'jobs') {
    const { data } = await sb.from('roarmail_archive_jobs').select('id, email, before, state, folders, note, updated_at').order('created_at')
    return { jobs: data || [] }
  }
  if (b.action === 'list') {
    const cols = 'id, email, folder, vfolder, subject, from_name, from_addr, to_addr, sent_at, size, has_files, seen, flagged, pc_fileid, state'
    let q = sb.from('roarmail_archive').select(cols, { count: 'exact' }).in('state', ['saved', 'deleted']).not('pc_fileid', 'is', null)
    if (b.email) q = q.eq('email', String(b.email))
    if (b.folder) { const fo = String(b.folder).replace(/["\\]/g, ''); q = q.or(`vfolder.eq."${fo}",and(vfolder.is.null,folder.eq."${fo}")`) }
    if (b.year) { const y = Number(b.year); q = q.gte('sent_at', `${y}-01-01`).lt('sent_at', `${y + 1}-01-01`) }
    if (b.files) q = q.eq('has_files', true)
    // RoarMail's filters (Alex, 8 Dec: "the filters we have in RoarMail, in the Mail Archive too")
    if (b.unread) q = q.eq('seen', false)
    if (b.starred) q = q.eq('flagged', true)
    if (b.from) q = q.eq('from_addr', String(b.from))
    if (b.day && /^\d{4}-\d{2}-\d{2}$/.test(String(b.day))) { const d = new Date(`${b.day}T00:00:00Z`); q = q.gte('sent_at', d.toISOString()).lt('sent_at', new Date(d.getTime() + 864e5).toISOString()) }
    if (b.threads) q = q.or('subject.ilike.re:%,subject.ilike.fw:%,subject.ilike.fwd:%,subject.ilike.απ:%,subject.ilike.σχετ:%,subject.ilike.aw:%')
    const PROMO = 'from_addr.ilike.%noreply%,from_addr.ilike.%no-reply%,from_addr.ilike.%newsletter%,from_addr.ilike.%marketing%,from_addr.ilike.%mailer%,from_addr.ilike.%notification%,from_addr.ilike.%news@%,from_addr.ilike.%promo%,from_addr.ilike.%offers%,from_addr.ilike.%deals%'
    if (b.promos === 'only') q = q.or(PROMO)
    if (b.promos === 'hide') for (const w of ['noreply', 'no-reply', 'newsletter', 'marketing', 'mailer', 'notification', 'news@', 'promo', 'offers', 'deals']) q = q.not('from_addr', 'ilike', `%${w}%`)
    const words = String(b.q || '').replace(/[%,()*\\]/g, ' ').trim().split(/\s+/).filter(Boolean).slice(0, 5)
    for (const w of words) q = q.or(`subject.ilike.%${w}%,from_name.ilike.%${w}%,from_addr.ilike.%${w}%,to_addr.ilike.%${w}%`)
    const off = Math.max(0, Number(b.offset) || 0), n = Math.min(200, Number(b.limit) || 80)
    const by = ({ sender: 'from_name', subject: 'subject', size: 'size' } as any)[String(b.sort || '')] || 'sent_at'
    if (by !== 'sent_at') q = q.order(by, { ascending: by !== 'size' ? !b.oldest : !!b.oldest, nullsFirst: false })
    const { data, count, error } = await q.order('sent_at', { ascending: !!b.oldest, nullsFirst: false }).range(off, off + n - 1)
    if (error) return { error: error.message }
    return { rows: data || [], total: count || 0 }
  }
  if (b.action === 'years') {
    const { data } = await sb.rpc('roarmail_archive_years')
    return { years: data || [] }
  }
  if (b.action === 'remove') {
    const id = Number(b.id)
    const { data } = await sb.from('roarmail_archive').select('id, pc_fileid').eq('id', id).maybeSingle()
    if (!data) return { error: 'not found' }
    await sb.from('roarmail_archive').delete().eq('id', id)
    return { ok: true, fileid: data.pc_fileid }
  }
  // managing the archive from the hub (Alex, 8 Dec: "select, move, delete, everything RoarMail has for managing mail")
  if (b.action === 'rowsOf') {
    const ids = (Array.isArray(b.ids) ? b.ids : []).slice(0, 500).map(Number)
    const { data } = await sb.from('roarmail_archive').select('id, pc_fileid, folder, vfolder, email, sent_at, pc_path').in('id', ids)
    return { rows: data || [] }
  }
  if (b.action === 'mark') {
    const ids = (Array.isArray(b.ids) ? b.ids : []).slice(0, 1000).map(Number)
    const patch: any = {}
    if (typeof b.seen === 'boolean') patch.seen = b.seen
    if (typeof b.flagged === 'boolean') patch.flagged = b.flagged
    if (!ids.length || !Object.keys(patch).length) return { error: 'nothing to change' }
    for (let i = 0; i < ids.length; i += 200) await sb.from('roarmail_archive').update(patch).in('id', ids.slice(i, i + 200))
    return { ok: true }
  }
  if (b.action === 'moved') {
    // one file moved in pCloud by the hub: the index follows (folder, account, path)
    const items = (Array.isArray(b.items) ? b.items : []).slice(0, 100)
    for (const it of items) await sb.from('roarmail_archive').update({ vfolder: String(it.folder).slice(0, 500), pc_path: it.pc_path ? String(it.pc_path).slice(0, 1000) : null }).eq('id', Number(it.id))
    return { ok: true }
  }
  if (b.action === 'row') {
    const { data } = await sb.from('roarmail_archive').select('id, pc_fileid, folder, email, sent_at').eq('id', Number(b.id)).maybeSingle()
    return { row: data }
  }
  return { error: 'unknown action' }
}
async function sameKey(v: string) {
  const k = await key()
  const sum = async (x: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(x)))
  const [a, c] = [await sum(v), await sum(k)]
  let d = 0; for (let i = 0; i < a.length; i++) d |= a[i] ^ c[i]
  return !!k && d === 0
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return reply({ error: 'POST only' }, 405)
  const ak = req.headers.get('x-archive-key')
  if (ak) {
    if (!(await sameKey(ak))) return reply({ error: 'no' }, 401)
    try { return reply(await forHub(await req.json())) } catch (e) { return reply({ error: String((e as Error).message || e).slice(0, 300) }, 502) }
  }
  const lk = req.headers.get('x-live-key')
  if (lk) {
    if (!(await sameLive(lk))) return reply({ error: 'no' }, 401)
    try { return reply(await forLive(await req.json())) } catch (e) { return reply({ error: String((e as Error).message || e).slice(0, 300) }, 502) }
  }
  const { data: au } = await sb.auth.getUser((req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, ''))
  const user = au?.user?.id
  if (!user) return reply({ error: 'Sign in first' }, 401)
  let b: any = {}
  try { b = await req.json() } catch { return reply({ error: 'Bad request' }, 400) }
  try {
    if (b.action === 'jobs') {
      const { data } = await sb.from('roarmail_archive_jobs').select('id, email, before, state, folders, note, updated_at').eq('user_id', user).order('created_at')
      return reply({ jobs: data || [] })
    }
    if (b.action === 'get') {
      const { data: row } = await sb.from('roarmail_archive').select('*').eq('user_id', user).eq('id', Number(b.id)).maybeSingle()
      if (!row?.pc_fileid) return reply({ error: 'This mail is not in the archive.' }, 404)
      const r = await vault('get', '', { fileid: String(row.pc_fileid) })
      if (!r.ok) return reply({ error: 'pCloud did not give the mail back.' }, 502)
      const src = new Uint8Array(await r.arrayBuffer())
      const p = await PostalMime.parse(src)
      let html = p.html || '', budget = 2e6
      const files: any[] = []
      ;(p.attachments || []).forEach((a: any, i: number) => {
        const size = a.content?.byteLength || 0, cid = (a.contentId || '').replace(/^<|>$/g, '')
        if (cid && html.includes(`cid:${cid}`) && size < budget && /^image\//.test(a.mimeType)) { budget -= size; html = html.split(`cid:${cid}`).join(`data:${a.mimeType};base64,${b64(new Uint8Array(a.content))}`) }
        else files.push({ i, name: a.filename || 'attachment', mime: a.mimeType || 'application/octet-stream', size })
      })
      if (b.file !== undefined) {
        const a = (p.attachments || [])[Number(b.file)]
        if (!a) return reply({ error: 'This file is not there.' }, 404)
        return reply({ name: a.filename || 'attachment', mime: a.mimeType, b64: b64(new Uint8Array(a.content)) })
      }
      const ads = (l: any[]) => (l || []).map((a: any) => ({ name: a.name || '', address: a.address || '' }))
      return reply({ id: row.id, folder: row.vfolder || row.folder, subject: p.subject || '', date: p.date || row.sent_at, from: p.from ? { name: p.from.name || '', address: p.from.address || '' } : null, to: ads(p.to as any), cc: ads(p.cc as any), html, text: p.text || '', files })
    }
    return reply({ error: 'unknown action' }, 400)
  } catch (e) { return reply({ error: String((e as Error).message || e).slice(0, 300) }, 502) }
})

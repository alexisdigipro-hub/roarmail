// roarmail-vault, deployed in the TML Hub's Supabase project (naibamqexcqnqhbbqafa), where the pCloud token lives
// (PCLOUD_FULL_TOKEN, PCLOUD_HOST). RoarMail Archive (Alex, 8 Dec 2026): RoarMe's roarmail-archive keeps every mail it
// archives here, as one .eml file, under "/RoarMail Archive/<account>/<folder>/<year>/" in Alex's own pCloud.
// Only roarmail-archive calls it: the x-archive-key header must match the Vault secret roarmail_archive_key (the
// same value is in RoarMe's Vault). Actions: ping · put (the bytes; returns fileid, size, sha1) · get (a fileid's bytes)
// · del (a fileid). Nothing else of the pCloud is reachable: put only writes under ROOT, get / del only take fileids
// whose path is under ROOT.
// deno-lint-ignore-file no-explicit-any
import { createClient } from 'npm:@supabase/supabase-js@2'

const HOST = Deno.env.get('PCLOUD_HOST') || 'eapi.pcloud.com'
const TOKEN = Deno.env.get('PCLOUD_FULL_TOKEN') || ''
const ROOT = '/RoarMail Archive'
const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
let KEY = ''
const json = (b: any, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } })

async function pc(method: string, params: Record<string, any> = {}, body?: BodyInit) {
  const url = new URL(`https://${HOST}/${method}`)
  url.searchParams.set('access_token', TOKEN)
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null) url.searchParams.set(k, String(v))
  const res = await fetch(url, body ? { method: 'POST', body } : undefined)
  const d = await res.json().catch(() => ({ result: -1, error: `pCloud answered ${res.status}` }))
  if (d.result !== 0) throw new Error(d.error ? `pCloud: ${d.error}` : `pCloud error ${d.result}`)
  return d
}
const seg = (s: any) => String(s || '').replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Untitled'
const made = new Set<string>()
async function folder(parts: string[]) {
  let p = ROOT
  if (!made.has(p)) { await pc('createfolderifnotexists', { path: p }); made.add(p) }
  for (const x of parts.map(seg)) { p += '/' + x; if (!made.has(p)) { await pc('createfolderifnotexists', { path: p }); made.add(p) } }
  return p
}
async function inRoot(fileid: number) {
  const s = await pc('stat', { fileid })
  const path = String(s.metadata?.path || '')
  if (!path) {
    // stat on some accounts gives no path: walk up by parentfolderid
    let pid = s.metadata?.parentfolderid, names: string[] = []
    for (let i = 0; i < 12 && pid; i++) { const f = await pc('listfolder', { folderid: pid, nofiles: 1 }); names.unshift(f.metadata?.name || ''); pid = f.metadata?.parentfolderid }
    if ('/' + names.filter(Boolean).join('/') !== ROOT && !('/' + names.filter(Boolean).join('/')).startsWith(ROOT + '/')) throw new Error('not in the archive')
  } else if (!path.startsWith(ROOT + '/')) throw new Error('not in the archive')
  return s.metadata
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'POST' }, 405)
  if (!KEY) { const { data } = await sb.rpc('roarmail_archive_key'); KEY = String(data || '') }
  if (!KEY || req.headers.get('x-archive-key') !== KEY) return json({ error: 'no' }, 401)
  if (!TOKEN) return json({ error: 'No pCloud token in this project.' }, 500)
  const u = new URL(req.url)
  const action = u.searchParams.get('action') || ''
  try {
    if (action === 'ping') { const i = await pc('userinfo'); return json({ ok: true, used: i.usedquota, quota: i.quota }) }
    if (action === 'put') {
      const parts = JSON.parse(u.searchParams.get('parts') || '[]')
      const name = seg(u.searchParams.get('name') || 'mail.eml')
      const bytes = new Uint8Array(await req.arrayBuffer())
      const path = await folder(Array.isArray(parts) ? parts : [])
      const fd = new FormData()
      fd.append('file', new Blob([bytes], { type: 'message/rfc822' }), name)
      const up = await pc('uploadfile', { path, filename: name, nopartial: 1, renameifexists: 1 }, fd)
      const meta = up.metadata?.[0]
      if (!meta?.fileid) return json({ error: 'pCloud did not return the file.' }, 502)
      const ck = await pc('checksumfile', { fileid: meta.fileid })
      return json({ ok: true, fileid: meta.fileid, size: meta.size, sha1: ck.sha1, path: path + '/' + meta.name })
    }
    if (action === 'putmany') {
      // { items: [{ key, parts, name, b64 }] } -> { results: [{ key, ok, fileid, size, sha1, path } | { key, error }] }
      const { items } = await req.json()
      const list = Array.isArray(items) ? items.slice(0, 40) : []
      const results: any[] = new Array(list.length)
      let next = 0
      const work = async () => {
        while (next < list.length) {
          const i = next++, it = list[i]
          try {
            const bin = Uint8Array.from(atob(String(it.b64 || '')), (c) => c.charCodeAt(0))
            const path = await folder(Array.isArray(it.parts) ? it.parts : [])
            const name = seg(it.name || 'mail.eml')
            const fd = new FormData()
            fd.append('file', new Blob([bin], { type: 'message/rfc822' }), name)
            const up = await pc('uploadfile', { path, filename: name, nopartial: 1, renameifexists: 1 }, fd)
            const meta = up.metadata?.[0]
            if (!meta?.fileid) throw new Error('pCloud did not return the file.')
            const ck = await pc('checksumfile', { fileid: meta.fileid })
            results[i] = { key: it.key, ok: true, fileid: meta.fileid, size: meta.size, sha1: ck.sha1, path: path + '/' + meta.name }
          } catch (e) { results[i] = { key: it.key, error: String((e as Error).message || e).slice(0, 200) } }
        }
      }
      await Promise.all([work(), work(), work(), work(), work(), work()])
      return json({ results })
    }
    if (action === 'get') {
      const fileid = Number(u.searchParams.get('fileid'))
      await inRoot(fileid)
      const l = await pc('getfilelink', { fileid, forcedownload: 1 })
      const r = await fetch(`https://${l.hosts[0]}${l.path}`)
      if (!r.ok) return json({ error: `pCloud answered ${r.status}` }, 502)
      return new Response(r.body, { headers: { 'Content-Type': 'message/rfc822' } })
    }
    if (action === 'del') {
      const fileid = Number(u.searchParams.get('fileid'))
      await inRoot(fileid)
      await pc('deletefile', { fileid })
      return json({ ok: true })
    }
    return json({ error: 'unknown action' }, 400)
  } catch (e) { return json({ error: String((e as Error).message || e).slice(0, 300) }, 502) }
})

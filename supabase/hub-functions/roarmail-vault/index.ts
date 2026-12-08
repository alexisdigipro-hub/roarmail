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
const links = new Map<number, { url: string; at: number }>(), ok = new Set<number>()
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
    // ---- importing a backup Alex put in pCloud (8 Dec 2026: "BU Emails", zipped on his Mac): ls lists a folder under ROOT,
    // zipls reads a zip's table of contents by range requests (nothing is downloaded whole), link gives a short-lived
    // download address of a file under ROOT for RoarMail Live, which reads the zip's mails piece by piece
    if (action === 'ls') {
      const path = ROOT + (u.searchParams.get('path') ? '/' + String(u.searchParams.get('path')).replace(/^\/+|\.\./g, '') : '')
      const d = await pc('listfolder', { path, recursive: u.searchParams.get('deep') ? 1 : 0 })
      const out: any[] = []
      const walk = (m: any, at: string) => { for (const c of m.contents || []) { const p2 = `${at}/${c.name}`; out.push({ path: p2, folder: !!c.isfolder, fileid: c.fileid || null, folderid: c.folderid || null, size: c.size || 0 }); if (c.isfolder && c.contents) walk(c, p2) } }
      walk(d.metadata, path)
      return json({ items: out.slice(0, 3000), total: out.length })
    }
    if (action === 'link') {
      const fileid = Number(u.searchParams.get('fileid'))
      await inRoot(fileid)
      const l = await pc('getfilelink', { fileid, forcedownload: 1 })
      return json({ url: `https://${l.hosts[0]}${l.path}`, size: (await pc('stat', { fileid })).metadata?.size })
    }
    if (action === 'range') {
      // bytes a..b-1 of a file under ROOT: pCloud's download links only work from the address that asked for them, so
      // RoarMail Live reads a zip through here, piece by piece (8 Dec 2026)
      const fileid = Number(u.searchParams.get('fileid')), a = Number(u.searchParams.get('a')), b = Number(u.searchParams.get('b'))
      if (!(b > a) || b - a > 300e6) return json({ error: 'bad range' }, 400)
      let l = links.get(fileid)
      if (!l || l.at < Date.now() - 30 * 60e3) {
        if (!ok.has(fileid)) { await inRoot(fileid); ok.add(fileid) }
        const g = await pc('getfilelink', { fileid, forcedownload: 1 })
        l = { url: `https://${g.hosts[0]}${g.path}`, at: Date.now() }; links.set(fileid, l)
      }
      let r = await fetch(l.url, { headers: { Range: `bytes=${a}-${b - 1}` } })
      if (r.status !== 206 && r.status !== 200) {
        links.delete(fileid)
        const g = await pc('getfilelink', { fileid, forcedownload: 1 })
        l = { url: `https://${g.hosts[0]}${g.path}`, at: Date.now() }; links.set(fileid, l)
        r = await fetch(l.url, { headers: { Range: `bytes=${a}-${b - 1}` } })
      }
      if (r.status !== 206 && r.status !== 200) return json({ error: `pCloud ${r.status}` }, 502)
      return new Response(r.body, { headers: { 'Content-Type': 'application/octet-stream' } })
    }
    if (action === 'zipls') {
      const fileid = Number(u.searchParams.get('fileid'))
      const meta = await inRoot(fileid)
      const size = Number(meta.size)
      const l = await pc('getfilelink', { fileid, forcedownload: 1 })
      const url = `https://${l.hosts[0]}${l.path}`
      const range = async (a: number, b: number) => new Uint8Array(await (await fetch(url, { headers: { Range: `bytes=${a}-${b - 1}` } })).arrayBuffer())
      const tail = await range(Math.max(0, size - 65558), size)
      const dv = new DataView(tail.buffer)
      let e = -1
      for (let i = tail.length - 22; i >= 0; i--) if (dv.getUint32(i, true) === 0x06054b50) { e = i; break }
      if (e < 0) return json({ error: 'not a zip' }, 400)
      let count = dv.getUint16(e + 10, true), cdSize = dv.getUint32(e + 12, true), cdOff = dv.getUint32(e + 16, true)
      if (cdOff === 0xffffffff || count === 0xffff) {
        const z = e - 20
        if (z >= 0 && dv.getUint32(z, true) === 0x07064b50) {
          const z64 = Number(dv.getBigUint64(z + 8, true))
          const r = new DataView((await range(z64, z64 + 56)).buffer)
          count = Number(r.getBigUint64(32, true)); cdSize = Number(r.getBigUint64(40, true)); cdOff = Number(r.getBigUint64(48, true))
        }
      }
      const cd = await range(cdOff, cdOff + cdSize)
      const cv = new DataView(cd.buffer), dec = new TextDecoder()
      const ext: Record<string, { n: number; bytes: number }> = {}
      const sample: any[] = []
      const skipExt = u.searchParams.get('skip') || '', from = Number(u.searchParams.get('from')) || 0
      let p = 0, n = 0
      while (p + 46 <= cd.length && cv.getUint32(p, true) === 0x02014b50) {
        const nl = cv.getUint16(p + 28, true), xl = cv.getUint16(p + 30, true), cl = cv.getUint16(p + 32, true)
        const name = dec.decode(cd.subarray(p + 46, p + 46 + nl))
        let us = cv.getUint32(p + 24, true)
        if (us === 0xffffffff && xl >= 12) { const x = p + 46 + nl; for (let q = x; q < x + xl;) { const id = cv.getUint16(q, true), sz = cv.getUint16(q + 2, true); if (id === 1) { us = Number(cv.getBigUint64(q + 4, true)); break } q += 4 + sz } }
        if (!name.endsWith('/') && !/(^|\/)__MACOSX\/|\/\._|\.DS_Store$/.test(name)) {
          const k = (name.match(/\.([a-z0-9]{1,8})$/i)?.[1] || '(none)').toLowerCase()
          ext[k] = ext[k] || { n: 0, bytes: 0 }; ext[k].n++; ext[k].bytes += us
          if (sample.length < 60 && (!skipExt || k !== skipExt) && n >= from) sample.push({ name, size: us })
          n++
        }
        p += 46 + nl + xl + cl
      }
      return json({ size, entries: n, ext, sample })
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

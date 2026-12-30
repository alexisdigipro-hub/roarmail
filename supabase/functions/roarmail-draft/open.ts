// What a file says, for Claude to read: the words of a PDF, a Word, Excel or PowerPoint file, plain text, a mail or an
// invitation; the pictures of a scanned PDF; a picture as it is; the names in a zip. Nothing is kept.
import PostalMime from 'npm:postal-mime@2.4.4'

const TEXT = 40000 // letters at a time
const PICS = 3.6e6 // bytes of pictures in one answer
const no = (m: string) => Object.assign(new Error(m), { plain: true })

/** a zip's files: their names, and one by one what is in them */
function unzip(b: Uint8Array) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  let e = b.length - 22
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--
  if (e < 0) throw no('This file is broken: it does not open.')
  const files = new Map<string, { at: number; size: number; how: number; full: number }>()
  for (let p = v.getUint32(e + 16, true), n = v.getUint16(e + 10, true); n-- && p + 46 <= b.length && v.getUint32(p, true) === 0x02014b50;) {
    const l = v.getUint16(p + 28, true)
    files.set(new TextDecoder().decode(b.subarray(p + 46, p + 46 + l)), { at: v.getUint32(p + 42, true), size: v.getUint32(p + 20, true), how: v.getUint16(p + 10, true), full: v.getUint32(p + 24, true) })
    p += 46 + l + v.getUint16(p + 30, true) + v.getUint16(p + 32, true)
  }
  let left = 40e6 // what may come out of it all together: a small file can hide a huge one
  return {
    files,
    async text(name: string) {
      const f = files.get(name)
      if (!f) return ''
      const from = f.at + 30 + v.getUint16(f.at + 26, true) + v.getUint16(f.at + 28, true), raw = b.subarray(from, from + f.size)
      if (!f.how) return new TextDecoder().decode(raw)
      const out: Uint8Array[] = []
      for await (const c of new Blob([raw as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'))) {
        if ((left -= c.length) < 0) throw no('This file is too big to open here.')
        out.push(c)
      }
      return new TextDecoder().decode(await new Blob(out as BlobPart[]).arrayBuffer())
    },
  }
}
const chr = (n: number) => { try { return String.fromCodePoint(n) } catch { return '' } }
const plain = (s: string) => s.replace(/&#x([0-9a-f]+);/gi, (_, x) => chr(parseInt(x, 16))).replace(/&#(\d+);/g, (_, x) => chr(+x)).replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
const tags = (s: string) => plain(s.replace(/<[^>]*>/g, ''))
const page = (h: string) => plain(h.replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, ' ').replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d)>/gi, '\n').replace(/<\/t[dh]>/gi, '\t').replace(/<[^>]+>/g, ' ')).replace(/[ \t]+/g, ' ').replace(/\n\s*\n\s*\n+/g, '\n\n').trim()

async function word(b: Uint8Array) {
  const x = await unzip(b).text('word/document.xml')
  return tags(x.replace(/<w:(delText|instrText)\b[\s\S]*?<\/w:\1>/g, '').replace(/<w:tab\b[^>]*\/>/g, '\t').replace(/<w:br\b[^>]*\/>/g, '\n').replace(/<\/w:tc>/g, '\t').replace(/<\/w:p>\s*\t/g, '\t').replace(/<\/w:p>/g, '\n')).trim()
}
const byNumber = (a: string, b: string) => Number(a.match(/\d+/)) - Number(b.match(/\d+/))
async function slides(b: Uint8Array) {
  const z = unzip(b), out: string[] = []
  for (const n of [...z.files.keys()].filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k)).sort(byNumber)) out.push(`--- slide ${out.length + 1} ---\n${tags((await z.text(n)).replace(/<\/a:p>/g, '\n').replace(/<a:br\b[^>]*\/>/g, '\n')).replace(/\n{2,}/g, '\n').trim()}`)
  return out.join('\n\n')
}
async function sheets(b: Uint8Array) {
  const z = unzip(b)
  const shared = [...(await z.text('xl/sharedStrings.xml')).matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)].map((m) => tags((m[1] || '').replace(/<rPh\b[\s\S]*?<\/rPh>/g, '')))
  // which looks of a cell are days: a number there is a day counted from 1900
  const st = await z.text('xl/styles.xml')
  const own = new Set([...st.matchAll(/<numFmt\b[^>]*numFmtId="(\d+)"[^>]*formatCode="([^"]*)"/g)].filter((m) => /[dy]|h/i.test(m[2].replace(/&quot;.*?&quot;|\[[^\]]*\]|\\./g, ''))).map((m) => +m[1]))
  const day = [...(/<cellXfs[\s\S]*?<\/cellXfs>/.exec(st)?.[0] || '').matchAll(/<xf\b[^>]*?numFmtId="(\d+)"/g)].map((m) => (+m[1] >= 14 && +m[1] <= 22) || own.has(+m[1]))
  const old = /date1904="(1|true)"/.test(await z.text('xl/workbook.xml')) ? 1462 : 0
  const names = [...(await z.text('xl/workbook.xml')).matchAll(/<sheet\b[^>]*>/g)].map((m) => ({ name: plain(/\bname="([^"]*)"/.exec(m[0])?.[1] || ''), id: /r:id="([^"]*)"/.exec(m[0])?.[1] }))
  const rels = Object.fromEntries([...(await z.text('xl/_rels/workbook.xml.rels')).matchAll(/<Relationship\b[^>]*>/g)].map((m) => [/\bId="([^"]*)"/.exec(m[0])?.[1], /\bTarget="([^"]*)"/.exec(m[0])?.[1] || '']))
  const out: string[] = []
  for (const s of names) {
    const to = rels[s.id || ''] || ''
    const x = await z.text(to.startsWith('/') ? to.slice(1) : `xl/${to}`)
    const rows: string[] = []
    for (const r of x.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const cells: string[] = []
      for (const c of (r[1] || '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const col = [...(/\br="([A-Z]+)/.exec(c[1])?.[1] || '')].reduce((n, l) => n * 26 + l.charCodeAt(0) - 64, 0) - 1
        const t = /\bt="(\w+)"/.exec(c[1])?.[1], val = plain(/<v\b[^>]*>([\s\S]*?)<\/v>/.exec(c[2] || '')?.[1] || '')
        let w = t === 's' ? shared[+val] || '' : t === 'inlineStr' ? tags(c[2] || '') : t === 'b' ? (val === '1' ? 'TRUE' : 'FALSE') : val
        if ((!t || t === 'n') && val && day[+(/\bs="(\d+)"/.exec(c[1])?.[1] || 0)]) {
          const d = +val < 1 ? new Date(Math.round(+val * 864e5)) : new Date(Math.round((+val + old - 25569) * 864e5))
          if (!Number.isNaN(d.getTime())) w = +val < 1 ? d.toISOString().slice(11, 16) : d.toISOString().slice(0, +val % 1 ? 16 : 10).replace('T', ' ')
        }
        const at = col >= 0 && col < 500 ? col : cells.length
        while (cells.length < at) cells.push('')
        cells[at] = w.replace(/[\t\n]+/g, ' ')
      }
      if (cells.some(Boolean)) rows.push(cells.join('\t'))
    }
    out.push(`--- sheet ${s.name} ---\n${rows.join('\n')}`)
  }
  return out.join('\n\n')
}

/** the photographs inside a PDF as they lie in it: a scan is one for each page */
function scans(b: Uint8Array, skip: number) {
  const s = new TextDecoder('latin1').decode(b), out: Uint8Array[] = []
  let more = false, seen = 0, sum = 0
  for (let p = s.indexOf('DCTDecode'); p >= 0; p = s.indexOf('DCTDecode', p + 9)) {
    const at = s.indexOf('stream', p), end = s.indexOf('endstream', at)
    if (at < 0 || end < 0) break
    let from = at + 6
    while (b[from] === 13 || b[from] === 10) from++
    if (b[from] !== 0xff || b[from + 1] !== 0xd8 || end - from < 15e3 || seen++ < skip) continue
    const pic = b.subarray(from, end)
    if (out.length >= 4 || sum + pic.length > PICS) { more = true; if (pic.length <= PICS) break; continue }
    out.push(pic); sum += pic.length
  }
  return { out, more }
}
async function pdf(b: Uint8Array, start: number) {
  const { getDocumentProxy } = await import('npm:unpdf@3.1.1')
  let doc: any
  try { doc = await getDocumentProxy(b.slice()) } catch (e: any) { throw no(/password/i.test(`${e?.name} ${e?.message}`) ? 'This PDF is locked with a password.' : 'This PDF is broken: it does not open.') }
  const pages = doc.numPages, t0 = performance.now()
  let text = '', p = Math.max(1, start), read = 0
  for (; p <= pages && text.length < TEXT && (!read || performance.now() - t0 < 1100); p++, read++) {
    const items = (await (await doc.getPage(p)).getTextContent()).items as any[]
    const t = items.map((i) => (i.str || '') + (i.hasEOL ? '\n' : '')).join('').trim()
    if (t) text += `--- page ${p} ---\n${t}\n\n`
  }
  const next = p <= pages ? p : undefined
  if (text.replace(/--- page \d+ ---|\s/g, '').length >= 25 * read) return { pages, text: text.trim(), next }
  const { out, more } = scans(b, Math.max(0, start - 1))
  if (!out.length) return { pages, text: text.trim(), next, note: 'This PDF has little or no text in it, and its pictures can not be read from here. The person can open it, or send photos of its pages.' }
  return { pages, text: text.trim(), pictures: out.map((d) => ({ type: 'image/jpeg', data: d })), next: more ? Math.max(1, start) + out.length : undefined, note: 'A scanned PDF: the photographs of its pages are given, in the order they lie in the file.' }
}

const words = (b: Uint8Array) => {
  if ((b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff)) return new TextDecoder(b[0] === 0xff ? 'utf-16le' : 'utf-16be').decode(b)
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b) } catch { return new TextDecoder('windows-1253').decode(b) }
}
const picture = (b: Uint8Array) => (b[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg' : b[0] === 0x89 && b[1] === 0x50 ? 'image/png' : b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 ? 'image/gif'
  : b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57 && b[9] === 0x45 ? 'image/webp' : '')

/** start: the page of a PDF, or the part of a long text, to go on from (1 is the first) */
export async function openFile(name: string, mime: string, b: Uint8Array, start = 1): Promise<any> {
  const ext = /\.(\w+)$/.exec(name)?.[1]?.toLowerCase() || '', pic = picture(b)
  if (pic) {
    if (b.length > PICS) throw no(`This picture is too big to look at from here (${(b.length / 1e6).toFixed(1)} MB, up to 3.6 MB).`)
    return { pictures: [{ type: pic, data: b }] }
  }
  if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return pdf(b, start)
  let text: string | undefined
  if (b[0] === 0x50 && b[1] === 0x4b) {
    const z = unzip(b)
    text = z.files.has('word/document.xml') ? await word(b) : z.files.has('xl/workbook.xml') ? await sheets(b) : z.files.has('ppt/presentation.xml') ? await slides(b)
      : `A zip with ${z.files.size} files (only their names are given):\n${[...z.files].slice(0, 500).map(([n, f]) => `${n} (${f.full} bytes)`).join('\n')}`
  } else if (ext === 'eml' || mime === 'message/rfc822') {
    const p: any = await PostalMime.parse(b)
    text = `From: ${p.from?.name || ''} <${p.from?.address || ''}>\nTo: ${(p.to || []).map((a: any) => a.address).join(', ')}\nDate: ${p.date || ''}\nSubject: ${p.subject || ''}\nFiles: ${(p.attachments || []).map((a: any) => a.filename).join(', ') || 'none'}\n\n${(p.text || '').trim() || page(p.html || '')}`
  } else if (/^(html?|xhtml)$/.test(ext) || mime === 'text/html') text = page(words(b))
  else if (/^text\/|json|xml|calendar/.test(mime) || /^(txt|csv|tsv|md|json|xml|ics|vcf|srt|vtt|log|fountain|fdx|edl|rtf)$/.test(ext)) text = words(b)
  if (text === undefined || (text.length && /\u0000/.test(text.slice(0, 2000)))) throw no(`${name} is a kind of file that can not be read from here${/^(doc|xls|ppt)$/.test(ext) ? ' (the old Office kind; saved again as .' + ext + 'x or PDF it can)' : ''}. The person can open it.`)
  const at = (Math.max(1, start) - 1) * TEXT, parts = Math.ceil(text.length / TEXT) || 1
  if (at && at >= text.length) throw no(`This file has ${parts} parts.`)
  return { text: text.slice(at, at + TEXT), parts: parts > 1 ? parts : undefined, next: at + TEXT < text.length ? Math.max(1, start) + 1 : undefined, note: text.trim() ? undefined : 'There are no words in this file.' }
}

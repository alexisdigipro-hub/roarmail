// What a chat message can carry besides words (Alex, 30 Dec 2026: "put them all"): files of a mail or of a chat, a poll,
// a time to go at. filesFor / pollFor / whenFor read what was asked when it is shown; putFile / putPoll do it after the yes.
import { mailbox } from './tools.js'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MOST = 25e6 // one file of a mail
const REPEATS = ['never', 'day', 'week', '2weeks', 'month', '3months', '6months', 'year'] // roar_scheduled
const BIG = 'is too big to go from here. The person can send it from RoarMe.'

function isoTime(v, what, ahead = true) {
  const s = String(v || '')
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:?\d\d)$/.test(s) || Number.isNaN(Date.parse(s))) throw new Error(`${what} is an ISO time with its zone, as 2026-12-31T09:00:00+02:00.`)
  if (ahead && Date.parse(s) < Date.now() + 60e3) throw new Error(`${what} has to be in the future.`)
  return new Date(s).toISOString()
}
export function whenFor(at, repeat = 'never') {
  if (!REPEATS.includes(repeat)) throw new Error(`repeat is one of ${REPEATS.join(', ')}.`)
  return { at: isoTime(at, 'at'), repeat }
}

const line = (v, n) => String(v ?? '').normalize('NFC').replace(/\s+/g, ' ').trim().slice(0, n)
/** shown: it was shown before and comes back with the yes, which may be given late */
export function pollFor(p, shown = false) {
  const question = line(p.question, 255)
  const options = (Array.isArray(p.options) ? p.options : []).map((o) => line(o, 100)).filter(Boolean)
  if (!question) throw new Error('Say what the poll asks.')
  if (options.length < 2 || options.length > 12) throw new Error('A poll has 2 to 12 options.')
  if (new Set(options).size !== options.length) throw new Error('Two options are the same.')
  const closes_at = p.closes_at ? isoTime(p.closes_at, 'closes_at', !shown) : undefined
  return { question, options, multiple: !!p.multiple, show_voters: p.show_voters !== false, closes_at }
}
export async function putPoll(sb, k, p) {
  if ((await sb.select('roar_polls', `select=message_id&message_id=eq.${k.id}`))?.length) return
  try {
    await sb.insert('roar_polls', {
      message_id: k.id, room_id: k.room, created_by: sb.me, question: p.question, options: p.options.map((text, i) => ({ id: `o${i + 1}`, text })),
      multiple: p.multiple, show_voters: p.show_voters, closes_at: p.closes_at || null,
    })
  } catch (e) {
    if ((await sb.select('roar_polls', `select=message_id&message_id=eq.${k.id}`).catch(() => null))?.length) return
    throw new Error(`The poll's message went but its options did not. Call chat_send again with the same ticket and poll to finish it. ${e.message}`)
  }
}

const print = async (bytes) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].slice(0, 16).map((x) => x.toString(16).padStart(2, '0')).join('')
const kb = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round((n || 0) / 1e3))} KB`)
const TYPES = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', mp3: 'audio/mpeg', wav: 'audio/wav', mp4: 'video/mp4', mov: 'video/quicktime', zip: 'application/zip', txt: 'text/plain' }
async function ofMessage(sb, id) {
  const m = UUID.test(id) && (await sb.select('roar_messages', `select=id,kind,file&id=eq.${id}&deleted_at=is.null`))?.[0]
  if (!m) throw new Error('That message is not there.')
  const x = m.file || {}
  if (!x.path || !['image', 'file', 'voice'].includes(m.kind) || x.roary || x.capsule) throw new Error('That message has no file that can be sent on.')
  const name = x.name || (m.kind === 'voice' ? 'Voice message' : m.kind === 'image' ? 'Photo.jpg' : 'File')
  if (x.bucket || x.store) throw new Error(`${name} ${BIG}`)
  return { m, x, name }
}
async function ofMail(sb, box, f) {
  if (!f?.uid && !f?.archive_id) throw new Error('Each file is a mail\'s (mail) or a message\'s (message_id).')
  const kept = !!f.archive_id
  const acc = kept ? { account_id: 'archive' } : await box.account(f.account)
  const path = kept ? '' : await box.path(acc, f.folder)
  const m = kept ? await sb.fn('roarmail-draft', { action: 'archived', id: f.archive_id }) : await sb.fn('roarmail-cloud', { action: 'get', account: acc.account_id, path, uid: f.uid, seen: false })
  const files = (m.files || []).filter((x) => !kept || !x.inline || f.name)
  const want = line(f.name, 200).toLowerCase()
  const hits = want ? files.filter((x) => line(x.name, 200).toLowerCase() === want) : files
  if (hits.length !== 1) throw new Error(files.length ? `Say which file of this mail: ${files.map((x) => x.name).join(', ')}.` : 'This mail has no files.')
  const hit = hits[0]
  if (hit.size > MOST) throw new Error(`${hit.name} ${BIG}`)
  return { acc, path, m, hit }
}
/** where a file is, for roarmail-draft to fetch it itself (a mail with files, a file opened) */
export async function placeOf(sb, f, box = mailbox(sb)) {
  if (f?.message_id) {
    const { m, x, name } = await ofMessage(sb, f.message_id)
    return { chat: x.path, name, type: x.type || (m.kind === 'image' ? 'image/jpeg' : ''), kind: m.kind }
  }
  const { acc, path, hit } = await ofMail(sb, box, f?.mail)
  return { mail: { ...(f.mail.archive_id ? { archive: f.mail.archive_id } : { account: acc.account_id, path, uid: f.mail.uid }), i: hit.i, name: hit.name }, name: hit.name, type: hit.mime }
}
/** the files asked for, found and weighed: what the person is shown, and what the ticket keeps to fetch each again */
export async function filesFor(sb, list) {
  if (list.length > 10) throw new Error('Up to 10 files at once.')
  const box = mailbox(sb)
  const out = []
  for (const f of list) {
    const id = crypto.randomUUID()
    if (f?.message_id) {
      const { m, x, name } = await ofMessage(sb, f.message_id)
      out.push({ shown: { name, size: kb(x.size), from: 'a RoarMe message' }, keep: { id, name: name.slice(0, 120), msg: m.id } })
      continue
    }
    const { acc, path, m, hit } = await ofMail(sb, box, f?.mail)
    const bytes = await sb.mailFile(acc.account_id, path, f.mail.archive_id || f.mail.uid, hit.i)
    if (!bytes.length || bytes.length > MOST) throw new Error(`${hit.name} ${bytes.length ? BIG : 'is empty.'}`)
    const ext = (/\.(\w+)$/.exec(hit.name) || [])[1]?.toLowerCase()
    const type = hit.mime && hit.mime !== 'application/octet-stream' ? hit.mime : TYPES[ext] || hit.mime || ''
    out.push({
      shown: { name: hit.name, size: kb(bytes.length), from: `the mail "${m.subject || ''}" of ${m.from?.name || m.from?.address || 'someone'}` },
      keep: { id, name: String(hit.name).slice(0, 120), type, mail: [acc.account_id, path, f.mail.archive_id || f.mail.uid, hit.i], print: await print(bytes) },
    })
  }
  return out
}

const safe = (name) => String(name || 'file').normalize('NFKD').replace(/[^\w.-]+/g, '_').slice(-80) || 'file'
const there = (e) => /already exists|duplicate/i.test(e.message)
/** the file put in the chat's own folder, and what its message carries. A second try finds the same place filled */
export async function putFile(sb, room, f) {
  if (f.msg) {
    const m = (await sb.select('roar_messages', `select=kind,file&id=eq.${f.msg}&deleted_at=is.null`))?.[0]
    if (!m?.file?.path) throw new Error(`${f.name} is not in its chat any more.`)
    const file = {}
    for (const key of ['name', 'size', 'type', 'tw', 'th', 'dur', 'peaks', 'round', 'asFile', 'gif']) if (m.file[key] != null) file[key] = m.file[key]
    file.path = `${room}/${f.id}-${safe(m.file.name)}`
    await sb.copy(m.file.path, file.path).catch((e) => { if (!there(e)) throw e })
    if (m.file.thumb) {
      const thumb = `${room}/${f.id}-thumb-${safe(m.file.thumb.split('/').pop())}`
      await sb.copy(m.file.thumb, thumb).then(() => { file.thumb = thumb }, (e) => { if (there(e)) file.thumb = thumb })
    }
    return { kind: m.kind, file }
  }
  const [account, path, uid, i] = f.mail
  const bytes = await sb.mailFile(account, path, uid, i)
  if ((await print(bytes)) !== f.print) throw new Error(`${f.name} is not the file that was shown. Draft it again.`)
  const to = `${room}/${f.id}-${safe(f.name)}`
  await sb.upload('roar-files', to, bytes, f.type || 'application/octet-stream', false).catch((e) => { if (!there(e)) throw e })
  const shape = shapeOf(bytes)
  return { kind: /^image\/(jpeg|png|webp)$/.test(f.type) ? 'image' : 'file', file: { path: to, name: f.name, size: bytes.length, type: f.type, ...(shape ? { tw: shape[0], th: shape[1] } : {}) } }
}

/** a picture's width and height (PNG, JPEG), so that its tile takes its place in the chat before it loads */
export function shapeOf(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  try {
    if (v.getUint32(0) === 0x89504e47) return [v.getUint32(16), v.getUint32(20)]
    if (v.getUint16(0) !== 0xffd8) return null
    let turned = false
    for (let p = 2; p < b.length - 9;) {
      if (b[p] !== 0xff) return null
      const mark = b[p + 1], len = v.getUint16(p + 2)
      if (mark === 0xe1 && v.getUint32(p + 4) === 0x45786966) {
        const t = p + 10, le = v.getUint16(t) === 0x4949, d = t + v.getUint32(t + 4, le)
        for (let n = v.getUint16(d, le), q = d + 2; n--; q += 12) if (v.getUint16(q, le) === 0x112) turned = v.getUint16(q + 8, le) >= 5
      }
      if (mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark)) { const h = v.getUint16(p + 5), w = v.getUint16(p + 7); return turned ? [h, w] : [w, h] }
      p += 2 + len
    }
  } catch { /* cut short: the chat learns it where it is seen */ }
  return null
}

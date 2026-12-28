// Writing a message: new, reply, reply all, forward, or a draft picked up again. Saved as a draft while
// writing; closing offers to keep it in Drafts. Cmd/Ctrl+Enter sends, Esc closes.
import { useEffect, useRef, useState, type MouseEvent as RMouseEvent, type PointerEvent as RPointerEvent, type ReactNode } from 'react'
import DOMPurify from 'dompurify'
import type { Account, Address, Contact, ContactGroup, Draft, MessageFull, RoarTransferFile, RoarTransferPlans, RoarTransferLink, Signature } from '../../shared/api'
import { fullDate, size, t } from '../i18n'
import { Icon } from './Icon'
import { clean as roarError, useRoarMe } from './RoarMe'
import type { ComposeKind } from './Viewer'
import { TimePicker } from './TimePicker'
import { SAFE_FONTS, knownLocalFonts, localStack, mailFontStack, readLocalFonts, withMailFont } from '../mailfonts'
import { TemplatesMenu, filled, templateValues } from './Templates'
import { useLens } from '../look'
import { addressesIn, speaksOfFile } from '../../shared/sendcheck'

/** a quoted message inside the writing window: no pictures from the network in its styles, nothing that could sit
 * over the app (security review 29 Oct 2026) */
// quoted mail can neither load anything nor cover the window: an inline style with url(, image-set, a CSS escape or a
// position goes whole (security review 1 Nov 2026: escapes like h\74tps slipped past a narrower pattern)
const tame = (html: string) => html
  .replace(/\sstyle\s*=\s*("[^"]*"|'[^']*')/gi, (m) => (/url\s*\(|image-set|\\|position|@import|expression/i.test(m) ? '' : m))
  .replace(/<(video|audio|picture|source|track)\b[^>]*>/gi, '').replace(/\sposter\s*=\s*("[^"]*"|'[^']*')/gi, '')

export interface ComposeSeed {
  kind: ComposeKind | 'new' | 'draft'
  accountId?: string
  to?: string
  subject?: string
  body?: string
  source?: MessageFull
  draft?: Draft
}

const fmt = (a: Address) => (a.name ? `${a.name.replace(/[",]/g, '')} <${a.address}>` : a.address)
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!))
const SIG = 'data-roarmail-signature'

// the size of the writing window: dragged at its corner, kept for next time (Alex, 21 Oct 2026)
const SIZE_KEY = 'roarmail.composer'
const SIZE_DEF = { w: 820, h: 720 }
const fit = (v: { w: number; h: number }) => ({ w: Math.round(Math.max(560, Math.min(innerWidth - 24, v.w))), h: Math.round(Math.max(420, Math.min(innerHeight - 24, v.h))) })
const savedSize = () => { try { const v = JSON.parse(localStorage.getItem(SIZE_KEY) || 'null'); return v?.w ? fit(v) : fit(SIZE_DEF) } catch { return fit(SIZE_DEF) } }

// Apple Mail's format bar: paragraph styles, sizes (the editor's 1 to 7) and quick colours
const BLOCKS: [string, string][] = [['p', 'fm_body'], ['h1', 'fm_title'], ['h2', 'fm_heading'], ['h3', 'fm_subheading'], ['blockquote', 'fm_quote'], ['pre', 'fm_mono']]
// any size in px (Alex, 4 Dec 2026: "more sizes"); the browser knows only 7, so the 7th is set and turned into the px asked
const SIZES = [8, 9, 10, 11, 12, 13, 14, 15, 16, 18, 20, 22, 24, 28, 32, 36, 40, 48, 60, 72]
// attachments over this go as a RoarTransfer link by default (most mail servers refuse 20-25 MB); any file can
const LINK_AT = 20 * 1024 * 1024

/** the card a RoarTransfer link becomes in the email: one link for all its files (22 Oct 2026, as roartransfer.com),
 * plain inline styles and a table, so every mail program shows it */
function transferCard(l: RoarTransferLink) {
  const until = new Date(l.expires).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
  const font = 'font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Helvetica,Arial,sans-serif'
  const files = l.files?.length ? l.files : [{ name: l.name, size: l.size }]
  const rows = files.slice(0, 8).map((f) => `<div style="font-size:13.5px;color:#30343b;margin:2px 0">📎 ${esc(f.name)} <span style="color:#8a8f98">· ${size(f.size)}</span></div>`).join('')
    + (files.length > 8 ? `<div style="font-size:12.5px;color:#8a8f98">+ ${files.length - 8}</div>` : '')
  return `<table data-roarmail-transfer cellpadding="0" cellspacing="0" border="0" style="margin:12px 0;border:1px solid #d9dce1;border-radius:12px;border-collapse:separate"><tr><td style="padding:14px 16px;${font}">`
    + `<div style="font-size:11px;letter-spacing:.08em;color:#8a8f98">ROARTRANSFER · ${files.length} · ${size(l.size)}</div>`
    + `<div style="margin:8px 0">${rows}</div>`
    + `<a href="${esc(l.url)}" style="display:inline-block;padding:9px 18px;border-radius:999px;background:#d40000;color:#fff;font-size:14px;font-weight:600;text-decoration:none">⬇ ${esc(t.rt_download)}</a>`
    + `<div style="font-size:12.5px;color:#6b7079;margin-top:8px">${l.locked ? `🔒 ${esc(t.rt_locked)} · ` : ''}${esc(t.rt_until)} ${esc(until)}</div>`
    + `<div style="font-size:11.5px;color:#8a8f98;margin-top:2px">${esc(l.url)}</div></td></tr></table>`
}

function prefill(seed: ComposeSeed, accounts: Account[]) {
  if (seed.kind === 'draft' && seed.draft) {
    const d = seed.draft
    return { accountId: d.accountId, to: d.to, cc: d.cc || '', bcc: d.bcc || '', subject: d.subject, // a draft can come from another program or be dropped into Drafts: no styles, forms or frames reach the window (service, 2 Dec 2026)
      body: tame(DOMPurify.sanitize(d.html.replace(/<style[\s\S]*?<\/style>/gi, ''), {
        FORBID_TAGS: ['script', 'style', 'iframe', 'frame', 'object', 'embed', 'form', 'input', 'button', 'textarea', 'select', 'meta', 'link', 'base', 'svg', 'math'],
        FORBID_ATTR: ['srcset', 'background'],
      }) as string), signed: true }
  }
  const m = seed.source
  const accountId = m?.accountId || seed.accountId || accounts[0]?.id || ''
  if (!m || seed.kind === 'new') return { accountId, to: seed.to || '', cc: '', bcc: '', subject: seed.subject || '', body: seed.body ? esc(seed.body).replace(/\n/g, '<br>') : '', signed: false }
  const acc = accounts.find((a) => a.id === m.accountId)
  const mine = acc?.email.toLowerCase()
  // every address that is me in this account, its aliases too (1 Dec 2026: Reply All kept an alias in Cc)
  const me = new Set([mine, ...(acc?.aliases || []).map((a) => a.email?.toLowerCase())].filter(Boolean) as string[])
  const from = m.replyTo || m.fromEmail
  // the quoted mail is cleaned like in the reader, and its web images are left out
  const quoted = m.html
    ? tame(DOMPurify.sanitize(m.html.replace(/<style[\s\S]*?<\/style>/gi, ''), {
      FORBID_TAGS: ['script', 'style', 'iframe', 'frame', 'object', 'embed', 'form', 'input', 'button', 'textarea', 'select', 'meta', 'link', 'base', 'img', 'svg', 'math'],
      FORBID_ATTR: ['srcset', 'background'],
    }) as string)
    : esc(m.text || '').replace(/\n/g, '<br>')
  const prefix = (p: string) => (new RegExp(`^${p}:`, 'i').test(m.subject) ? m.subject : `${p}: ${m.subject}`)
  if (seed.kind === 'forward') {
    const head = `<p>---------- ${t.original} ----------<br>${t.from}: ${esc(m.fromName ? `${m.fromName} <${m.fromEmail}>` : m.fromEmail)}<br>${fullDate(m.date)}<br>${t.subject}: ${esc(m.subject)}<br>${t.to}: ${esc(m.to.map(fmt).join(', '))}</p>`
    return { accountId, to: '', cc: '', bcc: '', subject: prefix('Fwd'), body: `<br><br>${head}${quoted}`, signed: false }
  }
  const others = seed.kind === 'replyAll'
    ? [...m.to, ...m.cc].filter((a) => !me.has(a.address.toLowerCase()) && a.address.toLowerCase() !== from.toLowerCase()).map(fmt).join(', ')
    : ''
  const header = `${fullDate(m.date)}, ${esc(m.fromName || m.fromEmail)} ${t.wrote}:`
  // replying to your own sent mail (Waiting for a reply > Nudge them, 4 Nov 2026) goes to the people it went to
  const ownSent = me.has(from.toLowerCase())
  const lead = seed.body ? `<div>${esc(seed.body).replace(/\n/g, '<br>')}</div>` : ''
  return { accountId, to: ownSent ? m.to.map(fmt).join(', ') : from, cc: ownSent ? m.cc.map(fmt).join(', ') : others, bcc: '', subject: prefix('Re'),
    body: `${lead}<br><br><p>${header}</p><blockquote>${quoted}</blockquote>`, signed: false }
}

export function Composer({ seed, accounts, onClose, onSent, windowed = false, pane = false }: {
  seed: ComposeSeed; accounts: Account[]
  onClose: (saved: boolean) => void; onSent: (outboxId: string, at?: number) => void
  /** in a window of its own (3 Nov 2026): it fills the window, its top row moves the window, the system's close asks first */
  windowed?: boolean
  /** in the reading pane on the right of the main window (Alex, 4 Dec 2026): slides in from the left, out to the left */
  pane?: boolean
}) {
  // the way out (Alex, 4 Dec 2026: "animation when it comes and when it goes"): the writing window or pane plays its
  // leaving motion first, then goes; at once under Motion off, power saving and Reduce motion
  const [leaving, setLeaving] = useState(false)
  const leave = (go: () => void) => {
    const r = document.documentElement
    if (!(pane || windowed) || r.hasAttribute('data-still') || r.hasAttribute('data-lite') || matchMedia('(prefers-reduced-motion: reduce)').matches) { go(); return }
    setLeaving(true); setTimeout(go, pane ? 280 : 210)
  }
  const init = useRef(prefill(seed, accounts)).current
  const [accountId, setAccountId] = useState(init.accountId)
  // an alias (Settings > Accounts): the draft's, or the one a replied-to message was sent to
  const [identityId, setIdentityId] = useState<string>(() => {
    if (seed.draft?.identityId) return seed.draft.identityId
    const got = [...(seed.source?.to || []), ...(seed.source?.cc || [])].map((x) => x.address.toLowerCase())
    return accounts.find((a) => a.id === init.accountId)?.aliases.find((x) => got.includes(x.email.toLowerCase()))?.id || ''
  })
  const [to, setTo] = useState(init.to)
  const [cc, setCc] = useState(init.cc)
  const [bcc, setBcc] = useState(init.bcc)
  // the header-fields menu (Alex, 4 Dec 2026, C of the New Mail sample): which lines show, remembered by the app;
  // a line that already holds something always shows
  const [fields, setFields] = useState<HeaderFields>(readFields)
  const [replyTo, setReplyTo] = useState(seed.draft?.replyTo || '')
  const [fieldsMenu, setFieldsMenu] = useState(false)
  const flip = (k: keyof HeaderFields) => setFields((f) => { const n = { ...f, [k]: !f[k] }; try { localStorage.setItem(FIELDS_KEY, JSON.stringify(n)) } catch { /* private */ } return n })
  const setShowCc = (on: boolean) => { if (on) setFields((f) => ({ ...f, cc: true, bcc: true })) }
  // a recipient's menu: Move to Cc / Bcc / To
  const moveChip = (chip: string, f: 'to' | 'cc' | 'bcc') => {
    const add = (v: string) => (v.trim() && !/[,;]\s*$/.test(v) ? `${v.trim()}, ` : v) + chip + ', '
    if (f === 'to') setTo(add); else { setShowCc(true); if (f === 'cc') setCc(add); else setBcc(add) }
  }
  const [subject, setSubject] = useState(init.subject)
  const [files, setFiles] = useState<string[]>(seed.draft?.attachments || [])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [asking, setAsking] = useState(false)
  // the format bar's less used tools, under its ⋯
  const [fmtMore, setFmtMore] = useState(false)
  const [sigs, setSigs] = useState<Signature[]>([])
  const [later, setLater] = useState(false)
  const [remindDays, setRemindDays] = useState(0)
  const [priority, setPriority] = useState<Draft['priority']>(seed.draft?.priority || 'normal')
  const showCcRow = fields.cc || !!cc.trim()
  const showBccRow = fields.bcc || !!bcc.trim()
  const showReply = fields.reply || !!replyTo.trim()
  const showPri = fields.pri || priority !== 'normal'
  const [sigId, setSigId] = useState<string>(() => accounts.find((a) => a.id === init.accountId)?.signatureId || '')
  const [box, setBox] = useState(savedSize)
  // the format bar shows unless it was hidden with the Aa button (29 Oct 2026: on by default, with every text tool)
  const [fmtBar, setFmtBar] = useState(() => { try { return localStorage.getItem('roarmail.fmtbar') !== '0' } catch { return true } })
  const [linkAsk, setLinkAsk] = useState<string | null>(null)
  const [attachMenu, setAttachMenu] = useState(false)
  const [tplMenu, setTplMenu] = useState(false)
  const [states, setStates] = useState<Record<string, boolean>>({})
  // files sent up with the RoarTransfer button; each becomes a link card in the message
  const [rt, setRt] = useState<string[]>([])
  const range = useRef<Range | null>(null)
  const [roar] = useRoarMe()
  const roarReady = !!roar?.signedIn && !roar.needsMfa
  const [sizes, setSizes] = useState<Record<string, number>>({})
  const [asLink, setAsLink] = useState<Record<string, boolean>>({})
  // RoarTransfer as on roartransfer.com (22 Oct 2026): what the account can send, a password, an email when downloaded
  const [rtDays, setRtDays] = useState(3)
  const [rtPlans, setRtPlans] = useState<RoarTransferPlans>({ pro: false, plans: [{ days: 1, max: 5 * 1024 ** 3 }, { days: 3, max: 3 * 1024 ** 3 }, { days: 7, max: 1024 ** 3 }] })
  useEffect(() => { if (roarReady) window.roarmail.roarmeTransferPlans().then(setRtPlans).catch(() => {}) }, [roarReady])
  const rtLens = useLens<HTMLSpanElement>(`${rtDays}|${rtPlans.pro}|${roarReady}|${rt.length}|${files.filter((f) => asLink[f]).length}`)
  const [rtPw, setRtPw] = useState('')
  const [rtNotify, setRtNotify] = useState(true)
  const rtMax = (rtPlans.plans.find((p) => p.days === rtDays) || rtPlans.plans[0]).max
  const [up, setUp] = useState<Record<string, number>>({})
  const body = useRef<HTMLDivElement>(null)
  const dirty = useRef(false)
  const draftId = useRef<string | undefined>(seed.draft?.id)
  const saving = useRef<Promise<unknown> | null>(null)

  const thread = seed.kind === 'draft' ? seed.draft : seed.source && seed.kind !== 'forward' ? seed.source : undefined
  const replyMeta = () => {
    if (seed.kind === 'draft' && seed.draft) return { inReplyTo: seed.draft.inReplyTo, references: seed.draft.references, replyToMessageId: seed.draft.replyToMessageId }
    const m = seed.source
    if (!m || seed.kind === 'forward' || seed.kind === 'new') return {}
    return { inReplyTo: m.messageId, references: [m.references, m.messageId].filter(Boolean).join(' ') || undefined, replyToMessageId: m.id }
  }

  // the font new mail is written in (Settings > Fonts > New messages, 3 Nov 2026): shown while writing, sent around the text
  const [mailFont, setMailFont] = useState('')
  useEffect(() => { window.roarmail.settings().then((x) => setMailFont(mailFontStack(x.composeFont || ''))).catch(() => {}) }, [])
  // on their way or not brought: Send waits for them, and never leaves them out without a word (28 Dec 2026)
  const fwd = useRef<'' | 'loading' | 'lost'>('')
  // a forward takes the mail's files with it (1 Dec 2026: it sent only the words, with no warning)
  useEffect(() => {
    const m = seed.source as any
    if (seed.kind !== 'forward' || !m?.id || !(m.attachments || []).some((a: any) => !a.inline)) return
    fwd.current = 'loading'
    window.roarmail.attachmentFiles(m.id).then((p) => { fwd.current = ''; if (p.length) { setFiles((f) => [...f, ...p.filter((x) => !f.includes(x))]); dirty.current = true } })
      .catch(() => { fwd.current = 'lost'; setError(t.fwd_lost) })
  }, [])
  // the fonts of this computer in the Font menu, once read (reading them needs a click: "Your fonts…")
  const [localFonts, setLocalFonts] = useState<string[]>(knownLocalFonts)
  // the font where the cursor is, shown in the Font menu, which opens on it (Alex, 4 Dec 2026)
  const [curFont, setCurFont] = useState('')
  useEffect(() => {
    const read = () => {
      const el = body.current, sel = getSelection()
      if (!el || !sel?.anchorNode || !el.contains(sel.anchorNode)) return
      const n = sel.anchorNode.nodeType === 1 ? sel.anchorNode as HTMLElement : sel.anchorNode.parentElement
      if (n) setCurFont(firstFamily(getComputedStyle(n).fontFamily))
    }
    document.addEventListener('selectionchange', read)
    return () => document.removeEventListener('selectionchange', read)
  }, [])
  const shownFont = curFont || firstFamily(mailFont)
  const draft = (): Draft => ({
    id: draftId.current, accountId, identityId: identityId || undefined, to, cc, bcc, subject,
    html: withMailFont(body.current?.innerHTML || '', mailFont), text: body.current?.innerText || '',
    ...replyMeta(), replacesMessageId: seed.draft?.replacesMessageId, attachments: files,
    priority: priority === 'normal' ? undefined : priority, replyTo: replyTo.trim() || undefined,
  })

  // the signature of the chosen account, placed above the quoted text
  const placeSignature = (list: Signature[], accId: string, pick?: string) => {
    const el = body.current
    if (!el) return
    const sid = pick ?? accounts.find((a) => a.id === accId)?.signatureId
    const html = sid ? list.find((s) => s.id === sid)?.html || '' : ''
    let box = el.querySelector(`[${SIG}]`) as HTMLElement | null
    if (!box && !html) return
    if (!box) {
      // under what is written (Alex, 11 Dec 2026: it went above the message): before the quoted mail, a forwarded
      // message's head or a RoarTransfer card when there is one, else at the end
      box = document.createElement('div')
      box.setAttribute(SIG, '')
      const marks = [...el.querySelectorAll<HTMLElement>('blockquote, [data-roarmail-transfer]')]
      const head = [...el.querySelectorAll<HTMLElement>('p, div')].find((n) => /^-{6,}\s/.test((n.textContent || '').trim()) && !n.querySelector('p, div'))
      if (head) marks.push(head)
      let at: Node | undefined = marks.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))[0]
      while (at && at.parentNode && at.parentNode !== el) at = at.parentNode
      // the line that introduces the quote ("On … wrote:") stays with it
      if (at && at.nodeName === 'BLOCKQUOTE' && at.previousSibling?.nodeName === 'P' && /:\s*$/.test(at.previousSibling.textContent || '')) at = at.previousSibling
      if (at) el.insertBefore(box, at); else el.appendChild(box)
      el.insertBefore(document.createElement('br'), box)
      el.insertBefore(document.createElement('br'), box)
    }
    box.innerHTML = html ? `-- <br>${DOMPurify.sanitize(html)}` : ''
  }

  useEffect(() => {
    if (body.current) body.current.innerHTML = init.body
    window.roarmail.signatures().then((list) => { setSigs(list); if (!init.signed) placeSignature(list, init.accountId) })
    if (!(seed.kind === 'new' && !init.to) && body.current) {
      body.current.focus()
      const r = document.createRange(); r.setStart(body.current, 0); r.collapse(true)
      getSelection()?.removeAllRanges(); getSelection()?.addRange(r)
    }
  }, [])

  // the size of each attachment; a big one is marked to go as a RoarTransfer link
  useEffect(() => {
    const unknown = files.filter((f) => !(f in sizes))
    if (!unknown.length) return
    window.roarmail.fileSizes(unknown).then((n) => {
      setSizes((s) => ({ ...s, ...Object.fromEntries(unknown.map((f, i) => [f, n[i]])) }))
      setAsLink((a) => ({ ...Object.fromEntries(unknown.map((f, i) => [f, n[i] > LINK_AT])), ...a }))
    }).catch(() => {})
  }, [files])
  useEffect(() => window.roarmail.on((e) => { if (e.type === 'transfer') setUp((u) => (e.file in u ? { ...u, [e.file]: e.progress } : u)) }), [])

  /** files up to RoarTransfer one by one, then ONE link for all of them, which becomes a card in the email */
  async function upload(list: string[], onEach?: (f: string) => void) {
    const done: RoarTransferFile[] = []
    for (const f of list) {
      setUp((u) => ({ ...u, [f]: 0 }))
      try { done.push(await window.roarmail.roarmeTransfer(f, roarReady ? rtDays : 1)); onEach?.(f) } finally { setUp((u) => { const rest = { ...u }; delete rest[f]; return rest }) }
    }
    if (done.length) {
      placeCard(transferCard(await window.roarmail.roarmeTransferBundle(done, { title: subject.trim(), password: rtPw, notify: rtNotify })))
      dirty.current = true
    }
  }
  /** the files marked as links go up first and leave the attachments */
  async function sendLinks(): Promise<string[]> {
    const list = files.filter((x) => roarReady && asLink[x])
    if (list.some((f) => sizes[f] > rtMax)) throw new Error(rtPlans.pro ? 'roarme-too-big-pro' : 'roarme-too-big')
    let left = files
    await upload(list, (f) => { left = left.filter((x) => x !== f); setFiles(left) })
    return left
  }
  // above the signature, else above the quoted mail, else at the end
  const placeCard = (html: string) => {
    const el = body.current
    if (!el) return
    const box = document.createElement('div')
    box.innerHTML = html
    const quote = el.querySelector('blockquote')
    const at = el.querySelector(`[${SIG}]`) || (quote ? quote.previousElementSibling || quote : null)
      || [...el.querySelectorAll('p')].find((p) => p.textContent?.startsWith('----------'))
    const node = box.firstElementChild!
    if (at && at.parentNode) at.parentNode.insertBefore(node, at)
    else el.appendChild(node)
  }

  // keep a copy while writing, so nothing is lost if the app closes
  useEffect(() => {
    const h = setInterval(() => {
      if (!dirty.current || busy) return
      dirty.current = false
      // a copy that could not be kept (the app was locked, the disk said no) is tried again at the next turn, and never
      // stands in the way of Send or Close (service, 2 Dec 2026)
      saving.current = window.roarmail.saveDraft(draft(), false).then((id) => { draftId.current = id }).catch(() => { dirty.current = true })
    }, 3000)
    return () => clearInterval(h)
  })

  // the editor keeps its selection while a select or colour box of the format bar has the focus
  useEffect(() => {
    const keep = () => {
      const sel = getSelection()
      if (sel && sel.rangeCount && body.current?.contains(sel.anchorNode)) range.current = sel.getRangeAt(0).cloneRange()
    }
    // which of bold, italic… the text under the cursor has, so their buttons light up
    const lit = () => {
      const sel = getSelection()
      if (!sel || !body.current?.contains(sel.anchorNode)) return
      const next: Record<string, boolean> = {}
      for (const c of ['bold', 'italic', 'underline', 'strikeThrough', 'superscript', 'subscript', 'insertUnorderedList', 'insertOrderedList',
        'justifyLeft', 'justifyCenter', 'justifyRight', 'justifyFull']) next[c] = document.queryCommandState(c)
      setStates((s) => (Object.keys(next).some((k) => s[k] !== next[k]) ? next : s))
    }
    document.addEventListener('selectionchange', keep)
    document.addEventListener('selectionchange', lit)
    return () => { document.removeEventListener('selectionchange', keep); document.removeEventListener('selectionchange', lit) }
  }, [])
  const setSize = (px: string) => {
    exec('fontSize', '7')
    body.current?.querySelectorAll<HTMLElement>('font[size="7"], span[style*="xxx-large"]').forEach((n) => {
      if (n.tagName === 'FONT') { n.removeAttribute('size'); n.style.fontSize = `${px}px` } else n.style.fontSize = `${px}px`
    })
  }
  const exec = (cmd: string, value?: string) => {
    const el = body.current
    if (!el) return
    el.focus()
    if (range.current) { const sel = getSelection(); sel?.removeAllRanges(); sel?.addRange(range.current) }
    document.execCommand('styleWithCSS', false, 'true')
    document.execCommand(cmd, false, value)
    dirty.current = true
  }
  // a format button that lights up while the text under the cursor has that format
  const fb = (c: string, title: string, children: ReactNode) => (
    <button className={`fmt ${states[c] ? 'on' : ''}`} title={title} onClick={() => exec(c)}>{children}</button>
  )
  // Templates: one dropped in where the cursor was, its subject used when there is none yet
  const pickTemplate = (tpl: Parameters<typeof filled>[0], project: string) => {
    const f = filled(tpl, templateValues(to, seed.source?.fromName || '', project))
    setTplMenu(false)
    if (f.html) exec('insertHTML', f.html)
    if (f.subject && !subject.trim()) setSubject(f.subject)
    dirty.current = true
  }
  // Save as Template: what is written, without the signature, the quoted mail and RoarTransfer cards
  const saveTemplate = async (name: string) => {
    const box = document.createElement('div')
    box.innerHTML = body.current?.innerHTML || ''
    box.querySelectorAll(`[${SIG}], blockquote, [data-roarmail-transfer]`).forEach((n) => n.remove())
    const ps = [...box.querySelectorAll('p')]
    const fwd = ps.find((p) => p.textContent?.startsWith('----------'))
    for (let n: ChildNode | null = fwd || null; n;) { const next: ChildNode | null = n.nextSibling; n.remove(); n = next }
    ps.filter((p) => box.contains(p) && p.textContent?.trim().endsWith(`${t.wrote}:`)).forEach((p) => p.remove())
    const html = DOMPurify.sanitize(box.innerHTML).replace(/^(\s|<br\s*\/?>)+|(\s|<br\s*\/?>)+$/gi, '')
    try {
      await window.roarmail.saveTemplate({ id: '', name, subject: seed.kind === 'new' || seed.kind === 'draft' ? subject.trim() : '', html })
      setTplMenu(false)
      window.dispatchEvent(new CustomEvent('roarmail-toast', { detail: t.tp_saved }))
    } catch (e) { setError(roarError(e)) }
  }
  // a white page behind the text, in dark mode only (Alex, 2 Nov 2026: signatures and pasted mail made for white stay readable)
  const [paper, setPaper] = useState(() => { try { return localStorage.getItem('roarmail.paper') === '1' } catch { return false } })
  const togglePaper = () => setPaper((v) => { try { localStorage.setItem('roarmail.paper', v ? '0' : '1') } catch { /* this run only */ } return !v })
  // the ✦ AI (3 Nov 2026): tell it what you want, it writes into the message (or changes the text selected); with
  // RoarMail AI through the Roar Account, or the person's own Claude / ChatGPT key (Settings > Roar Account)
  const [aiOpen, setAiOpen] = useState(false)
  const [aiAsk, setAiAsk] = useState('')
  const [aiBusy, setAiBusy] = useState(false)
  const aiSel = useRef<Range | null>(null)
  const canAi = !!window.roarmail.ai
  /** what the person wrote themselves: everything above the signature, the quote and the RoarTransfer cards */
  const ownRange = (): Range | null => {
    const el = body.current
    if (!el) return null
    const r = document.createRange()
    r.setStart(el, 0)
    // the first of the signature, a quote, a RoarTransfer card or a forwarded message's head, at any depth (the
    // message's font wraps everything in one more box: 3 Nov 2026, the AI got only "--" or the signature)
    const marks = [...el.querySelectorAll<HTMLElement>(`[${SIG}], blockquote, [data-roarmail-transfer]`)]
    const head = [...el.querySelectorAll<HTMLElement>('p, div')].find((n) => /^-{6,}\s/.test((n.textContent || '').trim()) && !n.querySelector('p, div'))
    if (head) marks.push(head)
    let stop: Node | undefined = marks.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))[0]
    // the empty lines placed before the signature stay
    while (stop && stop.previousSibling && stop.previousSibling.nodeName === 'BR') stop = stop.previousSibling
    if (stop) r.setEndBefore(stop); else r.setEnd(el, el.childNodes.length)
    return r
  }
  // the ✦ card (redone 3 Nov 2026, Alex: "the result went into the mail even when it was a question back; make it
  // clearer"): what it works on is fixed when the card opens; the answer shows in the card first and goes into the
  // message only with Use it; an answer that is a question back stays in the card
  const aiTarget = useRef<Range | null>(null)
  const [aiText, setAiText] = useState('')
  const [aiOut, setAiOut] = useState<string | null>(null)
  const [aiNote, setAiNote] = useState('')
  const openAi = () => {
    if (aiOpen) { setAiOpen(false); return }
    const sel = window.getSelection()
    const r = sel && sel.rangeCount ? sel.getRangeAt(0) : null
    aiSel.current = r && !r.collapsed && body.current?.contains(r.commonAncestorContainer) ? r.cloneRange() : null
    aiTarget.current = aiSel.current || ownRange()
    setAiText((aiTarget.current?.toString() || '').trim().replace(/^-+$/, ''))
    setAiOut(null); setAiNote(''); setError(''); setAiOpen(true)
  }
  const closeAi = () => { setAiOpen(false); setAiOut(null); setAiNote(''); setAiAsk(''); aiSel.current = null; body.current?.focus() }
  /** ask: a new mail from words (on: what is written), or a change (on: the answer shown, else what is written) */
  const runAi = async (instruction: string, change = false) => {
    if (!instruction.trim() || aiBusy) return
    const base = change && aiOut ? aiOut : aiText
    if (change && !base.trim()) { setAiNote(t.ai_needText); return }
    const src = seed.kind !== 'new' && seed.kind !== 'draft' ? seed.source : undefined
    const me = accounts.find((a) => a.id === accountId)
    setAiBusy(true); setAiNote('')
    try {
      const out = await window.roarmail.ai!({
        instruction, text: base, selection: change || !!aiSel.current,
        thread: src ? (src.text || (src.html || '').replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<[^>]+>/g, ' ').replace(/\s+\n/g, '\n')).slice(0, 12000) : undefined,
        threadFrom: src ? (src.fromName || src.fromEmail) : undefined,
        to, subject, me: me ? `${me.displayName || ''} <${me.email}>`.trim() : undefined,
      })
      // "!!" is the AI saying it cannot (nothing to work on, unclear): said in the card, never put in the mail
      if (!out || out.startsWith('!!')) setAiNote(out ? out.replace(/^!!\s*/, '') : t.ai_needText)
      else setAiOut(out)
    } catch (e: any) {
      const m = String(e?.message || e)
      if (/ai-declined/.test(m)) { setAiNote(''); return }
      setAiNote(/ai-signin/.test(m) ? t.ai_signin : /ai-limit/.test(m) ? t.ai_limit : /ai-nokey/.test(m) ? t.ai_nokey : /ai-badkey/.test(m) ? t.ai_badkey : roarError(e))
    } finally { setAiBusy(false) }
  }
  /** Use it: the answer replaces what it was made from (or goes in at the top), with the editor's own command so Cmd+Z undoes it */
  const useAi = () => {
    const target = aiTarget.current
    if (!aiOut || !target) return
    const html = aiOut.split(/\n{2,}/).map((p) => `<div>${esc(p.trim()).replace(/\n/g, '<br>')}</div>`).join('<div><br></div>') + (aiSel.current ? '' : '<div><br></div>')
    body.current?.focus()
    const sel = window.getSelection()
    sel?.removeAllRanges(); sel?.addRange(target)
    document.execCommand('insertHTML', false, html)
    dirty.current = true
    closeAi()
  }
  const toggleFmt = () => setFmtBar((v) => { try { localStorage.setItem('roarmail.fmtbar', v ? '0' : '1') } catch { /* this run only */ } return !v })

  // the corner handle: the window stays centred, so it grows twice as fast as the pointer moves
  const resize = (e: RPointerEvent<HTMLDivElement>) => {
    e.preventDefault()
    const h = e.currentTarget, x0 = e.clientX, y0 = e.clientY, b0 = box
    h.setPointerCapture(e.pointerId)
    let last = b0
    const move = (ev: PointerEvent) => { last = fit({ w: b0.w + (ev.clientX - x0) * 2, h: b0.h + (ev.clientY - y0) * 2 }); setBox(last) }
    const up = () => {
      h.removeEventListener('pointermove', move); h.removeEventListener('pointerup', up)
      try { localStorage.setItem(SIZE_KEY, JSON.stringify(last)) } catch { /* this run only */ }
    }
    h.addEventListener('pointermove', move); h.addEventListener('pointerup', up)
  }
  // double-click on the handle: as big as the window, or back to the usual size
  const toggleBig = () => {
    const big = fit({ w: innerWidth, h: innerHeight })
    const next = box.w >= big.w - 4 && box.h >= big.h - 4 ? fit(SIZE_DEF) : big
    setBox(next)
    try { localStorage.setItem(SIZE_KEY, JSON.stringify(next)) } catch { /* this run only */ }
  }

  // the RoarTransfer button (as in RoarMe): files go up at once and one link for them lands in the message
  // without a RoarMe account it is FastTransfer (29 Oct 2026): 24 hours, up to 1 GB, one download, 3 a day
  async function transferNow() {
    const picked = await window.roarmail.pickFiles()
    if (!picked.length) return
    setError('')
    setRt((r) => [...r, ...picked])
    try { await upload(picked) } catch (e: any) {
      if (!/cancel/i.test(String(e?.message || e))) setError(roarError(e))
    } finally { setRt((r) => r.filter((x) => !picked.includes(x))) }
  }

  const sending = useRef(false)
  // asked before it goes (sendcheck.ts): a file promised and not there, an address almost like one already written to
  const [doubt, setDoubt] = useState<{ at?: number; file: boolean; people: { address: string; like: string }[] } | null>(null)
  async function send(at?: number, sure = false) {
    // ⌘Enter pressed twice must not send twice (the button is disabled while busy, the key was not)
    if (sending.current) return
    if (!to.trim() && !cc.trim() && !bcc.trim()) { setError(t.noRecipient); return }
    if (rt.length) { setError(t.rt_wait); return }
    if (fwd.current === 'loading') { setError(t.fwd_wait); return }
    if (fwd.current === 'lost') { fwd.current = ''; setError(t.fwd_lost); return }
    setBusy(true); setError('')
    sending.current = true
    try {
      if (!sure) {
        const own = ownRange()?.toString() || ''
        const file = !files.length && !body.current?.querySelector('[data-roarmail-transfer]') && speaksOfFile(`${subject.replace(/^\s*((re|fwd?|σχ|απ|πρθ)\s*:\s*)+.*/i, '')}\n${own}`) && !(seed.kind === 'forward')
        const people = await window.roarmail.checkRecipients(addressesIn(to, cc, bcc)).catch(() => [])
        if (file || people.length) { setDoubt({ at, file, people }); setBusy(false); sending.current = false; return }
      }
      await saving.current
      const left = await sendLinks()
      const id = await window.roarmail.send({ ...draft(), attachments: left }, { at, remindDays: remindDays || undefined })
      leave(() => onSent(id, at))
    } catch (e: any) {
      const lost = String(e?.message || e).match(/files-missing\|(.*)$/)
      setError(lost ? `${t.filesMissing} ${lost[1]}` : roarError(e))
      setBusy(false)
      sending.current = false
    }
  }

  // the window's own close (red button, Cmd+W) runs the same close as the X: a changed message asks first
  const closeRef = useRef<(c?: 'save' | 'discard') => void>(() => {})
  useEffect(() => {
    if (!windowed) return
    return window.roarmail.on((e) => { if (e.type === 'composeCloseAsk') closeRef.current() })
  }, [windowed])

  const closing = useRef(false)
  async function close(choice?: 'save' | 'discard') {
    const changed = dirty.current || !!draftId.current
    if (!choice && changed) { setAsking(true); return }
    if (closing.current) return
    closing.current = true
    try {
      await saving.current
      if (choice === 'save') { await window.roarmail.saveDraft(draft(), true); leave(() => onClose(true)); return }
      if (draftId.current) await window.roarmail.discardDraft(draftId.current)
      leave(() => onClose(false))
    } catch (e: any) {
      // it stays open and says why: the words are never lost quietly
      closing.current = false; setAsking(false); setError(roarError(e))
    }
  }

  closeRef.current = close
  const title = seed.kind === 'new' ? t.compose : seed.kind === 'forward' ? t.forward : seed.kind === 'replyAll' ? t.replyAll
    : seed.kind === 'draft' ? (thread && (thread as Draft).inReplyTo ? t.reply : t.compose) : t.reply

  return (
    <div className={`${pane ? 'viewer compose-pane' : windowed ? 'compose-win' : 'sheet-wrap'} ${leaving ? 'leaving' : ''}`} onKeyDown={(e) => {
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); send() }
      if (e.key === 'Escape') { e.preventDefault(); doubt ? setDoubt(null) : fmtMore ? setFmtMore(false) : asking ? setAsking(false) : close() }
    }}>
      <div className={`sheet composer ${paper ? 'paper' : ''} ${windowed ? 'windowed' : ''} ${pane ? 'pane' : ''}`} style={windowed || pane ? undefined : { width: box.w, height: box.h }} onInput={() => { dirty.current = true }}>
        <div className="composer-head">
          <b>{title}</b>
          <span className="grow" />
          <div className="composer-tools">
            {canAi && <button className={`tool ai-btn ${aiOpen ? 'on-filter' : ''}`} title={t.ai_btn} onMouseDown={(e) => e.preventDefault()} onClick={openAi}><Icon name="spark" /></button>}
            <button className={`tool ${fmtBar ? 'on-filter' : ''}`} title={t.fm_bar} onClick={toggleFmt}><Icon name="aa" /></button>
            <button className={`tool paper-btn ${paper ? 'on-filter' : ''}`} title={t.fm_paper} onMouseDown={(e) => e.preventDefault()} onClick={togglePaper}><Icon name="paper" /></button>
            <button className="tool" title={t.emoji} onMouseDown={(e) => e.preventDefault()} onClick={() => { body.current?.focus(); window.roarmail.emojiPanel() }}><Icon name="emoji" /></button>
            <span className="sep" />
            {/* the paperclip offers both: attach to the message, or send through RoarTransfer as one link (29 Oct 2026) */}
            <span className="attach-wrap">
              <button className={`tool ${attachMenu ? 'on-filter' : ''} ${rt.length ? 'uploading' : ''}`} title={t.attach} onClick={() => setAttachMenu((v) => !v)}><Icon name="clip" /></button>
              {attachMenu && (
                <div className="attach-menu" onMouseLeave={() => setAttachMenu(false)}>
                  <button onClick={async () => { setAttachMenu(false); const p = await window.roarmail.pickFiles(); if (p.length) { setFiles([...files, ...p]); dirty.current = true } }}>
                    <Icon name="clip" size={16} /><span><b>{t.attach}</b><small>{t.at_attachHint}</small></span>
                  </button>
                  <button className="rt" onClick={() => { setAttachMenu(false); transferNow() }}>
                    <Icon name="roarUp" size={16} /><span><b>{roarReady ? 'RoarTransfer' : 'FastTransfer'}</b><small>{roarReady ? t.at_rtHint : t.at_fastHint}</small></span>
                  </button>
                  {/* not signed in: RoarTransfer is one sign-in away (Alex, 3 Nov 2026) */}
                  {!roarReady && window.roarmail.panelWindow && (
                    <button onClick={() => { setAttachMenu(false); window.roarmail.panelWindow!('settings', { page: 'roar' }) }}>
                      <Icon name="person" size={16} /><span><b>{t.at_signIn}</b><small>{t.at_signInHint}</small></span>
                    </button>
                  )}
                </div>
              )}
            </span>
            <span className="fields-wrap">
              <button className={`tool fields-btn ${fieldsMenu ? 'on-filter' : ''}`} title={t.hf_title} onClick={() => setFieldsMenu((v) => !v)}><Icon name="sliders" /><Icon name="chevron" size={11} /></button>
              {fieldsMenu && (
                <>
                  <OutsideClose onClose={() => setFieldsMenu(false)} within=".fields-wrap" />
                  <div className="fields-menu">
                    {([['cc', t.cc], ['bcc', t.bcc], ['reply', t.hf_replyTo], ['pri', t.rm_priority]] as [keyof HeaderFields, string][]).map(([k, label]) => (
                      <button key={k} type="button" className={fields[k] ? 'on' : ''} onClick={() => flip(k)}><span className="fm-tick">{fields[k] && <Icon name="check" size={14} />}</span>{label}</button>
                    ))}
                  </div>
                </>
              )}
            </span>
          </div>
          <span className="sep" />
          <button className="tool" onClick={() => close()} title={t.discard}><Icon name="close" /></button>
        </div>
        {(accounts.length > 1 || accounts.some((a) => a.aliases.length) || sigs.length > 0) && (
          <div className="field"><span>{t.from}</span>
            <select aria-label={t.from} value={`${accountId}|${identityId}`} onChange={(e) => {
              const [a, i] = e.target.value.split('|')
              if (a !== accountId) { placeSignature(sigs, a); setSigId(accounts.find((x) => x.id === a)?.signatureId || '') }
              setAccountId(a); setIdentityId(i || ''); dirty.current = true
            }}>
              {accounts.flatMap((a) => [
                <option key={a.id} value={`${a.id}|`}>{a.displayName ? `${a.displayName} <${a.email}>` : a.email}</option>,
                ...a.aliases.map((x) => <option key={x.id} value={`${a.id}|${x.id}`}>{(x.name || a.displayName) ? `${x.name || a.displayName} <${x.email}>` : x.email}</option>),
              ])}
            </select>
            {sigs.length > 0 && (
              <label className="sig-pick" title={t.signature}>
                <span className="muted small">{t.signature}</span>
                <select aria-label={t.signature} value={sigId} onChange={(e) => { setSigId(e.target.value); placeSignature(sigs, accountId, e.target.value); dirty.current = true }}>
                  <option value="">{t.noSignature}</option>
                  {sigs.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                </select>
              </label>
            )}
          </div>
        )}
        <Recipients label={t.to} field="to" value={to} onChange={setTo} onMove={moveChip} autoFocus={seed.kind === 'new' && !init.to}
          extra={<ContactPick onPick={(a) => { setTo((v) => (v.trim() && !/[,;]\s*$/.test(v) ? `${v.trim()}, ` : v) + a + ', '); dirty.current = true }} />} />
        {showCcRow && <Recipients label={t.cc} field="cc" value={cc} onChange={setCc} onMove={moveChip} />}
        {showBccRow && <Recipients label={t.bcc} field="bcc" value={bcc} onChange={setBcc} onMove={moveChip} />}
        {showReply && <div className="field"><span>{t.hf_replyTo}</span><input aria-label={t.hf_replyTo} value={replyTo} placeholder="name@example.com" onChange={(e) => { setReplyTo(e.target.value); dirty.current = true }} /></div>}
        <div className="field"><span>{t.subject}</span><input aria-label={t.subject} value={subject} onChange={(e) => setSubject(e.target.value)} />
          {showPri && <select aria-label={t.rm_priority} className={`priority ${priority}`} title={t.rm_priority} value={priority} onChange={(e) => { setPriority(e.target.value as Draft['priority']); dirty.current = true }}>
            <option value="normal">{t.pr_normal}</option><option value="high">! {t.pr_high}</option><option value="low">↓ {t.pr_low}</option>
          </select>}
        </div>
        {fmtBar && (
          <div className="fmt-bar" onMouseDown={(e) => { if ((e.target as HTMLElement).tagName === 'BUTTON' || (e.target as HTMLElement).closest('button')) e.preventDefault() }}>
            <select aria-label={t.fm_style} title={t.fm_style} defaultValue="" onChange={(e) => { exec('formatBlock', e.target.value); e.target.value = '' }}>
              <option value="" disabled>{t.fm_style}</option>
              {BLOCKS.map(([k, label]) => <option key={k} value={k}>{t[label as keyof typeof t] as string}</option>)}
            </select>
            {/* fonts everyone has first, then this computer's (they arrive only where the reader has them too) */}
            <select aria-label={t.font} title={t.font} value={fontValue(shownFont, localFonts)} onChange={(e) => {
              const v = e.target.value
              if (v === '__local') { readLocalFonts().then((f) => { setLocalFonts(f); if (!f.length) setError(t.f_noComputer) }).catch(() => setError(t.f_noComputer)); return }
              exec('fontName', v)
            }}>
              <option value="" disabled>{t.font}</option>
              <optgroup label={t.fm_safe}>
                {SAFE_FONTS.map(([n, stack]) => <option key={n} value={stack} style={{ fontFamily: stack }}>{n}</option>)}
              </optgroup>
              {localFonts.length > 0
                ? <optgroup label={t.fm_yours}>{localFonts.map((f) => <option key={f} value={localStack(f)} style={{ fontFamily: localStack(f) }}>{f}</option>)}</optgroup>
                : <>
                  {shownFont && !SAFE_FONTS.some(([n, st]) => n.toLowerCase() === shownFont.toLowerCase() || firstFamily(st).toLowerCase() === shownFont.toLowerCase()) && <optgroup label={t.fm_yours}><option value={localStack(shownFont)} style={{ fontFamily: localStack(shownFont) }}>{shownFont}</option></optgroup>}
                  <option value="__local">{t.fm_loadYours}</option>
                </>}
            </select>
            <select aria-label={t.fm_size} className="narrow" title={t.fm_size} defaultValue="" onChange={(e) => { setSize(e.target.value); e.target.value = '' }}>
              <option value="" disabled>{t.fm_size}</option>
              {SIZES.map((px) => <option key={px} value={px}>{px}</option>)}
            </select>
            <label className="swatch-pick" title={t.fm_color}><input type="color" defaultValue="#d40000" onChange={(e) => exec('foreColor', e.target.value)} /></label>
            <label className="swatch-pick marker" title={t.fm_highlight}><Icon name="marker" size={13} /><input type="color" defaultValue="#fff59d" onChange={(e) => exec('hiliteColor', e.target.value)} /></label>
            <span className="sep" />
            {fb('bold', t.fm_bold, <b>B</b>)}
            {fb('italic', t.fm_italic, <i>I</i>)}
            {fb('underline', t.fm_underline, <u>U</u>)}
            {fb('strikeThrough', t.fm_strike, <s>S</s>)}
            <span className="sep" />
            <span className="fmt-wide">
            {fb('justifyLeft', t.fm_left, <Icon name="alignL" size={15} />)}
            {fb('justifyCenter', t.fm_center, <Icon name="alignC" size={15} />)}
            {fb('justifyRight', t.fm_right, <Icon name="alignR" size={15} />)}
            </span>
            <span className="sep" />
            {fb('insertUnorderedList', t.fm_bullets, <Icon name="listUl" size={15} />)}
            {fb('insertOrderedList', t.fm_numbers, <Icon name="listOl" size={15} />)}
            <span className="sep" />
            <button className={`fmt ${linkAsk != null ? 'on' : ''}`} title={t.fm_link} onClick={() => setLinkAsk((v) => (v == null ? '' : null))}><Icon name="link" size={15} /></button>
            <span className="sep" />
            <span className="tpl-wrap">
              <button className={`fmt ${tplMenu ? 'on' : ''}`} title={t.tp_button} onClick={() => setTplMenu((v) => !v)}><Icon name="template" size={15} /></button>
              {tplMenu && <TemplatesMenu onPick={pickTemplate} onSave={saveTemplate} onClose={() => setTplMenu(false)} />}
            </span>
            <span className="fmt-more-wrap">
              <button className={`fmt ${fmtMore ? 'on' : ''}`} title={t.moreActions} aria-expanded={fmtMore} onClick={() => setFmtMore((v) => !v)}><Icon name="more" size={15} /></button>
              {fmtMore && <><OutsideClose onClose={() => setFmtMore(false)} within=".fmt-more-wrap" />
                <div className="fmt-more">
                  {/* where the bar is narrow its alignment is here */}
                  <span className="fmt-narrow">
            {fb('justifyLeft', t.fm_left, <Icon name="alignL" size={15} />)}
            {fb('justifyCenter', t.fm_center, <Icon name="alignC" size={15} />)}
            {fb('justifyRight', t.fm_right, <Icon name="alignR" size={15} />)}
                  </span>
                  <button className="fmt" title={t.fm_clear} onClick={() => exec('removeFormat')}><Icon name="clearFmt" size={15} /></button>
                  {fb('superscript', t.fm_superscript, <span>x<sup>2</sup></span>)}
                  {fb('subscript', t.fm_subscript, <span>x<sub>2</sub></span>)}
                  {fb('justifyFull', t.fm_justify, <Icon name="alignJ" size={15} />)}
                  <button className="fmt" title={t.fm_outdent} onClick={() => exec('outdent')}><Icon name="outdent" size={15} /></button>
                  <button className="fmt" title={t.fm_indent} onClick={() => exec('indent')}><Icon name="indent" size={15} /></button>
                  <button className="fmt" title={t.fm_quote} onClick={() => exec('formatBlock', 'blockquote')}><Icon name="quote" size={15} /></button>
                  <button className="fmt" title={t.fm_unlink} onClick={() => exec('unlink')}><Icon name="unlink" size={15} /></button>
                  <button className="fmt" title={t.fm_rule} onClick={() => exec('insertHorizontalRule')}><Icon name="rule" size={15} /></button>
                  <button className="fmt" title={t.fm_undo} onClick={() => exec('undo')}><Icon name="undo" size={15} /></button>
                  <button className="fmt" title={t.fm_redo} onClick={() => exec('redo')}><Icon name="redo" size={15} /></button>
                </div></>}
            </span>
            {linkAsk != null && (
              <form className="link-ask" onSubmit={(e) => {
                e.preventDefault()
                const url = linkAsk.trim()
                if (url) exec('createLink', /^[a-z][\w+.-]*:/i.test(url) ? url : `https://${url}`)
                setLinkAsk(null)
              }}>
                <input autoFocus value={linkAsk} placeholder={t.fm_linkPh} onChange={(e) => setLinkAsk(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setLinkAsk(null) } }} />
                <button className="pill small primary">OK</button>
              </form>
            )}
          </div>
        )}
        <div className="editor" ref={body} contentEditable suppressContentEditableWarning spellCheck style={mailFont ? { fontFamily: mailFont } : undefined} />
        {files.length > 0 && (
          <div className="files">
            {files.map((f) => {
              const link = roarReady && asLink[f]
              const p = up[f]
              return (
                <span className={`chip ${link ? 'as-link' : ''}`} key={f}>
                  <Icon name={link ? 'roar' : 'clip'} size={14} /> {f.split(/[\\/]/).pop()}
                  {sizes[f] > 0 && <span className="muted">{size(sizes[f])}</span>}
                  {p != null && <span className="muted">{t.rt_up} {Math.round(p * 100)}%</span>}
                  {roarReady && p == null && (
                    <button className={`link-toggle ${link ? 'on' : ''}`} title={link ? t.rt_asLink : t.rt_attached}
                      onClick={() => { setAsLink({ ...asLink, [f]: !link }) }}>{link ? t.rt_asLink : t.rt_attached}</button>
                  )}
                  <button title={t.removeFile} onClick={() => {
                    if (p != null) { window.roarmail.roarmeCancelTransfer(f); return }
                    setFiles(files.filter((x) => x !== f)); dirty.current = true
                  }}><Icon name="close" size={12} /></button></span>
              )
            })}
          </div>
        )}
        {rt.length > 0 && (
          <div className="files">
            {rt.map((f) => (
              <span className="chip as-link" key={f}>
                <Icon name="roar" size={14} /> {f.split(/[\\/]/).pop()}
                <span className="muted">{t.rt_up} {Math.round((up[f] || 0) * 100)}%</span>
                <button title={t.cancel} onClick={() => window.roarmail.roarmeCancelTransfer(f)}><Icon name="close" size={12} /></button>
              </span>
            ))}
          </div>
        )}
        {roarReady && (files.some((f) => asLink[f]) || rt.length > 0) && (
          <div className="rt-opts">
            <span className="rt-plans lens" ref={rtLens}>
              {rtPlans.plans.map(({ days: d }) => <button key={d} className={rtDays === d ? 'on' : ''} disabled={rt.length > 0} onClick={() => setRtDays(d)}>{rtPlans.pro ? (d === 90 ? t.rt_months3 : `${d} ${d === 1 ? t.day : t.days}`) : d === 1 ? t.rt_day1 : d === 7 ? t.rt_days7 : t.rt_days3}</button>)}
            </span>
            {rtPlans.pro && <span>{t.rt_upTo} {Math.floor(rtMax / 1e9)} GB</span>}
            <input type="password" autoComplete="new-password" placeholder={t.rt_pw} value={rtPw} disabled={rt.length > 0} onChange={(e) => setRtPw(e.target.value.slice(0, 100))} />
            <label><input type="checkbox" checked={rtNotify} disabled={rt.length > 0} onChange={(e) => setRtNotify(e.target.checked)} /> {t.rt_notify}</label>
          </div>
        )}
        {!roarReady && rt.length > 0 && <p className="muted small hint-big">{t.at_fastNote}</p>}
        {!roarReady && roar && files.some((f) => sizes[f] > LINK_AT) && <p className="muted small hint-big">{t.rt_big}</p>}
        {error && <p className="error">{error}</p>}
        <div className="composer-foot">
          <label className={`remind ${remindDays ? 'on' : ''}`} title={t.remind}>
            <Icon name="bell" size={16} />
            <select aria-label={t.remind} value={remindDays} onChange={(e) => setRemindDays(Number(e.target.value))}>
              <option value={0}>{t.remindOff}</option>
              {[1, 2, 3, 7].map((d) => <option key={d} value={d}>{t.remind}: {d} {d === 1 ? t.day : t.days}</option>)}
            </select>
          </label>
          <span className="grow" />
          <div className="send-group">
            <button className="pill primary" disabled={busy} title="⌘/Ctrl + Enter" onClick={() => send()}>{busy ? t.sending : t.send}</button>
            <button className="pill primary later" disabled={busy} title={t.sendLater} onClick={() => setLater(true)}><Icon name="clock" size={15} /></button>
          </div>
        </div>
        {later && <TimePicker title={t.sendLater} onClose={() => setLater(false)} onPick={(at) => { setLater(false); if (at) send(at) }} />}
        {asking && (
          // in the middle of the message, over everything, so it is seen (Alex, 3 Nov 2026: at the bottom nobody saw it)
          <div className="ask" onMouseDown={(e) => { if (e.target === e.currentTarget) setAsking(false) }}>
            <div className="ask-card">
              <p>{t.discardQ}</p>
              <div className="row end">
                <button className="pill small ghost" onClick={() => setAsking(false)}>{t.keepWriting}</button>
                <button className="pill small ghost danger" onClick={() => close('discard')}>{t.discard}</button>
                <button className="pill small primary" autoFocus onClick={() => close('save')}>{t.saveDraft}</button>
              </div>
            </div>
          </div>
        )}
        {doubt && (
          <div className="ask" role="alertdialog" aria-label={t.sc_title} onMouseDown={(e) => { if (e.target === e.currentTarget) setDoubt(null) }}>
            <div className="ask-card">
              {doubt.file && <p>{t.sc_file}</p>}
              {doubt.people.map((p) => <div key={p.address} className="ask-near"><p>{t.sc_near}</p><span className="muted">{t.sc_to}</span><b>{p.address}</b><span className="muted">{t.sc_known}</span><b>{p.like}</b></div>)}
              <div className="row end">
                <button className="pill small ghost" onClick={() => { const d = doubt; setDoubt(null); send(d.at, true) }}>{t.sc_send}</button>
                {doubt.file && !doubt.people.length
                  ? <button className="pill small primary" autoFocus onClick={async () => { setDoubt(null); const p = await window.roarmail.pickFiles(); if (p.length) { setFiles((f) => [...f, ...p]); dirty.current = true } }}>{t.attach}</button>
                  : <button className="pill small primary" autoFocus onClick={() => setDoubt(null)}>{t.sc_back}</button>}
              </div>
            </div>
          </div>
        )}
        {/* the ✦ card in the middle of the message: write from words, or change what was written; the answer is shown
            here first and goes into the mail only with Use it */}
        {aiOpen && (
          <div className="ai-panel" onMouseDown={(e) => { if (e.target === e.currentTarget && !aiBusy) closeAi() }}
            onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); closeAi() } }}>
            <div className="ai-card">
              <div className="ai-top"><Icon name="spark" size={18} /><b>RoarMail AI</b><span className="grow" />
                <button className="tool small" title={t.cancel} onClick={closeAi}><Icon name="close" size={14} /></button></div>
              {aiOut == null ? (
                <>
                  <label className="ai-label">{t.ai_say}</label>
                  <div className="ai-ask">
                    <textarea autoFocus rows={3} value={aiAsk} placeholder={t.ai_ph} disabled={aiBusy}
                      onChange={(e) => setAiAsk(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); runAi(aiAsk) } }} />
                    <button className="pill primary" disabled={aiBusy || !aiAsk.trim()} onClick={() => runAi(aiAsk)}>{aiBusy ? t.ai_busy : t.ai_write}</button>
                  </div>
                  {aiText && (
                    <>
                      <label className="ai-label">{aiSel.current ? t.ai_onSel : t.ai_onAll}</label>
                      <p className="ai-quote">{aiText.length > 220 ? `${aiText.slice(0, 220)}…` : aiText}</p>
                    </>
                  )}
                </>
              ) : (
                <>
                  <label className="ai-label">{t.ai_result}</label>
                  <div className="ai-out">{aiOut}</div>
                </>
              )}
              {(aiText || aiOut != null) && (
                <div className="ai-changes">
                  {([['ai_shorter', 'Make it shorter'], ['ai_friendly', 'Make it friendlier'], ['ai_formal', 'Make it more formal'], ['ai_fix', 'Fix spelling and grammar, change nothing else'],
                    ['ai_en', 'Translate it into English'], ['ai_el', 'Translate it into Greek']] as const).map(([k, ask]) => (
                    <button key={k} className="pill small" disabled={aiBusy} onClick={() => runAi(ask, true)}>{t[k]}</button>
                  ))}
                </div>
              )}
              {aiNote && <p className="ai-note">{aiNote}</p>}
              {aiBusy && <div className="ai-busy"><span className="rt-spin" /> {t.ai_busy}</div>}
              {aiOut != null && (
                <div className="row end ai-use">
                  <button className="pill small ghost" disabled={aiBusy} onClick={() => { setAiOut(null); setAiNote('') }}>{t.ai_again}</button>
                  <button className="pill primary" disabled={aiBusy} onClick={useAi}>{t.ai_use}</button>
                </div>
              )}
            </div>
          </div>
        )}
        {/* RoarTransfer / FastTransfer going up: a card in the middle of the message with each file's bar, so it is plain
            that something is happening (Alex, 3 Nov 2026: "it vanishes, then the file appears a while later") */}
        {rt.length > 0 && (
          <div className="rt-progress" role="status" aria-live="polite">
            <div className="rt-card">
              <div className="rt-title"><span className="rt-spin" /><b>{roarReady ? 'RoarTransfer' : 'FastTransfer'}</b>
                <span className="muted small">{rt.every((f) => !(f in up)) ? t.rt_making : t.rt_up}</span></div>
              {rt.map((f) => {
                const p = Math.round((up[f] ?? (f in up ? 0 : 1)) * 100)
                return (
                  <div className="rt-file" key={f}>
                    <div className="rt-line"><span className="ellipsis">{f.split(/[\\/]/).pop()}</span><span className="muted small">{p}%</span>
                      <button className="tool small" title={t.cancel} onClick={() => window.roarmail.roarmeCancelTransfer(f)}><Icon name="close" size={12} /></button></div>
                    <div className="rt-bar"><i style={{ width: `${p}%` }} /></div>
                  </div>
                )
              })}
              <p className="muted small" style={{ margin: '8px 0 0' }}>{t.rt_keepWriting}</p>
            </div>
          </div>
        )}
        {!windowed && !pane && <div className="composer-resize" onPointerDown={resize} onDoubleClick={toggleBig} />}
      </div>
    </div>
  )
}

// a recipients field with suggestions from people already written to or heard from
type Field = 'to' | 'cc' | 'bcc'
const isAddr = (x: string) => /[^\s@<]+@[^\s@>]+\.[^\s@>]+/.test(x)
const addrOf = (x: string) => (x.match(/<([^>]+)>/)?.[1] || x).trim().toLowerCase()
const nameOf = (x: string) => x.replace(/<[^>]*>/, '').replace(/"/g, '').trim()

/**
 * To / Cc / Bcc: every finished address is a chip with its own menu (Alex, 29 Oct: menus wherever you click), the
 * field keeps only what is being typed. The value stays one "a, b, c" string, as the rest of the composer reads it.
 */
function Recipients({ label, field, value, onChange, onMove, autoFocus, extra }: {
  label: string; field: Field; value: string; onChange: (v: string) => void
  onMove?: (chip: string, to: Field) => void; autoFocus?: boolean; extra?: ReactNode
}) {
  const [hits, setHits] = useState<Address[]>([])
  const [pick, setPick] = useState(0)
  const [focus, setFocus] = useState(!!autoFocus)
  const input = useRef<HTMLInputElement>(null)
  const parts = value.split(/[,;]/).map((x) => x.trim())
  const closed = /[,;]\s*$/.test(value)
  const tail = closed ? '' : parts[parts.length - 1] || ''
  const typing = focus || !isAddr(tail) ? tail : ''
  const chips = (closed || !typing ? parts : parts.slice(0, -1)).filter(Boolean)
  const join = (list: string[], rest = '') => (list.length ? list.join(', ') + ', ' : '') + rest
  const last = typing

  useEffect(() => {
    if (last.length < 2) { setHits([]); return }
    let live = true
    window.roarmail.contacts(last).then((r) => { if (live) { setHits(r); setPick(0) } })
    return () => { live = false }
  }, [last])

  const choose = (a: Address) => { onChange(join([...chips, fmt(a)])); setHits([]); input.current?.focus() }
  const drop = (c: string) => onChange(join(chips.filter((x) => x !== c), typing))
  const menu = async (e: RMouseEvent, c: string) => {
    e.preventDefault()
    const others = (['to', 'cc', 'bcc'] as Field[]).filter((f) => f !== field)
    const id = await window.roarmail.popMenu([
      { id: 'copy', label: t.ad_copyAddress },
      { id: 'edit', label: t.rc_edit },
      null,
      ...others.map((f) => ({ id: `move:${f}`, label: `${t.rc_moveTo} ${t[f]}` })),
      null,
      { id: 'remove', label: t.rc_remove },
    ])
    if (id === 'copy') navigator.clipboard.writeText(addrOf(c))
    else if (id === 'edit') { onChange(join(chips.filter((x) => x !== c), c)); setTimeout(() => input.current?.focus(), 0) }
    else if (id === 'remove') drop(c)
    else if (id?.startsWith('move:') && onMove) { drop(c); onMove(c, id.slice(5) as Field) }
  }

  return (
    <div className="field recip" onClick={() => input.current?.focus()}>
      <span>{label}</span>
      <div className="rchips">
        {chips.map((c) => (
          <button type="button" key={c} className={`rchip ${isAddr(c) ? '' : 'bad'}`} title={addrOf(c)} onClick={(e) => { e.stopPropagation(); menu(e, c) }} onContextMenu={(e) => menu(e, c)}>
            {nameOf(c) || addrOf(c)}
          </button>
        ))}
        <input ref={input} aria-label={label} value={typing} autoFocus={autoFocus}
          onFocus={() => setFocus(true)}
          onChange={(e) => { const v = e.target.value; if (/[,;]$/.test(v) && v.slice(0, -1).trim()) onChange(join([...chips, v.slice(0, -1).trim()])); else onChange(join(chips, v)) }}
          onBlur={() => { setFocus(false); setTimeout(() => setHits([]), 150); if (isAddr(typing)) onChange(join([...chips, typing.trim()])) }}
          onKeyDown={(e) => {
            if (e.key === 'Backspace' && !typing && chips.length) { e.preventDefault(); onChange(join(chips.slice(0, -1))); return }
            if (!hits.length) { if (e.key === 'Enter' && isAddr(typing)) { e.preventDefault(); onChange(join([...chips, typing.trim()])) } return }
            if (e.key === 'ArrowDown') { e.preventDefault(); setPick((pick + 1) % hits.length) }
            if (e.key === 'ArrowUp') { e.preventDefault(); setPick((pick - 1 + hits.length) % hits.length) }
            if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); choose(hits[pick]) }
          }} />
      </div>
      {extra}
      {hits.length > 0 && (
        <ul className="suggest">
          {hits.map((a, i) => (
            <li key={a.address} className={i === pick ? 'on' : ''} onMouseDown={() => choose(a)}>
              <b>{a.name || a.address}</b>{a.name && <span className="muted"> {a.address}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

type HeaderFields = { cc: boolean; bcc: boolean; reply: boolean; pri: boolean }
const FIELDS_KEY = 'roarmail.composeFields'
const readFields = (): HeaderFields => {
  const start = { cc: false, bcc: false, reply: false, pri: true }
  try { return { ...start, ...JSON.parse(localStorage.getItem(FIELDS_KEY) || '{}') } } catch { return start }
}

const PICK_GROUPS: [ContactGroup | '', keyof typeof t][] = [['', 'hf_allContacts'], ['vip', 'ct_g_vip'], ['team', 'ct_g_team'], ['clients', 'ct_g_clients'], ['crew', 'ct_g_crew'], ['recent', 'ct_g_recent']]

/** the + at the end of To (Alex, 4 Dec 2026, A of the New Mail sample): the address book in a small window, groups on
 * the left, search and the people by letter on the right; a click adds the person to To */
function ContactPick({ onPick }: { onPick: (addr: string) => void }) {
  const [open, setOpen] = useState(false)
  const [group, setGroup] = useState<ContactGroup | ''>('')
  const [q, setQ] = useState('')
  const [list, setList] = useState<Contact[]>([])
  useEffect(() => {
    if (!open) return undefined
    let live = true
    window.roarmail.contactList(q, group).then((r) => { if (live) setList(r.filter((c) => !c.blocked && c.email)) }).catch(() => { if (live) setList([]) })
    return () => { live = false }
  }, [open, q, group])
  useEffect(() => {
    if (!open) return undefined
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false) } }
    window.addEventListener('keydown', esc, true)
    return () => window.removeEventListener('keydown', esc, true)
  }, [open])
  const letterOf = (c: Contact) => ((c.name || c.email).trim()[0] || '#').toLocaleUpperCase()
  const sorted = [...list].sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email))
  return (
    <span className="cpick" onClick={(e) => e.stopPropagation()}>
      <button type="button" className={`cpick-plus ${open ? 'on' : ''}`} title={t.hf_addContact} onClick={() => setOpen((v) => !v)}><Icon name="plus" size={14} /></button>
      {open && (
        <>
          <OutsideClose onClose={() => setOpen(false)} within=".cpick" />
          <div className="cpick-pop">
            <div className="cpick-groups">
              {PICK_GROUPS.map(([g, label]) => <button key={g || 'all'} type="button" className={group === g ? 'on' : ''} onClick={() => setGroup(g)}>{t[label] as string}</button>)}
            </div>
            <div className="cpick-main">
              <input className="cpick-q" autoFocus placeholder={t.search} value={q} onChange={(e) => setQ(e.target.value)} />
              <div className="cpick-list">
                {sorted.length === 0 && <p className="muted small cpick-none">{t.hf_noContacts}</p>}
                {sorted.map((c, i) => (
                  <div key={c.email}>
                    {(i === 0 || letterOf(sorted[i - 1]) !== letterOf(c)) && <div className="cpick-letter">{letterOf(c)}</div>}
                    <button type="button" className="cpick-row" onClick={() => { onPick(c.name ? `${c.name} <${c.email}>` : c.email); setOpen(false) }}>
                      <b>{c.name || c.email}</b>{c.name && <span className="muted">{c.email}</span>}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </>
      )}
    </span>
  )
}

/** closes a small menu on a press anywhere outside it (a veil would be caught by the window's own transform) */
function OutsideClose({ onClose, within }: { onClose: () => void; within: string }) {
  const keep = useRef(onClose); keep.current = onClose
  useEffect(() => {
    const down = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest?.(within)) keep.current() }
    document.addEventListener('mousedown', down, true)
    return () => document.removeEventListener('mousedown', down, true)
  }, [within])
  return null
}

/** the first name in a font-family list, without quotes */
const firstFamily = (stack: string) => (stack.split(',')[0] || '').trim().replace(/^['"]|['"]$/g, '')
/** the Font menu's value for a family: one of the fonts everyone has, else this computer's, else none */
function fontValue(family: string, local: string[]): string {
  if (!family) return ''
  const f = family.toLowerCase()
  const safe = SAFE_FONTS.find(([n, stack]) => n.toLowerCase() === f || firstFamily(stack).toLowerCase() === f)
  if (safe) return safe[1]
  const mine = local.find((x) => x.toLowerCase() === f)
  return mine ? localStack(mine) : local.length ? '' : localStack(family)
}

// Reading a conversation: every message of it, oldest first; the newest and the unread ones open, the rest
// folded to one line. HTML mail is cleaned (no scripts, forms or frames) and shown in a sandboxed frame;
// images from the web stay hidden until asked for, so senders cannot track opening.
import { useEscape } from '../escape'
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react'
import DOMPurify from 'dompurify'
import type { Account, Address, Invite, InviteAnswer, MessageFull, MessageRow, SecurityWarning, Settings } from '../../shared/api'
import { checkLink, isTracker, stripTracking, type LinkWarning } from '../privacy'
import { FONTS, TEXT_SIZES, fontStack, useLens } from '../look'
import { fullDate, lang, size, t, when, type Key } from '../i18n'
import { Icon } from './Icon'
import { FOLD_CSS, FWD_CSS, foldForwardHeads, foldQuotes, isForward, wireFold, wireForwards } from '../quoteFold'
import { useReorder } from '../reorder'
import { NIGHT_CSS, isPlain, nightCss, toNight } from '../darkMail'
import { SenderHover } from './Contacts'

export type ComposeKind = 'reply' | 'replyAll' | 'forward'
type RowAction = 'archive' | 'trash' | 'flag' | 'unflag' | 'unseen' | 'move' | 'snooze'
export type RoarAction = 'share' | 'task'

export function Viewer({ row, accounts, prefs, way, onCompose, onAct, onRoar, onRule, onContact, onWriteTo, onAllMail, onFind }: {
  row: MessageRow | null
  accounts: Account[]
  prefs: Settings
  /** the arrows went down or up, or a click: the message slides in from that side */
  way?: 'down' | 'up' | 'click'
  onCompose: (kind: ComposeKind, m: MessageFull) => void
  onAct: (action: RowAction) => void
  onRoar: (action: RoarAction, m: MessageFull) => void
  /** Make a Rule from This Sender (the message's menu) */
  onRule: (m: MessageFull) => void
  /** the sender's card in Contacts, and a new message to them (the hover card over their name) */
  onContact?: (email: string) => void
  onWriteTo?: (email: string) => void
  onAllMail?: (email: string) => void
  /** the menus on the subject, the date and the account: search a subject, a day's mail, an account, a rule */
  onFind?: (what: { search?: string; day?: number; account?: string; ruleSubject?: string }) => void
}) {
  const [items, setItems] = useState<MessageRow[] | null>(null)
  const [open, setOpen] = useState<Set<string>>(new Set())
  const [error, setError] = useState('')
  const last = useRef<MessageFull | null>(null)
  const shownKey = useRef<string | null>(null)
  const key = row ? row.threadId || row.id : null

  useEffect(() => {
    setError('')
    if (shownKey.current !== key) last.current = null
    if (!key) { setItems(null); return }
    let live = true
    window.roarmail.thread(key).then((list) => {
      if (!live) return
      const shown = list.length ? list : row ? [row] : []
      setItems(shown)
      const same = shownKey.current === key
      shownKey.current = key
      setOpen((prev) => {
        // a new message in the conversation keeps what was open; another conversation starts fresh
        const next = new Set(same ? prev : [])
        shown.forEach((m, i) => { if (i === shown.length - 1 || !m.seen) next.add(m.id) })
        return next
      })
    }).catch((e) => { if (live) setError(clean(e)) })
    return () => { live = false }
  }, [key, row?.count])

  // the conversation in a few lines (22 Dec 2026), only when the ✦ is pressed: it sends the messages to the AI
  const [sum, setSum] = useState<{ busy?: boolean; text?: string; error?: string } | null>(null)
  const sumFor = useRef('')
  useEffect(() => { sumFor.current = ''; setSum(null) }, [key])
  const summarise = async () => {
    if (!items?.length || !key) return
    const mine = `${key}|${Date.now()}`
    sumFor.current = mine
    setSum({ busy: true })
    const done = (v: typeof sum) => { if (sumFor.current === mine) setSum(v) }
    try {
      const all = await Promise.all(items.slice(-20).map((m) => window.roarmail.message(m.id)))
      // the newest matter most: when it is too long the oldest go first; the quote under each answer is left out
      let left = 28000
      const parts: string[] = []
      for (const m of [...all].reverse()) {
        const doc = new DOMParser().parseFromString(DOMPurify.sanitize(m.html || ''), 'text/html')
        doc.querySelectorAll('style, blockquote, .gmail_quote, .yahoo_quoted, #divRplyFwdMsg').forEach((x) => x.remove())
        const text = (m.html ? doc.body.innerText || doc.body.textContent || '' : (m.text || '').replace(/^>.*$/gm, '')).replace(/\n{3,}/g, '\n\n').trim().slice(0, 6000)
        const part = `From: ${m.fromName || m.fromEmail}\nDate: ${new Date(m.date).toString().slice(0, 21)}\n${text}`
        if (part.length > left) break
        left -= part.length; parts.unshift(part)
      }
      const me = accounts.find((a) => a.id === items[0].accountId)
      const text = await window.roarmail.ai!({ task: 'summary', instruction: lang === 'el' ? 'Greek' : 'English', thread: parts.join('\n\n---\n\n'), subject: row?.subject, me: me ? `${me.displayName || ''} <${me.email}>`.trim() : undefined })
      done(text ? { text } : { error: t.sum_none })
    } catch (e: any) {
      const m = String(e?.message || e)
      done(/ai-declined/.test(m) ? null : { error: /ai-signin/.test(m) ? t.ai_signin : /ai-limit/.test(m) ? t.ai_limit : /ai-nokey/.test(m) ? t.ai_nokey : /ai-badkey/.test(m) ? t.ai_badkey : clean(e) })
    }
  }

  if (!row) return <section className="viewer empty"><div className="empty-mark"><b>ROAR</b><i>MAIL</i></div></section>
  if (error) return <section className="viewer empty"><p className="error">{error}</p></section>
  if (!items) return <section className="viewer empty"><div className="spinner" /></section>

  const reply = (kind: ComposeKind) => { if (last.current) onCompose(kind, last.current) }

  return (
    <section className="viewer">
      {/* the actions that stood here now live in the mail's own card (Alex, 12 Dec 2026); this strip only drags the window */}
      <div className="toolbar view-drag" />

      <div className={`read in-${way || 'click'}`} key={key}>
        <h2 className="subject" onContextMenu={async (e) => {
          e.preventDefault()
          const s = row.subject || ''
          const id = await window.roarmail.popMenu([
            { id: 'copy', label: t.sm_copy, enabled: !!s },
            { id: 'search', label: t.sm_search, enabled: !!s },
            { id: 'rule', label: t.sm_rule, enabled: !!s },
          ])
          const bare = s.replace(/^\s*((re|fw|fwd|σχ|πρθ)\s*:\s*)+/i, '')
          if (id === 'copy') navigator.clipboard.writeText(s)
          else if (id === 'search') onFind?.({ search: bare })
          else if (id === 'rule') onFind?.({ ruleSubject: bare })
        }}>{row.subject || t.noSubject}{items.length > 1 && <span className="muted count-pill">{items.length}</span>}
          {items.length > 1 && !!window.roarmail.ai && <button type="button" className="sum-btn" title={t.sum_title} aria-label={t.sum_title} disabled={sum?.busy} onClick={summarise}><Icon name="spark" size={16} /></button>}</h2>
        {sum && (
          <div className="sum-card" role="status">
            <div className="sum-text">{sum.busy ? <span className="muted">{t.sum_busy}</span> : sum.error ? <span className="error">{sum.error}</span> : sum.text!.split('\n').filter((l) => l.trim()).map((l, i) => <p key={i}>{l.replace(/^[-•]\s*/, '')}</p>)}</div>
            <button type="button" className="tool small" title={t.cancel} onClick={() => { sumFor.current = ''; setSum(null) }}><Icon name="close" size={13} /></button>
          </div>
        )}
        {/* Settings > Message list > Conversations: oldest first (as written) or the newest on top */}
        {(prefs.threadOrder === 'newest' ? [...items].reverse() : items).map((m) => open.has(m.id)
          ? <MessageCard key={m.id} id={m.id} accounts={accounts} prefs={prefs} isLast={m === items[items.length - 1]}
              onLoaded={(full) => { if (m === items[items.length - 1]) last.current = full }}
              onFold={items.length > 1 ? () => setOpen((s) => { const n = new Set(s); n.delete(m.id); return n }) : undefined}
              onCompose={onCompose} onRule={onRule} onContact={onContact} onWriteTo={onWriteTo} onAllMail={onAllMail} onFind={onFind} onSnooze={() => onAct('snooze')} onThread={onAct} flagged={row.flagged} onShare={(full) => onRoar('share', full)}
              onTrash={() => { if (items.length === 1) onAct('trash'); else window.roarmail.act([m.id], 'trash').then(() => setItems((l) => (l ? l.filter((x) => x.id !== m.id) : l))).catch(() => {}) }} />
          : (
            <button key={m.id} className="folded" onClick={() => setOpen((s) => new Set(s).add(m.id))}>
              <b className={m.seen ? '' : 'unread'}>{m.fromName || m.fromEmail}</b>
              <span className="grow ellipsis muted">{m.snippet}</span>
              <span className="muted small">{when(m.date)}</span>
            </button>
          ))}
      </div>
    </section>
  )
}

function MessageCard({ id, accounts, prefs, isLast, onLoaded, onFold, onCompose, onRule, onContact, onWriteTo, onAllMail, onFind, onSnooze, onTrash, onThread, flagged, onShare }: {
  onTrash?: () => void
  onThread?: (a: RowAction) => void; flagged?: boolean; onShare?: (m: MessageFull) => void
  id: string; accounts: Account[]; prefs: Settings; isLast: boolean
  onLoaded: (m: MessageFull) => void; onFold?: () => void; onCompose: (kind: ComposeKind, m: MessageFull) => void
  onRule: (m: MessageFull) => void
  onContact?: (email: string) => void; onWriteTo?: (email: string) => void; onAllMail?: (email: string) => void
  onFind?: (what: { search?: string; day?: number; account?: string; ruleSubject?: string }) => void; onSnooze?: () => void
}) {
  const [m, setM] = useState<MessageFull | null>(null)
  const barOrder = useReorder('mailbar')
  // the message's menu (the ⋯ button, or a right-click on its header): a rule, print, PDF, .eml
  const [menu, setMenu] = useState(false)
  const shown = useRef('')
  const [error, setError] = useState('')
  const [images, setImages] = useState(false)
  const [blocked, setBlocked] = useState(false)
  const [note, setNote] = useState('')
  // the arrow on the head's foot (Alex, 12 Dec 2026): the head half as big again, kept for every mail; the mail itself
  // keeps the size its sender gave it (Alex, 12 Dec: "by mistake it makes the mail big too")
  const [big, setBigState] = useState(() => { try { return localStorage.getItem('roarmail.bigRead') === '1' } catch { return false } })
  useEffect(() => {
    const on = (e: Event) => setBigState((e as CustomEvent<boolean>).detail)
    window.addEventListener('roarmail-big', on)
    return () => window.removeEventListener('roarmail-big', on)
  }, [])
  const setBig = (v: boolean) => { try { localStorage.setItem('roarmail.bigRead', v ? '1' : '0') } catch { /* ignore */ } window.dispatchEvent(new CustomEvent('roarmail-big', { detail: v })) }

  useEffect(() => {
    let live = true
    let timer: ReturnType<typeof setTimeout> | undefined
    window.roarmail.message(id).then((x) => {
      if (!live) return
      // the shield (1 Nov 2026): a dangerous message never loads pictures by itself, whatever the settings say
      setM(x); setImages(x.security.level !== 'danger' && (x.imagesAllowed || prefs.remoteImages)); setBlocked(x.senderBlocked); onLoaded(x)
      // Settings > General > Mark as read: after a few seconds open (on opening is done by the engine; never = by hand)
      if (!x.seen && prefs.markRead === 'delay') timer = setTimeout(() => { if (live) window.roarmail.act([x.id], 'seen') }, 2500)
    }).catch((e) => { if (live) setError(clean(e)) })
    return () => { live = false; clearTimeout(timer) }
  }, [id])

  if (error) return <article className="card"><p className="error">{error}</p></article>
  if (!m) return <article className="card"><div className="spinner" /></article>

  const acc = accounts.find((a) => a.id === m.accountId)
  const people = (list: Address[]) => list.map((a) => (acc && a.address.toLowerCase() === acc.email.toLowerCase() ? a.address : a.name || a.address)).join(', ')
  // every name in the head is a button (Alex, 29 Oct: "the right functions when you click on the addresses, and save it"):
  // write to them, copy the address, keep them in Contacts or open their card, all mail with them, block
  const personMenu = async (e: ReactMouseEvent, a: Address) => {
    e.preventDefault(); e.stopPropagation()
    const email = a.address.toLowerCase()
    const known = await window.roarmail.contactCard(email).catch(() => null)
    const pick = await window.roarmail.popMenu([
      { id: 'write', label: t.ct_write },
      { id: 'copy', label: t.ad_copyAddress },
      { id: 'copyName', label: t.ad_copyName, enabled: !!a.name },
      null,
      { id: 'card', label: known && (known.name || known.phone || known.company) ? t.ct_card : t.ad_save },
      { id: 'all', label: t.ct_allMail },
      null,
      { id: 'block', label: known?.blocked ? t.unblockSender : t.blockSender },
    ])
    if (pick === 'write') onWriteTo?.(email)
    else if (pick === 'copy') navigator.clipboard.writeText(email)
    else if (pick === 'copyName') navigator.clipboard.writeText(a.name ? `${a.name} <${email}>` : email)
    else if (pick === 'card') { if (a.name && !known?.name) await window.roarmail.saveContact(email, { name: a.name }); onContact?.(email) }
    else if (pick === 'all') onAllMail?.(email)
    else if (pick === 'block') { await window.roarmail.blockSender(email, !known?.blocked, a.name || undefined); toast(known?.blocked ? `${t.unblock}: ${email}` : t.blockedNote) }
  }
  const toggleBlock = () => {
    if (!blocked && !confirm(`${t.blockQ}\n\n${m.fromEmail}`)) return
    // the address and the name from any address; the message goes to Junk (2 Nov 2026), unblocking takes both off
    window.roarmail.blockSender(m.fromEmail, !blocked, m.fromName || undefined)
      .then(() => { if (!blocked) window.roarmail.act([m.id], 'junk').catch(() => {}) }).catch(() => {})
    setBlocked(!blocked); setNote(blocked ? '' : t.blockedNote)
  }
  // the message's ⋯ and right-click on its head: one native menu in groups (Alex, 29 Oct: tidy the menus)
  const moreMenu = async (e: ReactMouseEvent) => {
    e.preventDefault(); e.stopPropagation()
    // in a narrow window the capsule keeps what is used most and the rest is here (22 Dec 2026; look.css, @container head)
    const bar = (e.currentTarget as HTMLElement).closest('.head')?.querySelector('.card-tools')
    const away = (k: string) => { const b = bar?.querySelector<HTMLElement>(`[data-k="${k}"]`); return !!b && !b.offsetWidth }
    const folded = [
      { id: 'archive', label: t.archiveIt, icon: 'archive' }, { id: 'flag', label: flagged ? t.unflag : t.flag, icon: 'star' },
      { id: 'move', label: t.moveTo, icon: 'folder' }, { id: 'snooze', label: t.snoozeIt, icon: 'clock' }, { id: 'unseen', label: t.markUnread, icon: 'unread' },
      { id: 'block', label: blocked ? t.unblockSender : t.blockSender, icon: 'block' }, { id: 'print', label: t.mm_print, icon: 'print' }, { id: 'pdf', label: t.mm_pdf, icon: 'download' },
    ].filter((x) => away(x.id === 'unseen' ? 'unread' : x.id))
    const id = await window.roarmail.popMenu([
      ...folded, ...(folded.length ? [null] : []),
      { id: 'card', label: `${t.ct_card} · ${m.fromName || m.fromEmail}`, icon: 'person' },
      { id: 'all', label: t.ct_allMail, icon: 'target' },
      { id: 'rule', label: t.ru_fromSender, icon: 'funnel' },
      null,
      { id: 'eml', label: t.mm_eml, icon: 'download' },
    ])
    if (id === 'reply' || id === 'replyAll' || id === 'forward') onCompose(id, m)
    else if (id === 'move' || id === 'snooze' || id === 'unseen' || id === 'archive') onThread?.(id)
    else if (id === 'flag') onThread?.(flagged ? 'unflag' : 'flag')
    else if (id === 'block') toggleBlock()
    else if (id === 'card') onContact?.(m.fromEmail)
    else if (id === 'all') onAllMail?.(m.fromEmail)
    else if (id === 'rule' || id === 'print' || id === 'pdf' || id === 'eml') pick(id)
  }
  const dateMenu = async (e: ReactMouseEvent) => {
    e.preventDefault(); e.stopPropagation()
    const day = new Date(m.date); day.setHours(0, 0, 0, 0)
    const id = await window.roarmail.popMenu([
      { id: 'day', label: t.dm_day },
      { id: 'snooze', label: t.snoozeUntil, enabled: !!onSnooze },
      null,
      { id: 'copy', label: t.dm_copy },
    ])
    if (id === 'day') onFind?.({ day: day.getTime() })
    else if (id === 'snooze') onSnooze?.()
    else if (id === 'copy') navigator.clipboard.writeText(fullDate(m.date))
  }
  const accountMenu = async (e: ReactMouseEvent) => {
    e.preventDefault(); e.stopPropagation()
    if (!acc) return
    const id = await window.roarmail.popMenu([
      { id: 'inbox', label: `${t.am_inbox} ${acc.description || acc.email}` },
      { id: 'copy', label: t.ad_copyAddress },
    ])
    if (id === 'inbox') onFind?.({ account: acc.id })
    else if (id === 'copy') navigator.clipboard.writeText(acc.email)
  }
  const fileMenu = async (e: ReactMouseEvent, a: MessageFull['attachments'][number]) => {
    e.preventDefault(); e.stopPropagation()
    const id = await window.roarmail.popMenu([
      { id: 'open', label: window.roarmail.platform === 'darwin' ? t.preview : t.open },
      { id: 'save', label: t.fl_saveAs },
      { id: 'name', label: t.fl_copyName },
      null,
      { id: 'forward', label: t.fl_forward },
      { id: 'all', label: t.fl_allFrom },
    ])
    if (id === 'open') window.roarmail.openAttachment(a.id).catch((e) => toast(clean(e)))
    else if (id === 'save') window.roarmail.saveAttachment(a.id).then((p) => { if (p) toast(`${t.savedTo} ${p.split(/[\\/]/).slice(-2, -1)[0] || ''}`) }).catch((e) => toast(clean(e)))
    else if (id === 'name') navigator.clipboard.writeText(a.filename)
    else if (id === 'forward') onCompose('forward', m)
    else if (id === 'all') onContact?.(m.fromEmail)
  }
  const chips = (list: Address[]) => list.map((a, i) => (
    <span key={a.address + i}>{i > 0 && ', '}<button type="button" className="addr" title={a.address} onClick={(e) => personMenu(e, a)} onContextMenu={(e) => personMenu(e, a)}>
      {acc && a.address.toLowerCase() === acc.email.toLowerCase() ? a.address : a.name || a.address}</button></span>
  ))

  const toast = (text: string) => window.dispatchEvent(new CustomEvent('roarmail-toast', { detail: text }))
  const pick = async (what: 'rule' | 'print' | 'pdf' | 'eml') => {
    setMenu(false)
    try {
      if (what === 'rule') onRule(m)
      else if (what === 'print') await window.roarmail.printMessage(printPage(m, shown.current))
      else if (what === 'pdf') { const p = await window.roarmail.saveMessagePdf(printPage(m, shown.current), m.subject || t.noSubject); if (p) toast(`${t.savedTo} ${p.split(/[\\/]/).slice(-2, -1)[0] || ''}`) }
      else { const p = await window.roarmail.saveMessageEml(m.id); if (p) toast(`${t.savedTo} ${p.split(/[\\/]/).slice(-2, -1)[0] || ''}`) }
    } catch (e) { toast(clean(e)) }
  }

  return (
    <article className={`card ${isLast ? 'last' : ''} ${big ? 'big-read' : ''}`}>
      <header className="head" onClick={onFold} style={{ cursor: onFold ? 'pointer' : undefined }} onContextMenu={(e) => moreMenu(e)}>
        {/* no sender picture in a message (Alex, 12 Dec 2026): the name alone, a little larger */}
        <div className="who">
          <div className="who-line" title={big ? undefined : `${m.fromName ? `${m.fromName} <${m.fromEmail}>` : m.fromEmail}\n${t.to}: ${people(m.to)}${m.cc.length ? `\n${t.cc}: ${people(m.cc)}` : ''}`}><SenderHover email={m.fromEmail} name={m.fromName} pictures={prefs.senderPictures} onOpen={onContact} onWrite={onWriteTo}><b className="addr-name" onClick={(e) => personMenu(e, { name: m.fromName, address: m.fromEmail })} onContextMenu={(e) => personMenu(e, { name: m.fromName, address: m.fromEmail })}>{m.fromName || m.fromEmail}</b></SenderHover>
            {/* the addresses on the name's line (Alex, 12 Dec 2026), the date over at the right */}
            <span className="head-sub">{m.fromName && <button type="button" className="addr" onClick={(e) => personMenu(e, { name: m.fromName, address: m.fromEmail })} onContextMenu={(e) => personMenu(e, { name: m.fromName, address: m.fromEmail })}>{m.fromEmail}</button>}
              <span className="head-to"><Icon name="forward" size={11} /> {chips(m.to)}{m.cc.length > 0 && <> · {t.cc}: {chips(m.cc)}</>}</span></span>
          </div>
        </div>
        <div className="head-rt">
        <span className="head-when" title={fullDate(m.date)} onClick={(e) => e.stopPropagation()}><button type="button" className="addr" title={t.dm_title} onClick={(e) => dateMenu(e)} onContextMenu={(e) => dateMenu(e)}><span className="hw-full">{fullDate(m.date)}</span><span className="hw-short">{when(m.date)}</span></button></span>
        {acc && <div className="muted small date" onClick={(e) => e.stopPropagation()}><button type="button" className="acc-dot-btn" title={acc.email} onClick={(e) => accountMenu(e)} onContextMenu={(e) => accountMenu(e)}><i className="acc-dot" style={{ background: acc.color }} /></button></div>}
        <div className="card-tools" ref={barOrder} onClick={(e) => e.stopPropagation()}>
          {/* the message's own actions sit with the head, in one capsule (Alex, 12 Dec 2026, 3 of the samples) */}
          {onTrash && <button data-k="trash" className="tool small" title={t.trashIt} onClick={onTrash}><Icon name="trash" size={15} /></button>}
          <button data-k="reply" className="tool small" title={t.reply} onClick={() => onCompose('reply', m)}><Icon name="reply" size={15} /></button>
          <button data-k="replyAll" className="tool small" title={t.replyAll} onClick={() => onCompose('replyAll', m)}><Icon name="replyAll" size={15} /></button>
          <button data-k="forward" className="tool small" title={t.forward} onClick={() => onCompose('forward', m)}><Icon name="forward" size={15} /></button>
          {onThread && <>
            <span data-k="sep1" className="cap-sep" />
            <button data-k="archive" className="tool small" title={`${t.archiveIt} (E)`} onClick={() => onThread('archive')}><Icon name="archive" size={15} /></button>
            <button data-k="move" className="tool small" title={`${t.moveTo} (M)`} onClick={() => onThread('move')}><Icon name="folder" size={15} /></button>
            <button data-k="snooze" className="tool small" title={`${t.snoozeIt} (B)`} onClick={() => onThread('snooze')}><Icon name="clock" size={15} /></button>
            <button data-k="flag" className={`tool small ${flagged ? 'on' : ''}`} title={`${flagged ? t.unflag : t.flag} (S)`} onClick={() => onThread(flagged ? 'unflag' : 'flag')}><Icon name="star" size={15} filled={flagged} /></button>
            <button data-k="unread" className="tool small" title={`${t.markUnread} (U)`} onClick={() => onThread('unseen')}><Icon name="unread" size={15} /></button>
            <span data-k="sep2" className="cap-sep" />
          </>}
          <button data-k="block" className={`tool small ${blocked ? 'on-danger' : ''}`} title={blocked ? t.unblockSender : t.blockSender}
            onClick={toggleBlock}><Icon name="block" size={16} /></button>
          {/* what the ⋯ menu held, as buttons of their own (Alex, 12 Dec 2026: "everything in this bar, no dots") */}
          <span data-k="sep3" className="cap-sep" />
          <button data-k="print" className="tool small" title={t.mm_print} onClick={() => pick('print')}><Icon name="print" size={15} /></button>
          <button data-k="pdf" className="tool small" title={t.mm_pdf} onClick={() => pick('pdf')}><Icon name="download" size={15} /></button>
          {/* the less used ones under ⋯ (Alex, 12 Dec 2026) */}
          <button data-k="more" className="tool small" title={t.mm_more} onClick={(e) => moreMenu(e)}><Icon name="more" size={16} /></button>
        </div>
        </div>
        {/* the big head names everyone, each with their address, on as many lines as it takes (Alex, 24 Dec 2026) */}
        {big && (
          <div className="head-all" onClick={(e) => e.stopPropagation()}>
            {([[t.to, m.to], [t.cc, m.cc]] as [string, Address[]][]).filter(([, l]) => l.length).map(([label, l]) => (
              <div className="head-all-row" key={label}><span className="head-all-k">{label}:</span>
                <div className="head-all-l">{l.map((a, i) => (
                  <button type="button" className="addr" key={a.address + i} onClick={(e) => personMenu(e, a)} onContextMenu={(e) => personMenu(e, a)}>
                    {a.name && a.name !== a.address && <b>{a.name}</b>}<span>{a.address}</span></button>))}</div></div>
            ))}
          </div>
        )}
        <button type="button" className="head-grow" title={big ? t.readSmaller : t.readBigger} aria-label={big ? t.readSmaller : t.readBigger}
          onClick={(e) => { e.stopPropagation(); setBig(!big) }}><Icon name="chevron" size={12} /></button>
      </header>

      {m.invite && <InviteCard m={m} invite={m.invite} />}
      <SecurityBanner m={m} />
      {(m.listUnsubscribe || note) && (
        <div className="row unsub-row">
          {m.listUnsubscribe && <button className="link small" onClick={async () => {
            if (!confirm(`${t.unsubscribeQ}\n\n${m.fromName || m.fromEmail}`)) return
            const r = await window.roarmail.unsubscribe(m.id).catch(() => 'none' as const)
            setNote(r === 'done' ? t.unsubDone : r === 'sent' ? t.unsubSent : r === 'opened' ? t.unsubOpened : t.unsubNone)
          }}>{m.oneClickUnsubscribe ? t.unsubscribeOne : t.unsubscribe}</button>}
          {note && <span className="muted small">{note}</span>}
        </div>
      )}

      <Body m={m} images={images && !prefs.privacyMode} prefs={prefs} shown={shown} renderBanner={(blocked) => blocked && prefs.privacyMode ? (
        <div className="banner"><Icon name="shield" size={16} /> <span>{t.privacyModeOn}</span></div>
      ) : blocked && !images ? (
        <div className="banner"><Icon name="image" size={16} /> <span>{t.images}</span>
          <button className="pill small" onClick={() => setImages(true)}>{t.showImages}</button>
          {m.security.level !== 'danger' && <button className="pill small ghost" onClick={() => { window.roarmail.allowImages(m.fromEmail); setImages(true) }}>{t.alwaysImages}</button>}
        </div>
      ) : null} />

      {m.attachments.length > 0 && (
        <div className="atts">
          {m.attachments.map((a) => (
            <div className="att" key={a.id} onContextMenu={(e) => fileMenu(e, a)}>
              <span className="att-kind" data-k={attKind(a.filename)}>{(a.filename.split('.').pop() || '').slice(0, 4).toUpperCase() || '·'}</span>
              <button className="att-name" onClick={() => window.roarmail.openAttachment(a.id).catch((e) => window.dispatchEvent(new CustomEvent('roarmail-toast', { detail: clean(e) })))} title={window.roarmail.platform === 'darwin' ? t.preview : t.open}>{a.filename}</button>
              <span className="att-size muted small">{size(a.size)}</span>
              <span className="att-acts">
              <button className="tool small" title={t.mm_more} onClick={(e) => fileMenu(e, a)}><Icon name="more" size={16} /></button>
              <button className="tool small" title={t.save} onClick={() => window.roarmail.saveAttachment(a.id).then((p) => {
                if (p && prefs.downloadsFolder) window.dispatchEvent(new CustomEvent('roarmail-toast', { detail: `${t.savedTo} ${p.split(/[\\/]/).slice(-2, -1)[0] || ''}` }))
              }).catch((e) => window.dispatchEvent(new CustomEvent('roarmail-toast', { detail: clean(e) })))}><Icon name="download" size={16} /></button>
              </span>
            </div>
          ))}
        </div>
      )}
    </article>
  )
}

/** each warning as one short line (the shield, 1 Nov 2026) */
function warningLine(k: SecurityWarning, m: MessageFull): ReactNode {
  const sec = m.security
  switch (k) {
    case 'auth': return t.sec_auth
    case 'nameSpoof': return t.sec_name
    case 'replyTo': return <>{t.sec_reply} <b>{sec.replyTo}</b></>
    case 'brand': return t.sec_brand.split('{b}').join(sec.brand || '')
    case 'lookalike': return sec.brand ? t.sec_lookalike.split('{b}').join(sec.brand) : t.sec_punycode
    case 'attachment': return <>{t.sec_file} <b>{(sec.files || []).join(', ')}</b></>
    case 'links': return (sec.links || 1) === 1 ? t.sec_link1 : t.sec_linksN.replace('{n}', String(sec.links))
    case 'urgent': return t.sec_urgent
  }
}

function SecurityBanner({ m }: { m: MessageFull }) {
  const w = m.security.warnings
  if (!w.length) return null
  // danger: red, titled Careful, one reason a line; one milder warning keeps the soft banner
  if (m.security.level === 'danger') return (
    <div className="banner danger-banner shield-banner">
      <Icon name="shieldAlert" size={16} />
      <span>
        <b className="block">{t.sec_careful}</b>
        {w.map((k) => <span key={k} className="block small">{warningLine(k, m)}</span>)}
        <span className="block small muted">{t.sec_carefulHint}</span>
      </span>
    </div>
  )
  return (
    <div className="banner">
      <Icon name="info" size={16} />
      <span>{w.map((k, i) => <span key={k}>{i > 0 && ' '}{warningLine(k, m)}</span>)}</span>
    </div>
  )
}

/** is the window dark now (Settings > Appearance, or the system changing by itself) */
const useNight = () => useSyncExternalStore((cb) => {
  const o = new MutationObserver(cb)
  o.observe(document.documentElement, { attributes: true, attributeFilter: ['data-mode'] })
  return () => o.disconnect()
}, () => document.documentElement.dataset.mode === 'dark')

// the message body in a sandboxed frame: no scripts, links open in the browser, remote images on request
export function Body({ m, images, prefs, renderBanner, shown }: { m: MessageFull; images: boolean; prefs: Settings; renderBanner: (blocked: boolean) => ReactNode; shown?: { current: string } }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [height, setHeight] = useState(120)
  const [hover, setHover] = useState('')
  const [sheet, setSheet] = useState<{ url: string; host: string; warnings: LinkWarning[] } | null>(null)
  useEscape(() => setSheet(null), !!sheet)
  const sizer = useRef<ResizeObserver | null>(null)
  useEffect(() => () => sizer.current?.disconnect(), [])

  const night = useNight()
  // this mail as its sender made it, asked for with the button on its corner
  const [asSent, setAsSent] = useState(false)
  const { html: paper, dark, blocked, trackers } = useMemo(() => {
    let blocked = false
    let trackers = 0
    // plain text: lines quoted with > get their level, for the quote colours
    const plain = (m.text || '').split('\n').map((line) => {
      const lvl = Math.min(3, (line.match(/^(\s*>)+/)?.[0].match(/>/g) || []).length)
      const html = prefs.detectLinks ? linkify(line) : escapeHtml(line)
      return lvl ? `<span class="q${lvl}">${html}</span>` : html
    }).join('\n')
    const source = m.html || `<pre class="plain">${plain}</pre>`
    DOMPurify.removeAllHooks()
    DOMPurify.addHook('afterSanitizeAttributes', (node: Element) => {
      if (node.tagName === 'A' || node.tagName === 'AREA') { node.setAttribute('target', '_blank'); node.setAttribute('rel', 'noreferrer') }
      // tracking pixels never load, not even with images shown
      if (node.tagName === 'IMG' && prefs.blockTrackers && isTracker(node)) {
        trackers++
        node.removeAttribute('src'); node.setAttribute('width', '0'); node.setAttribute('height', '0'); node.setAttribute('style', 'display:none')
        return
      }
      for (const attr of ['src', 'background', 'poster']) {
        const v = node.getAttribute(attr)
        if (v && /^(https?:)?\/\//i.test(v) && !images) { blocked = true; node.setAttribute(`data-blocked-${attr}`, v); node.removeAttribute(attr) }
      }
      const style = node.getAttribute('style')
      if (style && /url\(/i.test(style) && !images) { blocked = true; node.setAttribute('style', style.replace(/url\([^)]*\)/gi, 'none')) }
    })
    const clean = DOMPurify.sanitize(source, {
      WHOLE_DOCUMENT: true, FORBID_TAGS: ['script', 'iframe', 'frame', 'object', 'embed', 'form', 'input', 'button', 'textarea', 'select', 'meta', 'link', 'base'],
      FORBID_ATTR: ['srcset'], ALLOW_UNKNOWN_PROTOCOLS: false, ADD_DATA_URI_TAGS: ['img'],
    }) as string
    DOMPurify.removeAllHooks()
    // the earlier conversation inside a reply folds under a ••• pill (Alex, 8 Dec 2026); a forward stays whole
    let folded = clean
    {
      const d = new DOMParser().parseFromString(clean, 'text/html')
      let changed = !isForward(m.subject) && foldQuotes(d)
      // a forward's head shrinks to one line, "Forwarded from … · date" (Alex, 12 Dec 2026)
      if (foldForwardHeads(d, t.fwdFrom)) changed = true
      if (changed) folded = d.documentElement.outerHTML
    }
    // Settings > Fonts & colours: the message font (mail without its own), fixed width for plain text, quotes by level
    const font = fontStack(prefs.messageFont, FONTS[0][2])
    const mono = fontStack(prefs.monoFont, FONTS.find(([k]) => k === 'mono')![2])
    const q = prefs.quoteColors ? [prefs.quote1, prefs.quote2, prefs.quote3].map((c) => (/^#[0-9a-f]{3,8}$/i.test(c || '') ? c : '#999')) : null
    const quotes = q
      ? `blockquote{margin:0 0 0 4px;padding-left:12px;border-left:3px solid ${q[0]};color:${q[0]}}blockquote blockquote{border-left-color:${q[1]};color:${q[1]}}
        blockquote blockquote blockquote{border-left-color:${q[2]};color:${q[2]}}.q1{color:${q[0]}}.q2{color:${q[1]}}.q3{color:${q[2]}}`
      : 'blockquote{margin:0 0 0 4px;padding-left:12px;border-left:3px solid #ddd;color:#555}'
    const css = `<style>html,body{margin:0;padding:0;background:#fff;color:#1a1a1a;font:${TEXT_SIZES[prefs.textSize] ?? 15.5}px/1.55 ${font};word-wrap:break-word;overflow-wrap:anywhere}
      body{padding:18px 22px}img{max-width:100%;height:auto}pre.plain{white-space:pre-wrap;font:inherit;margin:0}a{color:#c00000}
      ${prefs.plainMono ? `pre.plain{font-family:${mono};font-size:.92em}` : ''}${quotes}table{max-width:100%}${FOLD_CSS}${FWD_CSS}</style>`
    // with pictures off, the frame itself refuses anything from the network (security review 29 Oct 2026): a <style>
    // block, an entity-hidden address, image-set() or an SVG image could otherwise still call home
    // with pictures on, still only the web: never file: (on Windows //host/x would be a network share that sends the
    // person's login hash, security review 1 Nov 2026), no scripts, frames or forms
    const csp = images
      ? `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: http: data: cid: blob:; style-src 'unsafe-inline' https:; font-src https: data:; media-src https: data:">`
      : `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: cid: blob:; style-src 'unsafe-inline'; font-src data:">`
    // the same mail for the night, only when it is plain enough to turn over (darkMail.ts)
    let dark: string | null = null
    if (prefs.darkRead !== false) {
      const d = new DOMParser().parseFromString(folded, 'text/html')
      if (isPlain(d)) { toNight(d); dark = csp + nightCss(css) + `<style>${NIGHT_CSS}</style>` + d.documentElement.outerHTML }
    }
    return { html: csp + css + folded, dark, blocked, trackers }
  }, [m, images, prefs.detectLinks, prefs.blockTrackers, prefs.textSize, prefs.messageFont, prefs.monoFont, prefs.plainMono, prefs.quoteColors, prefs.quote1, prefs.quote2, prefs.quote3, prefs.darkRead])
  const inDark = night && !!dark && !asSent
  const html = inDark ? dark! : paper
  // what Print and Save as PDF put on paper: the body exactly as shown here
  if (shown) shown.current = paper

  useEffect(() => {
    const f = frame.current
    if (!f) return
    const onLoad = () => {
      const doc = f.contentDocument
      if (!doc) return
      const fit = () => setHeight(Math.max(60, doc.documentElement.scrollHeight))
      fit()
      sizer.current?.disconnect()
      sizer.current = new ResizeObserver(fit)
      sizer.current.observe(doc.body)
      doc.querySelectorAll('img').forEach((img) => img.addEventListener('load', fit))
      wireFold(doc, fit)
      wireForwards(doc, fit)
      // hovering a link shows where it really goes; a link that looks wrong asks first
      doc.addEventListener('mouseover', (e) => {
        const a = (e.target as Element).closest?.('a,area')
        setHover(a ? (prefs.stripTracking ? stripTracking(a.getAttribute('href') || '') : a.getAttribute('href') || '') : '')
      })
      doc.addEventListener('mouseleave', () => setHover(''))
      // the keyboard goes on working after a click in the mail (22 Dec 2026: the arrows, Delete and the letters stopped,
      // since the keys went to the mail's own frame): each key is handed to the window; copying and selecting stay here
      doc.addEventListener('keydown', (e) => {
        if ((e.metaKey || e.ctrlKey) && /^(KeyC|KeyA|KeyX)$/.test(e.code)) return
        const k = new KeyboardEvent('keydown', { key: e.key, code: e.code, shiftKey: e.shiftKey, metaKey: e.metaKey, ctrlKey: e.ctrlKey, altKey: e.altKey, repeat: e.repeat, bubbles: true, cancelable: true })
        f.dispatchEvent(k)
        if (k.defaultPrevented) e.preventDefault()
      })
      doc.addEventListener('click', (e) => {
        const a = (e.target as Element).closest?.('a,area')
        if (!a) return
        e.preventDefault()
        let href = a.getAttribute('href') || ''
        if (/^tel:/i.test(href)) { window.roarmail.openExternal(href); return }
        if (!/^(https?:|mailto:)/i.test(href)) return
        if (prefs.stripTracking) href = stripTracking(href)
        const check = checkLink(href, a.textContent || '')
        // the shield's red banner (1 Nov 2026): every link of the message asks first, and says why
        const why: LinkWarning[] = ['suspicious', ...check.warnings]
        if (m.security.level === 'danger') setSheet({ ...check, warnings: why })
        else if (check.warnings.some((w) => w !== 'insecure')) setSheet(check)
        else window.roarmail.openExternal(href)
      })
    }
    f.addEventListener('load', onLoad)
    return () => f.removeEventListener('load', onLoad)
  }, [html, prefs.stripTracking, m.security.level])

  return (
    <>
      {renderBanner(blocked)}
      {trackers > 0 && <div className="shield"><Icon name="shield" size={14} /> {trackers === 1 ? t.tracker1 : `${trackers} ${t.trackersN}`}</div>}
      <div className="body-wrap">
        {night && dark && <button type="button" className="body-mode" title={asSent ? t.nightOn : t.nightOff} aria-label={asSent ? t.nightOn : t.nightOff} onClick={() => setAsSent(!asSent)}><Icon name={asSent ? 'moon' : 'sun'} size={13} /></button>}
        <iframe ref={frame} className={`body ${inDark ? 'night' : ''}`} aria-label={t.message} sandbox="allow-same-origin" srcDoc={html} style={{ height }} />
        {hover && <div className="hover-url">{hover}</div>}
      </div>
      {sheet && (
        <div className="sheet-wrap" onMouseDown={(e) => { if (e.target === e.currentTarget) setSheet(null) }}>
          <div className="sheet link-sheet">
            <div className="row"><Icon name="shieldAlert" size={20} /><h3 className="grow">{t.linkCheck}</h3></div>
            <p className="muted small">{t.linkGoesTo}</p>
            <p className="link-host">{sheet.host}</p>
            <p className="link-url">{sheet.url}</p>
            <ul className="warn-list">{sheet.warnings.map((w) => <li key={w}>{t[`lw_${w}` as Key]}</li>)}</ul>
            <div className="row end">
              <button className="pill ghost" onClick={() => { navigator.clipboard.writeText(sheet.url); setSheet(null) }}>{t.copyLink}</button>
              <button className="pill ghost danger" onClick={() => { window.roarmail.openExternal(sheet.url); setSheet(null) }}>{t.openAnyway}</button>
              <button className="pill primary" autoFocus onClick={() => setSheet(null)}>{t.cancel}</button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}

const clean = (e: any) => String(e?.message || e).replace(/^.*Error:\s*/, '')

/** Print / Save as PDF: the shown body with the message's header on top (from, to, cc, date, subject) */
function printPage(m: MessageFull, body: string) {
  const line = (k: string, v: string) => (v ? `<tr><th>${escapeHtml(k)}</th><td>${escapeHtml(v)}</td></tr>` : '')
  const people = (l: Address[]) => l.map((a) => (a.name ? `${a.name} <${a.address}>` : a.address)).join(', ')
  const head = `<div class="rm-print-head"><table>${line(t.from, m.fromName ? `${m.fromName} <${m.fromEmail}>` : m.fromEmail)}${line(t.to, people(m.to))}`
    + `${line(t.cc, people(m.cc))}${line(t.so_date, fullDate(m.date))}${line(t.subject, m.subject || t.noSubject)}</table></div>`
  const css = `<style>@page{margin:14mm}.rm-print-head{font:12.5px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif;color:#1a1a1a;padding:0 0 12px;margin:0 0 14px;border-bottom:1px solid #ccc}
    .rm-print-head table{border-collapse:collapse}.rm-print-head th{text-align:right;color:#666;font-weight:600;padding:2px 12px 2px 0;vertical-align:top;white-space:nowrap}.rm-print-head td{padding:2px 0}</style>`
  const page = /<body[^>]*>/i.test(body) ? body.replace(/<body[^>]*>/i, (b) => b + head) : head + body
  return `<!doctype html><meta charset="utf-8"><title>${escapeHtml(m.subject || t.noSubject)}</title>${css}${page}`
}

const LOC = lang === 'el' ? 'el-GR' : undefined
/** when an invitation is, in this computer's zone (an all-day event: its days, as written) */
function inviteWhen(v: Invite): string {
  if (v.allDay) {
    const day = (ms: number) => new Date(ms).toLocaleDateString(LOC, { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
    const last = v.end && v.end - v.start > 864e5 ? v.end - 864e5 : null
    return `${day(v.start)}${last ? ` - ${day(last)}` : ''} · ${t.inv_allDay}`
  }
  const date = (ms: number) => new Date(ms).toLocaleDateString(LOC, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  const time = (ms: number) => new Date(ms).toLocaleTimeString(LOC, { hour: '2-digit', minute: '2-digit' })
  if (!v.end) return `${date(v.start)} · ${time(v.start)}`
  const sameDay = new Date(v.start).toDateString() === new Date(v.end - 1).toDateString()
  return sameDay ? `${date(v.start)} · ${time(v.start)} - ${time(v.end)}` : `${date(v.start)} ${time(v.start)} - ${date(v.end)} ${time(v.end)}`
}

/** the invite card at the top of a message: what, when, where, who; Accept / Maybe / Decline and Add to Calendar */
function InviteCard({ m, invite }: { m: MessageFull; invite: Invite }) {
  const [answer, setAnswer] = useState<InviteAnswer | null>(invite.answer)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const cancelled = invite.method === 'CANCEL'
  const asks = invite.method === 'REQUEST'
  const answerLens = useLens<HTMLDivElement>(`${answer || ''}|${asks}`)
  const who = invite.organizer ? invite.organizer.name || invite.organizer.address : ''
  const reply = async (a: InviteAnswer) => {
    setBusy(true); setError(''); setNote('')
    try { await window.roarmail.answerInvite(m.id, a); setAnswer(a); setNote(`${t.inv_sent} ${invite.organizer?.address || ''}`) }
    catch (e) { const c = clean(e); setError(c === 'no-organizer' ? t.inv_noOrganizer : c) }
    setBusy(false)
  }
  const choices: [InviteAnswer, Key][] = [['accepted', 'inv_accept'], ['tentative', 'inv_maybe'], ['declined', 'inv_decline']]
  return (
    <div className={`invite ${cancelled ? 'cancelled' : ''}`}>
      <div className="invite-day" aria-hidden="true">
        <small>{new Date(invite.start).toLocaleDateString(LOC, { month: 'short', ...(invite.allDay ? { timeZone: 'UTC' } : {}) })}</small>
        <b>{new Date(invite.start).toLocaleDateString(LOC, { day: 'numeric', ...(invite.allDay ? { timeZone: 'UTC' } : {}) })}</b>
      </div>
      <div className="invite-info">
        <div className="row">
          <span className={`chip invite-chip ${cancelled ? 'off' : ''}`}><i className="chip-dot" />{cancelled ? t.inv_cancelled : t.inv_invite}</span>
          {answer && !cancelled && <span className="muted small">{t[`inv_${answer}` as Key]}</span>}
        </div>
        <b className="invite-title">{invite.title || t.noSubject}</b>
        <span className="small">{inviteWhen(invite)}</span>
        {invite.location && <span className="muted small">{invite.location}</span>}
        {who && <span className="muted small">{t.inv_by}: {who}</span>}
        {cancelled && <span className="muted small">{t.inv_cancelledNote}</span>}
        <div className="row invite-actions">
          {asks && (
            <div className="seg lens" ref={answerLens}>
              {choices.map(([a, label]) => (
                <button key={a} className={answer === a ? 'on' : ''} disabled={busy || !invite.organizer} onClick={() => reply(a)}>{t[label]}</button>
              ))}
            </div>
          )}
          <button className="pill small" onClick={() => window.roarmail.inviteToCalendar(m.id).catch((e) => setError(clean(e)))}>
            <Icon name="calendar" size={14} /> {cancelled || !asks ? t.inv_open : t.inv_add}</button>
        </div>
        {note && <span className="small ok-text">{note}</span>}
        {error && <span className="small error">{error}</span>}
      </div>
    </div>
  )
}
// Settings > Advanced > Detect in messages: web links, email addresses and phone numbers in plain text
const DETECT = /(https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]]|www\.[^\s<>"]+[^\s<>".,;:!?)\]]|[\w.+-]+@[\w-]+\.[\w.-]*[a-z]{2,}|\+?\d[\d ()-]{7,}\d)/gi
function linkify(line: string): string {
  let out = '', last = 0
  for (const m of line.matchAll(DETECT)) {
    const v = m[0], i = m.index!
    const href = /^https?:/i.test(v) ? v : /^www\./i.test(v) ? `https://${v}` : v.includes('@') ? `mailto:${v}` : `tel:${v.replace(/[^\d+]/g, '')}`
    if (href.startsWith('tel:') && href.replace(/\D/g, '').length < 8) continue
    out += escapeHtml(line.slice(last, i)) + `<a href="${escapeHtml(href)}">${escapeHtml(v)}</a>`
    last = i + v.length
  }
  return out + escapeHtml(line.slice(last))
}
const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!))

export function initials(s: string) {
  const p = s.replace(/[<>"]/g, '').split(/[\s@.]+/).filter(Boolean)
  return ((p[0]?.[0] || '?') + (p[1]?.[0] || '')).toUpperCase()
}

export function tint(s: string) {
  let h = 0
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360
  return `hsl(${h} 45% 38%)`
}

// the kind of an attachment, for the colour of its little tile
function attKind(name: string): string {
  const x = (name.split('.').pop() || '').toLowerCase()
  if (/^(png|jpe?g|gif|webp|heic|heif|tiff?|bmp|svg|avif)$/.test(x)) return 'img'
  if (/^(mp4|mov|m4v|avi|mkv|webm)$/.test(x)) return 'vid'
  if (/^(mp3|wav|aiff?|m4a|flac|ogg)$/.test(x)) return 'aud'
  if (x === 'pdf') return 'pdf'
  if (/^(zip|rar|7z|gz|tar)$/.test(x)) return 'zip'
  if (/^(xlsx?|csv|numbers)$/.test(x)) return 'xls'
  if (/^(docx?|pages|rtf|txt|odt)$/.test(x)) return 'doc'
  return 'file'
}

// RoarMail's window, laid out like Airmail: accounts rail, folders, conversation list, reader.
import { useEscape } from './escape'
import { GENERAL_DEFAULTS, LOOK_DEFAULTS, applyLook, rowVars, useLens } from './look'
import { useReorder } from './reorder'
import { useSwipeTabs } from './swipe'
import { Suspense, lazy, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type MouseEvent, type WheelEvent } from 'react'
import type { Account, Action, Folder, ListFilter, ListScope, ListSort, MessageFull, MessageRow, OutboxItem, PromoCount, RoarProject, Rule, Settings, SwipeAction, NeedItem } from '../shared/api'
import { syncLanguage, t, when, type Key } from './i18n'
import { ICON_NAMES, Icon, folderIcon, iconPng } from './components/Icon'
import { Palette, type Go } from './components/Palette'
import { SETTINGS_INDEX } from './settingsIndex'
import { arrive, leave } from './motion'
import { AddAccount } from './components/AddAccount'
import { Viewer, initials, tint, type ComposeKind } from './components/Viewer'
import { Composer, type ComposeSeed } from './components/Composer'
import { MovePicker } from './components/MovePicker'
import type { Page } from './components/SettingsSheet'
import { blankRule } from './components/Rules'
import { TimePicker } from './components/TimePicker'
import { ShareSheet } from './components/RoarMe'
import { short } from './when'
import { Splitter, useWidths } from './components/Splitter'
import { actionSound, playNewMail, setActionSounds } from './sounds'
import { useSenderIcons } from './senders'
import { blockableDomain, emailDomain } from '../main/shield'
import { WhatsNewHost } from './whatsnew'

type RailSize = 'small' | 'normal' | 'wide'
const RAIL_SIZES: RailSize[] = ['small', 'normal', 'wide']
const RAIL_W: Record<RailSize, number> = { small: 54, normal: 72, wide: 236 }

const api = window.roarmail
// the big sheets load the first time they open, not with the window (0.38.0: a lighter start)
const SettingsSheet = lazy(() => import('./components/SettingsSheet').then((m) => ({ default: m.SettingsSheet })))
const ContactsSheet = lazy(() => import('./components/Contacts').then((m) => ({ default: m.ContactsSheet })))
const FilesSheet = lazy(() => import('./components/Files').then((m) => ({ default: m.FilesSheet })))
const StatsSheet = lazy(() => import('./components/Stats').then((m) => ({ default: m.StatsSheet })))
const keyOf = (r: MessageRow) => (r as any)._k || r.threadId || r.id
// search gives one row per mail, so two mails of one conversation would share a key: clicking one picked both and
// Trash took both rows away (1 Dec 2026). Rows that share a conversation get their own id as key.
const ownKeys = (rows: MessageRow[]) => {
  const n = new Map<string, number>()
  for (const r of rows) if (r.threadId) n.set(r.threadId, (n.get(r.threadId) || 0) + 1)
  return rows.map((r) => (r.threadId && (n.get(r.threadId) || 0) > 1 ? ({ ...r, _k: r.id } as MessageRow) : r))
}
// the filter buttons above the list, like Airmail's
const FILTERS: [ListFilter, string, Key][] = [['unread', 'unread', 'fl_unread'], ['flagged', 'star', 'fl_flagged'], ['attachments', 'clip', 'fl_attachments'], ['threads', 'chat', 'fl_threads'], ['promos', 'funnel', 'fl_promos']]
/** the Inbox itself (an account's, or all of them), where Promotions apart takes the promotions out (1 Nov 2026) */
/** under this the folders step aside: rail, list and reader need the room */
const NARROW = '(max-width: 1060px)'
const inboxOf = (s: ListScope) => !s.folderId && !s.person && !s.project && (s.role || 'inbox') === 'inbox'
// Airmail's sort menu
const SORTS: [ListSort, Key][] = [['date', 'so_date'], ['sender', 'so_sender'], ['subject', 'so_subject'], ['unread', 'so_unread'], ['attachments', 'so_attachments'], ['account', 'so_account']]
const dayKey = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const clean = (e: any) => String(e?.message || e).replace(/^.*Error:\s*/, '')

/** why a mail in the Outbox did not go, in words */
const sendError = (e = '') => e.startsWith('files-missing|') ? `${t.filesMissing} ${e.slice(14)}` : (t as Record<string, string>)[`err_${e}`] || e

interface Toast { text: string; undo?: () => void; ms?: number }

export default function App() {
  const [accounts, setAccounts] = useState<Account[] | null>(null)
  const [scope, setScope] = useState<ListScope>({ accountId: 'all', role: 'inbox' })
  const [folders, setFolders] = useState<Folder[]>([])
  // the Roar Account's projects with senders (3 Nov 2026): a place in the side list each
  const [projects, setProjects] = useState<RoarProject[]>([])
  const [rows, setRows] = useState<MessageRow[]>([])
  const [selected, setSelected] = useState<string[]>([])
  const band = useRubberBand(selected, setSelected)
  const [anchor, setAnchor] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<MessageRow[] | null>(null)
  const [searching, setSearching] = useState(false)
  // ⌘K: go anywhere (Palette.tsx)
  const [going, setGoing] = useState(false)
  // the calendar and sort pop-overs of the filter bar
  const [pop, setPop] = useState<'day' | 'sort' | null>(null)
  const [dayPick, setDayPick] = useState('')
  const [adding, setAdding] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  // Settings opened at a page (Make a Rule from This Sender: Rules, with the rule started)
  const [settingsAt, setSettingsAt] = useState<{ page: Page; rule?: Rule; tab?: string; find?: string } | null>(null)
  const [compose, setCompose] = useState<ComposeSeed | null>(null)
  const [moving, setMoving] = useState<{ accountId: string; ids: string[]; exclude?: string; many?: boolean } | null>(null)
  const [snoozing, setSnoozing] = useState<string[] | null>(null)
  const [showScheduled, setShowScheduled] = useState(false)
  const [roar, setRoar] = useState<{ kind: 'share' | 'task'; m: MessageFull } | null>(null)
  const [statsOpen, setStatsOpen] = useState(false)
  const [contactsAt, setContactsAt] = useState<string | null>(null) // open on this address ('' = the list)
  const [filesOpen, setFilesOpen] = useState(false)
  const [accDrag, setAccDrag] = useState('')
  const [accDrop, setAccDrop] = useState('')
  // the folders shown or hidden, ticked in place (Alex, 29 Oct: "the folders I want, and hide the rest")
  const [editFolders, setEditFolders] = useState(false)
  const [hiddenList, setHiddenList] = useState<Folder[]>([])
  useEffect(() => { setEditFolders(false) }, [scope.accountId])
  // the accounts rail in three sizes (Alex, 11 Dec 2026): small (pictures as small as the tools under them), normal,
  // wide (names and addresses). The last tool button steps through them; dragging the rail's right edge does too.
  const [railSize, setRailSizeRaw] = useState<RailSize>(() => {
    try { const v = localStorage.getItem('roarmail.railsize'); if (v === 'small' || v === 'normal' || v === 'wide') return v; return localStorage.getItem('roarmail.railwide') === '1' ? 'wide' : 'normal' } catch { return 'normal' }
  })
  const setRailSize = (v: RailSize) => { setRailSizeRaw(v); try { localStorage.setItem('roarmail.railsize', v) } catch { /* this run only */ } }
  const railWide = railSize === 'wide'
  const toggleRail = () => setRailSize(RAIL_SIZES[(RAIL_SIZES.indexOf(railSize) + 1) % RAIL_SIZES.length])
  const railDrag = (e: React.PointerEvent) => {
    e.preventDefault()
    const start = e.clientX, from = RAIL_W[railSize]
    const el = e.currentTarget as HTMLElement
    el.setPointerCapture(e.pointerId)
    const move = (ev: PointerEvent) => {
      const w = from + ev.clientX - start
      // the size whose width is nearest to where the edge is
      const next = RAIL_SIZES.reduce((a, b) => (Math.abs(RAIL_W[b] - w) < Math.abs(RAIL_W[a] - w) ? b : a))
      setRailSizeRaw(next)
    }
    const up = () => {
      el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up)
      setRailSizeRaw((v) => { try { localStorage.setItem('roarmail.railsize', v) } catch { /* this run only */ } return v })
    }
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up)
  }
  const [toast, setToast] = useState<Toast | null>(null)
  const [outbox, setOutbox] = useState<OutboxItem[]>([])
  const [prefs, setPrefs] = useState<Settings>({ ...LOOK_DEFAULTS, ...GENERAL_DEFAULTS, undoSendSeconds: 5, composeIn: 'window', swipeLeft: 'trash', swipeRight: 'archive', blockTrackers: true, stripTracking: true, lock: false, lockAfter: 15, appearance: 'system', runAtLogin: false })
  // the seam between two mails in the list: dragged up the rows close in (at last only the sender shows), down they open
  // (Alex, 12 Dec). The letters never change size; only the room, then the subject and the preview, go.
  const prefsRef = useRef(prefs); prefsRef.current = prefs
  const onSeam = (e: React.PointerEvent): HTMLElement | null => {
    const el = e.target as HTMLElement
    if (el.classList.contains('rows')) {
      // the gap between two rows: the row just above the pointer
      const rows = Array.from(el.querySelectorAll<HTMLElement>(':scope > .swipe'))
      return rows.filter((x) => x.getBoundingClientRect().bottom <= e.clientY + 1).pop() || null
    }
    const row = el.closest<HTMLElement>('.swipe'); if (!row || el.closest('.quick, .pick-wrap')) return null
    const b = row.getBoundingClientRect()
    if (e.clientY >= b.bottom - 4) return row
    if (e.clientY <= b.top + 3 && row.previousElementSibling?.classList.contains('swipe')) return row.previousElementSibling as HTMLElement
    return null
  }
  const seamHover = (e: React.PointerEvent) => { if (e.buttons) return; (e.currentTarget as HTMLElement).style.cursor = onSeam(e) ? 'ns-resize' : '' }
  const seamDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return
    const row = onSeam(e); if (!row) return
    e.preventDefault(); e.stopPropagation()
    const box = e.currentTarget as HTMLElement
    box.setPointerCapture(e.pointerId)
    let sc: HTMLElement | null = box
    while (sc && !(sc.scrollHeight > sc.clientHeight && /auto|scroll/.test(getComputedStyle(sc).overflowY))) sc = sc.parentElement
    const y0 = e.clientY, from = Number(prefsRef.current.rowSpace ?? 5)
    // the rows follow the pointer smoothly (any fraction, one frame at a time); on letting go they glide to the
    // nearest step. Only CSS variables change while dragging: nothing in the list is drawn again.
    let v = from, want = from, frame = 0
    const root = document.documentElement
    root.classList.remove('seam-settle'); root.classList.add('seam-drag')
    const paint = () => {
      frame = 0
      if (want === v) return
      v = want
      const top0 = row.getBoundingClientRect().top
      rowVars(v)
      // the row being dragged stays under the pointer
      if (sc) sc.scrollTop += row.getBoundingClientRect().top - top0
    }
    const move = (ev: PointerEvent) => {
      // a soft pull past the ends, so they are felt rather than hit
      // above 0 a step every 18 px; under it the preview and the subject each fold over 46 px, so they go gently
      const toV = (px: number) => { const a = from >= 0 ? from * 18 : from * 46; const q = a + px; return q >= 0 ? q / 18 : q / 46 }
      let x = toV(ev.clientY - y0)
      if (x > 10) x = 10 + (x - 10) * 0.15
      if (x < -2) x = -2 + (x + 2) * 0.15
      want = Math.max(-2.3, Math.min(10.3, x))
      if (!frame) frame = requestAnimationFrame(paint)
    }
    const up = () => {
      box.removeEventListener('pointermove', move); box.removeEventListener('pointerup', up); box.removeEventListener('pointercancel', up)
      if (frame) { cancelAnimationFrame(frame); frame = 0 }
      const end = Math.max(-2, Math.min(10, Math.round(want)))
      root.classList.remove('seam-drag'); root.classList.add('seam-settle')
      rowVars(end, true)
      setTimeout(() => root.classList.remove('seam-settle'), 380)
      const s2 = { ...prefsRef.current, rowSpace: end }
      prefsRef.current = s2; setPrefs(s2)
      if (end !== from) api.setSetting('rowSpace', end)
    }
    box.addEventListener('pointermove', move); box.addEventListener('pointerup', up); box.addEventListener('pointercancel', up)
  }
  // the list head is two rows in every theme (Alex, 12 Dec 2026): the search, then the framed buttons with New
  const auraHead = true
  const [locked, setLocked] = useState(false)
  const [syncing, setSyncing] = useState<Record<string, boolean>>({})
  const [update, setUpdate] = useState<{ status: string; version: string } | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  // search is a magnifier in the filter capsule; it opens into a field (the button, or /)
  const [searchOpen, setSearchOpen] = useState(false)
  const openSearch = () => { setSearchOpen(true); setTimeout(() => searchRef.current?.focus(), 0) }
  const closeSearch = () => { setQuery(''); setSearchOpen(false) }
  const scopeRef = useRef(scope); scopeRef.current = scope
  const rowActs = useRef<RowActs>(null!)
  const [intro, setIntro] = useState(true)
  const [widths, setWidth] = useWidths()
  const folderLens = useLens<HTMLDivElement>(`${scope.accountId}|${scope.folderId || ''}|${scope.role || ''}|${folders.length}`)
  // the filter bar over the list: the chosen filter under the sliding glass, and a sideways swipe over the bar goes to
  // the next filter (19 Nov 2026; the rows keep their own swipe actions)
  const filterOrder = useReorder('filters')
  const filterLens = useLens<HTMLDivElement>(`${scope.filter || ''}|${scope.accountId}|${scope.role || ''}|${!results}|${searchOpen}`, 'lens-pick')
  const filterSwipe = useSwipeTabs<ListFilter | ''>(['', ...FILTERS.map(([f]) => f)], scope.filter || '', (f) => setScope((s) => ({ ...s, filter: f || undefined })))
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  // a read that fails (the app still starting, or locked for a moment) is asked again a few times
  const loadAccounts = useCallback((tries = 0): Promise<void> => api.accounts().then(setAccounts).catch(() => { if (tries < 10) setTimeout(() => loadAccounts(tries + 1), 700) }), [])
  const loadFolders = useCallback(() => {
    const s = scopeRef.current
    if (s.accountId === 'all') api.unifiedFolders().then(setFolders)
    else api.folders(s.accountId).then(setFolders)
    api.roarProjects?.().then(setProjects).catch(() => {})
  }, [])
  // only the newest request may fill the list, so a slow answer never replaces a folder just opened
  const rowsAsked = useRef(0)
  // the Promotions pill above the Inbox: its numbers come with every reload of the list (1 Nov 2026)
  const [promos, setPromos] = useState<PromoCount | null>(null)
  const bumpSearch = useRef<() => void>(() => {})
  const loadRows = useCallback(() => {
    const n = ++rowsAsked.current
    const sc = scopeRef.current
    if (inboxOf(sc)) api.promotions(sc.accountId).then((p) => { if (n === rowsAsked.current) setPromos(p) }).catch(() => {})
    else setPromos(null)
    return api.messages(sc).then((r) => { if (n === rowsAsked.current) setRows(r) })
  }, [])
  const loadOutbox = useCallback(() => api.outbox().then(setOutbox), [])

  const flash = useCallback((tst: Toast) => {
    clearTimeout(toastTimer.current)
    setToast(tst)
    toastTimer.current = setTimeout(() => setToast(null), tst.ms ?? 6000)
  }, [])

  // the first read can fail while the app is still starting: it is asked again, the window never stays on its mark
  useEffect(() => {
    let tries = 0, live = true
    const boot = () => api.lockState().then((l) => { if (!live) return; setLocked(l.locked); if (!l.locked) { loadAccounts(); loadOutbox(); api.settings().then((x) => { setPrefs(x); applyLook(x) }).catch(() => {}) } })
      .catch(() => { if (live && tries++ < 20) setTimeout(boot, 600) })
    boot()
    return () => { live = false }
  }, [])
  useEffect(() => { loadFolders(); loadRows(); setSelected([]) }, [scope])
  // RoarMe's opening: the side from the left, the rows in turn, the reader rising (once)
  useEffect(() => { const h = setTimeout(() => setIntro(false), 1600); return () => clearTimeout(h) }, [])
  // a burst of events (one delete sends several) reloads the list, folders and accounts once, 150 ms after the last
  // (29 Oct 2026, "deleting is slow": each event used to reload everything)
  const due = useRef({ rows: false, folders: false, accounts: false, h: 0 as unknown as ReturnType<typeof setTimeout> })
  const reloadSoon = useCallback((what: 'rows' | 'folders' | 'accounts') => {
    const d = due.current
    d[what] = true
    clearTimeout(d.h)
    d.h = setTimeout(() => {
      if (d.rows) loadRows()
      if (d.folders) loadFolders()
      if (d.accounts) loadAccounts()
      d.rows = d.folders = d.accounts = false
    }, 150)
  }, [loadRows, loadFolders, loadAccounts])
  useEffect(() => api.on((e) => {
    if (e.type === 'accounts') reloadSoon('accounts')
    // All accounts' counts are made of every account's folders
    if (e.type === 'folders' && (e.accountId === scopeRef.current.accountId || scopeRef.current.accountId === 'all')) reloadSoon('folders')
    if (e.type === 'folders') reloadSoon('accounts')
    if (e.type === 'messages') { if (scopeRef.current.accountId === 'all' || scopeRef.current.accountId === e.accountId) reloadSoon('rows') }
    if (e.type === 'sync') setSyncing((s) => ({ ...s, [e.accountId]: e.busy }))
    if (e.type === 'open' && e.subject != null) { setScope({ accountId: 'all', role: 'inbox' }); setQuery(e.subject); setTimeout(() => setSelected([e.messageId]), 600) }
    else if (e.type === 'open') { setScope({ accountId: 'all', role: 'inbox' }); setTimeout(() => setSelected([e.messageId]), 80) }
    if (e.type === 'compose') setCompose({ kind: 'new', to: e.to, subject: e.subject, body: e.body })
    // a message window sent or saved (3 Nov 2026): its toast shows here, with Undo send
    // the Settings window changed something; a panel window asks something of this one (3 Nov 2026)
    if (e.type === 'appear') {
      const r = document.documentElement
      r.classList.remove('app-appear'); void r.offsetWidth; r.classList.add('app-appear')
      setTimeout(() => r.classList.remove('app-appear'), 700)
    }
    if (e.type === 'settings') api.settings().then((x) => { setPrefs(x); applyLook(x) }).catch(() => {})
    if (e.type === 'panelAction') {
      const a = e.action
      if (a.do === 'scope') setScope({ accountId: a.accountId, ...(a.role ? { role: a.role } : {}), ...(a.person ? { person: a.person } : {}) })
      else if (a.do === 'addAccount') setAdding(true)
      else if (a.do === 'contacts') setContactsAt(a.email || '')
      // a file's mail from Files: found by its subject in every inbox, then opened
      else if (a.do === 'openMail') { setScope({ accountId: 'all', role: 'inbox' }); setQuery(a.subject); setTimeout(() => setSelected([a.id]), 600) }
    }
    if (e.type === 'composeDone') { if (e.outboxId) sentRef.current(e.outboxId, e.at); else if (e.saved) flash({ text: t.draftSaved, ms: 2600 }) }
    if (e.type === 'outbox') loadOutbox()
    if (e.type === 'opFailed') { flash({ text: `${t.opFailed} (${e.error})` }); bumpSearch.current() }
    if (e.type === 'sound') playNewMail(e.sound)
    if (e.type === 'lock') { setLocked(e.locked); if (!e.locked) { loadAccounts(); loadOutbox(); loadFolders(); loadRows(); api.settings().then((x) => { setPrefs(x); applyLook(x) }) } }
  }), [])
  useEffect(() => setActionSounds(!!prefs.actionSounds), [prefs.actionSounds])
  // Settings > General > Language: kept where i18n reads it before anything is drawn; a change reloads the window
  useEffect(() => { api.settings().then((x) => { if (syncLanguage(x.language)) location.reload() }).catch(() => {}) }, [prefs.language])
  // Waiting for a reply turned off in Settings: its list goes back to the Inbox
  useEffect(() => { if (!prefs.waitingOn && scope.role === 'waiting') setScope((s) => ({ ...s, role: 'inbox' })) }, [prefs.waitingOn, scope.role])
  // without the unified inbox the first account opens instead
  useEffect(() => {
    if (!prefs.unifiedInbox && scope.accountId === 'all' && accounts?.length) setScope({ accountId: accounts[0].id, role: 'inbox' })
  }, [prefs.unifiedInbox, accounts, scope.accountId])
  // a short note from anywhere in the window (an attachment saved to the downloads folder)
  useEffect(() => {
    const h = (e: Event) => flash({ text: String((e as CustomEvent).detail || ''), ms: 3500 })
    window.addEventListener('roarmail-toast', h)
    return () => window.removeEventListener('roarmail-toast', h)
  }, [])
  useEffect(() => {
    api.update?.state().then(setUpdate).catch(() => {})
    return api.update?.on(setUpdate)
  }, [])

  // search as you type, across the open account (or all); asked again when the mail changed under it (an Undo, a move
  // that failed), so what was taken out of the results comes back
  const [searchTick, setSearchTick] = useState(0)
  bumpSearch.current = () => setSearchTick((n) => n + 1)
  useEffect(() => {
    if (!query.trim()) { setResults(null); return }
    let live = true
    const acc = scope.accountId === 'all' ? undefined : scope.accountId
    const h = setTimeout(() => {
      api.search(query, acc).then((r) => { if (live) setResults(ownKeys(r)) })
      // Settings > Advanced > Online search: the servers too, a moment later (older mail than this computer has)
      if (prefs.onlineSearch && query.trim().length > 2) {
        setSearching(true)
        api.searchOnline(query, acc).then((r) => { if (live) setResults(ownKeys(r)) }).catch(() => {}).finally(() => { if (live) setSearching(false) })
      }
    }, prefs.onlineSearch ? 450 : 160)
    return () => { live = false; clearTimeout(h); setSearching(false) }
  }, [query, scope.accountId, prefs.onlineSearch, searchTick])

  const list = results ?? rows
  // the disk of this Mac is not locked: said once (22 Dec 2026), then it stands in Settings > Privacy
  useEffect(() => {
    if (!accounts?.length || localStorage.getItem('roarmail.disk-told')) return
    const h = setTimeout(() => api.diskLock?.().then((d) => {
      if (d !== 'off') return
      localStorage.setItem('roarmail.disk-told', '1')
      flash({ text: t.dl_off, ms: 12000 })
    }).catch(() => {}), 15e3)
    return () => clearTimeout(h)
  }, [!!accounts?.length])
  // every place ⌘K knows: what is done most, the folders and accounts, then every setting by name
  const places = (): Go[] => {
    const set = (page: Page, tab = '', find = '') => { setSettingsAt({ page, tab, find }); setSettingsOpen(true) }
    const box = (role: string, label: string, icon: string): Go => ({ id: `b:${role}`, label, icon, run: () => setScope((s) => ({ accountId: s.accountId, role: role as ListScope['role'] })) })
    return [
      { id: 'new', label: t.compose, side: 'C', icon: 'newmail', run: () => setCompose({ kind: 'new', accountId: scope.accountId === 'all' ? undefined : scope.accountId }) },
      box('inbox', t.k_inbox, 'inbox'), box('sent', t.k_sent, 'sent'), box('drafts', t.k_drafts, 'drafts'), box('archive', t.k_archive, 'archive'), box('trash', t.k_trash, 'trash'), box('spam', t.k_junk, 'spam'),
      { id: 'refresh', label: t.k_check, icon: 'refresh', run: () => { api.refresh() } },
      { id: 'settings', label: t.settings, icon: 'gear', run: () => set('general') },
      { id: 'contacts', label: t.k_contacts, icon: 'person', run: () => setContactsAt('') }, { id: 'files', label: t.k_files, icon: 'clip', run: () => setFilesOpen(true) },
      { id: 'mode', label: document.documentElement.dataset.mode === 'dark' ? t.k_light : t.k_dark, icon: document.documentElement.dataset.mode === 'dark' ? 'sun' : 'moon', words: t.dayNight,
        run: () => { const appearance = document.documentElement.dataset.mode === 'dark' ? 'light' as const : 'dark' as const; api.setSetting('appearance', appearance); setPrefs((p) => { const n = { ...p, appearance }; applyLook(n); return n }) } },
      { id: 'a:all', label: t.allAccounts, icon: 'all', run: () => setScope({ accountId: 'all', role: 'inbox' }) },
      ...(accounts || []).map((a) => ({ id: `a:${a.id}`, label: a.description || a.displayName || a.email, side: a.email, icon: 'inbox', run: () => setScope({ accountId: a.id, role: 'inbox' }) })),
      ...folders.filter((f) => !f.role && f.id && !f.id.startsWith('all:')).map((f) => ({ id: `f:${f.id}`, label: f.name, side: t.k_folder, icon: 'folder', run: () => setScope({ accountId: f.accountId, folderId: f.id }) })),
      ...SETTINGS_INDEX.map((s, i) => ({ id: `s:${i}`, label: s.label, side: t.settings, icon: 'gear', run: () => set(s.page, s.tab, s.label) })),
    ]
  }
  // new mail in the same list (or rows back from Undo) drops in; another folder brings its whole list in instead
  const listKey = `${scope.accountId}|${scope.role || ''}|${scope.folderId || ''}|${scope.filter || ''}|${scope.person || ''}|${scope.project || ''}|${results ? 'found' : ''}`
  const shown = useRef<{ key: string; keys: Set<string> }>({ key: '', keys: new Set() })
  useLayoutEffect(() => {
    const keys = new Set(list.map(keyOf))
    const was = shown.current
    if (was.key === listKey && was.keys.size) arrive(list.filter((r) => !was.keys.has(keyOf(r))).map(keyOf))
    shown.current = { key: listKey, keys }
  }, [list, listKey])
  const senderPic = useSenderIcons(list.slice(0, 150).map((r) => r.fromEmail), prefs.senderPictures && prefs.listAvatars)
  const [editUnified, setEditUnified] = useState(false)
  // All accounts' folders in the order dragged in Edit (Alex, 29 Oct: "reorder in edit")
  const [uDrag, setUDrag] = useState('')
  // how the reader came to the message shown: by the arrows (down / up) or a click; it slides in from that side
  const navWay = useRef<'down' | 'up' | 'click'>('click')
  const [uDrop, setUDrop] = useState('')
  // a folder's right-click menu asks here for a name or a colour
  const [folderAsk, setFolderAsk] = useState<{ kind: 'new' | 'sub' | 'rename' | 'custom'; folder: Folder } | null>(null)
  const chosen = list.filter((r) => selected.includes(keyOf(r)))
  // "Waiting for you" (28 Dec 2026): the card over the Inbox, and a mail opened from it that is not in the list (a sent one)
  const [needs, setNeeds] = useState<NeedItem[]>([])
  const [needRow, setNeedRow] = useState<MessageRow | null>(null)
  const needsOn = prefs.needsCard && inboxOf(scope) && !scope.filter && !scope.day && !scope.oldest && (!scope.sort || scope.sort === 'date') && !results && !query
  useEffect(() => {
    if (!needsOn) { setNeeds([]); return }
    let live = true
    const h = setTimeout(() => api.needsYou?.(scope.accountId).then((x) => { if (live) setNeeds(x) }).catch(() => {}), 250)
    return () => { live = false; clearTimeout(h) }
  }, [needsOn, scope.accountId, rows])
  useEffect(() => { setNeedRow(null) }, [scope, results])
  useEffect(() => { if (selected.length) setNeedRow(null) }, [selected])
  const openNeed = (n: NeedItem) => {
    navWay.current = 'click'
    if (list.some((r) => keyOf(r) === n.key)) { setNeedRow(null); setSelected([n.key]); setAnchor(n.key) }
    else { setSelected([]); setNeedRow(n.row) }
  }
  const current = chosen.length === 1 ? chosen[0] : !chosen.length ? needRow : null
  // Recently seen: what stayed open a moment, so going down the list with the arrows does not fill it. Its own list keeps
  // its order while it is read
  const currentKey = current ? keyOf(current) : ''
  useEffect(() => {
    if (!currentKey || scope.role === 'recent') return
    const h = setTimeout(() => { api.sawMail?.(currentKey).catch(() => {}) }, 1200)
    return () => clearTimeout(h)
  }, [currentKey, scope.role])
  // a narrow window (28 Dec 2026): the folders step aside by themselves and come over the list from their own button
  const [narrow, setNarrow] = useState(() => matchMedia(NARROW).matches)
  const [drawer, setDrawer] = useState(false)
  useEffect(() => {
    const m = matchMedia(NARROW), f = () => { setNarrow(m.matches); if (!m.matches) setDrawer(false) }
    m.addEventListener('change', f)
    return () => m.removeEventListener('change', f)
  }, [])
  useEffect(() => { setDrawer(false) }, [scope.role, scope.folderId, scope.project])
  useEscape(() => setDrawer(false), drawer)
  const index = current ? list.indexOf(current) : -1
  const folderRole = scope.folderId ? folders.find((f) => f.id === scope.folderId)?.role : scope.role
  const inDrafts = folderRole === 'drafts' && !results

  // Undo and Redo (Alex, 1 Dec 2026: "undo with Command Z, and redo"): the last things done to mail, newest last.
  // ⌘Z takes the newest back, ⇧⌘Z does it again. Read, unread and star can always be taken back; a move, archive or
  // delete only until it has gone to the mail server (a few seconds), and then it says so.
  const undoStack = useRef<{ undo: () => Promise<boolean>; redo: () => void }[]>([])
  const redoStack = useRef<{ undo: () => Promise<boolean>; redo: () => void }[]>([])
  const doUndo = useCallback(async () => {
    const e = undoStack.current.pop()
    if (!e) return
    if (await e.undo()) { redoStack.current.push(e); setSearchTick((n) => n + 1); flash({ text: t.undone, ms: 1600 }) }
    else flash({ text: t.undoLate, ms: 2600 })
  }, [flash])
  const doRedo = useCallback(() => { const e = redoStack.current.pop(); if (e) e.redo() }, [])
  const actRef = useRef<(targets: MessageRow[], action: Action, folderId?: string, from?: 'undo' | 'redo') => Promise<void>>(async () => {})

  const act = useCallback(async (targets: MessageRow[], action: Action, folderId?: string, from?: 'undo' | 'redo') => {
    if (!targets.length) return
    const remember = (undo: () => Promise<boolean>) => {
      if (from === 'undo') return
      if (!from) redoStack.current = []
      undoStack.current.push({ undo, redo: () => { actRef.current(targets, action, folderId, 'redo') } })
      if (undoStack.current.length > 30) undoStack.current.shift()
    }
    const ids = targets.flatMap((r) => r.ids)
    const keys = targets.map(keyOf)
    if (action === 'archive' || action === 'trash' || action === 'move' || action === 'junk') {
      // the selection moves on to the next conversation, like Airmail
      setNeedRow((n) => (n && keys.includes(keyOf(n)) ? null : n))
      const first = list.findIndex((r) => keys.includes(keyOf(r)))
      const rest = list.filter((r) => !keys.includes(keyOf(r)))
      const next = rest[Math.min(first, rest.length - 1)]
      // the next one opens at once; the rows slide out and the list closes up behind them
      // only when what is open or picked is what leaves: trashing another row from its hover buttons no longer
      // throws the mail being read out of the reader (1 Dec 2026)
      setSelected((sel) => (sel.some((k) => keys.includes(k)) ? (next ? [keyOf(next)] : []) : sel))
      leave(keys).then(() => {
        setRows((rs) => rs.filter((r) => !keys.includes(keyOf(r))))
        setResults((rs) => rs && rs.filter((r) => !keys.includes(keyOf(r))))
      })
    } else {
      const patch = action === 'seen' ? { seen: true } : action === 'unseen' ? { seen: false } : action === 'flag' ? { flagged: true } : { flagged: false }
      const upd = (rs: MessageRow[]) => rs.map((r) => (keys.includes(keyOf(r)) ? { ...r, ...patch } : r))
      setRows(upd); setResults((rs) => rs && upd(rs))
      if (action === 'unseen' && targets.length === 1) setSelected((sel) => (sel.length === 1 && sel[0] === keys[0] ? [] : sel))
    }
    try {
      const token = await api.act(ids, action, folderId)
      if (token) {
        actionSound(action === 'archive' ? 'archive' : action === 'trash' ? 'trash' : 'archive')
        const word = action === 'archive' ? t.archived : action === 'move' ? t.moved : action === 'junk' ? (folderRole === 'spam' ? t.trashed : t.junked) : folderRole === 'trash' ? t.deleted : t.trashed
        remember(() => api.undo(token).then((ok) => { if (ok) { loadRows(); setSelected(keys) } return ok }))
        // the toast leaves a little before the change goes to the server, so its Undo never comes too late
        flash({ text: targets.length > 1 ? `${word} · ${targets.length}` : word, ms: 4600, undo: () => { doUndo() } })
      } else if (action === 'seen' || action === 'unseen' || action === 'flag' || action === 'unflag') {
        const back: Action = action === 'seen' ? 'unseen' : action === 'unseen' ? 'seen' : action === 'flag' ? 'unflag' : 'flag'
        remember(async () => { await actRef.current(targets, back, undefined, 'undo'); return true })
      } else loadRows() // nothing was done (it is already in that folder): the rows come back at once, not later

    } catch (e) { flash({ text: clean(e) }); loadRows() }
  }, [list, folderRole, doUndo])
  actRef.current = act

  // Block (2 Nov 2026): the address and the sender's name from any address; the mail goes to Junk, not Trash.
  // The block runs first: what it already moved is not moved twice, the rest (another folder, a selection) goes after
  const blockAndJunk = useCallback(async (targets: MessageRow[], report = false) => {
    const senders = new Map<string, string>()
    for (const x of targets) if (x.fromEmail) senders.set(x.fromEmail.toLowerCase(), x.fromName || '')
    let named = ''
    for (const [email, name] of senders) if (await api.blockSender(email, true, name).catch(() => false)) named = named || name
    await act(targets, 'junk')
    const one = targets[0]
    // Undo on the same line: the senders are unblocked and the mail comes back (the hover button asks nothing first,
    // and this line used to take the place of the move's own Undo)
    flash({ text: report ? t.bl_reported : named ? `${t.bl_named} ${named}` : `${t.bl_done} ${one?.fromName || one?.fromEmail || ''}`, ms: 4600,
      undo: () => { for (const email of senders.keys()) api.blockSender(email, false).catch(() => {}); doUndo() } })
  }, [act, doUndo])

  // Not spam (Alex, 2 Dec 2026): from Junk back to each account's Inbox, the sender unblocked and known from now on
  const notSpam = useCallback(async (targets: MessageRow[]) => {
    const senders = new Map<string, string>()
    for (const x of targets) if (x.fromEmail) senders.set(x.fromEmail.toLowerCase(), x.fromName || '')
    for (const [email, name] of senders) await api.notSpam?.(email, name).catch(() => false)
    const missed: string[] = []
    for (const acc of [...new Set(targets.map((r) => r.accountId))]) {
      const to = (await api.folders(acc)).find((f) => f.role === 'inbox')
      if (to) await act(targets.filter((r) => r.accountId === acc), 'move', to.id)
      else missed.push(accounts?.find((a) => a.id === acc)?.email || acc)
    }
    flash(missed.length ? { text: `${t.noSuchFolder}: ${missed.join(', ')}`, ms: 6000 } : { text: t.bl_notSpamDone, ms: 5000 })
  }, [act, accounts])

  const openSnooze = useCallback((targets: MessageRow[]) => { if (targets.length) setSnoozing(targets.map(keyOf)) }, [])

  const swipe = useCallback((r: MessageRow, a: SwipeAction) => {
    if (a === 'archive' || a === 'trash') act([r], a)
    else if (a === 'flag') act([r], r.flagged ? 'unflag' : 'flag')
    else if (a === 'seen') act([r], r.seen ? 'unseen' : 'seen')
    else if (a === 'snooze') openSnooze([r])
  }, [act, openSnooze])

  /** reply / forward from the keyboard: the newest message of the conversation */
  const openCompose = useCallback(async (kind: ComposeKind, m?: MessageFull) => {
    let source = m
    if (!source && current) {
      const items = await api.thread(keyOf(current))
      const last = items[items.length - 1] || current
      source = await api.message(last.id)
    }
    if (source) setCompose({ kind, source })
  }, [current])

  const openRow = useCallback(async (r: MessageRow) => {
    if (inDrafts) {
      try { setCompose({ kind: 'draft', draft: await api.draftFromMessage(r.id) }) } catch (e) { flash({ text: clean(e) }) }
      return
    }
    setSelected([keyOf(r)]); setAnchor(keyOf(r))
  }, [inDrafts])

  // Shift selects from the first to the last (Alex, 2 Nov 2026). The start is the last row clicked; when that row has
  // left the list (archived, deleted, another folder) or none was clicked, the open or selected one, else the top row
  const tip = useRef<string | null>(null)
  const startKey = () => {
    const keys = list.map(keyOf)
    if (anchor && keys.includes(anchor)) return anchor
    return selected.find((k) => keys.includes(k)) ?? keys[0] ?? null
  }
  const selectTo = (k: string) => {
    const from = startKey()
    if (!from) return
    const a = list.findIndex((x) => keyOf(x) === from), b = list.findIndex((x) => keyOf(x) === k)
    if (a < 0 || b < 0) return
    const [lo, hi] = a < b ? [a, b] : [b, a]
    setSelected(list.slice(lo, hi + 1).map(keyOf)); setAnchor(from); tip.current = k
  }
  const click = (r: MessageRow, e: MouseEvent) => {
    navWay.current = 'click'
    const k = keyOf(r)
    if (e.metaKey || e.ctrlKey) {
      setSelected((s) => (s.includes(k) ? s.filter((x) => x !== k) : [...s, k])); setAnchor(k); tip.current = k
    } else if (e.shiftKey) {
      // no text gets selected on the way
      window.getSelection()?.removeAllRanges()
      selectTo(k)
    } else { openRow(r); tip.current = k }
  }

  // drag mail onto a folder (Alex, 21 Oct 2026): the selection if the row is in it, else that row
  const dragging = useRef<MessageRow[] | null>(null)
  const [dropOn, setDropOn] = useState('')
  const startDrag = (r: MessageRow, e: DragEvent) => {
    const targets = selected.includes(keyOf(r)) ? chosen : [r]
    dragging.current = targets
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', targets.map((x) => x.subject).join('\n'))
    const ghost = document.createElement('div')
    ghost.className = 'drag-ghost'
    ghost.textContent = targets.length > 1 ? `${targets.length} ${t.messages}` : (r.subject || t.noSubject)
    document.body.appendChild(ghost)
    e.dataTransfer.setDragImage(ghost, 14, 14)
    setTimeout(() => ghost.remove(), 0)
  }
  /** what a folder does with dropped mail: archive / trash by role, else a move into that very folder */
  const dropTo = (f: Folder) => {
    const run = () => {
      const targets = dragging.current
      dragging.current = null; setDropOn('')
      if (!targets?.length) return
      if (f.role === 'archive') act(targets, 'archive')
      else if (f.role === 'trash') act(targets, 'trash')
      else if (f.accountId !== 'all') act(targets.filter((x) => x.accountId === f.accountId), 'move', f.id)
    }
    const ok = f.role === 'archive' || f.role === 'trash' || (f.accountId !== 'all' && f.id !== scope.folderId && !(f.role === 'inbox' && !scope.folderId))
    return ok ? {
      onDragOver: (e: DragEvent) => { if (dragging.current) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (dropOn !== f.id) setDropOn(f.id) } },
      onDragLeave: () => setDropOn((d) => (d === f.id ? '' : d)),
      onDrop: (e: DragEvent) => { e.preventDefault(); run() },
    } : {}
  }

  /** a folder's right-click menu (the Mac's own, from the engine) and what each choice does */
  // Sync all messages of the whole mail: every folder of the account shown, or of every account (29 Oct 2026)
  const syncEverything = async (accountId: string) => {
    flash({ text: t.fm_syncingEverything, ms: 3000 })
    try { const n = await api.syncEverything(accountId); flash({ text: `${t.fm_synced} ${n}`, ms: 3500 }) } catch (err) { flash({ text: clean(err) }) }
  }

  // Empty Trash / Empty Junk, from a folder's menu or the button over the list (29 Oct 2026)
  const emptyBin = async (target: { folderId?: string; role?: 'trash' | 'spam' }) => {
    if (!confirm(t.fm_emptyQ)) return
    try { await api.emptyFolder(target); flash({ text: t.fm_emptied }) } catch (err) { flash({ text: clean(err) }) }
  }

  const folderMenu = async (f: Folder, e: MouseEvent) => {
    e.preventDefault()
    const labels = { new: t.fm_new, sub: t.fm_sub, rename: t.fm_rename, red: t.qc_red, orange: t.qc_orange, yellow: t.fc_yellow, green: t.qc_green,
      blue: t.qc_blue, purple: t.qc_purple, custom: t.fc_custom, nocolor: t.fc_none, hide: t.fm_hide, read: t.fm_read, sync: t.fm_sync, rules: t.fm_rules, delete: t.fm_delete,
      empty: f.role === 'spam' ? t.fm_emptyJunk : t.fm_emptyTrash, colour: t.fc_pick }
    const pick = await api.folderMenu(f.id, labels)
    if (!pick) return
    try {
      if (pick === 'new' || pick === 'sub' || pick === 'rename' || pick === 'custom') setFolderAsk({ kind: pick, folder: f })
      else if (pick.startsWith('c:')) await api.setFolderColor(f.id, pick.slice(2))
      else if (pick === 'nocolor') await api.setFolderColor(f.id, null)
      else if (pick === 'hide') { await api.hideFolder(f.id, true); flash({ text: `${t.fm_hidden}`, ms: 3500 }) }
      else if (pick === 'read') await api.markFolderRead(f.id)
      else if (pick === 'empty') await emptyBin({ folderId: f.id })
      else if (pick === 'rules') { const n = await api.runRules(f.id); flash({ text: `${t.fm_rulesDone} ${n}`, ms: 3500 }) }
      else if (pick === 'sync') { flash({ text: t.fm_syncing, ms: 2500 }); const n = await api.syncFolderAll(f.id); flash({ text: `${t.fm_synced} ${n}`, ms: 3500 }) }
      else if (pick === 'delete' && confirm(`${t.fm_deleteQ}\n\n${f.name}`)) {
        const r = await api.deleteFolder(f.id)
        if (r === 'hidden') flash({ text: t.fm_keptHidden, ms: 6000 })
        if (scope.folderId === f.id) setScope({ accountId: f.accountId, role: 'inbox' })
      }
    } catch (err) { flash({ text: clean(err) }) }
  }

  // a message's right-click menu (Alex, 29 Oct: "right click on the mail and Block sender"): on the selection when
  // the row is in it, else on that row; the sender's choices (block, a rule) are always the clicked row's
  const rowMenu = async (r: MessageRow, e: MouseEvent) => {
    e.preventDefault()
    const targets = selected.includes(keyOf(r)) ? chosen : [r]
    // a draft (Alex, 29 Oct): open it to go on writing, or delete it
    if (inDrafts) {
      const id = await api.popMenu([{ id: 'open', label: t.dr_open }, null, { id: 'trash', label: t.dr_delete }])
      if (id === 'open') openRow(r)
      else if (id === 'trash') act(targets, 'trash')
      return
    }
    const blocked = (await api.blockedSenders().catch(() => [] as string[])).includes(r.fromEmail.toLowerCase())
    // Not promotions (1 Nov 2026): in the Promotions view, or on any row of a sender RoarMail learned is quiet
    const learned = r.fromEmail ? await api.senderLearn(r.fromEmail).catch(() => ({ quiet: false, keep: false })) : { quiet: false, keep: false }
    const promoRow = !!r.fromEmail && !learned.keep && (scope.filter === 'promos' || learned.quiet)
    const allSeen = targets.every((x) => x.seen), allFlag = targets.every((x) => x.flagged)
    const one = targets.length === 1
    // tidied (Alex, 29 Oct): answer first, then mark, then file it, the sender's things in one submenu, Delete last
    const pick = await api.popMenu([
      // Waiting for a reply (4 Nov 2026): nudge them, or take it off the list
      ...(scope.role === 'waiting' ? [{ id: 'nudge', label: t.wt_nudge, enabled: one, icon: 'reply' }, { id: 'notWaiting', label: t.wt_not, icon: 'check' }, null] : []),
      { id: 'reply', label: t.reply, enabled: one, icon: 'reply' },
      { id: 'replyAll', label: t.replyAll, enabled: one, icon: 'reply' },
      { id: 'forward', label: t.forward, enabled: one, icon: 'forward' },
      null,
      { id: 'seen', label: allSeen ? t.markUnread : t.markRead, icon: 'unread' },
      { id: 'flag', label: allFlag ? t.unflag : t.flag, icon: 'star' },
      null,
      { id: 'move', label: t.moveTo, icon: 'folder' },
      { id: 'archive', label: t.archiveIt, icon: 'archive' },
      { id: 'snooze', label: t.snoozeUntil, icon: 'clock' },
      null,
      { label: `${t.mn_sender}${r.fromName ? ` · ${r.fromName}` : ''}`, enabled: !!r.fromEmail, icon: 'person', sub: [
        { id: 'contact', label: t.ct_card, icon: 'person' },
        { id: 'allMail', label: t.ct_allMail, icon: 'target' },
        { id: 'rule', label: t.ru_fromSender, icon: 'funnel' },
        ...(promoRow ? [{ id: 'notPromo', label: t.pm_notPromo }] : []),
        null,
        { id: 'block', label: blocked ? t.unblockSender : t.blockSender, icon: 'block' },
        ...(blockableDomain(emailDomain(r.fromEmail)) ? [{ id: 'blockDomain', label: `${t.bl_domain} @${emailDomain(r.fromEmail)}` }] : []),
      ] },
      null,
      folderRole === 'spam'
        ? { id: 'notSpam', label: targets.length > 1 ? `${t.bl_notSpam} (${targets.length})` : t.bl_notSpam, icon: 'inbox' }
        : { id: 'spam', label: targets.length > 1 ? `${t.bl_report} (${targets.length})` : t.bl_report, icon: 'spam' },
      { id: 'trash', label: targets.length > 1 ? `${t.trashIt} (${targets.length})` : t.trashIt, icon: 'trash' },
    ])
    if (!pick) return
    try {
      if (pick === 'nudge') {
        const items = await api.thread(keyOf(r))
        const m = await api.message((items[items.length - 1] || r).id)
        setCompose({ kind: 'reply', source: m, body: t.wt_nudgeText })
      }
      else if (pick === 'notWaiting') { await api.notWaiting?.(targets.flatMap((x) => x.ids)); loadRows() }
      else if (pick === 'reply' || pick === 'replyAll' || pick === 'forward') {
        const items = await api.thread(keyOf(r))
        const m = await api.message((items[items.length - 1] || r).id)
        setCompose({ kind: pick, source: m })
      }
      else if (pick === 'allMail') setScope({ accountId: 'all', person: r.fromEmail })
      else if (pick === 'seen') act(targets, allSeen ? 'unseen' : 'seen')
      else if (pick === 'flag') act(targets, allFlag ? 'unflag' : 'flag')
      else if (pick === 'archive' || pick === 'trash') act(targets, pick)
      else if (pick === 'move') openMove(targets)
      else if (pick === 'snooze') openSnooze(targets)
      // blocking also moves the message (Alex, 29 Oct), to Junk since 2 Nov 2026; unblocking takes the name off too
      else if (pick === 'block') { if (blocked) { await api.blockSender(r.fromEmail, false, r.fromName); flash({ text: `${t.unblock}: ${r.fromEmail}`, ms: 3500 }) } else blockAndJunk([r]) }
      else if (pick === 'spam') blockAndJunk(targets, true)
      else if (pick === 'notSpam') notSpam(targets)
      else if (pick === 'blockDomain') {
        const d = emailDomain(r.fromEmail)
        if (await api.blockDomain(d, true)) { await act([r], 'junk'); flash({ text: `${t.bl_domainDone} @${d}`, ms: 5000 }) }
        else flash({ text: t.bl_domainNo, ms: 5000 })
      }
      else if (pick === 'contact') setContactsAt(r.fromEmail)
      else if (pick === 'notPromo') { await api.notPromotions(r.fromEmail); flash({ text: `${t.pm_kept} ${r.fromName || r.fromEmail}`, ms: 3500 }) }
      else if (pick === 'rule') {
        setSettingsAt({ page: 'rules', rule: blankRule({ name: r.fromName || r.fromEmail, conditions: [{ field: 'from', value: r.fromEmail }] }) })
        setSettingsOpen(true)
      }
    } catch (err) { flash({ text: clean(err) }) }
  }

  // Unsubscribe from unopened (1 Nov 2026): once per sender whose promotions here were never opened, after one question
  const unsubUnopened = async () => {
    const n = promos?.senders || 0
    if (!n || !confirm(t.pm_unsubQ.replace('{n}', String(n)))) return
    flash({ text: t.pm_unsubBusy, ms: 120e3 })
    const done = await api.unsubscribeUnopened(scope.accountId).catch(() => 0)
    flash({ text: t.pm_unsubDone.replace('{n}', String(done)).replace('{m}', String(n)), ms: 6000 })
    loadRows()
  }

  // an account's right-click menu in the rail: check it now, its inbox read, its settings
  const accountMenu = async (a: Account, e: MouseEvent) => {
    e.preventDefault()
    const inbox = folders.find((f) => f.accountId === a.id && f.role === 'inbox')
    const pick = await api.popMenu([
      { id: 'check', label: t.refresh },
      { id: 'read', label: t.fm_read, enabled: !!inbox && inbox.unread > 0 },
      null,
      { id: 'settings', label: t.pg_accounts },
    ])
    try {
      if (pick === 'check') await api.refresh(a.id)
      else if (pick === 'read' && inbox) await api.markFolderRead(inbox.id)
      else if (pick === 'settings') { setSettingsAt({ page: 'accounts' }); setSettingsOpen(true) }
    } catch (err) { flash({ text: clean(err) }) }
  }

  // a scheduled message's menu (Alex, 29 Oct): send now, another time, edit it, or keep it as a draft
  const scheduledMenu = async (e: MouseEvent, o: OutboxItem) => {
    e.preventDefault()
    const at = (days: number, h: number) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(h, 0, 0, 0); return d.getTime() }
    const monday = (() => { const d = new Date(); const n = ((8 - d.getDay()) % 7) || 7; return at(n, 9) })()
    const id = await api.popMenu([
      { id: 'now', label: t.sendNow },
      null,
      { id: `at:${Date.now() + 3600e3}`, label: t.sc_hour },
      { id: `at:${at(0, 18)}`, label: t.sc_evening, enabled: new Date().getHours() < 17 },
      { id: `at:${at(1, 9)}`, label: t.sc_tomorrow },
      { id: `at:${monday}`, label: t.sc_monday },
      null,
      { id: 'edit', label: t.edit },
      { id: 'cancel', label: t.sc_cancel },
    ])
    try {
      if (id === 'now') await api.retrySend(o.id)
      else if (id?.startsWith('at:')) { await api.rescheduleSend(o.id, Number(id.slice(3))); flash({ text: `${t.scheduled}: ${short(Number(id.slice(3)))}` }) }
      else if (id === 'edit') { const d = await api.cancelSend(o.id); if (d) setCompose({ kind: 'draft', draft: d }) }
      else if (id === 'cancel') { await api.cancelSend(o.id); flash({ text: t.sc_cancelled }) }
    } catch (err) { flash({ text: clean(err) }) }
  }

  const openMove = useCallback((targets: MessageRow[]) => {
    if (!targets.length) return
    const accountId = targets[0].accountId
    // mails of several accounts (All Inboxes, All Trash…) move together: the picker then offers the kinds of folder
    // every account has (Inbox, Archive, Junk, Trash) and each mail goes to its own account's (Alex, 1 Dec 2026:
    // "it does not move them all"; only the first account's mails used to move, with no word about the rest)
    const many = targets.some((r) => r.accountId !== accountId)
    setMoving({ accountId, ids: targets.map(keyOf), exclude: many ? undefined : scope.folderId, many })
  }, [scope.folderId])

  const doSnooze = async (keys: string[], until: number | null) => {
    const targets = list.filter((r) => keys.includes(keyOf(r)))
    const ids = targets.flatMap((r) => r.ids)
    const first = list.findIndex((r) => keys.includes(keyOf(r)))
    const rest = list.filter((r) => !keys.includes(keyOf(r)))
    setSelected(rest[Math.min(first, rest.length - 1)] ? [keyOf(rest[Math.min(first, rest.length - 1)])] : [])
    leave(keys).then(() => { setRows((rs) => rs.filter((r) => !keys.includes(keyOf(r)))); setResults((rs) => rs && rs.filter((r) => !keys.includes(keyOf(r)))) })
    try {
      const token = await api.snooze(ids, until)
      flash({ text: until ? `${t.snoozedToast} ${short(until)}` : t.setAside, undo: token ? () => { api.undo(token).then(() => loadRows()) } : undefined })
    } catch (e) { flash({ text: clean(e) }); loadRows() }
  }

  // the icons of the system menus (3 Nov 2026): drawn once and handed to the main process
  useEffect(() => { api.menuIcons?.(Object.fromEntries(ICON_NAMES.map((n) => [n, iconPng(n)]).filter(([, d]) => d))).catch(() => {}) }, [])
  // on the desktop Settings, Files, Contacts and Statistics open in windows of their own too (Alex, 3 Nov 2026)
  useEffect(() => {
    if (!api.panelWindow) return
    if (settingsOpen) { api.panelWindow('settings', settingsAt); setSettingsOpen(false); setSettingsAt(null) }
    if (filesOpen) { api.panelWindow('files'); setFilesOpen(false) }
    if (statsOpen) { api.panelWindow('stats'); setStatsOpen(false) }
    if (contactsAt !== null) { api.panelWindow('contacts', { email: contactsAt || undefined }); setContactsAt(null) }
  }, [settingsOpen, filesOpen, statsOpen, contactsAt])
  // on the desktop every new message opens in a window of its own (Alex, 3 Nov 2026); the web demo keeps it inside
  useEffect(() => {
    if (!compose || !api.composeWindow || prefs.composeIn === 'pane') return
    api.composeWindow(compose).catch(() => {})
    setCompose(null)
  }, [compose])
  const sentRef = useRef<(outboxId: string, at?: number) => void>(() => {})
  const sent = (outboxId: string, at?: number) => {
    setCompose(null)
    if (!at) actionSound('send')
    loadOutbox()
    if (at) flash({ text: `${t.scheduledFor} ${short(at)}`, ms: 4000 })
    else if (prefs.undoSendSeconds > 0) {
      flash({
        text: t.sentIn, ms: prefs.undoSendSeconds * 1000,
        undo: async () => { const d = await api.cancelSend(outboxId); if (d) setCompose({ kind: 'draft', draft: d }) },
      })
    } else flash({ text: t.sent_ok, ms: 2600 })
  }
  sentRef.current = sent

  // keyboard: Airmail-style single keys, and arrows / j k to move
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && (e.code === 'KeyK' || e.key === 'k') && !el.isContentEditable && !(compose && prefs.composeIn !== 'pane') && !adding && !moving && !settingsOpen) {
        e.preventDefault(); setGoing((v) => !v); return
      }
      if (going || compose || adding || moving || snoozing || roar || settingsOpen || folderAsk || showScheduled || el.isContentEditable || /INPUT|TEXTAREA|SELECT/.test(el.tagName)) {
        if (e.key === 'Escape' && el === searchRef.current) { closeSearch(); searchRef.current?.blur() }
        return
      }
      // the letter of the key, whatever language the keyboard is in (22 Dec 2026: with Greek on, E, R, S… did nothing).
      // A Latin layout (AZERTY too) keeps its own letters.
      const letter = /^Key[A-Z]$/.test(e.code) && !/^[a-z]$/i.test(e.key)
      const key = letter ? e.code.slice(3).toLowerCase() : /^[A-Z]$/.test(e.key) && !e.shiftKey ? e.key.toLowerCase() : e.key
      if ((e.metaKey || e.ctrlKey) && key === 'a' && !el.closest?.('.read')) { e.preventDefault(); setSelected(list.map(keyOf)); return }
      // ⌘Z undo, ⇧⌘Z (or ⌘Y) redo, for what was done to mail; in a field the keys keep their own meaning (returned above)
      if ((e.metaKey || e.ctrlKey) && !e.altKey && (key === 'z' || key === 'Z' || key === 'y')) {
        e.preventDefault()
        if (e.shiftKey || key === 'y') doRedo(); else doUndo()
        return
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const k = letter && e.shiftKey ? key.toUpperCase() : key
      // Shift + arrows: the selection grows or shrinks from where it started, one row at a time
      if (e.shiftKey && (k === 'ArrowDown' || k === 'ArrowUp') && list.length) {
        e.preventDefault()
        const keys = list.map(keyOf)
        const from = tip.current && keys.includes(tip.current) && selected.includes(tip.current) ? tip.current : startKey()
        const i = from ? keys.indexOf(from) : -1
        const n = keys[Math.max(0, Math.min(keys.length - 1, i + (k === 'ArrowDown' ? 1 : -1)))]
        if (n) selectTo(n)
        return
      }
      const move = (d: number) => {
        const i = index >= 0 ? index : d > 0 ? -1 : list.length
        const n = list[Math.max(0, Math.min(list.length - 1, i + d))]
        if (n) { navWay.current = d > 0 ? 'down' : 'up'; setSelected([keyOf(n)]); setAnchor(keyOf(n)) }
      }
      if (k === 'ArrowDown' || k === 'j') { e.preventDefault(); move(1) }
      else if (k === 'ArrowUp' || k === 'k') { e.preventDefault(); move(-1) }
      else if (k === 'c' || k === 'n') { e.preventDefault(); setCompose({ kind: 'new', accountId: scope.accountId === 'all' ? undefined : scope.accountId }) }
      else if (k === '/') { e.preventDefault(); openSearch() }
      else if (k === 'z') { setToast(null); doUndo() }
      else if (k === 'Escape') setSelected([])
      else if (!chosen.length) return
      else if (k === 'e') act(chosen, 'archive')
      else if (k === '#' || k === 'Delete' || k === 'Backspace') act(chosen, 'trash')
      else if (k === 'm') { e.preventDefault(); openMove(chosen) }
      else if (k === 'b' || k === 'h') { e.preventDefault(); openSnooze(chosen) }
      else if (k === 's') act(chosen, chosen.every((r) => r.flagged) ? 'unflag' : 'flag')
      else if (k === 'u') act(chosen, chosen.every((r) => r.seen) ? 'unseen' : 'seen')
      else if (!current) return
      else if (k === 'r') { e.preventDefault(); openCompose('reply') }
      else if (k === 'a') { e.preventDefault(); openCompose('replyAll') }
      else if (k === 'f') { e.preventDefault(); openCompose('forward') }
      else if (k === 'Enter' && inDrafts) openRow(current)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [list, index, current, chosen, selected, anchor, compose, adding, moving, snoozing, roar, settingsOpen, folderAsk, showScheduled, scope, act, openCompose, openMove, openSnooze, toast, inDrafts, openRow])

  const title = useMemo(() => {
    if (results) return t.searchResults
    if (scope.filter === 'promos' && inboxOf(scope)) return t.pm_title
    if (scope.project) return projects.find((p) => p.id === scope.project)?.name || t.pj_title
    if (scope.person) return list[0] ? (list.find((r) => r.fromEmail === scope.person)?.fromName || scope.person) : scope.person
    if (scope.folderId) { const f = folders.find((x) => x.id === scope.folderId); return f ? (f.role ? t[f.role as Key] : f.name) : '' }
    if (scope.accountId === 'all') return t[`all_${scope.role || 'inbox'}` as Key] || t.allInboxes
    return t.inbox
  }, [scope, folders, results, list, projects])

  const busy = Object.values(syncing).some(Boolean)
  // pull down to refresh (Alex, 29 Oct: "swipe down on the messages and it loads"): at the top of the list, two fingers
  // pulling the list down on a trackpad (or a finger on a touch screen) draws the circle; far enough, and mail is
  // fetched from every account, as the refresh button does
  const PULL_AT = 72
  const [pull, setPull] = useState(0)
  const [pulled, setPulled] = useState(false) // a pull asked for mail: the circle spins until it has come
  const pullRef = useRef({ v: 0, idle: 0 as unknown as ReturnType<typeof setTimeout>, y0: -1, fired: false })
  const listRef = useRef<HTMLElement>(null)
  useEffect(() => {
    const el = listRef.current
    if (!el) return undefined
    const p = pullRef.current
    const rowsAtTop = (t: EventTarget | null) => { const rows = (t as HTMLElement | null)?.closest?.('.rows') as HTMLElement | null; return !!rows && rows.scrollTop <= 0 }
    const show = (v: number) => { p.v = Math.max(0, Math.min(110, v)); setPull(p.v) }
    const end = () => { if (p.v >= PULL_AT && !p.fired) { p.fired = true; setPulled(true); api.refresh() } show(0); setTimeout(() => { p.fired = false }, 600) }
    const wheel = (e: globalThis.WheelEvent) => {
      if (!rowsAtTop(e.target) || e.ctrlKey) return
      if (e.deltaY < 0) { show(p.v - e.deltaY * 0.45); clearTimeout(p.idle); p.idle = setTimeout(end, 140) }
      else if (p.v) { show(p.v - e.deltaY); clearTimeout(p.idle); p.idle = setTimeout(end, 140) }
    }
    const down = (e: TouchEvent) => { p.y0 = rowsAtTop(e.target) ? e.touches[0].clientY : -1 }
    const move = (e: TouchEvent) => { if (p.y0 >= 0) { const d = e.touches[0].clientY - p.y0; if (d > 0) show(d * 0.55) } }
    const up = () => { if (p.y0 >= 0) { p.y0 = -1; end() } }
    el.addEventListener('wheel', wheel, { passive: true })
    el.addEventListener('touchstart', down, { passive: true })
    el.addEventListener('touchmove', move, { passive: true })
    el.addEventListener('touchend', up)
    return () => { el.removeEventListener('wheel', wheel); el.removeEventListener('touchstart', down); el.removeEventListener('touchmove', move); el.removeEventListener('touchend', up); clearTimeout(p.idle) }
  }, [!!accounts?.length])
  useEffect(() => {
    if (!pulled) return undefined
    const id = setTimeout(() => setPulled(false), busy ? 30000 : 900)
    return () => clearTimeout(id)
  }, [pulled, busy])
  // every hook above this line: React needs the same hooks on every render (0.18.2-0.18.7 opened blank)
  if (locked) return <LockScreen />
  if (!accounts) return <div className="boot"><div className="empty-mark boot-mark"><b>ROAR</b><i>MAIL</i></div></div>
  if (!accounts.length) return <AddAccount first onDone={() => loadAccounts()} onCancel={() => {}} />

  // Settings > Appearance: unread, all messages or nothing next to the inbox and the other folders
  const counter = (f: Folder) => {
    const mode = f.role === 'inbox' ? prefs.inboxCounter : prefs.folderCounter
    if (mode === 'none') return 0
    if (mode === 'total') return f.role === 'trash' || f.role === 'spam' ? 0 : f.total
    return f.role === 'sent' || f.role === 'trash' || f.role === 'drafts' ? 0 : f.unread
  }
  const accountOf = (id: string) => accounts.find((a) => a.id === id)
  // the rail in the order dragged by hand (Settings accountOrder); accounts not in it keep their place after
  const railOrder = (prefs.accountOrder || '').split(',').filter(Boolean)
  const railAt = (id: string) => { const i = railOrder.indexOf(id); return i < 0 ? railOrder.length + accounts.findIndex((a) => a.id === id) : i }
  const railAccounts = [...accounts].sort((a, b) => railAt(a.id) - railAt(b.id))
  const moveAccount = (from: string, to: string) => {
    setAccDrag(''); setAccDrop('')
    if (from === to) return
    const ids = railAccounts.map((a) => a.id).filter((id) => id !== from)
    ids.splice(ids.indexOf(to) + (railAccounts.findIndex((a) => a.id === from) < railAccounts.findIndex((a) => a.id === to) ? 1 : 0), 0, from)
    const v = ids.join(',')
    api.setSetting('accountOrder', v); setPrefs((p) => ({ ...p, accountOrder: v }))
  }
  const viewRole = scope.folderId ? folders.find((f) => f.id === scope.folderId)?.role : scope.accountId === 'all' ? scope.role : undefined
  // not while one person's or one project's mail is shown: that list reaches outside Trash, and Empty would still empty it all
  const binRole = (viewRole === 'trash' || viewRole === 'spam') && !scope.person && !(scope as any).project ? viewRole : null
  const failed = outbox.filter((o) => o.status === 'failed')
  const waiting = outbox.filter((o) => o.status !== 'failed' && !o.scheduled && o.sendAt < Date.now() - 1000)
  const later = outbox.filter((o) => o.status !== 'failed' && o.scheduled)

  rowActs.current = {
    click, menu: rowMenu, block: (r) => { blockAndJunk([r]) }, act: (r, a) => act([r], a),
    snooze: (r) => openSnooze([r]), move: (r) => openMove([r]),
    pick: (r) => { const k = keyOf(r); setSelected((s) => (s.includes(k) ? s.filter((x) => x !== k) : [...s, k])); setAnchor(k) },
    drag: startDrag, dragEnd: () => { dragging.current = null; setDropOn('') }, swipe: (r, side) => swipe(r, side === 'left' ? prefs.swipeLeft : prefs.swipeRight),
  }

  return (
    <div className={`app ${intro ? 'intro' : ''} ${narrow ? 'narrow' : ''} ${drawer ? 'drawer' : ''}`} style={{ ['--w-folders' as any]: `${widths.folders}px`, ['--w-list' as any]: `${widths.list}px` }}>
      {/* the rail opens wide to show each account's name and address next to its picture (29 Oct 2026) */}
      <nav aria-label={t.accounts} className={`rail ${railSize}`}>
        <div className="drag" />
        {prefs.unifiedInbox && (
          <button className="acc-line" title={t.allInboxes} onClick={() => setScope({ accountId: 'all', role: 'inbox' })}>
            <span className={`acc all ${scope.accountId === 'all' ? 'on' : ''}`}><Icon name="inbox" size={20} /></span>
            <span className="acc-label"><b>{t.allInboxes}</b></span>
          </button>
        )}
        {railAccounts.map((a) => (
          <button key={a.id} className={`acc-line ${scope.accountId === a.id ? 'on' : ''} ${accDrop === a.id ? 'acc-drop' : ''} ${accDrag === a.id ? 'acc-dragging' : ''}`}
            draggable onDragStart={(e) => { setAccDrag(a.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/x-roarmail-account', a.id) }}
            onDragOver={(e) => { if (accDrag) { e.preventDefault(); setAccDrop(a.id) } }} onDragLeave={() => setAccDrop((x) => (x === a.id ? '' : x))}
            onDrop={(e) => { if (accDrag) { e.preventDefault(); moveAccount(accDrag, a.id) } }} onDragEnd={() => { setAccDrag(''); setAccDrop('') }}
            title={`${a.email}${a.state !== 'online' ? ` · ${t[a.state as Key] || a.state}` : ''}`}
            onClick={() => setScope({ accountId: a.id, role: 'inbox' })} onContextMenu={(e) => accountMenu(a, e)}>
            <span className={`acc ${scope.accountId === a.id ? 'on' : ''} ${a.state}`} style={{ ['--c' as any]: a.color }}>
              {a.avatar ? <img className="acc-img" src={a.avatar} alt="" /> : initials(a.description || a.displayName || a.email)}
              {prefs.accountBadges && a.unread > 0 && <span className="acc-badge">{a.unread > 99 ? '99+' : a.unread}</span>}
            </span>
            <span className="acc-label">
              <b>{a.description || a.displayName || a.email.split('@')[0]}</b>
              <small>{a.email}</small>
            </span>
          </button>
        ))}
        {/* Add account lives in Settings > Accounts (Alex, 29 Oct: "take it out of here") */}
        <span className="grow" />
        <div className="rail-tools">
          {narrow && <button className={`acc tool-btn ${drawer ? 'on-tool' : ''}`} title={t.nw_folders} aria-expanded={drawer} onClick={(e) => {
            const rail = e.currentTarget.closest('.rail')!, app = rail.parentElement!, r = rail.getBoundingClientRect(), a = app.getBoundingClientRect()
            app.style.setProperty('--drawer-x', `${r.right - a.left + 8}px`); app.style.setProperty('--drawer-y', `${r.top - a.top}px`); app.style.setProperty('--drawer-b', `${a.bottom - r.bottom}px`)
            setDrawer((v) => !v)
          }}><Icon name="folder" size={16} /></button>}
          {/* the rail's tools as round buttons, smaller (Alex, 3 Nov 2026: "not a menu, the buttons as before") */}
          <button className={`acc tool-btn ${busy ? 'spin' : ''}`} title={t.refresh} onClick={() => api.refresh()}><Icon name="refresh" size={16} /></button>
          <button className={`acc tool-btn ${contactsAt !== null ? 'on-tool' : ''}`} title={t.ct_title} onClick={() => setContactsAt('')}><Icon name="person" size={16} /></button>
          <button className={`acc tool-btn ${filesOpen ? 'on-tool' : ''}`} title={t.fi_title} onClick={() => setFilesOpen(true)}><Icon name="clip" size={16} /></button>
          <button className={`acc tool-btn ${statsOpen ? 'on-tool' : ''}`} title={t.st_title} onClick={() => setStatsOpen(true)}><Icon name="chart" size={16} /></button>
          <button className="acc tool-btn" title={t.settings} onClick={() => setSettingsOpen(true)}><Icon name="gear" size={16} /></button>
          <button className={`acc tool-btn ${railSize !== 'normal' ? 'on-tool' : ''}`} title={`${t.railSize}: ${railSize === 'small' ? t.railSmall : railSize === 'wide' ? t.railWide : t.railNormal}`} onClick={toggleRail}><Icon name="sidebar" size={16} /></button>
        </div>
      </nav>
      {drawer && <div className="drawer-back" onClick={() => setDrawer(false)} />}
      <div className="rail-gap"><div className="rail-grip" onPointerDown={railDrag} onDoubleClick={toggleRail} /></div>

      {scope.accountId === 'all' && (
        <aside className="folders">
          <div className="drag" />
          <div className="acct-name row-name">
            <span className="grow name-col"><b className="plain-case">{t.allAccounts}</b>
              <small className="muted block">{accounts.length} {t.accounts.toLowerCase()}</small></span>
            <button className="tool small" title={t.fm_syncEverything} onClick={() => syncEverything('all')}><Icon name="download" size={15} /></button>
            <button className={`link small ${editUnified ? 'on' : ''}`} onClick={() => setEditUnified((v) => !v)}>{editUnified ? t.done : t.edit}</button>
          </div>
          <div className="folder-list list-lens lens" ref={folderLens}>
          {(() => {
            const order = (prefs.unifiedOrder || '').split(',').filter(Boolean)
            const at = (f: Folder) => { const i = order.indexOf(f.role!); return i < 0 ? 100 + folders.indexOf(f) : i }
            return [...folders].sort((a, b) => at(a) - at(b))
          })().filter((f) => editUnified || f.role === 'inbox' || prefs.unifiedShown.split(',').includes(f.role!)).map((f, _i, shown) => editUnified ? (
            <label key={f.id} className={`folder pick ${f.role === 'inbox' ? 'fixed' : ''} ${uDrop === f.role ? 'acc-drop' : ''} ${uDrag === f.role ? 'acc-dragging' : ''}`}
              draggable onDragStart={(e) => { setUDrag(f.role!); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/x-roarmail-unified', f.role!) }}
              onDragOver={(e) => { if (uDrag) { e.preventDefault(); setUDrop(f.role!) } }} onDragLeave={() => setUDrop((x) => (x === f.role ? '' : x))}
              onDragEnd={() => { setUDrag(''); setUDrop('') }}
              onDrop={(e) => {
                if (!uDrag || uDrag === f.role) return
                e.preventDefault()
                const ids: string[] = shown.map((x) => x.role as string).filter((r) => r !== uDrag)
                const from = shown.findIndex((x) => x.role === uDrag), to = shown.findIndex((x) => x.role === f.role)
                ids.splice(ids.indexOf(f.role!) + (from < to ? 1 : 0), 0, uDrag)
                const v = ids.join(',')
                api.setSetting('unifiedOrder', v); setPrefs((p) => ({ ...p, unifiedOrder: v })); setUDrag(''); setUDrop('')
              }}>
              <span className="grip" aria-hidden="true">⋮⋮</span>
              <input type="checkbox" disabled={f.role === 'inbox'} checked={f.role === 'inbox' || prefs.unifiedShown.split(',').includes(f.role!)}
                onChange={(e) => {
                  const now = new Set(prefs.unifiedShown.split(',').filter(Boolean))
                  if (e.target.checked) now.add(f.role!); else now.delete(f.role!)
                  const v = [...now].join(',')
                  api.setSetting('unifiedShown', v); setPrefs((p) => ({ ...p, unifiedShown: v }))
                  if (!e.target.checked && scope.role === f.role) setScope({ accountId: 'all', role: 'inbox' })
                }} />
              <Icon name={folderIcon(f.role)} size={16} />
              <span className="grow ellipsis">{t[`all_${f.role}` as Key] || t[f.role as Key]}</span>
            </label>
          ) : (
            <button key={f.id} className={`folder ${scope.role === f.role && !scope.project ? 'on' : ''} ${dropOn === f.id ? 'drop' : ''}`} style={{ paddingLeft: 14 }}
              onClick={() => setScope({ accountId: 'all', role: f.role! })} {...dropTo(f)}>
              <Icon name={folderIcon(f.role)} size={16} />
              <span className="grow ellipsis">{t[`all_${f.role}` as Key] || t[f.role as Key]}</span>
              {counter(f) > 0 && <span className={`count ${(f.role === 'inbox' ? prefs.inboxCounter : prefs.folderCounter) === 'total' ? 'total' : ''}`}>{counter(f)}</span>}
            </button>
          ))}
          {!editUnified && projects.length > 0 && <>
            <div className="folder-group muted small">{t.pj_title}</div>
            {projects.map((p) => (
              <button key={p.id} className={`folder ${scope.project === p.id ? 'on' : ''}`} style={{ paddingLeft: 14 }} title={p.senders.join(', ')}
                onClick={() => setScope({ accountId: 'all', project: p.id })}>
                <span className="pj-dot" style={{ background: p.color }} />
                <span className="grow ellipsis">{p.name}</span>
              </button>
            ))}
          </>}
          </div>
        </aside>
      )}
      {scope.accountId !== 'all' && (
        <aside className="folders">
          <div className="drag" />
          <div className="acct-name row-name">
            <span className="grow name-col"><b>{accountOf(scope.accountId)?.description || accountOf(scope.accountId)?.displayName || accountOf(scope.accountId)?.email.split('@')[0]}</b>
              <small className="muted block">{accountOf(scope.accountId)?.email}</small></span>
            {/* a new folder without hunting for the right-click (Alex, 29 Oct: "I can't even make folders") */}
            <button className="tool small" title={t.fm_new} disabled={!folders.some((f) => f.accountId === scope.accountId)}
              onClick={() => { const f = folders.find((x) => x.accountId === scope.accountId && x.role === 'inbox') || folders.find((x) => x.accountId === scope.accountId); if (f) setFolderAsk({ kind: 'new', folder: f }) }}><Icon name="plus" size={15} /></button>
            <button className="tool small" title={t.fm_syncEverything} onClick={() => syncEverything(scope.accountId)}><Icon name="download" size={15} /></button>
            <button className={`link small ${editFolders ? 'on' : ''}`} onClick={() => { if (!editFolders) api.hiddenFolders(scope.accountId).then(setHiddenList); setEditFolders((v) => !v) }}>{editFolders ? t.done : t.edit}</button>
          </div>
          <div className="folder-list list-lens lens" ref={folderLens}>
          {editFolders && [...folders, ...hiddenList.filter((h) => !folders.some((f) => f.id === h.id))].map((f) => {
            const shown = !hiddenList.some((h) => h.id === f.id)
            return (
              <label key={f.id} className={`folder pick ${f.role === 'inbox' ? 'fixed' : ''}`} style={{ paddingLeft: 14 + Math.min(f.depth, 4) * 14 }}>
                <input type="checkbox" disabled={f.role === 'inbox'} checked={shown}
                  onChange={async (e) => { await api.hideFolder(f.id, !e.target.checked); setHiddenList(await api.hiddenFolders(scope.accountId)) }} />
                <span className="folder-ic" style={f.color ? { color: f.color } : undefined}><Icon name={folderIcon(f.role)} size={16} filled={!!f.color && !f.role} /></span>
                <span className="grow ellipsis">{f.role ? t[f.role as Key] : f.name}</span>
              </label>
            )
          })}
          {!editFolders && folders.map((f) => {
            const on = scope.folderId ? scope.folderId === f.id : f.role === 'inbox'
            return (
              <button key={f.id} className={`folder ${on ? 'on' : ''} ${dropOn === f.id ? 'drop' : ''}`} style={{ paddingLeft: 14 + Math.min(f.depth, 4) * 14 }}
                onClick={() => setScope(f.role === 'inbox' ? { accountId: f.accountId, role: 'inbox' } : { accountId: f.accountId, folderId: f.id })} {...dropTo(f)}
                onContextMenu={(e) => folderMenu(f, e)}>
                <span className="folder-ic" style={f.color ? { color: f.color } : undefined}><Icon name={folderIcon(f.role)} size={16} filled={!!f.color && !f.role} /></span>
                <span className="grow ellipsis">{f.role ? t[f.role as Key] : f.name}</span>
                {counter(f) > 0 && <span className={`count ${(f.role === 'inbox' ? prefs.inboxCounter : prefs.folderCounter) === 'total' ? 'total' : ''}`}>{counter(f)}</span>}
              </button>
            )
          })}
          </div>
        </aside>
      )}
      {<Splitter col="folders" width={widths.folders} onChange={setWidth} />}

      {/* Aura's list head is two rows (Alex, 11 Dec 2026): the search, then the filter buttons with New */}
      <section className="list" ref={listRef}>
        <div className={`list-head ${auraHead ? 'two-rows' : ''}`}>
          <div className="drag" />
          {!auraHead && <div className="row">
            <h3 className="grow ellipsis" key={title}>{title}</h3>
            {binRole && !results && list.length > 0 && (
              <button className="pill small ghost" onClick={() => emptyBin(scope.folderId ? { folderId: scope.folderId } : { role: binRole })}>
                {binRole === 'spam' ? t.fm_emptyJunk : t.fm_emptyTrash}
              </button>
            )}
            {scope.filter === 'promos' && inboxOf(scope) && !results && !!promos?.senders && (
              <button className="pill small ghost" title={t.pm_unsubHint} onClick={unsubUnopened}>{t.pm_unsub}</button>
            )}
            <button className="tool compose-btn" title={`${t.compose} (C)`} onClick={() => setCompose({ kind: 'new', accountId: scope.accountId === 'all' ? undefined : scope.accountId })}><Icon name="newmail" size={17} /><span>{t.newShort}</span></button>
          </div>}
          {(auraHead || searchOpen || query) && (<div className="search-row">
            <label className="search search-cap">
              <Icon name="search" size={15} />
              <input ref={searchRef} value={query} onChange={(e) => setQuery(e.target.value)} aria-label={t.searchAll}
                onBlur={() => { if (!query.trim()) setSearchOpen(false) }} />
              {(!auraHead || query) && <button title={t.cancel} onMouseDown={(e) => e.preventDefault()} onClick={closeSearch}><Icon name="close" size={13} /></button>}
            </label>
            {auraHead && <button className="tool new-plus" title={`${t.compose} (C)`} onClick={() => setCompose({ kind: 'new', accountId: scope.accountId === 'all' ? undefined : scope.accountId })}><Icon name="plus" size={15} /><span>{t.newShort}</span></button>}
          </div>)}
          {/* the search's filters, one press each; what they write can be typed too (query.ts) */}
          {(searchOpen || query) && (
            <div className="search-tips">
              {SEARCH_TIPS.map((k) => <button key={k} type="button" className="chip" onMouseDown={(e) => e.preventDefault()} onClick={() => { setQuery((v) => `${v.trim()}${v.trim() ? ' ' : ''}${t[k]}${/:$/.test(t[k] as string) ? '' : ' '}`); searchRef.current?.focus() }}>{t[k] as string}</button>)}
            </div>
          )}
          {!results && (auraHead || !searchOpen) && (<>
            <div className="filters" ref={filterSwipe.ref}>
              <div className="pill-group lens filter-lens" ref={(el) => { filterLens.current = el; filterOrder(el) }}>
              {!auraHead && <button className="tool small" title={`${t.search} (/)`} onClick={openSearch}><Icon name="search" size={15} /></button>}
              {!auraHead && <span className="sep" />}
              {FILTERS.map(([f, icon, label]) => (
                <button key={f} data-k={f} className={`tool small ${scope.filter === f ? 'on-filter lens-pick' : ''} ${f === 'promos' ? 'promo-btn' : ''}`} title={t[label]}
                  onClick={() => setScope((s) => ({ ...s, filter: s.filter === f ? undefined : f }))}><Icon name={icon} size={15} filled={f === 'flagged' && scope.filter === f} />
                  {/* Promotions' unread count rides on its own filter button (Alex, 3 Nov 2026: the pill under the bar sat oddly) */}
                  {f === 'promos' && inboxOf(scope) && prefs.promosApart && !!promos?.unread && <i className="promo-count">{promos.unread > 99 ? '99+' : promos.unread}</i>}</button>
              ))}
              <button data-k="day" className={`tool small ${scope.day ? 'on-filter' : ''}`} title={t.fl_day}
                onClick={() => { setDayPick(dayKey(scope.day || Date.now())); setPop(pop === 'day' ? null : 'day') }}><Icon name="calendar" size={15} /></button>
              <button data-k="sort" className={`tool small ${scope.sort && scope.sort !== 'date' || scope.oldest ? 'on-filter' : ''}`} title={t.fl_sort}
                onClick={() => setPop(pop === 'sort' ? null : 'sort')}><Icon name="sort" size={15} /></button>
              <button data-k="person" className={`tool small ${scope.person ? 'on-filter' : ''}`} disabled={!scope.person && !current}
                title={scope.person ? `${t.fl_personOff}` : current ? `${t.fl_person} ${current.fromName || current.fromEmail}` : t.fl_personHint}
                onClick={() => setScope((s) => ({ ...s, person: s.person ? undefined : current?.fromEmail }))}><Icon name="target" size={15} /></button>
              {/* several picked (Alex, 29 Oct): Delete in the bar. It stands left of Select All, never where the pointer
                  just clicked, and asks first (Alex, 12 Dec 2026: "two clicks and everything is gone") */}
              {/* always there (Alex, 12 Dec 2026): faint with nothing picked; one picked goes at once, several ask first */}
              <button data-k="trash" className={`tool small ${chosen.length > 1 ? 'danger-tool' : ''}`} disabled={chosen.length < 1}
                title={chosen.length > 1 ? `${t.trashIt} (${chosen.length})` : t.trashIt}
                onClick={() => { if (chosen.length === 1 || confirm(t.trashManyQ.replace('{n}', String(chosen.length)))) act(chosen, 'trash') }}><Icon name="trash" size={15} /></button>
              {/* Select All in every folder (Alex, 25 Nov 2026: "a button to pick all the mails and delete them"); again: none */}
              <button data-k="all" className={`tool small ${list.length > 1 && chosen.length === list.length ? 'on-filter' : ''}`} disabled={list.length < 2}
                title={list.length > 1 && chosen.length === list.length ? t.selNone : `${t.selAll} (⌘A)`}
                onClick={() => setSelected(list.length > 1 && chosen.length === list.length ? (current ? [keyOf(current)] : []) : list.map(keyOf))}><Icon name="check" size={15} /></button>
              </div>
              <span className="grow" />
              {searching && <span className="muted small">{t.searchingServers}</span>}
              {/* Aura (Alex, 11 Dec 2026): no title row; Empty Trash and New ride at the end of the buttons' row */}
              {auraHead && binRole && list.length > 0 && (
                <button className="pill small ghost" onClick={() => emptyBin(scope.folderId ? { folderId: scope.folderId } : { role: binRole })}>
                  {binRole === 'spam' ? t.fm_emptyJunk : t.fm_emptyTrash}
                </button>
              )}
              {auraHead && scope.filter === 'promos' && inboxOf(scope) && !!promos?.senders && (
                <button className="pill small ghost" title={t.pm_unsubHint} onClick={unsubUnopened}>{t.pm_unsub}</button>
              )}
              {pop === 'day' && (
                <div className="pop day-pop" onKeyDown={(e) => { if (e.key === 'Escape') setPop(null) }}>
                  <input type="date" value={dayPick} autoFocus onChange={(e) => setDayPick(e.target.value)} />
                  <div className="row end">
                    <button className="pill small ghost" onClick={() => { setScope((s) => ({ ...s, day: undefined })); setPop(null) }}>{t.fl_none}</button>
                    <button className="pill small primary" disabled={!dayPick} onClick={() => {
                      const [y, mo, d] = dayPick.split('-').map(Number)
                      setScope((s) => ({ ...s, day: new Date(y, mo - 1, d).getTime() })); setPop(null)
                    }}>{t.fl_apply}</button>
                  </div>
                </div>
              )}
              {pop === 'sort' && (
                <div className="pop sort-pop">
                  {SORTS.map(([k, label]) => (
                    <button key={k} className={(scope.sort || 'date') === k ? 'on' : ''} onClick={() => { setScope((s) => ({ ...s, sort: k === 'date' ? undefined : k })); setPop(null) }}>
                      <span className="check">{(scope.sort || 'date') === k ? '✓' : ''}</span>{t[label]}</button>
                  ))}
                  <hr />
                  <button className={!scope.oldest ? 'on' : ''} onClick={() => { setScope((s) => ({ ...s, oldest: undefined })); setPop(null) }}><span className="check">{!scope.oldest ? '✓' : ''}</span>{t.so_desc}</button>
                  <button className={scope.oldest ? 'on' : ''} onClick={() => { setScope((s) => ({ ...s, oldest: true })); setPop(null) }}><span className="check">{scope.oldest ? '✓' : ''}</span>{t.so_asc}</button>
                </div>
              )}
            </div>
            {(scope.person || scope.day) && (
              <div className="filter-chips">
                {scope.person && <button className="chip on-chip" onClick={() => setScope((s) => ({ ...s, person: undefined }))}><Icon name="target" size={12} /> {scope.person} <Icon name="close" size={11} /></button>}
                {scope.day && <button className="chip on-chip" onClick={() => setScope((s) => ({ ...s, day: undefined }))}><Icon name="calendar" size={12} /> {new Date(scope.day).toLocaleDateString()} <Icon name="close" size={11} /></button>}
              </div>
            )}
         </>)}
          {failed.map((o) => (
            <div key={o.id} className="outbox-bar failed">
              <span className="grow ellipsis"><b>{t.sendFailed}:</b> {o.subject || t.noSubject} ({sendError(o.error)})</span>
              <button className="pill small" onClick={() => api.retrySend(o.id)}>{t.retry}</button>
              <button className="pill small ghost" onClick={async () => { const d = await api.cancelSend(o.id); if (d) setCompose({ kind: 'draft', draft: d }) }}>{t.edit}</button>
            </div>
          ))}
          {waiting.length > 0 && <div className="outbox-bar"><Icon name="sent" size={14} /> <span>{waiting.length} {t.outboxWaiting}</span></div>}
          {later.length > 0 && (
            <button className="outbox-bar as-button" onClick={() => setShowScheduled((v) => !v)}>
              <Icon name="clock" size={14} /> <span className="grow">{later.length} {t.scheduled}</span><Icon name="chevron" size={13} />
            </button>
          )}
          {showScheduled && later.map((o) => (
            <div key={o.id} className="outbox-bar" onContextMenu={(e) => scheduledMenu(e, o)}>
              <span className="grow ellipsis"><b className="plain">{short(o.sendAt)}</b> · {o.subject || t.noSubject}</span>
              <button className="pill small" onClick={() => api.retrySend(o.id)}>{t.sendNow}</button>
              <button className="tool small" title={t.mm_more} onClick={(e) => scheduledMenu(e, o)}><Icon name="more" size={15} /></button>
            </div>
          ))}
        </div>
        {/* pull down to refresh: the circle fills as the list is pulled, spins while mail is being fetched */}
        <div className={`pull-refresh${pull >= PULL_AT ? ' ready' : ''}${pulled && !pull ? ' busy' : ''}`} style={{ height: pull ? Math.min(pull, 80) : pulled ? 44 : 0 }} aria-hidden="true">
          <span style={{ transform: `rotate(${pull * 3}deg)`, opacity: pulled && !pull ? 1 : Math.min(1, pull / PULL_AT) }}><Icon name="refresh" size={18} /></span>
        </div>
        {/* a new folder, account or filter brings its rows in again, one after another (RoarMe's stagger) */}
        <div className="rows" key={listKey} role="listbox" aria-multiselectable tabIndex={0} aria-label={title} aria-activedescendant={current ? `m-${keyOf(current)}` : undefined} onMouseDown={band.start} onPointerDown={seamDown} onPointerMove={seamHover}>
          {band.box && <div className="rbband" style={band.box} />}
          {needsOn && needs.length > 0 && (
            <div className="needs" role="group" aria-label={t.ny_title} onMouseDown={(e) => e.stopPropagation()}>
              <b className="needs-t">{t.ny_title}</b>
              {needs.map((n) => (
                <div key={n.key} className={`need need-${n.kind} ${currentKey === n.key ? 'on' : ''}`}>
                  <button className="need-go" onClick={() => openNeed(n)}>
                    <Icon name={n.kind === 'invite' ? 'calendar' : n.kind === 'asks' ? 'reply' : 'clock'} size={15} />
                    <span className="grow name-col"><b className="ellipsis">{n.kind === 'asks' ? n.row.fromName || n.row.fromEmail : n.row.subject || t.noSubject}</b>
                      <small className="ellipsis">{n.kind === 'invite' ? `${short(n.at)} · ${t.ny_invite}` : n.kind === 'asks' ? `${t.ny_asks} · ${n.row.subject || t.noSubject}` : t.ny_silent.replace('{n}', String(Math.floor((Date.now() - n.at) / 864e5)))}</small></span>
                  </button>
                  <button className="tool small" title={t.ny_done} onClick={() => { setNeeds((x) => x.filter((y) => y.key !== n.key)); api.needsDone?.(n.key).catch(() => {}) }}><Icon name="close" size={13} /></button>
                </div>
              ))}
            </div>
          )}
          {list.map((r) => (
            <Row key={keyOf(r)} r={r} pic={accounts.find((a) => a.email.toLowerCase() === r.fromEmail)?.avatar || senderPic(r.fromEmail)} on={selected.includes(keyOf(r))}
              acc={scope.accountId === 'all' && prefs.accountColours ? accountOf(r.accountId) : undefined} prefs={prefs} multi={selected.length > 1} acts={rowActs} />
          ))}
          {!list.length && (
            <div className="list-empty">
              {results ? t.noResults : (scope.role === 'inbox' && !scope.folderId) ? <><b className="zero">ROAR</b><span>{t.inboxZero}</span></> : t.empty}
            </div>
          )}
        </div>
        {/* only when an account has trouble (the shortcuts line is gone: Alex, 21 Oct 2026; they are in Settings > Shortcuts) */}
        {accounts.some((a) => a.state === 'offline' || a.state === 'error') && (
          <div className="list-foot muted small">
            {accounts.filter((a) => a.state === 'offline' || a.state === 'error').map((a) => (
              // the reason, not just "Error" (Alex, 19 Nov 2026: "is there a problem?"), and a click opens the accounts
              <button key={a.id} className={`state ${a.state} link`} title={a.error ? (t[`err_${a.error}` as Key] || a.error) : ''}
                onClick={() => { setSettingsAt({ page: 'accounts' }); setSettingsOpen(true) }}>
                {a.email}: {(a.error && t[`st_${a.error}` as Key]) || (a.state === 'error' && a.error ? a.error.slice(0, 70) : t[a.state as Key] || a.state)}
              </button>
            ))}
          </div>
        )}
      </section>
      <Splitter col="list" width={widths.list} onChange={setWidth} />

      {chosen.length > 1 ? (
        <section className="viewer empty multi">
          <div className="stack-count">{chosen.length}</div>
          <p className="muted">{t.messages} {t.selected}</p>
          <div className="row">
            <button className="pill" onClick={() => act(chosen, 'archive')}><Icon name="archive" size={15} /> {t.archiveIt}</button>
            <button className="pill" onClick={() => act(chosen, 'trash')}><Icon name="trash" size={15} /> {t.trashIt}</button>
            <button className="pill" onClick={() => openMove(chosen)}><Icon name="folder" size={15} /> {t.moveTo}</button>
            <button className="pill" onClick={() => openSnooze(chosen)}><Icon name="clock" size={15} /> {t.snoozeIt}</button>
          </div>
          <div className="row">
            <button className="pill ghost" onClick={() => act(chosen, 'seen')}>{t.markRead}</button>
            <button className="pill ghost" onClick={() => act(chosen, 'unseen')}>{t.markUnread}</button>
            <button className="pill ghost" onClick={() => act(chosen, chosen.every((r) => r.flagged) ? 'unflag' : 'flag')}>{t.flag}</button>
          </div>
        </section>
      ) : compose && prefs.composeIn === 'pane' ? (
        <Composer pane key={JSON.stringify([compose.kind, compose.draft?.id, compose.source?.id])} seed={compose} accounts={accounts}
          onClose={(saved) => { setCompose(null); if (saved) flash({ text: t.draftSaved, ms: 2600 }) }} onSent={sent} />
      ) : (
        <Viewer row={inDrafts ? null : current} accounts={accounts} prefs={prefs} way={navWay.current}
          onCompose={(kind, m) => openCompose(kind, m)}
          onRoar={(kind, m) => setRoar({ kind, m })}
          onRule={(m) => {
            setSettingsAt({ page: 'rules', rule: blankRule({ name: m.fromName || m.fromEmail, conditions: [{ field: 'from', value: m.fromEmail }] }) })
            setSettingsOpen(true)
          }}
          onContact={(email) => setContactsAt(email)} onWriteTo={(to) => setCompose({ kind: 'new', to })}
          onAllMail={(person) => setScope({ accountId: 'all', person })}
          onFind={(w) => {
            if (w.search) { setSearchOpen(true); setQuery(w.search) }
            else if (w.day) setScope((s) => ({ ...s, day: w.day }))
            else if (w.account) setScope({ accountId: w.account, role: 'inbox' })
            else if (w.ruleSubject) { setSettingsAt({ page: 'rules', rule: blankRule({ name: w.ruleSubject, conditions: [{ field: 'subject', value: w.ruleSubject }] }) }); setSettingsOpen(true) }
          }}
          onAct={(a) => { if (!current) return; if (a === 'move') openMove([current]); else if (a === 'snooze') openSnooze([current]); else act([current], a) }} />
      )}

      {roar?.kind === 'share' && <ShareSheet message={roar.m} onClose={() => setRoar(null)} onDone={(text) => { setRoar(null); flash({ text, ms: 3000 }) }} />}
      {update?.status === 'ready' && (
        <button className="update pill primary" onClick={() => api.update.install()}>{t.updateReady} {update.version} · {t.restart}</button>
      )}
      {folderAsk && <FolderSheet ask={folderAsk} onClose={() => setFolderAsk(null)} onDone={(text) => { setFolderAsk(null); if (text) flash({ text, ms: 3000 }) }} />}
      {adding && <AddAccount first={false} onDone={() => { setAdding(false); loadAccounts() }} onCancel={() => setAdding(false)} />}
      <Suspense fallback={null}>
      {contactsAt !== null && <ContactsSheet start={contactsAt || undefined} pictures={prefs.senderPictures} onClose={() => setContactsAt(null)}
        onWrite={(to) => { setContactsAt(null); setCompose({ kind: 'new', to }) }}
        onAllMail={(person) => { setContactsAt(null); setScope({ accountId: 'all', person }) }} />}
      {filesOpen && <FilesSheet accounts={accounts} onClose={() => setFilesOpen(false)}
        onPerson={(person) => { setFilesOpen(false); setScope({ accountId: 'all', person }) }}
        onCard={(email) => { setFilesOpen(false); setContactsAt(email) }} />}
      <WhatsNewHost />
      {statsOpen && <StatsSheet accounts={accounts} onClose={() => setStatsOpen(false)}
        onOpen={(accountId, sender) => { setStatsOpen(false); setScope({ accountId, role: 'inbox', person: sender }) }} />}
      {settingsOpen && <SettingsSheet accounts={accounts} start={settingsAt} onAddAccount={() => setAdding(true)} onLook={setPrefs} onClose={() => { setSettingsOpen(false); setSettingsAt(null); api.settings().then((s) => { setPrefs(s); applyLook(s) }) }} />}
      </Suspense>
      {moving && (
        <MovePicker accountId={moving.accountId} exclude={moving.exclude} roles={moving.many} onClose={() => setMoving(null)}
          onPick={async (fid) => {
            const targets = list.filter((r) => moving.ids.includes(keyOf(r)))
            setMoving(null)
            if (!fid.startsWith('role:')) { act(targets, 'move', fid); return }
            const role = fid.slice(5)
            const missed: string[] = []
            for (const acc of [...new Set(targets.map((r) => r.accountId))]) {
              const mine = targets.filter((r) => r.accountId === acc)
              const to = (await api.folders(acc)).find((f) => f.role === role)
              if (to) await act(mine, 'move', to.id)
              else if (role === 'archive') await act(mine, 'archive') // an account with no Archive folder gets one
              else missed.push(accounts?.find((a) => a.id === acc)?.email || acc)
            }
            if (missed.length) flash({ text: `${t.noSuchFolder}: ${missed.join(', ')}`, ms: 6000 })
          }} />
      )}
      {snoozing && <TimePicker title={t.snoozeUntil} aside onClose={() => setSnoozing(null)} onPick={(at) => { const keys = snoozing; setSnoozing(null); doSnooze(keys, at) }} />}
      {compose && prefs.composeIn !== 'pane' && <Composer seed={compose} accounts={accounts} onClose={(saved) => { setCompose(null); if (saved) flash({ text: t.draftSaved, ms: 2600 }) }} onSent={sent} />}
      {going && <Palette places={places()} onClose={() => setGoing(false)} search={(q) => { setSearchOpen(true); setQuery(q) }} person={(a) => setScope({ accountId: 'all', person: a.address })} />}
      {toast && (
        <div className="toast" role="status">
          <span>{toast.text}</span>
          {toast.undo && <button className="link" onClick={() => { toast.undo!(); setToast(null) }}>{t.undo}</button>}
        </div>
      )}
    </div>
  )
}

/** one conversation in the list: hover buttons, and a two-finger swipe on the trackpad */
interface RowActs {
  click: (r: MessageRow, e: MouseEvent) => void; menu: (r: MessageRow, e: MouseEvent) => void; block: (r: MessageRow) => void
  act: (r: MessageRow, a: Action) => void; snooze: (r: MessageRow) => void; move: (r: MessageRow) => void; pick: (r: MessageRow) => void
  drag: (r: MessageRow, e: DragEvent) => void; dragEnd: () => void; swipe: (r: MessageRow, side: 'left' | 'right') => void
}
// a row draws again only when something it shows changed, not on every keystroke, toast or selection elsewhere
const sameRow = (a: MessageRow, b: MessageRow) => a === b || (a.id === b.id && a.seen === b.seen && a.flagged === b.flagged && a.answered === b.answered && a.date === b.date
  && a.count === b.count && a.subject === b.subject && a.snippet === b.snippet && a.fromName === b.fromName && a.hasAttachments === b.hasAttachments && a.ids.length === b.ids.length)
// the account's colour, not the account object: accounts are read again on every count change, and every row drew again
/** the filters offered under the search */
const SEARCH_TIPS = ['q_from', 'q_file', 'q_unread', 'q_star', 'q_before', 'q_after'] as const

const Row = memo(RowView, (a, b) => a.on === b.on && a.multi === b.multi && a.pic === b.pic && a.acc?.color === b.acc?.color && a.prefs === b.prefs && sameRow(a.r, b.r))

function RowView({ r, pic, on, multi, acc, prefs, acts }: { r: MessageRow; pic: string | null; on: boolean; multi: boolean; acc?: Account; prefs: Settings; acts: { current: RowActs } }) {
  const onClick = (e: MouseEvent) => acts.current.click(r, e)
  const onMenu = (e: MouseEvent) => acts.current.menu(r, e)
  const onBlock = () => acts.current.block(r)
  const onAct = (a: Action) => acts.current.act(r, a)
  const onSnooze = () => acts.current.snooze(r)
  const onMove = () => acts.current.move(r)
  const onPick = () => acts.current.pick(r)
  const onDrag = (e: DragEvent) => acts.current.drag(r, e)
  const onDragEnd = () => acts.current.dragEnd()
  const onSwipe = (side: 'left' | 'right') => acts.current.swipe(r, side)
  const [dx, setDx] = useState(0)
  // a picture that does not load falls back to the initials
  const [badPic, setBadPic] = useState(false)
  const sum = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const LIMIT = 90

  const onWheel = (e: WheelEvent) => {
    if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return
    sum.current = Math.max(-150, Math.min(150, sum.current - e.deltaX))
    setDx(sum.current)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      const v = sum.current
      sum.current = 0
      setDx(0)
      if (v <= -LIMIT && prefs.swipeLeft !== 'none') onSwipe('left')
      else if (v >= LIMIT && prefs.swipeRight !== 'none') onSwipe('right')
    }, 120)
  }
  const side = dx < 0 ? prefs.swipeLeft : prefs.swipeRight
  const armed = Math.abs(dx) >= LIMIT && side !== 'none'

  return (
    <div className={`swipe ${dx ? 'moving' : ''}`} data-k={keyOf(r)} onWheel={onWheel} draggable onDragStart={onDrag} onDragEnd={onDragEnd}
      role="option" id={`m-${keyOf(r)}`} aria-selected={on} aria-label={`${r.seen ? '' : `${t.k_unread}. `}${r.fromName || r.fromEmail}. ${r.subject || t.noSubject}. ${when(r.date)}`}>
      {dx !== 0 && (
        <div className={`swipe-under ${side} ${armed ? 'armed' : ''} ${dx < 0 ? 'left' : 'right'}`}>
          <Icon name={side === 'archive' ? 'archive' : side === 'trash' ? 'trash' : side === 'flag' ? 'star' : 'dot'} size={18} />
        </div>
      )}
      <div className={`msg ${on ? 'on' : ''} ${r.seen ? '' : 'unread'} ${prefs.listSubject === false ? 'only-name' : ''}`} style={{ ...(dx ? { transform: `translateX(${dx}px)` } : {}), ...(acc ? { ['--ac' as any]: acc.color } : {}) }} onClick={onClick} onContextMenu={onMenu}>
        {/* the picture is also the row's checkbox: a click there adds it to the selection (or takes it out) */}
        <div className={`pick-wrap ${on && multi ? 'picked' : ''} ${prefs.listAvatars ? '' : 'bare'}`} title={t.pickRow}
          onClick={(e) => { e.stopPropagation(); onPick() }}>
          {prefs.listAvatars && (pic && !badPic
            ? <div className="avatar pic" style={{ background: '#fff' }}><img src={pic} alt="" onError={() => setBadPic(true)} /></div>
            : <div className="avatar" style={{ background: tint(r.fromEmail), ['--av-c' as any]: tint(r.fromEmail) }}>{initials(r.fromName || r.fromEmail)}</div>)}
          <span className="pick-mark"><Icon name="check" size={14} /></span>
        </div>
        <div className="msg-body">
          <div className="row">
            {!r.seen && <i className="dot" />}
            <b className="grow ellipsis">{r.fromName || r.fromEmail}</b>
            {r.count > 1 && <span className="count-pill">{r.count}</span>}
            {r.hasAttachments && <Icon name="clip" size={13} />}
            {r.flagged && <span className="star"><Icon name="star" size={13} filled /></span>}
            <span className="muted small">{when(r.date)}</span>
          </div>
          {prefs.listSubject !== false && <div className="ellipsis subj">{r.subject || t.noSubject}</div>}
          {prefs.listSubject !== false && prefs.previewLines > 0 && <div className="snip muted" style={{ WebkitLineClamp: prefs.previewLines }}>{r.snippet}</div>}
        </div>
        {/* the account's colour is a thin ring round the picture (Alex, 12 Dec 2026, B), not a bar at the side */}
        <div className="quick" aria-hidden onClick={(e) => e.stopPropagation()}>
          <button tabIndex={-1} title={r.seen ? t.markUnread : t.markRead} onClick={() => onAct(r.seen ? 'unseen' : 'seen')}><Icon name="dot" size={15} filled={!r.seen} /></button>
          <button tabIndex={-1} className="q-more" title={r.flagged ? t.unflag : t.flag} onClick={() => onAct(r.flagged ? 'unflag' : 'flag')}><Icon name="star" size={15} filled={r.flagged} /></button>
          <button tabIndex={-1} className="q-more" title={t.moveTo} onClick={() => onMove()}><Icon name="folder" size={15} /></button>
          {/* Block sender in place of Archive and Snooze (Alex, 29 Oct): blocks, and the message goes to Junk (2 Nov) */}
          {r.fromEmail && <button tabIndex={-1} className="q-more" title={t.blockSender} onClick={() => onBlock()}><Icon name="block" size={15} /></button>}
          <button tabIndex={-1} title={t.trashIt} onClick={() => onAct('trash')}><Icon name="trash" size={15} /></button>
        </div>
      </div>
    </div>
  )
}

/** the lock: nothing of the mail is on screen (or reachable) until Touch ID */
function LockScreen() {
  const [busy, setBusy] = useState(false)
  const unlock = async () => { setBusy(true); await api.unlock(); setBusy(false) }
  useEffect(() => { unlock() }, [])
  return (
    <div className="lock-screen">
      <div className="drag" />
      <div className="brand big"><b>ROAR</b><i>MAIL</i></div>
      <Icon name="lock" size={28} />
      <p className="muted">{t.locked}</p>
      <button className="pill primary" disabled={busy} onClick={unlock}>{t.unlock}</button>
    </div>
  )
}

/** the questions a folder's right-click menu asks: a name (new, inside, rename) or a colour of your own */
function FolderSheet({ ask, onClose, onDone }: { ask: { kind: 'new' | 'sub' | 'rename' | 'custom'; folder: Folder }; onClose: () => void; onDone: (text?: string) => void }) {
  const f = ask.folder
  const [name, setName] = useState(ask.kind === 'rename' ? f.name : '')
  const [color, setColor] = useState(f.color || '#d40000')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const title = ask.kind === 'new' ? t.fm_new : ask.kind === 'sub' ? `${t.fm_sub} · ${f.name}` : ask.kind === 'rename' ? t.fm_rename : t.fc_custom
  const go = async () => {
    setBusy(true); setError('')
    try {
      if (ask.kind === 'custom') await api.setFolderColor(f.id, color)
      else if (ask.kind === 'rename') await api.renameFolder(f.id, name)
      else await api.createFolder(f.accountId, ask.kind === 'sub' ? f.id : null, name)
      onDone(ask.kind === 'custom' ? undefined : t.fm_done)
    } catch (e) { setError(clean(e)); setBusy(false) }
  }
  useEscape(onClose)
  return (
    <div className="sheet-wrap" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="sheet folder-sheet">
        <h3>{title}</h3>
        {ask.kind === 'custom'
          ? <label className="row">{t.fc_pick}<input type="color" value={color} onChange={(e) => setColor(e.target.value)} /></label>
          : <label>{t.fm_name}<input autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && name.trim()) go() }} /></label>}
        {error && <p className="error small">{error}</p>}
        <div className="row end">
          <button className="pill ghost" onClick={onClose}>{t.cancel}</button>
          <button className="pill primary" disabled={busy || (ask.kind !== 'custom' && !name.trim())} onClick={go}>{ask.kind === 'rename' ? t.fm_rename : ask.kind === 'custom' ? t.save : t.fm_create}</button>
        </div>
      </div>
    </div>
  )
}

/** choosing mail with the mouse (Alex, 4 Dec 2026): press on the empty part of the list and drag; every mail the
 * rectangle touches is chosen, Cmd / Ctrl / Shift keeps what was chosen before; near the edges the list scrolls */
function useRubberBand(selected: string[], setSelected: (s: string[]) => void) {
  const [box, setBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null)
  const keep = useRef(selected); keep.current = selected
  const start = (e: MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('.swipe, button, a, input, .list-empty')) return
    const el = e.currentTarget
    const r0 = el.getBoundingClientRect()
    const x0 = e.clientX - r0.left + el.scrollLeft, y0 = e.clientY - r0.top + el.scrollTop
    const base = e.metaKey || e.ctrlKey || e.shiftKey ? keep.current : []
    let lastY = e.clientY, lastX = e.clientX, moved = false, raf = 0
    e.preventDefault()
    const paint = () => {
      const r = el.getBoundingClientRect()
      const x1 = lastX - r.left + el.scrollLeft, y1 = Math.max(0, Math.min(el.scrollHeight, lastY - r.top + el.scrollTop))
      const top = Math.min(y0, y1), bot = Math.max(y0, y1)
      setBox({ left: Math.min(x0, x1), top, width: Math.abs(x1 - x0), height: bot - top })
      const hit: string[] = []
      el.querySelectorAll<HTMLElement>(':scope > .swipe[data-k]').forEach((row) => {
        if (row.offsetTop < bot && row.offsetTop + row.offsetHeight > top) hit.push(row.dataset.k!)
      })
      setSelected([...base.filter((k) => !hit.includes(k)), ...hit])
    }
    const scroll = () => {
      const r = el.getBoundingClientRect()
      const d = lastY < r.top + 30 ? -12 : lastY > r.bottom - 30 ? 12 : 0
      if (d) { el.scrollTop += d; paint() }
      raf = requestAnimationFrame(scroll)
    }
    const move = (ev: globalThis.MouseEvent) => {
      lastX = ev.clientX; lastY = ev.clientY
      if (!moved && Math.abs(ev.clientY - e.clientY) + Math.abs(ev.clientX - e.clientX) < 4) return
      if (!moved) { moved = true; raf = requestAnimationFrame(scroll) }
      paint()
    }
    const up = () => {
      window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up)
      cancelAnimationFrame(raf); setBox(null)
    }
    window.addEventListener('mousemove', move); window.addEventListener('mouseup', up)
  }
  return { start, box }
}

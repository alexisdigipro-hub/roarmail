// Vault (Alex, 8 Dec 2026: "put it in RoarMail too, but looking different, not just Archive"; then "full navigation of
// the folders: a mail that was in a folder goes in the same folder"). The old mail RoarMail Archive took off the mail
// servers (everything before 2026) into his pCloud, one .eml each, read through the Roar Account. Gold, not red, so it
// is plain at a glance that this is the vault and not the live mail. Four columns: the accounts with every folder as it
// was on the server (subfolders folded under their parent, each with its count); the years of the chosen folder as a
// timeline with a bar each; that folder's mails grouped by month; the open mail. Nothing is kept on this computer.
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Key } from '../i18n'
import type { Account, Settings } from '../../shared/api'
import { useEscape } from '../escape'
import { size, t } from '../i18n'
import { Icon } from './Icon'
import { Body } from './Viewer'

const api = window.roarmail
type Count = { email: string; folder: string; year: number; n: number }
type Row = { id: number; email: string; folder: string; subject: string; from_name: string; from_addr: string; to_addr: string; sent_at: string | null; size: number; has_files: boolean }
type Job = { id: string; email: string; state: string }
type Node = { key: string; email: string; path: string; name: string; own: number; all: number; kids: Node[] }

/** each account its own colour and sign (Alex, 8 Dec: "the Gmail ones must stand apart from the Outlook ones") */
function kindOf(email: string, accounts: Account[]) {
  const d = (email.split('@')[1] || '').toLowerCase()
  const own = accounts.find((a) => a.email.toLowerCase() === email.toLowerCase())
  const k = /gmail|googlemail/.test(d) ? { sign: 'G', name: 'Gmail', color: '#ea4335' }
    : /outlook|hotmail|live\.|msn\./.test(d) ? { sign: 'O', name: 'Outlook', color: '#0f6cbd' }
    : /icloud|me\.com|mac\.com/.test(d) ? { sign: 'i', name: 'iCloud', color: '#5e9cf0' }
    : { sign: (d[0] || '@').toUpperCase(), name: d, color: '#8a8f98' }
  return { ...k, color: own?.color || k.color, label: own?.description || own?.displayName || k.name }
}
const Badge = ({ k, big }: { k: ReturnType<typeof kindOf>; big?: boolean }) => <span className={`vt-badge ${big ? 'big' : ''}`} style={{ background: k.color }}>{k.sign}</span>

const VT_FILTERS: ['unread' | 'flagged' | 'attachments' | 'threads' | 'promos', string, Key][] = [['unread', 'unread', 'fl_unread'], ['flagged', 'star', 'fl_flagged'], ['attachments', 'clip', 'fl_attachments'], ['threads', 'chat', 'fl_threads'], ['promos', 'funnel', 'fl_promos']]
const VT_SORTS: [string, Key][] = [['date', 'so_date'], ['sender', 'so_sender'], ['subject', 'so_subject'], ['size', 'vt_size']]

const leaf = (p: string) => {
  const n = p.split('/').pop() || p
  return n === '[Gmail]' ? 'Gmail' : n
}

/** the folder tree of each account, from the counts: "Inbox/Clients/Acme" sits under Clients under Inbox */
function treeOf(counts: Count[]) {
  const accts = new Map<string, Map<string, Node>>()
  for (const c of counts) {
    let m = accts.get(c.email)
    if (!m) accts.set(c.email, (m = new Map()))
    const parts = c.folder.split('/')
    for (let i = 1; i <= parts.length; i++) {
      const path = parts.slice(0, i).join('/')
      if (!m.has(path)) m.set(path, { key: `${c.email}|${path}`, email: c.email, path, name: leaf(path), own: 0, all: 0, kids: [] })
      m.get(path)!.all += Number(c.n)
    }
    m.get(c.folder)!.own += Number(c.n)
  }
  const roots: { email: string; total: number; nodes: Node[] }[] = []
  for (const [email, m] of accts) {
    const top: Node[] = []
    for (const n of m.values()) {
      const parent = n.path.includes('/') ? m.get(n.path.slice(0, n.path.lastIndexOf('/'))) : null
      ;(parent ? parent.kids : top).push(n)
    }
    const order = (l: Node[]) => { l.sort((a, b) => rank(a.path) - rank(b.path) || a.name.localeCompare(b.name)); l.forEach((x) => order(x.kids)) }
    order(top)
    roots.push({ email, total: top.reduce((s, n) => s + n.all, 0), nodes: top })
  }
  return roots
}
const rank = (p: string) => {
  const l = p.toLowerCase()
  if (/^inbox$/.test(l)) return 0
  if (/all mail/.test(l)) return 1
  if (/sent/.test(l)) return 2
  if (/draft/.test(l)) return 3
  if (/archive/.test(l)) return 4
  if (/junk|spam/.test(l)) return 8
  if (/trash|deleted/.test(l)) return 9
  return 5
}
const monthOf = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) : t.vt_undated)
const dayOf = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : '')
const longOf = (iso: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '')

function Tree({ nodes, at, open, onPick, onFold, depth = 0 }: { nodes: Node[]; at: string; open: Set<string>; onPick: (n: Node) => void; onFold: (k: string) => void; depth?: number }) {
  return (
    <>
      {nodes.map((n) => (
        <div key={n.key}>
          <div className={`vt-node ${at === n.key ? 'on' : ''}`} style={{ paddingLeft: 10 + depth * 14 }}>
            {n.kids.length ? <button className="vt-fold" onClick={() => onFold(n.key)} aria-label={n.name}><span className={`vt-chev ${open.has(n.key) ? 'open' : ''}`}><Icon name="chevron" size={12} /></span></button> : <span className="vt-fold" />}
            <button className="vt-node-btn" onClick={() => onPick(n)}>
              <Icon name="folder" size={14} /><span className="grow ellipsis">{n.name}</span>
              <span className="vt-n">{(open.has(n.key) || !n.kids.length ? n.own : n.all).toLocaleString()}</span>
            </button>
          </div>
          {n.kids.length > 0 && open.has(n.key) && <Tree nodes={n.kids} at={at} open={open} onPick={onPick} onFold={onFold} depth={depth + 1} />}
        </div>
      ))}
    </>
  )
}

function Reader({ row, prefs, k }: { row: Row; prefs: Settings; k: ReturnType<typeof kindOf> }) {
  const [m, setM] = useState<any>(null)
  const [err, setErr] = useState('')
  const [images, setImages] = useState(false)
  const [saved, setSaved] = useState('')
  useEffect(() => {
    let live = true
    setM(null); setErr(''); setImages(false); setSaved('')
    api.vault!('get', { id: row.id }).then((x) => live && setM(x)).catch((e) => live && setErr(String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')))
    return () => { live = false }
  }, [row.id])
  const save = async (i: number) => {
    const p = await api.vault!('save', { id: row.id, file: i }).catch(() => null)
    if (p) setSaved(String(p))
  }
  const who = (a: any) => (a ? a.name || a.address : '')
  return (
    <article className="vt-read">
      <h2>{m?.subject || row.subject || '—'}</h2>
      <div className="vt-meta">
        <div><b>{who(m?.from) || row.from_name || row.from_addr}</b>{m?.from?.name && <span className="muted"> &lt;{m.from.address}&gt;</span>}</div>
        {m?.to?.length > 0 && <div className="muted small">→ {m.to.map(who).join(', ')}</div>}
        {m?.cc?.length > 0 && <div className="muted small">Cc {m.cc.map(who).join(', ')}</div>}
        <div className="muted small vt-where"><Badge k={k} /> {longOf(m?.date || row.sent_at)} · {row.email} · {leaf(row.folder)}</div>
      </div>
      {m?.files?.length > 0 && (
        <div className="vt-files">{m.files.map((f: any) => (
          <button key={f.i} className="pill small vt-file" onClick={() => save(f.i)} title={f.name}><Icon name="clip" size={13} /><span className="ellipsis">{f.name}</span><span className="muted">{size(f.size)}</span></button>
        ))}</div>
      )}
      {saved && <div className="muted small">{t.vt_saved}: {saved}</div>}
      {err && <div className="vt-err">{err}</div>}
      {!m && !err && <div className="vt-wait"><div className="spinner" /><span className="muted small">{t.vt_opening}</span></div>}
      {m && (
        <Body m={{ ...m, security: { level: 'ok' } } as any} images={images && !prefs.privacyMode} prefs={prefs}
          renderBanner={(blocked) => blocked && !images && !prefs.privacyMode ? (
            <div className="banner"><Icon name="image" size={16} /> <span>{t.images}</span><button className="pill small" onClick={() => setImages(true)}>{t.showImages}</button></div>
          ) : null} />
      )}
    </article>
  )
}

export function VaultSheet({ prefs, accounts = [], onClose }: { prefs: Settings; accounts?: Account[]; onClose: () => void }) {
  const kind = (email: string) => kindOf(email, accounts)
  const [counts, setCounts] = useState<Count[] | null>(null)
  const [jobs, setJobs] = useState<Job[]>([])
  const [signin, setSignin] = useState(false)
  const [at, setAt] = useState('')            // '' = everything, else 'email|path' or 'email|'
  const [open, setOpen] = useState<Set<string>>(new Set())
  const [year, setYear] = useState(0)
  const [q, setQ] = useState('')
  const [oldest, setOldest] = useState(false)
  // RoarMail's filter bar (Alex, 8 Dec 2026: "put the filters in the Vault too"): one filter at a time, a day, a sort,
  // all mail with the open mail's sender
  const [filter, setFilter] = useState<'' | 'unread' | 'flagged' | 'attachments' | 'threads' | 'promos'>('')
  const [day, setDay] = useState('')
  const [dayPick, setDayPick] = useState('')
  const [sort, setSort] = useState('date')
  const [person, setPerson] = useState<{ addr: string; name: string } | null>(null)
  const [pop, setPop] = useState<'' | 'day' | 'sort'>('')
  const [rows, setRows] = useState<Row[] | null>(null)
  const [total, setTotal] = useState(0)
  const [read, setRead] = useState<Row | null>(null)
  const asked = useRef(0)
  useEscape(onClose)

  useEffect(() => {
    api.vault!('years').then(setCounts).catch((e) => { if (/signin/.test(String(e))) setSignin(true); setCounts([]) })
    api.vault!('jobs').then(setJobs).catch(() => {})
  }, [])
  const tree = useMemo(() => treeOf(counts || []), [counts])
  const [email, path] = at ? [at.slice(0, at.indexOf('|')), at.slice(at.indexOf('|') + 1)] : ['', '']
  const years = useMemo(() => {
    const m = new Map<number, number>()
    for (const c of counts || []) if ((!email || c.email === email) && (!path || c.folder === path)) m.set(c.year, (m.get(c.year) || 0) + Number(c.n))
    return [...m.entries()].sort((a, b) => b[0] - a[0])
  }, [counts, email, path])
  const most = Math.max(1, ...years.map(([, n]) => n))

  const load = async (from: number) => {
    const n = ++asked.current
    const out = await api.vault!('list', { email, folder: path, year: year || undefined, q, oldest, offset: from, files: filter === 'attachments', unread: filter === 'unread', starred: filter === 'flagged', threads: filter === 'threads', promos: filter === 'promos', day: day || undefined, sort, from: person?.addr }).catch(() => ({ rows: [], total: 0 }))
    if (n !== asked.current) return
    setTotal(out.total); setRows((old) => (from ? [...(old || []), ...out.rows] : out.rows))
  }
  useEffect(() => {
    if (signin) return undefined
    setRows(null)
    const id = setTimeout(() => load(0), q ? 300 : 0)
    return () => clearTimeout(id)
  }, [at, year, q, oldest, filter, day, sort, person, signin])

  const pick = (key: string) => { setAt(key); setYear(0); setRead(null) }
  const fold = (k: string) => setOpen((s) => { const x = new Set(s); if (x.has(k)) x.delete(k); else x.add(k); return x })
  const groups = useMemo(() => {
    const g: { month: string; rows: Row[] }[] = []
    for (const r of rows || []) { const mo = monthOf(r.sent_at); if (!g.length || g[g.length - 1].month !== mo) g.push({ month: mo, rows: [] }); g[g.length - 1].rows.push(r) }
    return g
  }, [rows])
  const working = jobs.filter((j) => j.state !== 'done')
  const all = (counts || []).reduce((s, c) => s + Number(c.n), 0)

  return (
    <div className="sheet-wrap" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="sheet vault">
        <header className="vt-head">
          <span className="vt-mark"><Icon name="vault" size={22} /></span>
          <div className="vt-title"><h1>{t.vt_title}</h1><span className="muted small">{t.vt_sub}{all ? ` · ${all.toLocaleString()} ${t.vt_mails}` : ''}</span></div>
          {working.map((j) => <span key={j.id} className="vt-job"><Badge k={kind(j.email)} />{kind(j.email).label} · {j.state === 'count' ? t.vt_waiting : j.state === 'copy' ? t.vt_copying : t.vt_emptying}</span>)}
          <span className="grow" />
          <input className="vt-search" type="search" placeholder={t.vt_search} value={q} onChange={(e) => setQ(e.target.value)} />
          <button className="tool" title={t.cancel} onClick={onClose}><Icon name="close" /></button>
        </header>

        {signin ? <div className="vt-empty muted">{t.vt_signin}</div> : counts && !counts.length ? <div className="vt-empty muted">{t.vt_empty}</div> : (
          <div className="vt-cols">
            <nav className="vt-tree">
              <h3>{t.vt_folders}</h3>
              <div className={`vt-node ${at === '' ? 'on' : ''}`}><span className="vt-fold" />
                <button className="vt-node-btn" onClick={() => pick('')}><Icon name="vault" size={14} /><span className="grow">{t.vt_all}</span><span className="vt-n">{all.toLocaleString()}</span></button>
              </div>
              {tree.map((a) => (
                <div key={a.email} className="vt-acct" style={{ '--ac': kind(a.email).color } as any}>
                  <div className={`vt-node acct ${at === `${a.email}|` ? 'on' : ''}`} style={{ '--ac': kind(a.email).color } as any}>
                    <button className="vt-node-btn" onClick={() => pick(`${a.email}|`)}><Badge k={kind(a.email)} big /><span className="grow vt-acct-name"><b className="ellipsis">{kind(a.email).label}</b><small className="ellipsis">{a.email}</small></span><span className="vt-n">{a.total.toLocaleString()}</span></button>
                  </div>
                  <Tree nodes={a.nodes} at={at} open={open} onPick={(n) => pick(n.key)} onFold={fold} />
                </div>
              ))}
            </nav>
            <nav className="vt-years">
              <h3>{t.vt_years}</h3>
              <button className={`vt-year ${!year ? 'on' : ''}`} onClick={() => setYear(0)}><b>{t.vt_all}</b></button>
              {years.map(([y, n]) => (
                <button key={y} className={`vt-year ${year === y ? 'on' : ''}`} onClick={() => { setYear(y); setRead(null) }} title={`${n.toLocaleString()} ${t.vt_mails}`}>
                  <b>{y || '—'}</b><i style={{ width: `${Math.max(6, (n / most) * 100)}%` }} /><span>{n.toLocaleString()}</span>
                </button>
              ))}
            </nav>
            <section className="vt-list">
              <div className="vt-filters">
                <div className="pill-group">
                  {VT_FILTERS.map(([k, icon, label]) => (
                    <button key={k} className={`tool small ${filter === k ? 'on-filter' : ''}`} title={t[label]} onClick={() => setFilter(filter === k ? '' : k)}><Icon name={icon} size={15} filled={k === 'flagged' && filter === k} /></button>
                  ))}
                  <button className={`tool small ${day ? 'on-filter' : ''}`} title={t.fl_day} onClick={() => { setDayPick(day || ''); setPop(pop === 'day' ? '' : 'day') }}><Icon name="calendar" size={15} /></button>
                  <button className={`tool small ${sort !== 'date' || oldest ? 'on-filter' : ''}`} title={t.fl_sort} onClick={() => setPop(pop === 'sort' ? '' : 'sort')}><Icon name="sort" size={15} /></button>
                  <button className={`tool small ${person ? 'on-filter' : ''}`} disabled={!person && !read}
                    title={person ? t.fl_personOff : read ? `${t.fl_person} ${read.from_name || read.from_addr}` : t.fl_personHint}
                    onClick={() => setPerson(person ? null : read ? { addr: read.from_addr, name: read.from_name || read.from_addr } : null)}><Icon name="target" size={15} /></button>
                </div>
                {pop === 'day' && (
                  <div className="pop day-pop" onKeyDown={(e) => { if (e.key === 'Escape') setPop('') }}>
                    <input type="date" value={dayPick} autoFocus onChange={(e) => setDayPick(e.target.value)} />
                    <div className="row end">
                      <button className="pill small ghost" onClick={() => { setDay(''); setPop('') }}>{t.fl_none}</button>
                      <button className="pill small primary" disabled={!dayPick} onClick={() => { setDay(dayPick); setPop('') }}>{t.fl_apply}</button>
                    </div>
                  </div>
                )}
                {pop === 'sort' && (
                  <div className="pop sort-pop">
                    {VT_SORTS.map(([k, label]) => (
                      <button key={k} className={sort === k ? 'on' : ''} onClick={() => { setSort(k); setPop('') }}><span className="check">{sort === k ? '✓' : ''}</span>{t[label]}</button>
                    ))}
                    <hr />
                    <button className={!oldest ? 'on' : ''} onClick={() => { setOldest(false); setPop('') }}><span className="check">{!oldest ? '✓' : ''}</span>{t.so_desc}</button>
                    <button className={oldest ? 'on' : ''} onClick={() => { setOldest(true); setPop('') }}><span className="check">{oldest ? '✓' : ''}</span>{t.so_asc}</button>
                  </div>
                )}
              </div>
              {(person || day) && (
                <div className="filter-chips">
                  {person && <button className="chip on-chip" onClick={() => setPerson(null)}><Icon name="target" size={12} /> {person.name} <Icon name="close" size={11} /></button>}
                  {day && <button className="chip on-chip" onClick={() => setDay('')}><Icon name="calendar" size={12} /> {new Date(`${day}T12:00:00`).toLocaleDateString()} <Icon name="close" size={11} /></button>}
                </div>
              )}
              <div className="vt-count muted small">{total.toLocaleString()} {t.vt_mails}</div>
              {rows === null && <div className="vt-wait"><div className="spinner" /></div>}
              {rows?.length === 0 && <div className="muted vt-wait">{t.vt_none}</div>}
              {groups.map((g) => (
                <div key={g.month} className="vt-month">
                  <h4>{g.month}</h4>
                  {g.rows.map((r) => (
                    <button key={r.id} className={`vt-row ${read?.id === r.id ? 'on' : ''}`} style={{ '--ac': kind(r.email).color } as any} onClick={() => setRead(r)}>
                      <span className="vt-row-top"><Badge k={kind(r.email)} /><b className="grow ellipsis">{r.from_name || r.from_addr}</b><span className="muted small">{dayOf(r.sent_at)}</span></span>
                      <span className="vt-row-subj">{r.has_files && <Icon name="clip" size={11} />}<span className="ellipsis">{r.subject || '—'}</span></span>
                      {!path && <span className="vt-row-where muted small ellipsis">{email ? '' : `${kind(r.email).label} · `}{leaf(r.folder)}</span>}
                    </button>
                  ))}
                </div>
              ))}
              {rows && rows.length < total && <div className="vt-morebox"><button className="pill" onClick={() => load(rows.length)}>{t.vt_more}</button></div>}
            </section>
            <section className="vt-pane">
              {read ? <Reader key={read.id} row={read} prefs={prefs} k={kind(read.email)} /> : <div className="vt-empty muted"><Icon name="vault" size={40} /><span>{t.vt_pick}</span></div>}
            </section>
          </div>
        )}
      </div>
    </div>
  )
}

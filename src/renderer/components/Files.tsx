// Files (Alex, 29 Oct 2026): every attachment of every account in one place, by kind (PDF, pictures, video, scripts…),
// found by its name, its sender or the subject it came with; open, save, or go to the person.
import { useEscape } from '../escape'
import { useEffect, useState, type MouseEvent as RMouseEvent } from 'react'
import type { Account, FileKind, MailFile } from '../../shared/api'
import { t, when, type Key } from '../i18n'
import { useLens } from '../look'
import { useSwipeTabs } from '../swipe'
import { Icon } from './Icon'

const KINDS: FileKind[] = ['pdf', 'image', 'video', 'audio', 'script', 'doc', 'sheet', 'slides', 'archive', 'other']
const size = (n: number) => (n > 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`)
const ICON: Record<FileKind, string> = { pdf: 'template', image: 'image', video: 'target', audio: 'bell', script: 'compose', doc: 'template', sheet: 'chart', slides: 'chart', archive: 'archive', other: 'clip' }

export function FilesSheet({ accounts, onClose, onPerson, onCard, onOpenMail }: {
  accounts: Account[]; onClose: () => void; onPerson: (email: string) => void; onCard: (email: string) => void
  /** the mail a file came in, opened in the main window (3 Nov 2026) */
  onOpenMail?: (f: MailFile) => void
}) {
  const [q, setQ] = useState('')
  const [kind, setKind] = useState<FileKind | ''>('')
  const [sort, setSort] = useState<'date' | 'size'>('date')
  const [acc, setAcc] = useState('all')
  const [res, setRes] = useState<{ files: MailFile[]; counts: Record<string, number>; indexing?: boolean } | null>(null)
  const [tick, setTick] = useState(0)
  const seg = useLens<HTMLDivElement>(kind || 'all')
  // a sideways swipe goes to the next kind of file shown in the bar (19 Nov 2026)
  const kinds: (FileKind | '')[] = ['', ...KINDS.filter((k) => res?.counts[k] || k === kind)]
  const sw = useSwipeTabs(kinds, kind, setKind)
  useEffect(() => {
    let live = true
    const h = setTimeout(() => window.roarmail.files(q, kind, sort, acc).then((r) => { if (live) setRes(r) }).catch(() => { if (live) setRes({ files: [], counts: {} }) }), q ? 160 : 0)
    return () => { live = false; clearTimeout(h) }
  }, [q, kind, sort, acc, tick])
  // older mail is listed in the background: look again every few seconds until it is done
  useEffect(() => { if (!res?.indexing) return undefined; const h = setTimeout(() => setTick((n) => n + 1), 4000); return () => clearTimeout(h) }, [res])
  const total = res ? Object.values(res.counts).reduce((a, b) => a + b, 0) : 0
  const accOf = (id: string) => accounts.find((a) => a.id === id)

  // the mail a file came in goes to the Trash, to make room (Alex, 3 Nov 2026); its files leave the list at once
  const delMail = async (f: MailFile) => {
    if (!confirm(t.fi_delQ.replace('{s}', f.subject || t.noSubject))) return
    await window.roarmail.act([f.messageId], 'trash').catch(() => {})
    setRes((r) => r && { ...r, files: r.files.filter((x) => x.messageId !== f.messageId) })
  }
  const menu = async (e: RMouseEvent, f: MailFile) => {
    e.preventDefault()
    const id = await window.roarmail.popMenu([
      { id: 'open', label: window.roarmail.platform === 'darwin' ? t.preview : t.open },
      { id: 'save', label: t.fl_saveAs, icon: 'download' },
      { id: 'name', label: t.fl_copyName },
      null,
      ...(onOpenMail ? [{ id: 'openMail', label: t.fi_openMail, icon: 'unread' }] : []),
      { id: 'mail', label: t.fi_mailWith, icon: 'target' },
      { id: 'card', label: t.ct_card, icon: 'person' },
      null,
      { id: 'delMail', label: t.fi_delMail, icon: 'trash' },
    ])
    if (id === 'open') window.roarmail.openAttachment(f.id)
    else if (id === 'save') window.roarmail.saveAttachment(f.id)
    else if (id === 'name') navigator.clipboard.writeText(f.filename)
    else if (id === 'mail') onPerson(f.fromEmail)
    else if (id === 'card') onCard(f.fromEmail)
    else if (id === 'openMail') onOpenMail?.(f)
    else if (id === 'delMail') delMail(f)
  }

  useEscape(onClose)
  return (
    <div className="sheet-wrap" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }} onKeyDown={(e) => { if (e.key === 'Escape') onClose() }}>
      <div className="sheet contacts files" tabIndex={-1} ref={sw.ref}>
        {/* one top row: the title, the search, which account, the order, close (Alex, 29 Oct: "the layout is bad") */}
        <div className="fi-head">
          <h2>{t.fi_title}</h2>
          <label className="fi-search"><Icon name="search" size={15} /><input id="fi-q" autoFocus value={q} placeholder={t.fi_search} onChange={(e) => setQ(e.target.value)} /></label>
          <select aria-label={t.accounts} id="fi-acc" className="fi-select" value={acc} onChange={(e) => setAcc(e.target.value)} title={t.accounts}>
            <option value="all">{t.allAccounts}</option>
            {accounts.filter((a) => a.enabled).map((a) => <option key={a.id} value={a.id}>{a.description || a.email}</option>)}
          </select>
          <select aria-label={t.fl_sort} id="fi-sort" className="fi-select" value={sort} onChange={(e) => setSort(e.target.value as 'date' | 'size')} title={t.fl_sort}>
            <option value="date">{t.fi_newest}</option><option value="size">{t.fi_biggest}</option>
          </select>
          <button className="tool" title={t.done} onClick={onClose}><Icon name="close" /></button>
        </div>
        <div className="seg lens fi-kinds" ref={seg}>
          <button className={!kind ? 'on' : ''} onClick={() => setKind('')}>{t.ct_all} <span className="muted">{total || ''}</span></button>
          {KINDS.filter((k) => res?.counts[k]).map((k) => (
            <button key={k} className={kind === k ? 'on' : ''} onClick={() => setKind(k)}>{t[`fk_${k}` as Key]} <span className="muted">{res!.counts[k]}</span></button>
          ))}
        </div>
        {res?.indexing && <p className="muted small fi-indexing"><span className="spinner small" /> {t.fi_indexing}</p>}
        <div className="fi-list" key={kind || 'all'} data-slide={sw.dir}>
          {!res ? <div className="stats-wait"><div className="spinner" /></div>
            : !res.files.length ? <p className="muted ct-empty">{q || kind ? t.fi_none : t.fi_empty}</p>
            : res.files.map((f) => (
              <div key={f.id} className="fi-row" onContextMenu={(e) => menu(e, f)}>
                <span className={`fi-ico k-${f.kind}`}><Icon name={ICON[f.kind]} size={16} /></span>
                {/* a click opens the mail the file came in (Alex, 3 Nov 2026); the file itself from the ⋯ (Open) */}
                <button type="button" className="fi-main" title={onOpenMail ? t.fi_openMail : f.filename} onClick={() => onOpenMail ? onOpenMail(f) : window.roarmail.openAttachment(f.id)}>
                  <b className="ellipsis">{f.filename}</b>
                  <small className="muted ellipsis">{f.fromName || f.fromEmail} · {f.subject || t.noSubject}</small>
                </button>
                <span className="muted small fi-size">{size(f.size)}</span>
                <span className="muted small fi-date">{when(f.date)}</span>
                <span className="fi-acc">{accOf(f.accountId) && <i className="acc-dot" style={{ background: accOf(f.accountId)!.color }} title={accOf(f.accountId)!.email} />}</span>
                <span className="fi-acts">
                  {onOpenMail && <button className="tool small" title={t.fi_openMail} onClick={() => onOpenMail(f)}><Icon name="unread" size={15} /></button>}
                  <button className="tool small" title={t.save} onClick={() => window.roarmail.saveAttachment(f.id)}><Icon name="download" size={15} /></button>
                  <button className="tool small fi-del" title={t.fi_delMail} onClick={() => delMail(f)}><Icon name="trash" size={15} /></button>
                  <button className="tool small" title={t.mm_more} onClick={(e) => menu(e, f)}><Icon name="more" size={15} /></button>
                </span>
              </div>
            ))}
        </div>
      </div>
    </div>
  )
}

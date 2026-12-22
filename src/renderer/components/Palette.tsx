// ⌘K / Ctrl+K (Alex, 22 Dec 2026): one field that goes anywhere: a folder, an account, a person, a setting, an action, or
// the search of the mail with what was typed. Arrows and Enter; Escape closes.
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Address } from '../../shared/api'
import { t } from '../i18n'
import { useEscape } from '../escape'
import { findIn } from '../settingsIndex'
import { Icon } from './Icon'

export interface Go { id: string; label: string; side?: string; icon: string; words?: string; run: () => void }

export function Palette({ places, person, search, onClose }: { places: Go[]; person: (a: Address) => void; search: (q: string) => void; onClose: () => void }) {
  const [q, setQ] = useState('')
  const [at, setAt] = useState(0)
  const [people, setPeople] = useState<Address[]>([])
  const list = useRef<HTMLDivElement>(null)
  useEscape(onClose)
  useEffect(() => {
    if (q.trim().length < 2) { setPeople([]); return }
    let live = true
    window.roarmail.contacts(q.trim()).then((r) => { if (live) setPeople(r.slice(0, 4)) }).catch(() => {})
    return () => { live = false }
  }, [q])
  const found = useMemo((): Go[] => {
    if (!q.trim()) return places.slice(0, 9)
    return [
      ...findIn(q, places, (p) => `${p.label} ${p.side || ''} ${p.words || ''}`).slice(0, 8),
      ...people.map((a) => ({ id: `p:${a.address}`, label: a.name || a.address, side: a.name ? a.address : t.k_person, icon: 'person', run: () => person(a) })),
      { id: 'search', label: `${t.k_search} «${q.trim()}»`, icon: 'search', run: () => search(q.trim()) },
    ]
  }, [q, places, people])
  useEffect(() => { setAt(0) }, [q])
  useEffect(() => { list.current?.querySelector('.on')?.scrollIntoView({ block: 'nearest' }) }, [at])
  const go = (g?: Go) => { if (g) { onClose(); g.run() } }
  return (
    <div className="palette-back" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="palette" role="dialog" aria-label={t.k_title}>
        <label className="palette-q"><Icon name="search" size={17} />
          <input autoFocus value={q} placeholder={t.k_ph} aria-label={t.k_title} role="combobox" aria-expanded aria-controls="palette-list" aria-activedescendant={found[at] ? `pal-${at}` : undefined}
            onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setAt((i) => Math.min(found.length - 1, i + 1)) }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setAt((i) => Math.max(0, i - 1)) }
              else if (e.key === 'Enter') { e.preventDefault(); go(found[at]) }
              e.stopPropagation()
            }} />
        </label>
        <div className="palette-list" id="palette-list" role="listbox" ref={list}>
          {found.map((g, i) => (
            <button key={g.id} id={`pal-${i}`} role="option" aria-selected={i === at} tabIndex={-1} className={i === at ? 'on' : ''} onMouseMove={() => setAt(i)} onClick={() => go(g)}>
              <Icon name={g.icon} size={16} /><span className="grow ellipsis">{g.label}</span>{g.side && <span className="palette-side ellipsis">{g.side}</span>}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

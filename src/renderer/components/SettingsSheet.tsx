// Settings, laid out like RoarMe's: a list of pages on the left (icons, current values, a chevron, the lens
// sliding to the open one), the page on the right with a big title. Appearance carries RoarMe's look settings.
import { useEscape } from '../escape'
import { useEffect, useRef, useState, type MouseEvent, type ReactNode, useId } from 'react'
import DOMPurify from 'dompurify'
import { SAFE_FONTS, knownLocalFonts, localStack, mailFontStack } from '../mailfonts'
import type { Account, AiStatus, BlockItem, CloudState, Folder, SyncState, LockState, NewMailSound, Rule, Settings, Signature, SwipeAction, Tls, UpdateState } from '../../shared/api'
import { lang, t, when, type Key } from '../i18n'
import { ACCENTS, FONTS, TEXT_SIZES, applyLook, fontStack, revealFrom, useLens } from '../look'
import { useSwipeTabs } from '../swipe'
import { NEW_MAIL_SOUNDS, playNewMail } from '../sounds'
import { Icon } from './Icon'
import { SETTINGS_INDEX, findIn, type SettingAt } from '../settingsIndex'
import { MoveSetup } from './MoveSetup'
import { RoarMeAccount } from './RoarMe'
import { RulesPage } from './Rules'
import { TemplatesPage } from './Templates'
import { NEWS, WhatsNewPage } from '../whatsnew'

const COLORS = ['#d40000', '#ff8a00', '#2f9bff', '#33c27f', '#b04cff', '#ff4fa3', '#00b8b0', '#c9a227']
const MAC = window.roarmail.platform === 'darwin'

// Eight pages in one list (Alex, 29 Oct: "too many and a bit confusing, tidy them"; it was 17 in five groups).
// Everything is still there: what belonged together now shares a page, and nothing shows in two places.
export type Page = 'general' | 'roar' | 'mail' | 'notify' | 'writing' | 'rules' | 'look' | 'accounts' | 'privacy' | 'news' | 'about'
// in groups with a small heading each (Alex, 4 Dec 2026: "more at ease, so you understand what goes on, grouped right")
const GROUPS: [Key | '', [Page, string][]][] = [
  ['sg_you', [['accounts', 'inbox'], ['roar', 'roar']]],
  ['sg_mail', [['mail', 'unread'], ['writing', 'compose'], ['notify', 'bell']]],
  ['sg_app', [['look', 'palette'], ['privacy', 'shield'], ['general', 'gear']]],
  ['', [['news', 'star'], ['about', 'info']]],
]
const PAGES: [Page, string][] = GROUPS.flatMap(([, list]) => list)
const NAME: Partial<Record<Page, Key>> = { mail: 'pg_reading', notify: 'sec_notifications' }
const title = (p: Page) => t[NAME[p] || (`pg_${p}` as Key)] as string
const title2 = (p: string) => t[`pg_${p}` as Key]

type Set = <K extends keyof Settings>(k: K, v: Settings[K], e?: MouseEvent) => void

export function SettingsSheet({ accounts, onAddAccount, onClose, onLook, start }: {
  accounts: Account[]; onAddAccount: () => void; onClose: () => void; onLook: (s: Settings) => void
  /** open at this page (Make a Rule from This Sender opens Rules with the rule started) */
  start?: { page: Page; rule?: Rule; tab?: string; find?: string } | null
}) {
  // Rules are a tab of Mail since 3 Nov 2026: a start at 'rules' opens Mail on it
  const [page, setPage] = useState<Page>(start?.page === 'rules' ? 'mail' : start?.page || 'general')
  // the search over the pages, and the setting it goes to: its page and tab open and its line lights up for a moment
  const [q, setQ] = useState('')
  const [go, setGo] = useState<{ n: number; tab: string; find: string }>({ n: 0, tab: start?.tab || '', find: start?.find || '' })
  const body = useRef<HTMLDivElement>(null)
  const hits = findIn(q, SETTINGS_INDEX, (x) => `${x.label} ${title(x.page)}`).slice(0, 12)
  const goTo = (x: SettingAt) => { setPage(x.page); setGo((g) => ({ n: g.n + 1, tab: x.tab, find: x.label })) }
  const [sigs, setSigs] = useState<Signature[]>([])
  const [prefs, setPrefs] = useState<Settings | null>(null)
  const nav = useLens<HTMLDivElement>(page)
  // a sideways swipe goes to the page above or below in the list (19 Nov 2026)
  const pages = useSwipeTabs(PAGES.map(([k]) => k), page, setPage)
  const upd = useUpdate()
  const loadSigs = () => window.roarmail.signatures().then(setSigs)
  useEffect(() => { loadSigs(); window.roarmail.settings().then(setPrefs) }, [])

  useEffect(() => {
    if (!go.find || !prefs) return
    let tries = 0, off: ReturnType<typeof setTimeout>
    const look = () => {
      const el = [...(body.current?.querySelectorAll<HTMLElement>('b, .set-label, h4, button') || [])].find((x) => (x.firstChild?.textContent || '').trim() === go.find || x.textContent?.trim() === go.find)
      if (!el) { if (++tries < 12) off = setTimeout(look, 80); return }
      const line = el.closest<HTMLElement>('.toggle, .set-row, .set-sec') || el
      line.scrollIntoView({ block: 'center' })
      line.classList.add('set-found')
      off = setTimeout(() => line.classList.remove('set-found'), 1900)
    }
    off = setTimeout(look, 60)
    return () => clearTimeout(off)
  }, [go.n, !!prefs])

  // one way to change a setting, for every page: kept, applied to the look, told to the window
  // two changes in one go (Waiting for a reply and the All accounts list) both land: each builds on the last
  const latest = useRef(prefs); latest.current = prefs
  const set: Set = (k, v, e) => {
    const base = latest.current
    if (!base) return
    const next = { ...base, [k]: v }
    latest.current = next
    window.roarmail.setSetting(k, v)
    const apply = () => { setPrefs(next); applyLook(next); onLook(next) }
    if (e && (k === 'appearance' || k === 'theme')) revealFrom(e, apply); else apply()
  }
  const replace = (n: Settings) => { setPrefs(n); applyLook(n); onLook(n) }

  const value = (p: Page) => {
    if (!prefs) return ''
    if (p === 'accounts') return String(accounts.length)
    if (p === 'look') return prefs.theme === 'aura' ? 'Aura' : prefs.theme === 'liquid' ? 'Liquid' : prefs.theme === 'pumba' ? 'Pumba' : 'Simba'
    if (p === 'privacy') return prefs.privacyMode ? t.on : ''
    if (p === 'news') return NEWS[0].id
    if (p === 'about') return upd?.status === 'ready' ? t.up_readyShort : upd?.current || ''
    return ''
  }

  useEscape(onClose)
  return (
    <div className="sheet-wrap" onKeyDown={(e) => { if (e.key === 'Escape') onClose() }} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="sheet settings" ref={pages.ref}>
        <nav className="set-side" aria-label={t.settings}>
          <div className="set-brand"><b>ROAR</b><i>MAIL</i></div>
          <label className="search set-search"><Icon name="search" size={14} /><input value={q} placeholder={t.search} aria-label={t.st_find} onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && hits[0]) goTo(hits[0]); if (e.key === 'Escape' && q) { e.stopPropagation(); setQ('') } }} />
            {q && <button type="button" title={t.cancel} onClick={() => setQ('')}><Icon name="close" size={12} /></button>}</label>
          {q.trim() && (
            <div className="set-hits">
              {hits.map((x) => <button key={`${x.page}${x.label}`} className={go.find === x.label ? 'on' : ''} onClick={() => goTo(x)}><b>{x.label}</b><small className="muted">{title(x.page)}</small></button>)}
              {!hits.length && <p className="muted small">{t.noResults}</p>}
            </div>
          )}
          <div className="set-list list-lens lens" ref={nav} hidden={!!q.trim()}>
            {GROUPS.map(([h, list], gi) => [
              <div key={`h${gi}`} className={`set-gh ${h ? '' : 'blank'}`}>{h ? t[h] as string : ''}</div>,
              ...list.map(([k, icon]) => (
                <button key={k} className={`set-nav ${page === k ? 'on' : ''}`} onClick={() => { setPage(k); setGo((g) => ({ n: g.n, tab: '', find: '' })) }}>
                  <Icon name={icon} size={16} />
                  <span className="grow ellipsis">{title(k)}</span>
                  <span className="set-val">{value(k)}</span>
                </button>
              )),
            ])}
          </div>
        </nav>
        <section className="set-page" key={page} data-slide={pages.dir}>
          <div className="set-head">
            <div className="set-titles"><h2>{title(page)}</h2><p className="set-intro">{t[`pd_${page}` as Key] as string}</p></div>
            <button className="tool" onClick={onClose} title={t.done}><Icon name="close" /></button>
          </div>
          <div className="settings-body" ref={body} key={go.n}>
            {page === 'accounts' && <Accounts accounts={accounts} sigs={sigs} onAdd={onAddAccount} />}
            {page === 'writing' && prefs && <Tabs start={go.tab} tabs={[['sending', t.sec_sending], ['signatures', title2('signatures')], ['templates', title2('templates')]]}>
              {(k) => k === 'sending' ? <div className="stack"><Sending s={prefs} set={set} /></div> : k === 'signatures' ? <Signatures sigs={sigs} reload={loadSigs} /> : <TemplatesPage />}
            </Tabs>}
            {prefs && page === 'notify' && <div className="stack"><Notify s={prefs} set={set} /></div>}

            {prefs && page === 'general' && <General s={prefs} set={set} />}
            {prefs && page === 'roar' && <RoarAccountPage s={prefs} set={set} />}
            {prefs && page === 'mail' && <Tabs start={go.tab || (start?.page === 'rules' ? 'rules' : undefined)} tabs={[['reading', title2('reading')], ['rules', title2('rules')]]}>
              {(k) => k === 'rules' ? <RulesPage accounts={accounts} seed={start?.page === 'rules' ? start.rule : null} /> : <Mail s={prefs} set={set} />}
            </Tabs>}
            {prefs && page === 'look' && <Tabs start={go.tab} tabs={[['theme', title2('theme')], ['list', title2('list')], ['fonts', title2('fonts')]]}>
              {(k) => k === 'theme' ? <Theme s={prefs} set={set} /> : k === 'list' ? <ListPage s={prefs} set={set} /> : <Fonts s={prefs} set={set} />}
            </Tabs>}
            {prefs && page === 'privacy' && <Privacy s={prefs} set={set} />}
            {page === 'news' && <WhatsNewPage />}
            {prefs && page === 'about' && <About s={prefs} set={set} replace={replace} />}
          </div>
        </section>
      </div>
    </div>
  )
}

/** a titled card of settings; the note sits under it */
function Group({ title, note, children }: { title?: string; note?: string; children: ReactNode }) {
  return (
    <section className="set-sec">
      {title && <h4 className="set-sub">{title}</h4>}
      <div className="set-group">{children}</div>
      {note && <p className="muted small set-note">{note}</p>}
    </section>
  )
}

/** one line of a card: what it is (and a hint) on the left, the control on the right */
function Line({ label, hint, children }: { label: ReactNode; hint?: string; children: ReactNode }) {
  // a list or slider on the right is called by the words on the left, for those who hear the page instead of seeing it
  const id = useId()
  const named = (el: HTMLElement | null) => el?.querySelectorAll('select, input').forEach((x) => { if (!x.hasAttribute('aria-label') && !(x as HTMLInputElement).labels?.length) x.setAttribute('aria-labelledby', id) })
  return (
    <div className="set-row">
      <span className="set-label" id={id}>{label}{hint && <small className="muted block">{hint}</small>}</span>
      <span className="set-ctl" ref={named}>{children}</span>
    </div>
  )
}

function Choice<V extends string | number>({ value, options, onChange }: { value: V; options: [V, string][]; onChange: (v: V) => void }) {
  return (
    <select value={value} onChange={(e) => onChange((typeof value === 'number' ? Number(e.target.value) : e.target.value) as V)}>
      {options.map(([v, label]) => <option key={String(v)} value={v}>{label}</option>)}
    </select>
  )
}

/** a page in parts (Appearance, Signatures and templates): the parts as a segmented control, one shown */
function Tabs({ tabs, children, start }: { tabs: [string, string][]; children: (k: string) => ReactNode; start?: string }) {
  const [on, setOn] = useState(start && tabs.some(([k]) => k === start) ? start : tabs[0][0])
  const seg = useLens<HTMLDivElement>(on)
  const sw = useSwipeTabs(tabs.map(([k]) => k), on, setOn)
  return (
    <div className="stack" ref={sw.ref}>
      <div className="seg lens set-tabs" ref={seg}>
        {tabs.map(([k, label]) => <button key={k} className={on === k ? 'on' : ''} onClick={() => setOn(k)}>{label}</button>)}
      </div>
      <div className="tab-pane" key={on} data-slide={sw.dir}>{children(on)}</div>
    </div>
  )
}

/** General: the app on this computer, the inboxes, and what tells you about new mail */
function General({ s, set }: { s: Settings; set: Set }) {
  const [isDefault, setIsDefault] = useState<boolean | null>(null)
  useEffect(() => { window.roarmail.isDefaultMail().then(setIsDefault).catch(() => {}) }, [])
  return (
    <div className="stack">
      <Group title={t.sec_app}>
        <Line label={t.g_language}>
          <Choice value={s.language} onChange={(v) => set('language', v)} options={[['auto', t.g_langAuto], ['el', 'Ελληνικά'], ['en', 'English']]} />
        </Line>
        <Line label={t.g_defaultApp}>
          {isDefault
            ? <span className="muted small ok-text"><Icon name="shield" size={14} /> RoarMail</span>
            : <button className="pill small" disabled={isDefault == null} onClick={() => window.roarmail.makeDefaultMail().then(setIsDefault)}>{t.g_makeDefault}</button>}
        </Line>
        <Toggle label={t.runAtLoginShort} hint={t.runAtLogin} on={s.runAtLogin} set={(v) => set('runAtLogin', v)} />
        {MAC && (
          <Line label={t.g_dock}>
            <Choice value={s.dockMode} onChange={(v) => set('dockMode', v)} options={[['both', t.g_dockBoth], ['dock', t.g_dockOnly], ['menubar', t.g_menubarOnly]]} />
          </Line>
        )}
      </Group>
      <Group title={t.sec_inboxes}>
        <Toggle label={t.g_unified} hint={t.g_unifiedHint} on={s.unifiedInbox} set={(v) => set('unifiedInbox', v)} />
        <Toggle label={t.ny_set} hint={t.ny_hint} on={s.needsCard} set={(v) => set('needsCard', v)} />
        {/* Waiting for a reply: off until turned on (Alex, 19 Nov 2026); on, it also shows in All accounts' list */}
        <Toggle label={t.g_waiting} hint={t.g_waitingHint} on={s.waitingOn} set={(v) => {
          const shown = s.unifiedShown.split(',').filter((r) => r && r !== 'waiting')
          if (v) shown.splice(Math.max(0, shown.indexOf('snoozed') + 1), 0, 'waiting')
          set('unifiedShown', shown.join(','))
          set('waitingOn', v)
        }} />
        <Line label={t.g_checkEvery}>
          <Choice value={s.checkEvery} onChange={(v) => set('checkEvery', v)}
            options={[[1, t.g_every1], [5, t.g_every5], [15, t.g_every15], [30, t.g_every30], [60, t.g_every60], [0, t.g_manually]]} />
        </Line>
        {/* Promotions apart and learns from you (Alex, 1 Nov 2026), all on this computer */}
        <Toggle label={t.pm_apart} hint={t.pm_apartHint} on={s.promosApart} set={(v) => set('promosApart', v)} />
        <Toggle label={t.pm_learn} hint={t.pm_learnHint} on={s.learnQuiet} set={(v) => set('learnQuiet', v)} />
        <Line label={t.pm_forget} hint={t.pm_forgetHint}>
          <button className="pill small ghost" onClick={async () => {
            if (!confirm(t.pm_forgetQ)) return
            await window.roarmail.forgetLearned()
            window.dispatchEvent(new CustomEvent('roarmail-toast', { detail: t.pm_forgotten }))
          }}>{t.pm_forgetBtn}</button>
        </Line>
      </Group>
      <Group title={t.mv_title} note={t.mv_note}><div className="set-row block"><MoveSetup /></div></Group>
    </div>
  )
}

/** Mail: reading, sending, swipes, attachments and search, one page */
function Mail({ s, set }: { s: Settings; set: Set }) {
  const swipes: [SwipeAction, string][] = (['archive', 'trash', 'snooze', 'flag', 'seen', 'none'] as SwipeAction[]).map((w) => [w, t[`sw_${w}` as Key]])
  const folderName = s.downloadsFolder.split(/[\\/]/).filter(Boolean).pop() || ''
  return (
    <div className="stack">
      <Group title={t.sec_reading}>
        <Line label={t.g_markRead}>
          <Choice value={s.markRead} onChange={(v) => set('markRead', v)} options={[['open', t.g_readOpen], ['delay', t.g_readDelay], ['never', t.g_readNever]]} />
        </Line>
        <Toggle label={t.ad_detect} hint={t.ad_detectHint} on={s.detectLinks} set={(v) => set('detectLinks', v)} />
        {MAC && <Toggle label={t.g_linksBg} hint={t.g_linksBgHint} on={s.linksInBackground} set={(v) => set('linksInBackground', v)} />}
      </Group>
      <Group title={t.sec_swipe} note={t.sec_swipeNote}>
        <Line label={t.swipeLeft}><Choice value={s.swipeLeft} onChange={(v) => set('swipeLeft', v)} options={swipes} /></Line>
        <Line label={t.swipeRight}><Choice value={s.swipeRight} onChange={(v) => set('swipeRight', v)} options={swipes} /></Line>
      </Group>
      <Group title={t.sec_attachments}>
        <Line label={t.g_downloads}>
          <span className="muted small ellipsis dl-name" title={s.downloadsFolder}>{s.downloadsFolder ? folderName : t.g_askEachTime}</span>
          <button className="pill small" onClick={() => window.roarmail.pickFolder().then((p) => { if (p) set('downloadsFolder', p) })}>{t.g_choose}</button>
          {s.downloadsFolder && <button className="pill small ghost" onClick={() => set('downloadsFolder', '')}>{t.g_askEachTime}</button>}
        </Line>
      </Group>
      <Search s={s} set={set} />
    </div>
  )
}

/** Writing > Sending: where a new message opens, undo, retry */
function Sending({ s, set }: { s: Settings; set: Set }) {
  return (
    <Group>
        <Line label={t.g_composeIn}>
          <Choice value={s.composeIn} onChange={(v) => set('composeIn', v)} options={[['window', t.g_composeWin], ['pane', t.g_composePane]]} />
        </Line>
        <Line label={t.undoSend}>
          <Choice value={s.undoSendSeconds} onChange={(v) => set('undoSendSeconds', v)} options={[0, 5, 10, 20, 30].map((n) => [n, n ? `${n} ${t.seconds}` : t.off])} />
        </Line>
        <Toggle label={t.g_retry} hint={t.g_retryHint} on={s.retrySending} set={(v) => set('retrySending', v)} />
      </Group>
  )
}

/** Mail > Notifications: what tells you about new mail */
function Notify({ s, set }: { s: Settings; set: Set }) {
  return (
    <>
      <Group title={t.sec_notifications}>
        <Line label={t.g_notify}>
          <Choice value={s.notifyFor} onChange={(v) => set('notifyFor', v)} options={[['inbox', t.g_notifyInbox], ['known', t.g_notifyKnown], ['none', t.g_notifyNone]]} />
        </Line>
        {MAC && s.notifyFor !== 'none' && <Toggle label={t.g_notifyReply} hint={t.g_notifyReplyHint} on={s.notifyReply} set={(v) => set('notifyReply', v)} />}
      </Group>
      <Group title={t.sec_sounds}>
        <Line label={t.g_sound}>
          <select value={s.newMailSound} onChange={(e) => { const v = e.target.value as Settings['newMailSound']; set('newMailSound', v); if (v !== 'system' && v !== 'none') playNewMail(v) }}>
            <option value="system">{t.g_soundSystem}</option>
            {NEW_MAIL_SOUNDS.map((k) => <option key={k} value={k}>{t[`snd_${k}` as Key]}</option>)}
            <option value="none">{t.g_soundNone}</option>
          </select>
          <button className="tool small" title={t.g_play} disabled={s.newMailSound === 'system' || s.newMailSound === 'none'} onClick={() => playNewMail(s.newMailSound as NewMailSound)}><Icon name="bell" size={15} /></button>
        </Line>
        <Toggle label={t.g_actionSounds} hint={t.g_actionSoundsHint} on={s.actionSounds} set={(v) => set('actionSounds', v)} />
      </Group>
      <Group title={t.sec_badges}>
        <Line label={t.g_badge}>
          <Choice value={s.dockBadge} onChange={(v) => set('dockBadge', v)} options={[['inbox', t.g_badgeInbox], ['all', t.g_badgeAll], ['none', t.g_badgeNone]]} />
        </Line>
        <Toggle label={t.ap_accBadges} hint={t.ap_accBadgesHint} on={s.accountBadges} set={(v) => set('accountBadges', v)} />
      </Group>
    </>
  )
}

/** Mail > Search */
function Search({ s, set }: { s: Settings; set: Set }) {
  return (
    <Group title={t.pg_search} note={t.ad_accentsNote}>
      <Toggle label={t.ad_searchSpam} on={s.searchJunk} set={(v) => set('searchJunk', v)} />
      <Toggle label={t.ad_searchTrash} on={s.searchTrash} set={(v) => set('searchTrash', v)} />
      <Toggle label={t.ad_online} hint={t.ad_onlineHint} on={s.onlineSearch} set={(v) => set('onlineSearch', v)} />
      <Toggle label={t.ad_conversations} hint={t.ad_conversationsHint} on={s.searchConversations} set={(v) => set('searchConversations', v)} />
      <Toggle label={t.ad_exact} hint={t.ad_exactHint} on={s.exactSearch} set={(v) => set('exactSearch', v)} />
    </Group>
  )
}

/** Look > Theme: RoarMe's look settings */
function Theme({ s, set }: { s: Settings; set: Set }) {
  const modes: [Settings['appearance'], string][] = [['system', t.ap_auto], ['dark', t.ap_dark], ['light', t.ap_light]]
  const themeSeg = useLens<HTMLDivElement>(s.theme)
  const modeSeg = useLens<HTMLDivElement>(s.appearance)
  return (
    <div className="stack">
      <div className="set-preview">
        <div className="msg on"><div className="avatar" style={{ background: 'hsl(20 45% 38%)' }}>ΜΠ</div>
          <div className="msg-body"><div className="row"><i className="dot" /><b className="grow">Μαρία Παπαδοπούλου</b><span className="count">2</span><span className="muted small">10:24</span></div>
            <div className="subj">{t.previewSubject}</div><div className="snip muted">{t.previewText}</div></div></div>
        <div className="row"><button className="pill primary small">{t.send}</button><button className="pill small">{t.reply}</button></div>
      </div>
      <Group title={t.sec_colours}>
        <Line label={t.theme}>
          <div className="theme-tiles seg lens" ref={themeSeg}>
            {(['simba', 'pumba', 'liquid', 'aura'] as const).map((th) => (
              <button key={th} className={`theme-tile ${th} ${s.theme === th ? 'on' : ''}`} onClick={(e) => set('theme', th, e)}>
                <i className="tile-art" /><span>{th === 'aura' ? 'Aura' : th === 'liquid' ? 'Liquid' : th === 'simba' ? 'Simba' : 'Pumba'}</span>
              </button>
            ))}
          </div>
        </Line>
        <Line label={t.dayNight}>
          <div className="seg lens" ref={modeSeg}>
            {modes.map(([k, label]) => <button key={k} className={s.appearance === k ? 'on' : ''} onClick={(e) => set('appearance', k, e)}>{label}</button>)}
          </div>
        </Line>
        <Line label={t.accent}>
          <div className="accents">
            <button className={`accent-dot theme-own ${!s.accent ? 'on' : ''}`} title={t.themeColor} onClick={() => set('accent', '')} />
            {ACCENTS.map(([k, label, hex]) => (
              <button key={k} className={`accent-dot ${s.accent === k ? 'on' : ''} ${k === 'white' ? 'white' : ''}`} title={label} style={{ ['--c' as any]: hex }} onClick={() => set('accent', k)} />
            ))}
          </div>
        </Line>
      </Group>
      <Group title={t.sec_shape}>
        <Line label={t.font}>
          <select value={s.font} onChange={(e) => set('font', e.target.value as Settings['font'])}>
            {FONTS.map(([k, label, fam]) => <option key={k} value={k} style={{ fontFamily: fam }}>{label}</option>)}
          </select>
        </Line>
        <Line label={<>{t.rowSpace} <b className="muted">{s.rowSpace <= -2 ? t.rowsName : s.rowSpace < 0 ? t.rowsSubject : s.rowSpace <= 2 ? t.den_tight : s.rowSpace >= 8 ? t.den_relaxed : t.den_standard}</b></>}>
          <input type="range" min={-2} max={10} step={1} value={s.rowSpace ?? 5} onChange={(e) => set('rowSpace', Number(e.target.value))} />
        </Line>
        <Line label={<>{t.corners} <b className="muted">{s.radius}px</b></>}>
          <input type="range" min={4} max={16} step={2} value={s.radius} onChange={(e) => set('radius', Number(e.target.value))} />
        </Line>
      </Group>
      <Group title={t.ap_feel}>
        <Toggle label={t.motion} hint={t.motionHint} on={s.motion} set={(v) => set('motion', v)} />
        <Toggle label={t.glassLook} hint={t.glassHint} on={s.glass} set={(v) => set('glass', v)} />
        <Toggle label={t.focusRings} hint={t.focusHint} on={s.focusRings} set={(v) => set('focusRings', v)} />
        <Toggle label={t.lite} hint={t.liteHint} on={s.lite} set={(v) => set('lite', v)} />
      </Group>
    </div>
  )
}

/** Look > Message list: what each row shows, pictures, colours and counters */
function ListPage({ s, set }: { s: Settings; set: Set }) {
  const counters: [Settings['inboxCounter'], string][] = [['unread', t.ap_cUnread], ['total', t.ap_cTotal], ['none', t.ap_cNone]]
  return (
    <div className="stack">
      <Group title={t.sec_rows}>
        <Toggle label={t.ap_subject} hint={t.ap_subjectHint} on={s.listSubject !== false} set={(v) => set('listSubject', v)} />
        <Line label={t.ap_preview}>
          <Choice value={s.previewLines} onChange={(v) => set('previewLines', v)} options={[[0, t.ap_previewNone], [1, t.ap_preview1], [2, t.ap_preview2], [3, t.ap_preview3]]} />
        </Line>
        <Toggle label={t.ap_avatars} hint={t.ap_avatarsHint} on={s.listAvatars} set={(v) => set('listAvatars', v)} />
        <Toggle label={t.ap_glassAv} hint={t.ap_glassAvHint} on={!!s.glassAvatars} disabled={!s.listAvatars} set={(v) => set('glassAvatars', v)} />
        <Toggle label={t.ap_senderPics} hint={s.privacyMode ? t.ap_senderPicsOff : t.ap_senderPicsHint} on={s.senderPictures && !s.privacyMode} disabled={s.privacyMode || !s.listAvatars} set={(v) => set('senderPictures', v)} />
        <Toggle label={t.ap_accColours} hint={t.ap_accColoursHint} on={s.accountColours} set={(v) => set('accountColours', v)} />
      </Group>
      <Group title={t.sec_thread}>
        <Line label={t.ap_threadOrder}>
          <Choice value={s.threadOrder} onChange={(v) => set('threadOrder', v)} options={[['oldest', t.ap_oldestFirst], ['newest', t.ap_newestFirst]] as [Settings['threadOrder'], string][]} />
        </Line>
      </Group>
      <Group title={t.sec_counters}>
        <Line label={t.ap_inboxCounter}><Choice value={s.inboxCounter} onChange={(v) => set('inboxCounter', v)} options={counters} /></Line>
        <Line label={t.ap_folderCounter}><Choice value={s.folderCounter} onChange={(v) => set('folderCounter', v)} options={counters} /></Line>
      </Group>
    </div>
  )
}

export function Toggle({ label, hint, on, set, disabled }: { label: string; hint?: string; on: boolean; set: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className={`toggle ${disabled ? 'off' : ''}`}>
      <span className="grow"><b>{label}</b>{hint && <small className="muted">{hint}</small>}</span>
      <span className="switch"><input type="checkbox" checked={on} disabled={disabled} onChange={(e) => set(e.target.checked)} /><i /></span>
    </label>
  )
}

function Shortcuts() {
  const rows: [string, Key][] = [
    ['C', 'compose'], ['R', 'reply'], ['A', 'replyAll'], ['F', 'forward'], ['E', 'archiveIt'], ['#', 'trashIt'], ['M', 'moveTo'],
    ['B', 'snoozeIt'], ['S', 'flag'], ['U', 'markUnread'], ['Z', 'undo'], ['/', 'search'], ['J / ↓', 'nextMsg'], ['K / ↑', 'prevMsg'],
    ['⌘K', 'k_title'], ['⌘A', 'selectAll'], ['⌘↵', 'send'], ['Esc', 'cancel'],
  ]
  return (
    <div className="keys">
      {rows.map(([k, label]) => <div className="key-row" key={k}><kbd>{k}</kbd><span>{t[label]}</span></div>)}
    </div>
  )
}

function Accounts({ sigs, onAdd }: { accounts: Account[]; sigs: Signature[]; onAdd: () => void }) {
  // every account, the switched-off ones too, kept fresh while the page is open
  const [all, setAll] = useState<Account[]>([])
  const [pick, setPick] = useState('')
  useEffect(() => {
    const load = () => window.roarmail.allAccounts().then(setAll)
    load()
    return window.roarmail.on((e) => { if (e.type === 'accounts') load() })
  }, [])
  const a = all.find((x) => x.id === pick) || all[0]
  const lens = useLens<HTMLDivElement>(`${a?.id || ''}|${all.length}`)
  return (
    // a list on the left, the chosen account on the right (Alex, 3 Nov 2026: the chips wrapped into rows and looked busy)
    <div className="acct-layout">
      <div className="acct-list list-lens lens" ref={lens}>
        {all.map((x) => (
          <button key={x.id} className={`acct-row ${x.id === a?.id ? 'on' : ''} ${x.enabled ? '' : 'disabled'}`} onClick={() => setPick(x.id)} title={x.email}>
            <span className="acct-av" style={{ background: x.avatar ? undefined : x.color }}>
              {x.avatar ? <img src={x.avatar} alt="" /> : (x.description || x.email).trim().charAt(0).toUpperCase()}
            </span>
            <span className="acct-names">
              <b className="ellipsis">{x.description || x.email}</b>
              <small className="ellipsis">{x.description ? x.email : x.enabled ? (t[x.state as Key] || '') : t.ac_off}</small>
            </span>
            <i className={`acct-state ${x.enabled ? x.state : 'off'}`} />
          </button>
        ))}
        <button className="acct-row add" onClick={onAdd}><span className="acct-av"><Icon name="plus" size={14} /></span><span className="acct-names"><b>{t.addAccount}</b></span></button>
      </div>
      {a && <div className="acct-main"><AccountDetail key={a.id} a={a} sigs={sigs} /></div>}
    </div>
  )
}

type AccTab = 'info' | 'folders' | 'server'

function AccountDetail({ a, sigs }: { a: Account; sigs: Signature[] }) {
  const [tab, setTab] = useState<AccTab>('info')
  const seg = useLens<HTMLDivElement>(tab)
  const tabs: [AccTab, string][] = [['info', t.ac_info], ['folders', t.ac_folders], ['server', t.ac_server]]
  const sw = useSwipeTabs(tabs.map(([k]) => k), tab, setTab)
  return (
    <div className="panel acct-detail" ref={sw.ref}>
      <div className="row">
        <span className="acc-dot big" style={{ background: a.color }} />
        <span className="grow"><b className="ellipsis">{a.email}</b>
          <span className={`muted small state ${a.state}`}>{a.enabled ? t[a.state as Key] || '' : t.ac_off}</span></span>
        <div className="seg lens" ref={seg}>
          {tabs.map(([k, label]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{label}</button>)}
        </div>
      </div>
      <div className="tab-pane" key={tab} data-slide={sw.dir}>
        {tab === 'info' && <AccountInfo a={a} sigs={sigs} />}
        {tab === 'folders' && <AccountFolders a={a} />}
        {tab === 'server' && <AccountServer a={a} />}
      </div>
    </div>
  )
}

function AccountInfo({ a, sigs }: { a: Account; sigs: Signature[] }) {
  const [name, setName] = useState(a.displayName)
  const [desc, setDesc] = useState(a.description)
  const [alias, setAlias] = useState({ email: '', name: '' })
  const [error, setError] = useState('')
  const [crop, setCrop] = useState<string | null>(null)
  const up = (patch: Parameters<typeof window.roarmail.updateAccount>[1]) => window.roarmail.updateAccount(a.id, patch)
  const addAlias = async () => {
    setError('')
    try { await window.roarmail.addAlias(a.id, alias.email, alias.name); setAlias({ email: '', name: '' }) } catch { setError(t.ac_badAlias) }
  }
  return (
    <>
      {crop && <CropPicture src={crop} onCancel={() => setCrop(null)}
        onDone={(png) => { setCrop(null); window.roarmail.setAvatar(a.id, png).catch(() => setError(t.ac_badPicture)) }} />}
      <div className="row avatar-row">
        <span className="acc big-acc" style={{ ['--c' as any]: a.color, background: a.color }}>
          {a.avatar ? <img className="acc-img" src={a.avatar} alt="" /> : (a.description || a.displayName || a.email).slice(0, 2).toUpperCase()}
        </span>
        <div className="grow"><b>{t.ac_picture}</b><small className="muted block">{t.ac_pictureHint}</small></div>
        <button className="pill small" onClick={() => window.roarmail.pickImage().then((src) => { if (src) setCrop(src) }).catch(() => setError(t.ac_badPicture))}>{a.avatar ? t.ac_pictureChange : t.ac_pictureAdd}</button>
        {a.avatar && <button className="pill small ghost" onClick={() => up({ avatar: null })}>{t.delete}</button>}
      </div>
      <Toggle label={t.ac_enabled} hint={t.ac_enabledHint} on={a.enabled} set={(v) => up({ enabled: v })} />
      <div className="row two">
        <label className="grow">{t.ac_description}
          <input value={desc} placeholder={a.email} onChange={(e) => setDesc(e.target.value)} onBlur={() => desc !== a.description && up({ description: desc })} />
        </label>
        <label className="grow">{t.name}
          <input value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name !== a.displayName && up({ displayName: name.trim() })} />
        </label>
      </div>
      <div className="row wrap">
        <span className="muted small label-w">{t.color}</span>
        {COLORS.map((c) => <button key={c} aria-label={c} aria-pressed={a.color === c} className={`swatch ${a.color === c ? 'on' : ''}`} style={{ background: c }} onClick={() => up({ color: c })} />)}
      </div>
      <label>{t.signature}
        <select value={a.signatureId || ''} onChange={(e) => up({ signatureId: e.target.value || null })}>
          <option value="">{t.noSignature}</option>
          {sigs.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </label>
      <label>{t.ac_attachments}
        <select value={a.attachments} onChange={(e) => up({ attachments: e.target.value as Account['attachments'] })}>
          <option value="all">{t.ac_att_all}</option>
          <option value="recent">{t.ac_att_recent}</option>
          <option value="none">{t.ac_att_none}</option>
        </select>
      </label>

      <div className="aliases">
        <b>{t.ac_aliases}</b>
        <p className="muted small">{t.ac_aliasesHint}</p>
        {a.aliases.map((x) => (
          <div className="row blocked-row" key={x.id}>
            <span className="grow ellipsis">{x.name ? `${x.name} <${x.email}>` : x.email}</span>
            <button className="pill small ghost" onClick={() => window.roarmail.removeAlias(x.id)}>{t.delete}</button>
          </div>
        ))}
        <div className="row">
          <input className="grow" placeholder={t.ac_aliasEmail} value={alias.email} onChange={(e) => setAlias({ ...alias, email: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') addAlias() }} />
          <input className="grow" placeholder={t.ac_aliasName} value={alias.name} onChange={(e) => setAlias({ ...alias, name: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') addAlias() }} />
          <button className="pill small" disabled={!alias.email.trim()} onClick={addAlias}><Icon name="plus" size={13} /> {t.ac_addAlias}</button>
        </div>
        {error && <p className="error small">{error}</p>}
      </div>

      <div className="row end">
        <button className="pill small ghost danger" onClick={() => { if (confirm(`${t.removeQ}\n\n${a.email}`)) window.roarmail.removeAccount(a.id) }}>{t.removeAccount}</button>
      </div>
    </>
  )
}

/** frame a picture before it is kept: drag it to move, the slider (or the wheel) to zoom, the circle is what shows */
function CropPicture({ src, onCancel, onDone }: { src: string; onCancel: () => void; onDone: (png: string) => void }) {
  const BOX = 260
  const [img, setImg] = useState<HTMLImageElement | null>(null)
  const [zoom, setZoom] = useState(1)
  const [pos, setPos] = useState({ x: 0, y: 0 })
  const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(null)
  useEffect(() => { const i = new Image(); i.onload = () => setImg(i); i.src = src }, [src])
  // at zoom 1 the picture just covers the circle; it can never be moved so far that an edge shows
  const base = img ? BOX / Math.min(img.naturalWidth, img.naturalHeight) : 1
  const w = img ? img.naturalWidth * base * zoom : BOX, h = img ? img.naturalHeight * base * zoom : BOX
  const clamp = (p: { x: number; y: number }, z = zoom) => {
    const mx = img ? (img.naturalWidth * base * z - BOX) / 2 : 0, my = img ? (img.naturalHeight * base * z - BOX) / 2 : 0
    return { x: Math.max(-mx, Math.min(mx, p.x)), y: Math.max(-my, Math.min(my, p.y)) }
  }
  const setZ = (z: number) => { const n = Math.max(1, Math.min(4, z)); setZoom(n); setPos((p) => clamp(p, n)) }
  const save = () => {
    if (!img) return
    const out = 320, c = document.createElement('canvas'); c.width = c.height = out
    const k = out / BOX, ctx = c.getContext('2d')!
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img, (BOX / 2 - w / 2 + pos.x) * k, (BOX / 2 - h / 2 + pos.y) * k, w * k, h * k)
    onDone(c.toDataURL('image/png'))
  }
  useEscape(onCancel)
  return (
    <div className="sheet-wrap crop-wrap" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onCancel() } }}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onCancel() }}>
      <div className="sheet crop-sheet">
        <h3>{t.ac_picture}</h3>
        <div className="crop-box" style={{ width: BOX, height: BOX }}
          onPointerDown={(e) => { (e.target as HTMLElement).setPointerCapture?.(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, px: pos.x, py: pos.y } }}
          onPointerMove={(e) => { const d = drag.current; if (d) setPos(clamp({ x: d.px + e.clientX - d.x, y: d.py + e.clientY - d.y })) }}
          onPointerUp={() => { drag.current = null }} onPointerCancel={() => { drag.current = null }}
          onWheel={(e) => setZ(zoom - e.deltaY * 0.002)}>
          {img && <img src={src} alt="" draggable={false} style={{ width: w, height: h, transform: `translate(calc(-50% + ${pos.x}px), calc(-50% + ${pos.y}px))` }} />}
          <i className="crop-ring" />
        </div>
        <p className="muted small">{t.ac_cropHint}</p>
        <input type="range" min={1} max={4} step={0.01} value={zoom} onChange={(e) => setZ(Number(e.target.value))} />
        <div className="row end">
          <button className="pill small ghost" onClick={onCancel}>{t.cancel}</button>
          <button className="pill small primary" disabled={!img} onClick={save}>{t.save}</button>
        </div>
      </div>
    </div>
  )
}

const ROLE_ROWS: [keyof Account['roles'], Key][] = [['drafts', 'drafts'], ['sent', 'sent'], ['spam', 'spam'], ['trash', 'trash'], ['archive', 'archive']]
const ERASE_DAYS = [0, 1, 7, 30, 90]

/** Apple Mail's "Mailbox Behaviours": which folder is which, and erasing old Trash and Junk */
function AccountFolders({ a }: { a: Account }) {
  const [list, setList] = useState<{ path: string; name: string }[]>([])
  const [hidden, setHidden] = useState<Folder[]>([])
  const loadHidden = () => window.roarmail.hiddenFolders(a.id).then(setHidden)
  useEffect(() => { window.roarmail.serverFolders(a.id).then(setList); loadHidden() }, [a.id])
  const days = (n: number) => (n === 0 ? t.ac_never : n === 1 ? `1 ${t.day}` : `${n} ${t.days}`)
  return (
    <>
      <p className="muted small">{t.ac_foldersHint}</p>
      {ROLE_ROWS.map(([role, label]) => (
        <div className="set-row" key={role}><span>{t[label]}</span>
          <select aria-label={t[label] as string} value={a.roles[role] || ''} onChange={(e) => window.roarmail.updateAccount(a.id, { roles: { ...a.roles, [role]: e.target.value } })}>
            <option value="">{t.ac_serverChoice}</option>
            {list.map((f) => <option key={f.path} value={f.path}>{f.path}</option>)}
          </select>
        </div>
      ))}
      <div className="set-row"><span>{t.ac_eraseTrash}</span>
        <select aria-label={t.ac_eraseTrash} value={a.trashDays} onChange={(e) => window.roarmail.updateAccount(a.id, { trashDays: Number(e.target.value) })}>
          {ERASE_DAYS.map((n) => <option key={n} value={n}>{days(n)}</option>)}
        </select>
      </div>
      <div className="set-row"><span>{t.ac_eraseJunk}</span>
        <select aria-label={t.ac_eraseJunk} value={a.junkDays} onChange={(e) => window.roarmail.updateAccount(a.id, { junkDays: Number(e.target.value) })}>
          {ERASE_DAYS.map((n) => <option key={n} value={n}>{days(n)}</option>)}
        </select>
      </div>
      {hidden.length > 0 && <h4 className="set-sub">{t.ac_hiddenFolders}</h4>}
      {hidden.map((f) => (
        <div className="set-row" key={f.id}><span>{f.path}</span>
          <button className="pill small" onClick={async () => { await window.roarmail.hideFolder(f.id, false); loadHidden() }}>{t.ac_show}</button>
        </div>
      ))}
    </>
  )
}

/** Apple Mail's "Server Settings": tested before they are kept */
function AccountServer({ a }: { a: Account }) {
  const [c, setC] = useState({ imapHost: a.imapHost, imapPort: a.imapPort, imapTls: a.imapTls, smtpHost: a.smtpHost, smtpPort: a.smtpPort, smtpTls: a.smtpTls, username: a.username })
  const [pass, setPass] = useState('')
  const [state, setState] = useState<{ busy?: boolean; ok?: boolean; error?: string }>({})
  const changed = pass || (Object.keys(c) as (keyof typeof c)[]).some((k) => c[k] !== a[k])
  const save = async () => {
    setState({ busy: true })
    // a call that fails outright (the app locked, the key store refused) says so; "Testing…" never stays for ever
    let r: { ok: true } | { ok: false; error: string }
    try { r = await window.roarmail.updateServer(a.id, { ...c, email: a.email, displayName: a.displayName, provider: a.provider }, pass || undefined) }
    catch (e) { r = { ok: false, error: String((e as Error)?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '') } }
    setState(r.ok ? { ok: true } : { error: r.error.startsWith('cert-host|') ? t.err_certHostType.replace('{host}', r.error.slice(10)) : t[`err_${r.error}` as Key] || r.error })
    if (r.ok) setPass('')
  }
  const tls = (v: Tls, set: (v: Tls) => void) => (
    <select value={v} onChange={(e) => set(e.target.value as Tls)}>
      <option value="tls">SSL/TLS</option><option value="starttls">STARTTLS</option><option value="none">{t.ac_noTls}</option>
    </select>
  )
  return (
    <>
      <b className="small muted">{t.ac_incoming}</b>
      <div className="row two">
        <label className="grow">{t.ac_host}<input value={c.imapHost} onChange={(e) => setC({ ...c, imapHost: e.target.value.trim() })} /></label>
        <label className="port">{t.ac_port}<input type="number" value={c.imapPort} onChange={(e) => setC({ ...c, imapPort: Number(e.target.value) })} /></label>
        <label>{t.ac_security}{tls(c.imapTls, (v) => setC({ ...c, imapTls: v }))}</label>
      </div>
      <b className="small muted">{t.ac_outgoing}</b>
      <div className="row two">
        <label className="grow">{t.ac_host}<input value={c.smtpHost} onChange={(e) => setC({ ...c, smtpHost: e.target.value.trim() })} /></label>
        <label className="port">{t.ac_port}<input type="number" value={c.smtpPort} onChange={(e) => setC({ ...c, smtpPort: Number(e.target.value) })} /></label>
        <label>{t.ac_security}{tls(c.smtpTls, (v) => setC({ ...c, smtpTls: v }))}</label>
      </div>
      <div className="row two">
        <label className="grow">{t.ac_username}<input value={c.username} onChange={(e) => setC({ ...c, username: e.target.value.trim() })} /></label>
        <label className="grow">{t.ac_password}<input type="password" value={pass} placeholder={t.ac_passwordKeep} onChange={(e) => setPass(e.target.value)} /></label>
      </div>
      <div className="row end">
        {state.ok && <span className="small ok-text">{t.ac_serverSaved}</span>}
        {state.error && <span className="small error">{state.error}</span>}
        <button className="pill small primary" disabled={!changed || state.busy} onClick={save}>{state.busy ? t.ac_testing : t.ac_testSave}</button>
      </div>
    </>
  )
}

function Signatures({ sigs, reload }: { sigs: Signature[]; reload: () => void }) {
  const [editing, setEditing] = useState<string | null>(sigs[0]?.id || null)
  const current = sigs.find((s) => s.id === editing)
  const lens = useLens<HTMLDivElement>(`${editing || ''}|${sigs.length}`)
  const adding = useRef(false)
  return (
    <div className="sig-layout">
      <div className="sig-list list-lens lens" ref={lens}>
        {sigs.map((s) => <button key={s.id} className={`folder ${s.id === editing ? 'on' : ''}`} onClick={() => setEditing(s.id)}><span className="grow ellipsis">{s.name}</span></button>)}
        <button className="pill small" onClick={async () => { if (adding.current) return; adding.current = true; try { const s = await window.roarmail.saveSignature({ id: '', name: t.newSignature, html: '' }); await reload(); setEditing(s.id) } finally { adding.current = false } }}>
          <Icon name="plus" size={13} /> {t.newSignature}
        </button>
      </div>
      {current ? <SignatureEditor key={current.id} sig={current} reload={reload} onDeleted={() => setEditing(null)} /> : <div className="muted sig-empty">{t.signatures}</div>}
    </div>
  )
}

function SignatureEditor({ sig, reload, onDeleted }: { sig: Signature; reload: () => void; onDeleted: () => void }) {
  const [name, setName] = useState(sig.name)
  const [saved, setSaved] = useState(false)
  const ed = useRef<HTMLDivElement>(null)
  useEffect(() => { if (ed.current) ed.current.innerHTML = DOMPurify.sanitize(sig.html) }, [])
  const save = async () => {
    await window.roarmail.saveSignature({ id: sig.id, name: name.trim() || t.signature, html: DOMPurify.sanitize(ed.current?.innerHTML || '') })
    reload(); setSaved(true); setTimeout(() => setSaved(false), 1500)
  }
  return (
    <div className="sig-edit">
      <label>{t.signatureName}<input value={name} onChange={(e) => setName(e.target.value)} /></label>
      <div className="editor sig" ref={ed} contentEditable suppressContentEditableWarning />
      <div className="row end">
        <button className="pill small ghost danger" onClick={async () => { await window.roarmail.deleteSignature(sig.id); reload(); onDeleted() }}>{t.delete}</button>
        <button className="pill small primary" onClick={save}>{saved ? t.saved : t.save}</button>
      </div>
    </div>
  )
}

/** the updater's state, live (the desktop app only; the web has none) */
function useUpdate() {
  const [u, setU] = useState<UpdateState | null>(null)
  useEffect(() => {
    const api = (window.roarmail as any).update
    if (!api) return undefined
    api.state().then(setU).catch(() => {})
    return api.on(setU)
  }, [])
  return u
}

/** About RoarMail: this version and its updates, the shortcuts, the resets, the legal pages */
function About({ s, set, replace }: { s: Settings; set: Set; replace: (s: Settings) => void }) {
  const u = useUpdate()
  const api = (window.roarmail as any).update
  const since = u?.checkedAt ? when(u.checkedAt) : ''
  const line = !u ? t.up_noUpdater
    : u.store ? t.up_store
    : u.status === 'checking' ? t.up_checking
    : u.status === 'downloading' ? `${t.up_downloading} ${u.version} · ${u.progress}%`
    : u.status === 'ready' ? `${t.up_ready} ${u.version}`
    : u.status === 'installing' ? t.up_installing
    : u.status === 'error' ? `${t.up_error} (${u.error})`
    : u.error === 'dev' ? t.up_dev
    : u.checkedAt ? `${t.up_latest} · ${t.up_checked} ${since}` : ''
  return (
    <div className="stack">
      {/* one line (Alex, 29 Oct: "set up a bit wrong"): the name and version with what the updater says, the button at the end */}
      <div className="panel update-panel">
        <div className="update-line">
          <div className="update-what">
            <div className="row"><div className="brand"><b>ROAR</b><i>MAIL</i></div>{u?.current && <span className="update-ver">{u.current}</span>}</div>
            <p className={`small ${u?.status === 'error' ? 'error' : u?.status === 'ready' ? 'ok-text' : 'muted'}`}>{line}</p>
          </div>
          {u?.store ? null : u?.status === 'ready'
            ? <button className="pill small primary update-btn" onClick={() => api.install()}>{t.up_restart}</button>
            : <button className="pill small update-btn" disabled={!api || u?.status === 'checking' || u?.status === 'downloading'} onClick={() => api.check()}>
                <Icon name="refresh" size={14} /> {t.up_check}</button>}
        </div>
        {u?.status === 'downloading' && <div className="update-bar"><i style={{ width: `${u.progress}%` }} /></div>}
      </div>
      {!u?.store && <Group note={t.up_how}>
        <Toggle label={t.up_auto} hint={t.up_autoHint} on={s.autoUpdate} set={(v) => set('autoUpdate', v)} />
      </Group>}
      <Group title={t.pg_keys}><Shortcuts /></Group>
      <Advanced replace={replace} />
      {/* Privacy Policy and Terms (Alex, 25 Oct): on the company site, opened in the browser */}
      <div className="row legal-links">
        {([['privacy', t.lg_privacy], ['terms', t.lg_terms]] as const).map(([at, label]) => (
          <button key={at} className="pill" onClick={() => window.roarmail.openExternal(`https://themadlions.com/legal/roarmail/${lang === 'el' ? '?lang=el' : ''}#${at}`)}>{label}</button>))}
      </div>
    </div>
  )
}

/** System > Advanced: the resets */
function Advanced({ replace }: { replace: (s: Settings) => void }) {
  const [note, setNote] = useState('')
  const mb = (n: number) => (n > 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.round(n / 1e6)} MB`)
  return (
    <>
      <Group title={t.ad_reset}>
        <Line label={t.ad_clearCache} hint={t.ad_clearCacheHint}>
          <button className="pill small" onClick={async () => setNote(`${t.ad_freed} ${mb(await window.roarmail.clearCache())}`)}>{t.ad_clear}</button>
        </Line>
        <Line label={t.ad_resetSettings} hint={t.ad_resetHint}>
          <button className="pill small ghost danger" onClick={async () => {
            if (!confirm(t.ad_resetQ)) return
            await window.roarmail.resetSettings()
            replace(await window.roarmail.settings()); setNote(t.ad_resetDone)
          }}>{t.ad_resetBtn}</button>
        </Line>
      </Group>
      {note && <p className="small ok-text">{note}</p>}
    </>
  )
}

const QUOTE_COLORS: [string, Key][] = [
  ['#6d5dfc', 'qc_purple'], ['#1fa3b8', 'qc_teal'], ['#3fae49', 'qc_green'], ['#2f7bff', 'qc_blue'],
  ['#e0413a', 'qc_red'], ['#f08a24', 'qc_orange'], ['#e5489b', 'qc_pink'], ['#8a8f98', 'qc_grey'],
]

/** Apple Mail's "Fonts & Colours": the list, messages and fixed width; quoted text coloured by level */
function Fonts({ s, set }: { s: Settings; set: Set }) {
  const [local, setLocal] = useState<string[] | null>(() => { const k = knownLocalFonts(); return k.length ? k : null })
  const [noLocal, setNoLocal] = useState(false)
  // the fonts installed on this computer (Cera GR and the rest), asked for when the person wants them
  const loadLocal = async () => {
    try {
      const q = (window as any).queryLocalFonts as undefined | (() => Promise<{ family: string }[]>)
      if (!q) throw new Error('none')
      const fams = [...new Set((await q()).map((f) => f.family))].sort((x, y) => x.localeCompare(y))
      if (!fams.length) throw new Error('none')
      setLocal(fams)
    } catch { setNoLocal(true) }
  }
  const picker = (k: 'listFont' | 'messageFont' | 'monoFont') => (
    <select value={s[k]} style={{ fontFamily: fontStack(s[k]) }} onChange={(e) => set(k, e.target.value)}>
      <optgroup label="RoarMail">
        {FONTS.map(([key, label, fam]) => <option key={key} value={key} style={{ fontFamily: fam }}>{label}</option>)}
      </optgroup>
      {(local || (s[k].startsWith('local:') ? [s[k].slice(6)] : [])).length > 0 && (
        <optgroup label={t.f_computer}>
          {(local || [s[k].slice(6)]).map((f) => <option key={f} value={`local:${f}`} style={{ fontFamily: `"${f}"` }}>{f}</option>)}
        </optgroup>
      )}
    </select>
  )
  const levels: ['quote1' | 'quote2' | 'quote3', Key][] = [['quote1', 'f_level1'], ['quote2', 'f_level2'], ['quote3', 'f_level3']]
  return (
    <div className="stack">
      <Group title={t.sec_fonts} note={local ? undefined : noLocal ? t.f_noComputer : undefined}>
        <Line label={t.f_list}>
          {picker('listFont')}
          <Choice value={s.listSize} onChange={(v) => set('listSize', v)} options={[12, 13, 14, 15, 16, 18].map((n) => [n, String(n)])} />
        </Line>
        <Line label={t.f_message}>
          {picker('messageFont')}
          <Choice value={s.textSize} onChange={(v) => set('textSize', v)} options={TEXT_SIZES.map((n, i) => [i, String(n)])} />
        </Line>
        <Line label={t.f_mono}>{picker('monoFont')}</Line>
        {/* the font mail you write is sent in (3 Nov 2026): the ones everyone has first, then this computer's */}
        <Line label={t.f_compose} hint={t.f_composeHint}>
          <select value={s.composeFont} style={{ fontFamily: mailFontStack(s.composeFont) || undefined }} onChange={(e) => set('composeFont', e.target.value)}>
            <option value="">{t.fm_default}</option>
            <optgroup label={t.fm_safe}>
              {SAFE_FONTS.map(([n, stack]) => <option key={n} value={`safe:${n}`} style={{ fontFamily: stack }}>{n}</option>)}
            </optgroup>
            {(local || (s.composeFont.startsWith('local:') ? [s.composeFont.slice(6)] : [])).length > 0 && (
              <optgroup label={t.fm_yours}>
                {(local || [s.composeFont.slice(6)]).map((f) => <option key={f} value={`local:${f}`} style={{ fontFamily: localStack(f) }}>{f}</option>)}
              </optgroup>
            )}
          </select>
        </Line>
        {!local && !noLocal && <Line label={<span className="muted">{t.f_computerHint}</span>}><button className="pill small" onClick={loadLocal}>{t.f_showComputer}</button></Line>}
        <Toggle label={t.darkRead} hint={t.darkReadHint} on={s.darkRead} set={(v) => set('darkRead', v)} />
        <Toggle label={t.f_plainMono} on={s.plainMono} set={(v) => set('plainMono', v)} />
      </Group>
      <Group title={t.sec_quotes}>
        <Toggle label={t.f_quoteColors} on={s.quoteColors} set={(v) => set('quoteColors', v)} />
        {s.quoteColors && (
          <div className="quote-set">
            <div className="quote-levels">
              {levels.map(([k, label]) => (
                <div className="row" key={k}>
                  <span className="muted small label-w">{t[label]}</span>
                  {QUOTE_COLORS.map(([hex, name]) => (
                    <button key={hex} aria-pressed={s[k] === hex} className={`swatch ${s[k] === hex ? 'on' : ''}`} title={t[name]} style={{ background: hex }} onClick={() => set(k, hex)} />
                  ))}
                </div>
              ))}
            </div>
            <div className="quote-preview" style={{ fontFamily: fontStack(s.messageFont) }}>
              <div style={{ borderColor: s.quote1, color: s.quote1 }}>{t.f_level1}
                <div style={{ borderColor: s.quote2, color: s.quote2 }}>{t.f_level2}
                  <div style={{ borderColor: s.quote3, color: s.quote3 }}>{t.f_level3}</div>
                </div>
              </div>
            </div>
          </div>
        )}
      </Group>
    </div>
  )
}

const ACCOUNT_PAGE = 'https://themadlions.com/account/'
const AI_KEYS = { claude: 'https://console.anthropic.com/settings/keys', openai: 'https://platform.openai.com/api-keys' }

/** the Roar Account (3 Nov 2026): one account for every Roar app; here its sign-in, the sync of RoarMail's setup and the AI */
function RoarAccountPage({ s, set }: { s: Settings; set: Set }) {
  const api = window.roarmail
  const [sync, setSync] = useState<SyncState | null>(null)
  const [ai, setAi] = useState<AiStatus | null>(null)
  const [key, setKey] = useState('')
  const [keyErr, setKeyErr] = useState('')
  useEffect(() => {
    const load = () => { api.syncState?.().then(setSync).catch(() => {}); api.aiStatus?.().then(setAi).catch(() => {}) }
    load()
    return api.on((e) => { if (e.type === 'roarSync' || e.type === 'roarme') load() })
  }, [])
  const ago = (at: number) => { const m = Math.round((Date.now() - at) / 60e3); return m < 1 ? t.ra_justNow : `${m} ${t.minutes}` }
  const own = s.aiProvider === 'claude' || s.aiProvider === 'openai' ? s.aiProvider : null
  const hasKey = own ? !!ai?.[own] : false
  return (
    <div className="stack">
      <p className="muted small">{t.ra_intro}</p>
      <RoarMeAccount />
      <Line label={<span className="muted">{t.ra_manage}</span>}>
        <button className="pill small" onClick={() => api.openExternal(ACCOUNT_PAGE)}>{t.ra_open}</button>
        <button className="pill small ghost" onClick={() => api.openExternal(`${ACCOUNT_PAGE}?signup`)}>{t.ra_create}</button>
      </Line>
      <Group title={t.ra_sync} note={t.ra_syncNote}>
        <Toggle label={t.ra_syncOn} hint={t.ra_syncHint} on={s.syncSetup} set={(v) => set('syncSetup', v)} />
        {s.syncSetup && (
          <Line label={<span className="muted">{!sync?.signedIn ? t.ra_signInFirst : sync.error ? `${t.ra_syncErr} ${sync.error}` : sync.at ? `${t.ra_synced} · ${ago(sync.at)}` : t.ra_syncing}</span>}>
            <button className="pill small" disabled={!sync?.signedIn} onClick={async () => setSync(await api.syncNow!())}>{t.ra_syncNow}</button>
          </Line>
        )}
        {!!sync?.added && <p className="muted small">{t.ra_added.replace('{n}', String(sync.added))}</p>}
      </Group>
      <CloudMail />
      <Group title={t.ra_ai} note={t.ra_aiNote}>
        <Line label={t.ra_aiWho}>
          <Choice value={s.aiProvider} onChange={(v) => { set('aiProvider', v); setKey(''); setKeyErr('') }}
            options={[['roar', t.ra_aiRoar], ['claude', t.ra_aiClaude], ['openai', t.ra_aiOpenai]]} />
        </Line>
        {s.aiProvider === 'roar' && <p className="muted small">{ai?.signedIn ? t.ra_aiRoarHint : t.ra_aiRoarSignIn}</p>}
        <Toggle label={t.ra_aiConsent} hint={t.ra_aiConsentHint} on={!!s.aiConsent} set={(v) => set('aiConsent', v)} />
        {own && (
          <Line label={hasKey ? t.ra_keySaved : t.ra_keyAdd} hint={t.ra_keyHint}>
            {hasKey
              ? <button className="pill small ghost danger" onClick={async () => setAi(await api.aiSetKey!(own, ''))}>{t.ra_keyRemove}</button>
              : <>
                <input type="password" value={key} placeholder={own === 'claude' ? 'sk-ant-…' : 'sk-…'} onChange={(e) => { setKey(e.target.value); setKeyErr('') }} />
                <button className="pill small primary" disabled={key.trim().length < 20} onClick={async () => {
                  if (own === 'claude' ? !/^sk-ant-/.test(key.trim()) : !/^sk-/.test(key.trim())) { setKeyErr(t.ra_keyWrong); return }
                  setAi(await api.aiSetKey!(own, key)); setKey('')
                }}>{t.save}</button>
                <button className="pill small ghost" onClick={() => api.openExternal(AI_KEYS[own])}>{t.ra_keyGet}</button>
              </>}
          </Line>
        )}
        {keyErr && <p className="error">{keyErr}</p>}
      </Group>
    </div>
  )
}

/** Mail on RoarMe (24 Nov 2026): each account can be sent to RoarMe, which then reads its mail through the cloud */
function CloudMail() {
  const api = window.roarmail
  const [st, setSt] = useState<CloudState | null>(null)
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState<Record<string, string>>({})
  const load = () => api.cloudState?.().then(setSt).catch(() => {})
  useEffect(() => { load(); return api.on((e) => { if (e.type === 'roarme') load() }) }, [])
  if (!api.cloudState || !st) return null
  const go = async (id: string, send: boolean) => {
    setBusy(id); setErr((x) => ({ ...x, [id]: '' }))
    try {
      const r = send ? await api.cloudSend!(id) : await api.cloudRemove!(id)
      if (!r.ok) setErr((x) => ({ ...x, [id]: r.error || '' }))
      await load()
    } catch (e) { setErr((x) => ({ ...x, [id]: String((e as Error)?.message || e).slice(0, 160) })) }
    finally { setBusy('') }
  }
  return (
    <Group title={t.cm_title} note={t.cm_note}>
      {!st.signedIn && <p className="muted small">{t.ra_signInFirst}</p>}
      {st.signedIn && st.accounts.map((a) => (
        <Line key={a.id} label={<span>{a.name}<br /><span className="muted small">{err[a.id] || (a.status === 'auth' ? t.cm_auth : a.on ? `${a.email} · ${t.cm_on}` : a.email)}</span></span>}>
          {busy === a.id ? <span className="muted small">{t.cm_sending}</span>
            : a.on ? <>
              {a.status === 'auth' && <button className="pill small primary" onClick={() => go(a.id, true)}>{t.cm_again}</button>}
              <button className="pill small ghost danger" onClick={() => go(a.id, false)}>{t.cm_remove}</button>
            </>
            : <button className="pill small primary" onClick={() => go(a.id, true)}>{t.cm_send}</button>}
        </Line>
      ))}
    </Group>
  )
}

/** Privacy: privacy mode first, then the single switches, the lock and blocked senders */
function Privacy({ s, set }: { s: Settings; set: Set }) {
  const [lock, setLock] = useState<LockState | null>(null)
  const [blocked, setBlocked] = useState<BlockItem[]>([])
  const [disk, setDisk] = useState('unknown')
  useEffect(() => {
    window.roarmail.diskLock?.().then(setDisk).catch(() => {})
    window.roarmail.lockState().then(setLock)
    window.roarmail.blockList().then(setBlocked)
  }, [])
  return (
    <div className="stack">
      <Group>
        <Toggle label={t.ad_privacy} hint={t.ad_privacyHint} on={s.privacyMode} set={(v) => set('privacyMode', v)} />
      </Group>
      <Group title={t.sec_trackers}>
        <Toggle label={t.pv_images} hint={t.pv_imagesHint} on={s.remoteImages && !s.privacyMode} disabled={s.privacyMode} set={(v) => set('remoteImages', v)} />
        <Toggle label={t.blockTrackersShort} hint={t.blockTrackers} on={s.blockTrackers || s.privacyMode} disabled={s.privacyMode} set={(v) => set('blockTrackers', v)} />
        <Toggle label={t.stripTrackingShort} hint={t.stripTracking} on={s.stripTracking || s.privacyMode} disabled={s.privacyMode} set={(v) => set('stripTracking', v)} />
      </Group>
      {disk !== 'unknown' && (
        <Group title={t.dl_title}>
          <Line label={disk === 'on' ? t.dl_on : t.dl_offShort} hint={disk === 'on' ? t.dl_onHint : t.dl_offHint}>
            {disk === 'off' && <button className="pill small" onClick={() => window.roarmail.openDiskLock()}>{t.dl_open}</button>}
          </Line>
        </Group>
      )}
      <Group title={t.sec_lock} note={lock && !lock.available ? t.lockUnavailable : undefined}>
        <Toggle label={t.appLock} disabled={!lock?.available} on={!!(s.lock && lock?.available)} set={(v) => set('lock', v)} />
        {lock?.available && s.lock && (
          <Line label={t.lockAfter}>
            <Choice value={s.lockAfter} onChange={(v) => set('lockAfter', v)} options={[0, 1, 5, 15, 60].map((n) => [n, n ? `${n} ${t.minutes}` : t.onlySleep])} />
            <button className="pill small" onClick={() => window.roarmail.lockNow()}>{t.lockNow}</button>
          </Line>
        )}
      </Group>
      {/* Block (2 Nov 2026): addresses, names from any address and whole domains, all to Junk; the shield's sure catches too */}
      <Group title={t.blockedSenders} note={!blocked.length ? t.noneBlocked : t.bl_note}>
        <Toggle label={t.bl_danger} hint={t.bl_dangerHint} on={s.junkDanger} set={(v) => set('junkDanger', v)} />
        <Toggle label={t.bl_share} hint={t.bl_shareHint} on={s.shareBlocks} set={(v) => set('shareBlocks', v)} />
        {blocked.map((b) => (
          <Line key={`${b.kind}:${b.value}`} label={<span className="ellipsis">{b.kind === 'domain' ? `@${b.label}` : b.label}{b.kind !== 'email' && <span className="muted"> · {b.kind === 'name' ? t.bl_kindName : b.kind === 'brand' ? t.bl_kindBrand : t.bl_kindDomain}</span>}</span>}>
            <button className="pill small ghost" onClick={async () => { await window.roarmail.unblock({ kind: b.kind, value: b.value }); setBlocked(blocked.filter((x) => x !== b)) }}>{t.unblock}</button>
          </Line>
        ))}
      </Group>
    </div>
  )
}

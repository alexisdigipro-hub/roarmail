// RoarMail's main process: the window, the mail engine and the IPC door the screens use.
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeImage, nativeTheme, Notification, powerMonitor, shell, systemPreferences, Tray } from 'electron'
import fs from 'fs'
import { execFile, execFileSync } from 'child_process'
import { pathToFileURL } from 'url'
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'crypto'
import os from 'os'
import path from 'path'
import { openStore } from './store'
import { hasSafety, restoreSafety, saveSafety, setAside } from './safety'
import { Reader } from './readClient'
import { MailService, setMailProbe } from './mail'
import { autodetect } from './autodetect'
import { readCsv, readVcf } from './contacts'
import { RoarMe } from './roarme'
import { RoarAccount } from './account'
import type { LockState, MailEvent, MenuItem, MessageRow, NewMailSound, RoarTransferFile } from '../shared/api'
// eslint-disable-next-line @typescript-eslint/no-var-requires
const updater = require('./updater.js')

if (!app.requestSingleInstanceLock()) app.quit()

let win: BrowserWindow | null = null
let quitting = false
let pendingMailto: string | null = null
let pendingLink: string | null = null
let openLink: (url: string) => void = (url) => { pendingLink = url }
let shownOnce = false
let locked = false
let tray: Tray | null = null
let roarAccount: RoarAccount | null = null
const menuIcons = new Map<string, Electron.NativeImage>()
let background = false // keep running in the menu bar / tray when the window closes

// App lock (Touch ID on a Mac). While locked the main process answers nothing but these, so a locked
// window cannot read mail even through its developer tools.
const OPEN_WHEN_LOCKED = new Set(['mail:platform', 'mail:lockState', 'mail:unlock', 'mail:settings'])
const lockAvailable = () => process.platform === 'darwin' && systemPreferences.canPromptTouchID()
function handle(channel: string, fn: (e: Electron.IpcMainInvokeEvent, ...args: any[]) => unknown) {
  ipcMain.handle(channel, (e, ...args) => {
    if (locked && !OPEN_WHEN_LOCKED.has(channel)) throw new Error('locked')
    return fn(e, ...args)
  })
}

const emitNow = (e: MailEvent) => { BrowserWindow.getAllWindows().forEach((w) => { try { if (!w.isDestroyed()) w.webContents.send('mail:event', e) } catch { /* closing */ } }) }
/**
 * "the list changed" and "the counts changed" for an account go to the windows at most every 400 ms (0.38.0): a sync of
 * nine accounts sent them many times a second, and each made the window read the list and the counts again. The first
 * one goes at once (a delete or an archive answers immediately), the ones that follow within the gap become one.
 */
const GAP = 400
const lastSent = new Map<string, number>()
const held = new Map<string, MailEvent>()
const emit = (e: MailEvent) => {
  if (e.type !== 'messages' && e.type !== 'folders') return emitNow(e)
  const k = `${e.type}|${e.accountId}`
  if (held.has(k)) return
  const since = Date.now() - (lastSent.get(k) ?? 0)
  if (since >= GAP) { lastSent.set(k, Date.now()); return emitNow(e) }
  held.set(k, e)
  setTimeout(() => { held.delete(k); lastSent.set(k, Date.now()); emitNow(e) }, GAP - since)
}
/** the window that asked: the main one or a message being written */
const senderWin = (e: Electron.IpcMainInvokeEvent) => BrowserWindow.fromWebContents(e.sender) || win

/*
 * A new message in a window of its own (Alex, 3 Nov 2026: "I move the new message and the whole RoarMail moves").
 * Each one is a real window that moves, sizes and sits apart from the main one; the screens load as #compose=<id> and
 * ask for what to start from (composeSeed). Closing it the system's way asks the page first, so the draft is kept.
 */
const composeSeeds = new Map<string, unknown>()
const composeWins = new Set<BrowserWindow>()
const COMPOSE_FILE = () => path.join(app.getPath('userData'), 'compose.json')
/*
 * Settings, Files, Contacts and Statistics in windows of their own too (Alex, 3 Nov 2026: "everything that pops up is
 * stuck to the background; unstick them all"): one window of each, moved and sized freely, its size remembered; what
 * they ask of the main window (show someone's mail, add an account) goes to it as a panelAction event.
 */
const PANEL_SIZE: Record<string, { width: number; height: number }> = {
  settings: { width: 1000, height: 740 }, files: { width: 1180, height: 800 }, contacts: { width: 1180, height: 800 }, stats: { width: 920, height: 720 },
}
const panelWins = new Map<string, BrowserWindow>()
const PANEL_FILE = () => path.join(app.getPath('userData'), 'panels.json')
function openPanelWindow(kind: string, seed: unknown) {
  if (!PANEL_SIZE[kind]) return
  const open = panelWins.get(kind)
  if (open && !open.isDestroyed()) {
    // already open: it comes forward, and a new starting point (a rule, a contact) is handed to it
    if (seed) open.webContents.send('mail:event', { type: 'panelSeed', seed })
    if (open.isMinimized()) open.restore()
    open.show(); open.focus()
    return
  }
  const id = randomBytes(8).toString('hex')
  composeSeeds.set(id, seed ?? null)
  let size = PANEL_SIZE[kind]
  try { const b = JSON.parse(fs.readFileSync(PANEL_FILE(), 'utf8'))[kind]; if (b?.width >= 600 && b?.height >= 440) size = { width: b.width, height: b.height } } catch { /* the default */ }
  const at = win && !win.isDestroyed() ? (() => { const b = win.getBounds(); return { x: Math.round(b.x + (b.width - size.width) / 2), y: Math.round(b.y + Math.max(30, (b.height - size.height) / 2)) } })() : {}
  const mac = process.platform === 'darwin'
  const w = new BrowserWindow({
    ...size, ...at, minWidth: 600, minHeight: 440, show: false, title: 'RoarMail',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1b1e23' : '#eceef1',
    ...(mac
      ? { titleBarStyle: 'hidden' as const, trafficLightPosition: { x: 16, y: 14 } }
      : { titleBarStyle: 'hidden' as const, titleBarOverlay: nativeTheme.shouldUseDarkColors ? { color: '#1b1e23', symbolColor: '#eef0f3', height: 36 } : { color: '#eceef1', symbolColor: '#1b1f25', height: 36 } }),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: true },
  })
  panelWins.set(kind, w)
  const page = pathToFileURL(SCREENS()).href
  w.loadURL(`${page}#panel=${kind}&id=${id}`).catch(() => {})
  // it fades in as it opens (Alex, 4 Dec 2026: "animation when it comes and when it goes")
  w.once('ready-to-show', () => { w.setOpacity(0); w.show(); fadeWin(w, 1, 170) })
  w.webContents.setWindowOpenHandler(({ url }) => { openSafe(url); return { action: 'deny' } })
  w.webContents.on('will-frame-navigate', (e) => { if (!e.isMainFrame && !/^about:(srcdoc|blank)/.test(e.url)) e.preventDefault() })
  w.webContents.on('will-navigate', (e, url) => { if (url.split('#')[0] !== page) { e.preventDefault(); if (!url.startsWith('file:')) openSafe(url) } })
  editMenu(w)
  w.on('resized', () => {
    try {
      if (w.isDestroyed() || w.isMaximized() || w.isFullScreen()) return
      let all: Record<string, unknown> = {}
      try { all = JSON.parse(fs.readFileSync(PANEL_FILE(), 'utf8')) } catch { /* first */ }
      const b = w.getBounds(); all[kind] = { width: b.width, height: b.height }
      fs.writeFileSync(PANEL_FILE(), JSON.stringify(all))
    } catch { /* next time */ }
  })
  w.on('closed', () => { if (panelWins.get(kind) === w) panelWins.delete(kind); composeSeeds.delete(id) })
}

/** a window's opacity moved to `to` over `ms`, in small steps; then `done` (a closed window simply stops) */
function fadeWin(w: BrowserWindow, to: number, ms: number, done?: () => void) {
  const from = w.isDestroyed() ? to : w.getOpacity()
  const t0 = Date.now()
  const step = () => {
    if (w.isDestroyed()) return
    const k = Math.min(1, (Date.now() - t0) / ms)
    w.setOpacity(from + (to - from) * (1 - Math.pow(1 - k, 3)))
    if (k < 1) setTimeout(step, 16); else done?.()
  }
  step()
}

function openComposeWindow(seed: unknown) {
  const id = randomBytes(8).toString('hex')
  composeSeeds.set(id, seed)
  let size = { width: 820, height: 720 }
  try { const b = JSON.parse(fs.readFileSync(COMPOSE_FILE(), 'utf8')); if (b.width >= 560 && b.height >= 420) size = { width: b.width, height: b.height } } catch { /* the default */ }
  // a little down and right of the last one, so several do not sit exactly on top of each other
  const base = [...composeWins].pop() || win
  const at = base && !base.isDestroyed() ? (() => { const b = base.getBounds(); return base === win
    ? { x: Math.round(b.x + (b.width - size.width) / 2), y: Math.round(b.y + Math.max(40, (b.height - size.height) / 2)) }
    : { x: b.x + 28, y: b.y + 28 } })() : {}
  const mac = process.platform === 'darwin'
  const w = new BrowserWindow({
    ...size, ...at, minWidth: 560, minHeight: 420, show: false, title: 'New Message',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1b1e23' : '#eceef1',
    ...(mac
      ? { titleBarStyle: 'hidden' as const, trafficLightPosition: { x: 16, y: 16 } }
      : { titleBarStyle: 'hidden' as const, titleBarOverlay: nativeTheme.shouldUseDarkColors ? { color: '#1b1e23', symbolColor: '#eef0f3', height: 44 } : { color: '#eceef1', symbolColor: '#1b1f25', height: 44 } }),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: true },
  })
  composeWins.add(w)
  const page = pathToFileURL(SCREENS()).href
  w.loadURL(`${page}#compose=${id}`).catch(() => {})
  w.once('ready-to-show', () => w.show())
  w.webContents.setWindowOpenHandler(({ url }) => { openSafe(url); return { action: 'deny' } })
  w.webContents.on('will-frame-navigate', (e) => { if (!e.isMainFrame && !/^about:(srcdoc|blank)/.test(e.url)) e.preventDefault() })
  w.webContents.on('will-navigate', (e, url) => { if (url.split('#')[0] !== page) { e.preventDefault(); if (!url.startsWith('file:')) openSafe(url) } })
  editMenu(w)
  let closing = false
  w.on('close', (e) => {
    if (closing || quitting) return
    // the page saves the draft (or asks), then closes itself through mail:composeClose
    e.preventDefault()
    w.webContents.send('mail:event', { type: 'composeCloseAsk' })
  })
  ;(w as any).__allowClose = () => { closing = true }
  const keep = () => { try { if (!w.isDestroyed() && !w.isMaximized() && !w.isFullScreen()) { const b = w.getBounds(); fs.writeFileSync(COMPOSE_FILE(), JSON.stringify({ width: b.width, height: b.height })) } } catch { /* next time */ } }
  w.on('resized', keep)
  w.on('closed', () => { composeWins.delete(w); composeSeeds.delete(id) })
}

function show() {
  // the Dock or a second launch can ask before Electron is ready ("Cannot create BrowserWindow before app is
  // ready", 0.19.5): then the window that whenReady opens is the answer
  if (!app.isReady()) return
  if (!win) return createWindow()
  // coming back from the Dock or the menu bar it fades in and its inside settles (Alex, 12 Dec 2026: "an effect as it comes up")
  const hidden = !win.isVisible() || win.isMinimized()
  if (win.isMinimized()) win.restore()
  if (hidden && !win.isVisible()) { win.setOpacity(0); win.show(); fadeWin(win, 1, 260) } else win.show()
  win.focus()
  if (hidden) win.webContents.send('mail:event', { type: 'appear' })
}

// the window opens where and as big as it was left (Alex, 29 Oct: "keep the size I made it, every time"), kept in
// window.json in the app's data folder; a place no longer on any screen falls back to the screen's middle
const WIN_FILE = () => path.join(app.getPath('userData'), 'window.json')
function savedBounds(): { x?: number; y?: number; width: number; height: number; maximized?: boolean } {
  const fallback = { width: 1360, height: 860 }
  try {
    const b = JSON.parse(fs.readFileSync(WIN_FILE(), 'utf8'))
    if (!(b.width >= 900 && b.height >= 560)) return fallback
    const { screen } = require('electron')
    const onScreen = typeof b.x === 'number' && screen.getAllDisplays().some((d: Electron.Display) => {
      const a = d.workArea
      return b.x < a.x + a.width - 80 && b.x + b.width > a.x + 80 && b.y >= a.y - 20 && b.y < a.y + a.height - 60
    })
    return onScreen ? b : { width: b.width, height: b.height, maximized: b.maximized }
  } catch { return fallback }
}
function keepBounds(w: BrowserWindow) {
  let t: ReturnType<typeof setTimeout> | undefined
  const save = () => {
    clearTimeout(t)
    t = setTimeout(() => {
      if (w.isDestroyed() || w.isFullScreen() || w.isMinimized()) return
      const maximized = w.isMaximized()
      const b = maximized ? w.getNormalBounds() : w.getBounds()
      try { fs.writeFileSync(WIN_FILE(), JSON.stringify({ ...b, maximized })) } catch { /* the next move tries again */ }
    }, 400)
  }
  w.on('resize', save); w.on('move', save); w.on('maximize', save); w.on('unmaximize', save); w.on('close', save)
}

/*
 * The window never stays blank (Alex, 1 Nov 2026: "a person who sees this will not know to download it, and will give
 * up"). The screens are checked 15 s after they load: if nothing is on them (or they failed to load, or stopped), the
 * cache is cleared and they load once more; if that fails too, a page of RoarMail's own says so, looks for a newer
 * version at once and restarts into it as soon as it is downloaded, with Try again and Download buttons. Start-up
 * errors of the mail engine lead to the same page.
 */
let rescueTries = 0
let rescuing = false
/** the mail engine could not open its database: only then does the rescue page offer Repair */
let broken = false
const SCREENS = () => path.join(__dirname, 'renderer', 'index.html')
function watchScreens(w: BrowserWindow) {
  let timer: ReturnType<typeof setTimeout> | undefined
  const onRescuePage = () => w.webContents.getURL().startsWith('data:')
  w.webContents.on('did-finish-load', () => {
    clearTimeout(timer)
    if (onRescuePage()) return
    timer = setTimeout(async () => {
      if (w.isDestroyed() || onRescuePage()) return
      const ok = await w.webContents.executeJavaScript(`!!(document.getElementById('root') && document.getElementById('root').firstElementChild)`).catch(() => false)
      if (ok) rescueTries = 0
      else recoverScreens(w, 'The window stayed empty.')
    }, 15e3)
  })
  // -3 is a load that was replaced by another one, not a failure
  w.webContents.on('did-fail-load', (_e, code, desc, _url, isMain) => { if (isMain && code !== -3 && !onRescuePage()) recoverScreens(w, `The screens did not load (${desc}).`) })
  w.webContents.on('render-process-gone', (_e, d) => { if (!quitting && d.reason !== 'clean-exit') recoverScreens(w, `The screens stopped (${d.reason}).`) })
}
async function recoverScreens(w: BrowserWindow, why: string) {
  if (w.isDestroyed() || quitting) return
  rescueTries++
  if (rescueTries === 1) {
    await w.webContents.session.clearCache().catch(() => {})
    await w.webContents.session.clearCodeCaches({}).catch(() => {})
    w.loadFile(SCREENS()).catch(() => {})
    return
  }
  showRescue(w, why)
}
function showRescue(w: BrowserWindow, why: string) {
  if (w.isDestroyed()) return
  rescuing = true
  w.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(rescueHtml(why))}`).catch(() => {})
  w.show()
  updater.check().catch(() => {})
}
ipcMain.on('mail:rescue', async (_e, what: string) => {
  if (what === 'retry' && win && !win.isDestroyed()) {
    rescuing = false
    rescueTries = 1 // one more failure goes straight back to this page
    await win.webContents.session.clearCache().catch(() => {})
    await win.webContents.session.clearCodeCaches({}).catch(() => {})
    win.loadFile(SCREENS()).catch(() => {})
  } else if (what === 'download') shell.openExternal('https://themadlions.com/lab/roarmail/').catch(() => {})
  else if (what === 'quit') { quitting = true; app.quit() }
  // the database could not be opened: it is set aside, and RoarMail starts again with the safety copy in a new one
  else if (what === 'repair' && broken) {
    try { setAside(app.getPath('userData')) } catch (e) { console.error('repair', e); return }
    quitting = true; app.relaunch(); app.exit(0)
  }
})
function rescueHtml(why: string) {
  const el = app.getLocale().toLowerCase().startsWith('el')
  const esc = (x: string) => x.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!))
  const T = el
    ? { title: 'Το RoarMail δεν άνοιξε σωστά', body: 'Ψάχνουμε τώρα νεότερη έκδοση. Μόλις κατέβει, το RoarMail ξεκινά ξανά μόνο του. Τα mail και οι λογαριασμοί σου είναι ασφαλή σε αυτόν τον υπολογιστή.', retry: 'Δοκίμασε ξανά', download: 'Κατέβασε την τελευταία έκδοση', checking: 'Ψάχνω νεότερη έκδοση…', downloading: 'Κατεβάζω το RoarMail', ready: 'Έτοιμο. Το RoarMail ξεκινά ξανά…', none: 'Δεν υπάρχει ακόμα νεότερη έκδοση. Πάτα Κατέβασε για να το εγκαταστήσεις ξανά.', error: 'Δεν βρέθηκε ενημέρωση. Πάτα Κατέβασε.', repair: 'Επιδιόρθωση', broken: hasSafety(app.getPath('userData')) ? 'Το αρχείο με τα mail σου χάλασε. Η Επιδιόρθωση φτιάχνει καινούριο: λογαριασμοί, ρυθμίσεις και πρόχειρα μένουν, και τα mail κατεβαίνουν ξανά από τον server.' : 'Το αρχείο με τα mail σου χάλασε. Η Επιδιόρθωση φτιάχνει καινούριο: θα προσθέσεις ξανά τους λογαριασμούς σου και τα mail κατεβαίνουν από τον server.' }
    : { title: 'RoarMail did not open properly', body: 'Looking for a newer version now. As soon as it is downloaded, RoarMail starts again by itself. Your mail and accounts are safe on this computer.', retry: 'Try again', download: 'Download the latest version', checking: 'Looking for a newer version…', downloading: 'Downloading RoarMail', ready: 'Ready. RoarMail is starting again…', none: 'No newer version yet. Press Download to install it again.', error: 'No update found. Press Download.', repair: 'Repair', broken: hasSafety(app.getPath('userData')) ? 'The file your mail is kept in is damaged. Repair makes a new one: your accounts, settings and drafts stay, and the mail is fetched again from the server.' : 'The file your mail is kept in is damaged. Repair makes a new one: you add your accounts again and the mail is fetched from the server.' }
  const dark = nativeTheme.shouldUseDarkColors
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'">
<title>RoarMail</title><style>
html,body{margin:0;height:100%;font:15px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:${dark ? '#1b1e23' : '#eceef1'};color:${dark ? '#eef0f3' : '#1b1f25'};-webkit-app-region:drag}
main{height:100%;display:grid;place-items:center;padding:24px;box-sizing:border-box}
.card{max-width:460px;text-align:center;padding:36px 32px;border-radius:12px;background:${dark ? 'rgba(255,255,255,.05)' : 'rgba(255,255,255,.75)'};border:1px solid ${dark ? 'rgba(255,255,255,.08)' : 'rgba(0,0,0,.06)'};-webkit-app-region:no-drag}
.mark{font-size:30px;letter-spacing:.04em;margin-bottom:14px}.mark b{font-weight:300}.mark i{font-style:normal;font-weight:700;color:#d40000}
h1{font-size:19px;margin:0 0 8px}p{margin:0 0 18px;opacity:.8}#st{font-size:13px;opacity:.75;min-height:20px;margin-bottom:18px}
.row{display:flex;gap:10px;justify-content:center;flex-wrap:wrap}
button{font:inherit;font-size:14px;border:0;border-radius:999px;padding:9px 18px;cursor:pointer;background:${dark ? 'rgba(255,255,255,.1)' : 'rgba(0,0,0,.06)'};color:inherit}
button.main{background:#d40000;color:#fff;box-shadow:0 0 18px rgba(212,0,0,.35)}button:hover{filter:brightness(1.1)}
small{display:block;margin-top:18px;font-size:11px;opacity:.45}
</style></head><body><main><div class="card">
<div class="mark"><b>ROAR</b><i>MAIL</i></div><h1>${T.title}</h1><p>${broken ? T.broken : T.body}</p><div id="st">${T.checking}</div>
<div class="row">${broken ? `<button class="main" id="fix">${T.repair}</button>` : ''}<button class="${broken ? '' : 'main'}" id="dl">${T.download}</button><button id="again">${T.retry}</button></div>
<small>${esc(why)} · ${esc(app.getVersion())}</small></div></main>
<script>
const T = ${JSON.stringify(T)}, r = window.roarmail, st = document.getElementById('st')
document.getElementById('dl').onclick = () => r && r.rescue ? r.rescue('download') : window.open('https://themadlions.com/lab/roarmail/')
const fix = document.getElementById('fix'); if (fix) fix.onclick = () => { fix.disabled = true; r && r.rescue && r.rescue('repair') }
document.getElementById('again').onclick = () => r && r.rescue && r.rescue('retry')
const show = (s) => {
  if (!s) return
  if (s.status === 'checking') st.textContent = T.checking
  else if (s.status === 'downloading') st.textContent = T.downloading + ' ' + (s.version || '') + ' · ' + (s.progress || 0) + '%'
  else if (s.status === 'ready' || s.status === 'installing') st.textContent = T.ready
  else if (s.status === 'error') st.textContent = T.error
  else if (s.checkedAt) st.textContent = T.none
}
if (r && r.update) { r.update.on(show); r.update.state().then(show).catch(() => {}) }
</script></body></html>`
}

function createWindow() {
  const mac = process.platform === 'darwin'
  const { maximized: keptMax, ...kept } = savedBounds()
  win = new BrowserWindow({
    ...kept, minWidth: 900, minHeight: 560, show: false,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1b1e23' : '#eceef1',
    title: 'RoarMail',
    ...(mac
      ? { titleBarStyle: 'hidden' as const, trafficLightPosition: { x: 20, y: 13 } } // in the 40px strip above the columns (styles.css, --mac-top)
      : { titleBarStyle: 'hidden' as const, titleBarOverlay: nativeTheme.shouldUseDarkColors ? { color: '#1b1e23', symbolColor: '#eef0f3', height: 40 } : { color: '#eceef1', symbolColor: '#1b1f25', height: 40 } }),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: true,
      v8CacheOptions: 'bypassHeatCheck', // the screens' code is kept compiled, so the window opens faster
    },
  })
  if (keptMax) win.maximize()
  keepBounds(win)
  watchScreens(win)
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'))
  // opened at login: stay in the menu bar until asked
  // (a Mac login item gets no arguments: a start in the first two minutes after the computer starts counts as one)
  const hidden = process.argv.includes('--hidden') || (process.platform === 'darwin' && app.getLoginItemSettings().openAtLogin && os.uptime() < 120)
  win.once('ready-to-show', () => { if (!hidden || shownOnce) win?.show(); shownOnce = true })
  // nothing ever navigates the app window; links go to the system browser
  win.webContents.setWindowOpenHandler(({ url }) => { openSafe(url); return { action: 'deny' } })
  // only RoarMail's own page: a file dropped on the window (an .html from a mail) must not take it over
  const home = pathToFileURL(path.join(__dirname, 'renderer', 'index.html')).href
  win.webContents.on('will-frame-navigate', (e) => { if (!e.isMainFrame && !/^about:(srcdoc|blank)/.test(e.url)) e.preventDefault() })
  win.webContents.on('will-navigate', (e, url) => { if (url.split('#')[0] !== home) { e.preventDefault(); if (!url.startsWith('file:')) openSafe(url) } })
  const allowed = new Set(['clipboard-sanitized-write', 'fullscreen', 'local-fonts'])
  win.webContents.session.setPermissionRequestHandler((_w, p, cb) => cb(allowed.has(p)))
  win.webContents.session.setPermissionCheckHandler((_w, p) => allowed.has(p))
  editMenu(win)
  win.on('close', (e) => {
    if ((process.platform === 'darwin' || background) && !quitting) {
      e.preventDefault()
      // it fades away as it goes to the Dock
      const w = win
      if (w && w.isVisible()) fadeWin(w, 0, 160, () => { if (!w.isDestroyed()) { w.hide(); w.setOpacity(1) } }); else w?.hide()
    }
  })
  win.on('closed', () => { win = null })
  // full screen hides the Mac buttons, so the page drops the strip they sit in
  const fullscreen = (on: boolean) => win?.webContents.executeJavaScript(`document.documentElement.classList.toggle('fullscreen', ${on})`).catch(() => {})
  win.on('enter-full-screen', () => { fullscreen(true); reflow() })
  win.on('leave-full-screen', () => { fullscreen(false); reflow() })
  // the window grows or shrinks: the columns settle into their new size with a short spring (Alex, 29 Oct)
  const reflow = () => win?.webContents.executeJavaScript(`(() => { const r = document.documentElement; r.classList.remove('rm-reflow'); void r.offsetWidth;
    r.classList.add('rm-reflow'); clearTimeout(window.__rmReflow); window.__rmReflow = setTimeout(() => r.classList.remove('rm-reflow'), 700) })()`).catch(() => {})
  win.on('maximize', reflow); win.on('unmaximize', reflow); win.on('resized', reflow)
  win.webContents.on('did-finish-load', () => {
    if (pendingMailto) { emit(mailtoEvent(pendingMailto)); pendingMailto = null }
  })
}

/**
 * A file from a mail carries the system's "downloaded from the internet" mark (security review 29 Oct 2026), so
 * Gatekeeper on a Mac, and SmartScreen and Office's Protected View on Windows, still check it before it runs.
 */
// opened straight from a mail only when the type cannot run anything (security review 1 Nov 2026: a list of bad types
// always misses one, .msc, .chm, .one, .library-ms...); macro Office files, archives and the rest are shown in their folder
const SAFE_OPEN = /\.(pdf|png|jpe?g|gif|webp|heic|heif|tiff?|bmp|txt|rtf|csv|ics|vcf|docx|xlsx|pptx|pages|numbers|key|odt|ods|odp|mp3|m4a|wav|aiff?|flac|ogg|mp4|m4v|mov|avi|mkv|webm|fdx|fountain|fadein|srt|vtt|json|md|eml)$/i
let picked = '' // the last folder chosen in the folder picker
function markDownloaded(file: string) {
  try {
    if (process.platform === 'win32') fs.writeFileSync(`${file}:Zone.Identifier`, '[ZoneTransfer]\r\nZoneId=3\r\n')
    else if (process.platform === 'darwin' && !process.mas) execFileSync('xattr', ['-w', 'com.apple.quarantine', `0081;${Math.floor(Date.now() / 1000).toString(16)};RoarMail;`, file])
  } catch { /* a disk that keeps no such marks */ }
}

function openSafe(url: string) {
  if (/^roarmail:/i.test(url)) openLink(url)
  else if (/^(https?:|mailto:)/i.test(url)) shell.openExternal(url, { activate: !linksInBackground() })
  else if (/^tel:[\d+]+$/i.test(url)) shell.openExternal(url)
}
// Settings > General > Open links in the background (Mac): set once the settings are read
let linksInBackground = () => false

function mailtoEvent(url: string): MailEvent {
  try {
    const u = new URL(url)
    return { type: 'compose', to: decodeURIComponent(u.pathname), subject: u.searchParams.get('subject') || undefined, body: u.searchParams.get('body') || undefined }
  } catch { return { type: 'compose', to: '' } } // a broken mailto: link opens an empty message instead of stopping the app
}

function handleMailto(url: string) {
  if (!url?.toLowerCase().startsWith('mailto:')) return
  if (win && !win.webContents.isLoading()) { emit(mailtoEvent(url)); show() } else pendingMailto = url
}

// roarmail://message/<id>?mid=<Message-ID> (Oct 2026): a RoarMe task made from an email links back to it
const isLink = (a: string) => /^roarmail:/i.test(a)
app.on('open-url', (e, url) => { e.preventDefault(); if (isLink(url)) openLink(url); else handleMailto(url) })
app.on('second-instance', (_e, argv) => {
  const m = argv.find((a) => a.startsWith('mailto:'))
  if (m) handleMailto(m)
  const l = argv.find(isLink)
  if (l) openLink(l)
  show()
})
if (process.defaultApp) { if (process.argv.length >= 2) app.setAsDefaultProtocolClient('roarmail', process.execPath, [path.resolve(process.argv[1])]) }
else app.setAsDefaultProtocolClient('roarmail')
app.on('activate', () => show())
app.on('before-quit', () => { quitting = true })
// what was written to the temp folder to open or print goes when RoarMail quits (service, 2 Dec 2026)
app.on('will-quit', () => {
  try {
    for (const f of fs.readdirSync(os.tmpdir())) if (/^roarmail-(print-)?[A-Za-z0-9]{6}$/.test(f)) { try { fs.rmSync(path.join(os.tmpdir(), f), { recursive: true, force: true }) } catch { /* in use */ } }
  } catch { /* no temp folder */ }
})

// a Mac slows an app whose window is covered (App Nap), and new mail then waits until it is looked at (26 Dec 2026).
// macOS reads this as an app starts, so it counts from the next start on; the Mac itself still sleeps as always
if (process.platform === 'darwin') { try { systemPreferences.setUserDefault('NSAppSleepDisabled', 'boolean', true) } catch { /* not allowed here */ } }

app.whenReady().then(() => {
  app.setName('RoarMail')
  // updates come first, so even a copy whose mail engine cannot start can still update itself (1 Nov 2026);
  // on the rescue page a downloaded update installs at once
  updater.start(ipcMain, () => { quitting = true }, (s: { status: string }) => { if (rescuing && s.status === 'ready') updater.restart(() => { quitting = true }) })
  const startMailto = process.argv.find((a) => a.toLowerCase().startsWith('mailto:'))
  if (startMailto) pendingMailto = startMailto
  const startLink = process.argv.find(isLink)
  if (startLink) pendingLink = startLink
  const db = openStore()
  // after Repair: accounts, settings and drafts from the safety copy into the new database (safety.ts); then the copy is
  // kept up to date, a moment after mail is scheduled or saved, every quarter of an hour, and at quit
  try { restoreSafety(db, app.getPath('userData')) } catch (e) { console.error('safety copy', e) }
  const keepSafe = () => { try { saveSafety(db, app.getPath('userData')) } catch { /* next time */ } }
  setInterval(keepSafe, 15 * 60e3); setTimeout(keepSafe, 60e3)
  app.on('will-quit', keepSafe)

  // the email a roarmail:// link names: by RoarMail's own id on this computer, else by its Message-ID (another computer)
  openLink = (url: string) => {
    let u: URL
    try { u = new URL(url) } catch { return }
    if (u.protocol !== 'roarmail:' || u.hostname !== 'message') return
    const id = decodeURIComponent(u.pathname.replace(/^\//, ''))
    const mid = u.searchParams.get('mid') || ''
    const row = (db.prepare('select id, thread_id, subject from messages where id = ?').get(id)
      || (mid ? db.prepare('select id, thread_id, subject from messages where message_id = ? order by date desc limit 1').get(mid) : undefined)) as { id: string; thread_id: string | null; subject: string } | undefined
    show()
    if (!row) return
    // it may be in any folder: the screen finds it by its subject
    const ev: MailEvent = { type: 'open', messageId: row.thread_id || row.id, subject: row.subject || '' }
    if (win && !win.webContents.isLoading()) emit(ev)
    else win?.webContents.once('did-finish-load', () => setTimeout(() => emit(ev), 300))
  }

  // Settings > General: who notifies, and which sound plays (RoarMail's own sounds play in the window, even when it is in front)
  const known = db.prepare('select 1 from contacts where email = ? and use_count > 0')
  // Settings > General > Reply in notifications (Mac): the answer goes out like any reply, through the outbox
  const quickReply = async (id: string, text: string) => {
    try {
      const m = await mail.message(id)
      const esc = text.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]!))
      mail.send({
        accountId: m.accountId, to: m.replyTo || (m.fromName ? `${m.fromName.replace(/[",]/g, '')} <${m.fromEmail}>` : m.fromEmail),
        subject: /^re:/i.test(m.subject) ? m.subject : `Re: ${m.subject}`, html: esc.replace(/\n/g, '<br>'), text,
        inReplyTo: m.messageId, references: [m.references, m.messageId].filter(Boolean).join(' ') || undefined, replyToMessageId: m.id,
      })
    } catch { /* the message is gone: nothing to answer */ }
  }
  const notify = (accountId: string, all: MessageRow[]) => {
    const s = mail.settings()
    const rows = s.notifyFor === 'none' ? [] : s.notifyFor === 'known' ? all.filter((r) => known.get(r.fromEmail.toLowerCase())) : all
    if (!rows.length) return
    const own = s.newMailSound !== 'system' && s.newMailSound !== 'none'
    if (own) emit({ type: 'sound', sound: s.newMailSound as NewMailSound })
    if (!Notification.isSupported() || win?.isFocused()) return
    const silent = s.newMailSound !== 'system'
    const list = rows.slice(0, 3)
    for (const r of list) {
      const n = locked
        ? new Notification({ title: 'RoarMail', body: '✉︎', silent })
        : new Notification({ title: r.fromName || r.fromEmail, body: r.subject || '(no subject)', silent, hasReply: s.notifyReply && process.platform === 'darwin' })
      n.on('reply', (_e, text) => { if (text.trim()) quickReply(r.id, text) })
      n.on('click', () => { show(); emit({ type: 'open', messageId: r.threadId || r.id }) })
      n.show()
    }
    if (rows.length > list.length) new Notification({ title: 'RoarMail', body: `+${rows.length - list.length}`, silent: true }).show()
  }

  const mail = new MailService(db, emit, notify)
  // the long reads in a process of their own (reader.ts)
  const reads = new Reader(path.join(__dirname, 'reader.js'), db.name, () => mail.version())
  app.on('will-quit', () => reads.stop())
  menuLanguage = () => mail.settings().language

  // Settings > General > Appearance: the whole app (and the system's own controls) follow it
  const applyAppearance = (v: string) => {
    nativeTheme.themeSource = v === 'dark' || v === 'light' ? v : 'system'
    if (process.platform === 'win32') {
      const dark = nativeTheme.shouldUseDarkColors
      win?.setTitleBarOverlay?.({ color: dark ? '#1b1e23' : '#eceef1', symbolColor: dark ? '#eef0f3' : '#1b1f25', height: 40 })
    }
  }
  applyAppearance(mail.settings().appearance)

  // snoozes coming back and reminders: a notification that opens the app
  mail.alert = (title, body) => {
    if (!Notification.isSupported()) return
    const n = locked ? new Notification({ title: 'RoarMail', body: '⏰' }) : new Notification({ title, body })
    n.on('click', () => show())
    n.show()
  }

  // start with the computer, waiting in the menu bar (tray on Windows), so scheduled things happen on time
  const applyLogin = (on: boolean) => {
    background = on
    try { app.setLoginItemSettings({ openAtLogin: on, args: on ? ['--hidden'] : [] }) } catch { /* not allowed here */ }
    if (on) makeTray(); else if (process.platform !== 'darwin') { tray?.destroy(); tray = null }
  }
  const makeTray = () => {
    if (tray) return
    const img = process.platform === 'darwin'
      ? nativeImage.createFromPath(path.join(__dirname, '..', 'assets', 'trayTemplate.png'))
      : nativeImage.createFromPath(path.join(__dirname, '..', 'assets', 'icon.png')).resize({ width: 16, height: 16 })
    if (process.platform === 'darwin') img.setTemplateImage(true)
    tray = new Tray(img)
    tray.setToolTip('RoarMail')
    const menu = () => Menu.buildFromTemplate([
      { label: 'RoarMail', click: () => show() },
      { label: 'New Message', click: () => { show(); emit({ type: 'compose', to: '' }) } },
      { label: 'Check Mail', click: () => mail.refresh().catch(() => {}) },
      { type: 'separator' },
      { label: 'Quit RoarMail', click: () => { quitting = true; app.quit() } },
    ])
    tray.setContextMenu(menu())
    if (process.platform === 'win32') tray.on('click', () => show())
  }
  // the unread count next to the envelope in the menu bar
  setInterval(() => {
    if (!tray || process.platform !== 'darwin') return
    const n = app.getBadgeCount()
    tray.setTitle(n ? ` ${n}` : '')
  }, 5e3)
  applyLogin(mail.settings().runAtLogin)
  linksInBackground = () => process.platform === 'darwin' && mail.settings().linksInBackground

  // Settings > General (Mac): in the Dock and the menu bar, only the Dock, or only the menu bar
  // The Dock's icon is drawn by RoarMail itself while it is open, as RoarMe does (Alex, 26 Dec 2026: "the same size"): macOS makes
  // an app file's own icon a little smaller. Set again after the Dock's icon comes back from "only the menu bar"
  const dockIcon = nativeImage.createFromPath(path.join(__dirname, '..', 'assets', 'dock.png'))
  const drawDock = () => { if (!dockIcon.isEmpty()) app.dock?.setIcon(dockIcon) }
  const applyDock = (mode: string) => {
    if (process.platform !== 'darwin') return
    if (mode === 'menubar') { makeTray(); app.dock?.hide() } else { void app.dock?.show().then(drawDock); drawDock(); if (mode === 'dock' && !background) { tray?.destroy(); tray = null } else makeTray() }
  }
  applyDock(mail.settings().dockMode)

  handle('mail:platform', () => process.platform)
  handle('mail:autodetect', (_e, email: string) => autodetect(email))
  handle('mail:testAccount', (_e, cfg, pass, approve) => mail.test(cfg, pass, typeof approve === 'string' ? approve : undefined))
  handle('mail:addAccount', (_e, cfg, pass) => mail.add(cfg, pass))
  handle('mail:addMicrosoft', (_e, cfg) => mail.addMicrosoft(cfg))
  handle('mail:removeAccount', (_e, id) => mail.remove(id))
  handle('mail:accounts', () => mail.accounts())
  handle('mail:folders', (_e, id) => mail.folders(id))
  handle('mail:messages', async (_e, scope, before) => {
    if (scope.folderId && before == null) mail.openFolder(scope.folderId).catch(() => {})
    return reads.read('listNow', [scope, before], () => mail.list(scope, before))
  })
  handle('mail:message', (_e, id) => mail.message(id))
  handle('mail:search', (_e, q, a) => reads.read('search', [q, a], () => mail.search(q, a)))
  handle('mail:searchOnline', (_e, q, a) => mail.searchOnline(q, a))
  handle('mail:resetSettings', () => { mail.resetSettings(); const s = mail.settings(); applyAppearance(s.appearance); applyLogin(s.runAtLogin); applyDock(s.dockMode) })
  handle('mail:clearCache', () => mail.clearCache())
  handle('mail:contacts', (_e, q) => mail.contacts(q))
  handle('mail:thread', (_e, key) => mail.thread(key))
  // what is done by hand teaches RoarMail which senders you ignore (1 Nov 2026); rules and blocked senders do not
  handle('mail:act', (_e, ids, action, target) => { try { mail.learnFromAct(ids, action, target) } catch { /* learning never stops the action */ } return mail.act(ids, action, target) })
  handle('mail:undo', (_e, token) => mail.undo(token))
  handle('mail:allowImages', (_e, s) => mail.allowImages(s))
  handle('mail:send', (_e, d, opts) => mail.send(d, opts))
  handle('mail:cancelSend', (_e, id) => mail.cancelSend(id))
  handle('mail:retrySend', (_e, id) => mail.retrySend(id))
  handle('mail:rescheduleSend', (_e, id: string, at: number) => mail.rescheduleSend(String(id), Number(at)))
  handle('mail:outbox', () => mail.outbox())
  handle('mail:saveDraft', (_e, d, toServer) => mail.saveDraft(d, toServer))
  handle('mail:discardDraft', (_e, id) => mail.discardDraft(id))
  handle('mail:draftFromMessage', (_e, id) => mail.draftFromMessage(id))
  handle('mail:updateAccount', (_e, id, patch) => mail.updateAccount(id, patch))
  handle('mail:allAccounts', () => mail.allAccounts())
  handle('mail:updateServer', (_e, id, cfg, pass) => mail.updateServer(id, cfg, pass || undefined))
  handle('mail:addAlias', (_e, id, email, name) => mail.addAlias(id, email, name))
  handle('mail:removeAlias', (_e, id) => mail.removeAlias(id))
  handle('mail:serverFolders', (_e, id) => mail.serverFolders(id))
  handle('mail:unifiedFolders', () => mail.unifiedFolders())
  // a folder's right-click menu: the Mac's own menu, built here; the window does what was picked
  handle('mail:folderMenu', (_e, folderId: string, l: Record<string, string>) => new Promise((resolve) => {
    const f = mail.folders(String(mail.folderAccount(folderId))).find((x) => x.id === folderId)
    if (!f || !win) return resolve(null)
    let picked: string | null = null
    const pick = (v: string) => () => { picked = v }
    const fixed = !!f.role
    const colours: [string, string][] = [['#ff453a', l.red], ['#ff9f0a', l.orange], ['#ffd60a', l.yellow], ['#30d158', l.green], ['#0a84ff', l.blue], ['#bf5af2', l.purple]]
    Menu.buildFromTemplate([
      { label: l.new, click: pick('new') },
      { label: l.sub, click: pick('sub') },
      { label: l.rename, enabled: !fixed, click: pick('rename') },
      { type: 'separator' },
      // the colours in one submenu, so the menu stays short (Alex, 29 Oct: tidy the menus)
      { label: l.colour || 'Colour', submenu: [
        ...colours.map(([hex, label]) => ({ label, type: 'checkbox' as const, checked: f.color === hex, click: pick(`c:${hex}`) })),
        { type: 'separator' as const },
        { label: l.custom, click: pick('custom') },
        ...(f.color ? [{ label: l.nocolor, click: pick('nocolor') }] : []),
      ] },
      { type: 'separator' },
      { label: l.hide, enabled: f.role !== 'inbox', click: pick('hide') },
      { type: 'separator' },
      { label: l.read, enabled: f.unread > 0, click: pick('read') },
      ...(f.role === 'trash' || f.role === 'spam' ? [{ label: l.empty, enabled: f.total > 0, click: pick('empty') }] : []),
      { type: 'separator' },
      { label: l.sync, click: pick('sync') },
      { label: l.rules, click: pick('rules') },
      { type: 'separator' },
      { label: l.delete, enabled: !fixed, click: pick('delete') },
    ]).popup({ window: win, callback: () => setTimeout(() => resolve(picked), 0) })
  }))
  // the app's icons for the system menus, drawn by the screens once (3 Nov 2026)
  handle('mail:menuIcons', (_e, icons: Record<string, string>) => {
    for (const [k, d] of Object.entries(icons || {})) {
      if (menuIcons.has(k) || typeof d !== 'string' || !d.startsWith('data:image/png')) continue
      const img = nativeImage.createFromDataURL(d).resize({ width: 16, height: 16 })
      if (process.platform === 'darwin') img.setTemplateImage(true)
      menuIcons.set(k, img)
    }
  })
  handle('mail:popMenu', (e, items: MenuItem[]) => new Promise((resolve) => {
    const at = senderWin(e)
    if (!at) return resolve(null)
    let picked: string | null = null
    const build = (list: MenuItem[]): Electron.MenuItemConstructorOptions[] => list.map((x) => !x ? { type: 'separator' as const }
      : x.sub ? { label: String(x.label), enabled: x.enabled !== false, ...(x.icon && menuIcons.get(x.icon) ? { icon: menuIcons.get(x.icon) } : {}), submenu: build(x.sub) }
      : { label: String(x.label), enabled: x.enabled !== false, ...(x.icon && menuIcons.get(x.icon) && x.checked == null ? { icon: menuIcons.get(x.icon) } : {}),
          ...(x.checked != null ? { type: 'checkbox' as const, checked: !!x.checked } : {}), click: () => { picked = String(x.id) } })
    Menu.buildFromTemplate(build(items)).popup({ window: at, callback: () => setTimeout(() => resolve(picked), 0) })
  }))
  handle('mail:createFolder', (_e, accountId, parentId, name) => mail.createFolder(accountId, parentId, name))
  handle('mail:renameFolder', (_e, id, name) => mail.renameFolder(id, name))
  handle('mail:deleteFolder', (_e, id) => mail.deleteFolder(id))
  handle('mail:setFolderColor', (_e, id, color) => mail.setFolderColor(id, color))
  handle('mail:hideFolder', (_e, id, hidden) => mail.hideFolder(id, !!hidden))
  handle('mail:hiddenFolders', (_e, accountId) => mail.folders(accountId, true))
  handle('mail:markFolderRead', (_e, id) => mail.markFolderRead(id))
  handle('mail:stats', (_e, accountId) => mail.stats(String(accountId || 'all')))
  handle('mail:emptyFolder', (_e, target) => mail.emptyFolder(target || {}))
  handle('mail:syncFolderAll', (_e, id) => mail.syncFolderAll(id))
  handle('mail:syncEverything', (_e, accountId) => mail.syncEverything(String(accountId || 'all')))
  handle('mail:senderIcons', (_e, emails: string[]) => mail.senderIcons(Array.isArray(emails) ? emails : []))
  handle('mail:setContactPhoto', (_e, email: string, photo: string | null) => mail.setContactPhoto(String(email || ''), photo ? String(photo) : null))
  handle('mail:emojiPanel', () => { if (app.isEmojiPanelSupported()) app.showEmojiPanel() })
  // Settings > Accounts > Picture: any image, cut to the middle square and made small (160 px) before it is kept
  handle('mail:pickAvatar', async (_e, id: string) => {
    const r = await dialog.showOpenDialog(win!, { properties: ['openFile'], filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'heic', 'gif', 'webp', 'tiff'] }] })
    if (r.canceled || !r.filePaths[0]) return false
    let img = nativeImage.createFromPath(r.filePaths[0])
    if (img.isEmpty()) img = await nativeImage.createThumbnailFromPath(r.filePaths[0], { width: 480, height: 480 }).catch(() => nativeImage.createEmpty())
    if (img.isEmpty()) throw new Error('not-an-image')
    const { width, height } = img.getSize()
    const side = Math.min(width, height)
    const square = img.crop({ x: Math.floor((width - side) / 2), y: Math.floor((height - side) / 2), width: side, height: side })
    mail.setAvatar(id, square.resize({ width: 160, height: 160, quality: 'best' }).toDataURL())
    return true
  })
  // the crop window (Alex, 29 Oct: "crop and move where we upload pictures"): the file comes back whole, the page
  // frames it, and what it sends is drawn again here as a 160 px square, so only a real small picture is kept
  handle('mail:pickImage', async () => {
    const r = await dialog.showOpenDialog(win!, { properties: ['openFile'], filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'heic', 'gif', 'webp', 'tiff'] }] })
    if (r.canceled || !r.filePaths[0]) return null
    let img = nativeImage.createFromPath(r.filePaths[0])
    if (img.isEmpty()) img = await nativeImage.createThumbnailFromPath(r.filePaths[0], { width: 1200, height: 1200 }).catch(() => nativeImage.createEmpty())
    if (img.isEmpty()) throw new Error('not-an-image')
    const { width, height } = img.getSize()
    const k = Math.min(1, 1200 / Math.max(width, height))
    return (k < 1 ? img.resize({ width: Math.round(width * k), height: Math.round(height * k), quality: 'best' }) : img).toDataURL()
  })
  handle('mail:setAvatar', (_e, id: string, dataUrl: string) => {
    if (typeof dataUrl !== 'string' || !/^data:image\/(png|jpeg);base64,/.test(dataUrl) || dataUrl.length > 4e6) throw new Error('not-an-image')
    const img = nativeImage.createFromDataURL(dataUrl)
    if (img.isEmpty()) throw new Error('not-an-image')
    mail.setAvatar(String(id), img.resize({ width: 160, height: 160, quality: 'best' }).toDataURL())
  })
  // Contacts
  handle('mail:contactList', (_e, q: string, group: string) => reads.read('contactList', [String(q || ''), String(group || '')], () => mail.contactList(String(q || ''), String(group || ''))))
  handle('mail:contactCard', (_e, email: string) => mail.contactCard(String(email)))
  handle('mail:contactDomains', () => reads.read('contactDomains', [], () => mail.contactDomains()))
  handle('mail:files', async (_e, q: string, kind: string, sort: string, acc: string) => {
    const args = [String(q || ''), String(kind || ''), sort === 'size' ? 'size' as const : 'date' as const, String(acc || 'all')] as const
    // whether older files are still being listed is the main process's to say (and to start)
    const indexing = mail.listFiles()
    return { ...await reads.read('files', [...args], () => mail.files(...args)), indexing }
  })
  handle('mail:checkRecipients', (_e, list: string[]) => mail.checkRecipients(Array.isArray(list) ? list.map(String) : []))
  // is this Mac's disk locked (FileVault)? The mail kept on it is only as safe as that (22 Dec 2026)
  handle('mail:diskLock', () => process.platform !== 'darwin' ? 'unknown' : new Promise<'on' | 'off' | 'unknown'>((ok) =>
    execFile('/usr/bin/fdesetup', ['status'], { timeout: 5000 }, (_err, out) => ok(/FileVault is On/i.test(String(out)) ? 'on' : /FileVault is Off/i.test(String(out)) ? 'off' : 'unknown'))))
  handle('mail:openDiskLock', () => shell.openExternal('x-apple.systempreferences:com.apple.settings.PrivacySecurity.extension?FileVault'))

  handle('mail:saveContact', (_e, email: string, patch) => mail.saveContact(String(email), patch || {}))
  handle('mail:importContacts', async () => {
    const r = await dialog.showOpenDialog(win!, { properties: ['openFile'], filters: [{ name: 'Contacts', extensions: ['vcf', 'csv'] }] })
    if (r.canceled || !r.filePaths[0]) return null
    const file = r.filePaths[0], text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')
    return mail.importContacts(/\.csv$/i.test(file) ? readCsv(text) : readVcf(text))
  })
  // Move to another computer: the setup in one file, sealed with the person's passphrase (scrypt + AES-256-GCM), since
  // it carries the mail passwords; without the passphrase the file is noise
  const KDF = { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }
  handle('mail:exportSetup', async (_e, pass: string) => {
    if (typeof pass !== 'string' || pass.length < 10) throw new Error('short-pass')
    const r = await dialog.showSaveDialog(win!, { defaultPath: path.join(app.getPath('desktop'), `RoarMail setup ${new Date().toISOString().slice(0, 10)}.roarmail`), filters: [{ name: 'RoarMail setup', extensions: ['roarmail'] }] })
    if (r.canceled || !r.filePath) return null
    const salt = randomBytes(16), iv = randomBytes(12), key = scryptSync(pass, salt, 32, KDF)
    const c = createCipheriv('aes-256-gcm', key, iv)
    const data = Buffer.concat([c.update(JSON.stringify(mail.exportSetup()), 'utf8'), c.final()])
    fs.writeFileSync(r.filePath, JSON.stringify({ format: 'roarmail-setup-sealed', version: 1, kdf: 'scrypt', salt: salt.toString('base64'), iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64') }))
    return r.filePath
  })
  handle('mail:importSetup', async (_e, pass: string) => {
    const r = await dialog.showOpenDialog(win!, { properties: ['openFile'], filters: [{ name: 'RoarMail setup', extensions: ['roarmail'] }] })
    if (r.canceled || !r.filePaths[0]) return null
    let box: any
    try { box = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8')) } catch { throw new Error('not-a-setup') }
    if (box?.format !== 'roarmail-setup-sealed') throw new Error('not-a-setup')
    let json: string
    try {
      const key = scryptSync(String(pass), Buffer.from(box.salt, 'base64'), 32, KDF)
      const d = createDecipheriv('aes-256-gcm', key, Buffer.from(box.iv, 'base64'))
      d.setAuthTag(Buffer.from(box.tag, 'base64'))
      json = Buffer.concat([d.update(Buffer.from(box.data, 'base64')), d.final()]).toString('utf8')
    } catch { throw new Error('bad-pass') }
    return mail.importSetup(JSON.parse(json))
  })
  // Settings > General > Default mail app: mailto: links open RoarMail (the packaged app declares mailto, see package.json)
  handle('mail:isDefaultMail', () => app.isDefaultProtocolClient('mailto'))
  handle('mail:makeDefaultMail', () => { app.setAsDefaultProtocolClient('mailto'); return app.isDefaultProtocolClient('mailto') })
  handle('mail:pickFolder', async () => {
    const r = await dialog.showOpenDialog(win!, { properties: ['openDirectory', 'createDirectory'] })
    picked = r.canceled ? '' : r.filePaths[0] || ''
    return picked || null
  })
  // Settings > Rules and Settings > Templates
  handle('mail:rules', () => mail.rules())
  handle('mail:saveRule', (_e, rule) => mail.saveRule(rule))
  handle('mail:deleteRule', (_e, id) => mail.deleteRule(String(id)))
  handle('mail:orderRules', (_e, ids) => mail.orderRules(ids))
  handle('mail:runRules', (_e, folderId) => mail.runRules(String(folderId)))
  handle('mail:templates', () => mail.templates())
  handle('mail:saveTemplate', (_e, tpl) => mail.saveTemplate(tpl))
  handle('mail:deleteTemplate', (_e, id) => mail.deleteTemplate(String(id)))
  // calendar invitations: the answer goes to the organizer; Add to Calendar opens the .ics in the system's calendar app
  handle('mail:answerInvite', async (_e, id, answer) => {
    const inv = await mail.answerInvite(String(id), answer)
    // in the Roar Calendar too (accepted or maybe; declined takes it off), when signed in
    roarAccount?.inviteToCalendar(inv, answer).catch(() => {})
  })
  handle('mail:roarProjects', () => mail.roarProjects())
  handle('mail:inviteToCalendar', async (_e, id) => {
    const text = await mail.calendarOf(String(id))
    if (!text) throw new Error('no-invite')
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'roarmail-')), 'invite.ics')
    fs.writeFileSync(file, text)
    const err = await shell.openPath(file)
    if (err) throw new Error(err)
  })
  // Print and Save as PDF: the message as the reader shows it (the window has cleaned it and put its header on top), in
  // a hidden window of its own that runs no script and goes nowhere
  const fileName = (s: string, fallback: string) => String(s || '').replace(/[/\\:*?"<>|\r\n\t]/g, '_').trim().slice(0, 120) || fallback
  const printable = async (html: string) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roarmail-print-'))
    const file = path.join(dir, 'message.html')
    fs.writeFileSync(file, String(html || ''))
    const w = new BrowserWindow({ show: false, width: 820, height: 1100, webPreferences: { javascript: false, sandbox: true, contextIsolation: true, nodeIntegration: false } })
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    w.webContents.on('will-navigate', (e) => e.preventDefault())
    await w.loadFile(file)
    return { w, done: () => { if (!w.isDestroyed()) w.destroy(); fs.rmSync(dir, { recursive: true, force: true }) } }
  }
  handle('mail:printMessage', async (_e, html: string) => {
    const p = await printable(html)
    try { await new Promise<void>((resolve) => p.w.webContents.print({ printBackground: true }, () => resolve())) } finally { p.done() }
  })
  handle('mail:saveMessagePdf', async (_e, html: string, name: string) => {
    const r = await dialog.showSaveDialog(win!, { defaultPath: path.join(app.getPath('downloads'), `${fileName(name, 'Message')}.pdf`), filters: [{ name: 'PDF', extensions: ['pdf'] }] })
    if (r.canceled || !r.filePath) return null
    const p = await printable(html)
    try { fs.writeFileSync(r.filePath, await p.w.webContents.printToPDF({ printBackground: true, pageSize: 'A4' })) } finally { p.done() }
    return r.filePath
  })
  // Save as .eml: the message exactly as the server has it
  handle('mail:saveMessageEml', async (_e, id: string) => {
    const m = await mail.rawSource(String(id))
    const r = await dialog.showSaveDialog(win!, { defaultPath: path.join(app.getPath('downloads'), `${fileName(m.subject, 'Message')}.eml`), filters: [{ name: 'Email', extensions: ['eml'] }] })
    if (r.canceled || !r.filePath) return null
    fs.writeFileSync(r.filePath, m.source)
    return r.filePath
  })
  handle('mail:signatures', () => mail.signatures())
  handle('mail:saveSignature', (_e, sig) => mail.saveSignature(sig))
  handle('mail:deleteSignature', (_e, id) => mail.deleteSignature(id))
  handle('mail:settings', () => mail.settings())
  handle('mail:setSetting', (_e, k, v) => {
    // the downloads folder is only one the person chose in the folder picker (or none)
    if (k === 'downloadsFolder' && v && v !== picked) return
    mail.setSetting(k, v); emit({ type: 'settings' }); if (k === 'syncSetup') roarAccount?.nudge(); if (k === 'appearance') applyAppearance(v); if (k === 'runAtLogin') applyLogin(!!v); if (k === 'dockMode') applyDock(v) })
  handle('mail:snooze', (_e, ids, until) => mail.snooze(ids, until))
  handle('mail:snoozed', () => mail.snoozed())
  handle('mail:unsnooze', (_e, id) => mail.unsnooze(id))
  handle('mail:refresh', (_e, id) => mail.refresh(id))
  handle('mail:openExternal', (_e, url) => openSafe(url))
  handle('mail:unsubscribe', (_e, id) => mail.unsubscribe(id))
  // Promotions apart and learns from you (1 Nov 2026)
  handle('mail:promotions', (_e, accountId) => reads.read('promotionsNow', [String(accountId)], () => mail.promotions(String(accountId))))
  handle('mail:unsubscribeUnopened', (_e, accountId) => mail.unsubscribeUnopened(String(accountId)))
  handle('mail:senderLearn', (_e, email) => mail.senderLearn(String(email || '')))
  handle('mail:notPromotions', (_e, email) => mail.notPromotions(String(email || '')))
  handle('mail:forgetLearned', () => mail.forgetLearned())

  // RoarMe: the account, sharing into chats, tasks and the calendar
  const roarme = new RoarMe(() => { emit({ type: 'roarme' }); roarAccount?.nudge() })
  setMailProbe((row) => roarme.probe(row))
  mail.roarToken = async () => (await roarme.account())?.token || null
  // the Roar Account (3 Nov 2026): RoarMail's setup synced to every computer signed in, and the ✦ AI
  roarAccount = new RoarAccount(mail, roarme, () => emit({ type: 'roarSync' }))
  roarAccount.start()
  handle('mail:syncState', () => roarAccount!.syncState())
  handle('mail:syncNow', () => roarAccount!.syncNow())
  handle('mail:cloudState', () => roarAccount!.cloudState())
  handle('mail:cloudSend', (_e, id) => roarAccount!.cloudSend(String(id || '')))
  handle('mail:cloudRemove', (_e, id) => roarAccount!.cloudRemove(String(id || '')))
  handle('mail:aiStatus', () => roarAccount!.aiStatus())
  handle('mail:aiSetKey', (_e, provider, key) => roarAccount!.aiSetKey(provider === 'openai' ? 'openai' : 'claude', String(key || '')))
  // Before any text goes to an AI, the person says yes once (Apple 5.1.2(i): personal data to a third-party AI needs a
  // clear yes first, 19 Nov 2026). Who gets it is said plainly; Settings > Roar Account > AI can take the yes back.
  handle('mail:ai', async (e, req) => {
    const s = mail.settings()
    // a summary sends the whole conversation, others' words too: that is asked for by itself
    const whole = req?.task === 'summary'
    if (!s.aiConsent || (whole && !s.aiConsentThread)) {
      const el = s.language === 'el' || (s.language === 'auto' && app.getLocale().startsWith('el'))
      const who = s.aiProvider === 'openai' ? 'OpenAI (ChatGPT)' : 'Anthropic (Claude)'
      const via = s.aiProvider === 'roar'
        ? (el ? `μέσω του server της The Mad Lions, στην ${who}` : `through The Mad Lions' server to ${who}`)
        : (el ? `απευθείας στην ${who}, με το δικό σου κλειδί` : `straight to ${who}, with your own key`)
      function box(): Electron.MessageBoxOptions {
        if (whole) return el
          ? { type: 'question', buttons: ['Επιτρέπω', 'Όχι τώρα'], defaultId: 0, cancelId: 1, message: 'Περίληψη με το RoarMail AI;',
              detail: `Για την περίληψη, το RoarMail στέλνει τα μηνύματα αυτής της συνομιλίας (και όσα έγραψαν οι άλλοι) ${via}. Μόνο όταν πατάς το κουμπί. Δεν κρατιούνται εκεί και δεν χρησιμοποιούνται για εκπαίδευση.` }
          : { type: 'question', buttons: ['Allow', 'Not Now'], defaultId: 0, cancelId: 1, message: 'Summarise with RoarMail AI?',
              detail: `For the summary, RoarMail sends the messages of this conversation (what the others wrote too) ${via}. Only when you press the button. They are not kept there and not used for training.` }
        return el
          ? { type: 'question', buttons: ['Επιτρέπω', 'Όχι τώρα'], defaultId: 0, cancelId: 1, message: 'Να χρησιμοποιηθεί το RoarMail AI;',
              detail: `Για να γράψει ή να διορθώσει το κείμενο, το RoarMail στέλνει ό,τι του ζητάς, το κείμενο που γράφεις, το μήνυμα στο οποίο απαντάς και τους παραλήπτες ${via}. Δεν κρατιέται εκεί και δεν χρησιμοποιείται για εκπαίδευση. Μπορείς να το σταματήσεις στις Ρυθμίσεις > Roar Account > AI.` }
          : { type: 'question', buttons: ['Allow', 'Not Now'], defaultId: 0, cancelId: 1, message: 'Use RoarMail AI?',
              detail: `To write or change the text, RoarMail sends what you ask, the text you are writing, the message you are answering and the recipients ${via}. It is not kept there and not used for training. You can stop it in Settings > Roar Account > AI.` }
      }
      const w = BrowserWindow.fromWebContents(e.sender) || undefined
      const r = await (w ? dialog.showMessageBox(w, box()) : dialog.showMessageBox(box()))
      if (r.response !== 0) throw new Error('ai-declined')
      mail.setSetting('aiConsent', true); if (whole) mail.setSetting('aiConsentThread', true); emit({ type: 'settings' })
    }
    return roarAccount!.ai(req)
  })
  handle('mail:roarmeStatus', () => roarme.status())
  handle('mail:roarmeSignIn', (_e, email, pass) => roarme.signIn(email, pass))
  handle('mail:roarmeVerify', (_e, code) => roarme.verify(code))
  handle('mail:roarmeSignOut', () => roarme.signOut())
  handle('mail:roarmeConnect', (_e, cancel?: boolean) => roarme.connect(!!cancel))
  handle('mail:roarmeConnectOpen', () => roarme.connectOpen())
  handle('mail:roarmeRooms', () => roarme.rooms())
  handle('mail:roarmeContacts', () => roarme.contacts())
  handle('mail:roarmeTask', (_e, task) => roarme.makeTask(task))
  handle('mail:roarmeTaskStatus', (_e, id, status) => roarme.setTaskStatus(id, status))
  handle('mail:roarmeWork', () => roarme.work())
  handle('mail:roarmeOpen', (_e, where) => roarme.open(where || {}))
  // big attachments as RoarTransfer links: only files the person picked in the composer (a draft's attachments)
  const transfers = new Map<string, { stopped?: boolean }>()
  handle('mail:roarmeTransfer', async (_e, file: string, days?: number) => {
    if (typeof file !== 'string' || !path.isAbsolute(file) || !fs.statSync(file).isFile()) throw new Error('roarme-no-file')
    const stop = {}
    transfers.set(file, stop)
    let last = 0
    try {
      return await roarme.transfer(file, (p) => { const now = Date.now(); if (p === 1 || now - last > 250) { last = now; emit({ type: 'transfer', file, progress: p }) } }, stop, Number.isInteger(days) && days! >= 1 && days! <= 90 ? days : 3)
    } finally { transfers.delete(file) }
  })
  handle('mail:roarmeTransferPlans', () => roarme.transferPlans())
  // one link for an email's transfers (the files' tokens come back from roarmeTransfer; roartransfer-r2 checks they are the sender's)
  handle('mail:roarmeTransferBundle', (_e, files: RoarTransferFile[], opts: { title?: string; password?: string; notify?: boolean }) => {
    const list = (Array.isArray(files) ? files : []).filter((f) => f && typeof f.token === 'string').slice(0, 200)
    if (!list.length) throw new Error('roarme-no-file')
    const o = opts && typeof opts === 'object' ? opts : {}
    return roarme.transferBundle(list, { title: String(o.title || '').slice(0, 120), password: String(o.password || '').slice(0, 100), notify: !!o.notify })
  })
  handle('mail:roarmeCancelTransfer', (_e, file: string) => { const s = transfers.get(file); if (s) s.stopped = true })
  handle('mail:fileSizes', (_e, files: string[]) => (Array.isArray(files) ? files : []).map((f) => { try { return fs.statSync(String(f)).size } catch { return -1 } }))
  handle('mail:roarmeShare', async (_e, roomId: string, messageId: string, note: string, withFiles: boolean) => {
    const m = await mail.message(messageId)
    const files = withFiles ? await Promise.all(m.attachments.map(async (a) => { const x = await mail.attachment(a.id); return { name: x.filename, type: a.mime, content: x.content } })) : []
    return roarme.share(roomId, { subject: m.subject, from: m.fromName ? `${m.fromName} <${m.fromEmail}>` : m.fromEmail, date: m.date, snippet: m.snippet || (m.text || '').slice(0, 600), messageId: m.messageId }, note || '', files)
  })
  handle('mail:notSpam', (_e, email, name) => mail.notSpam(String(email || ''), typeof name === 'string' ? name : undefined))
  handle('mail:blockSender', (_e, email, blocked, name) => mail.blockSender(String(email || ''), !!blocked, typeof name === 'string' ? name : undefined))
  handle('mail:blockedSenders', () => mail.blockedSenders())
  handle('mail:sawMail', (_e, key) => mail.sawMail(String(key || '')))
  handle('mail:needsYou', (_e, a) => reads.read('needsYou', [String(a || 'all')], () => mail.needsYou(String(a || 'all'))))
  handle('mail:needsDone', (_e, key) => mail.needsDone(String(key || '')))
  handle('mail:notWaiting', (_e, ids) => mail.notWaiting(Array.isArray(ids) ? ids.map(String) : []))
  handle('mail:blockDomain', (_e, domain, on) => mail.blockDomain(String(domain || ''), !!on))
  handle('mail:blockList', () => mail.blockList())
  handle('mail:unblock', (_e, item) => mail.unblock({ kind: String(item?.kind || ''), value: String(item?.value || '') }))

  const lockState = (): LockState => ({ available: lockAvailable(), enabled: mail.settings().lock && lockAvailable(), locked, method: lockAvailable() ? 'touchid' : 'none' })
  const setLocked = (v: boolean) => { locked = v; emit({ type: 'lock', locked: v }) }
  const lock = () => { if (mail.settings().lock && lockAvailable() && !locked) setLocked(true) }
  handle('mail:lockState', () => lockState())
  handle('mail:lockNow', () => lock())
  handle('mail:unlock', async () => {
    if (!locked) return true
    try { await systemPreferences.promptTouchID('ξεκλειδώσει το RoarMail'); setLocked(false); return true } catch { return false }
  })
  // locked from the start, after sleep or the screen locking, and after some minutes away
  locked = mail.settings().lock && lockAvailable()
  powerMonitor.on('suspend', lock)
  powerMonitor.on('lock-screen', lock)
  setInterval(() => {
    const s = mail.settings()
    if (s.lock && s.lockAfter > 0 && powerMonitor.getSystemIdleTime() >= s.lockAfter * 60) lock()
  }, 30e3)
  handle('mail:windowColor', (e, color: string) => { if (/^#[0-9a-f]{6}$/i.test(String(color))) senderWin(e)?.setBackgroundColor(color) })
  // a new message in its own window (3 Nov 2026)
  handle('mail:composeWindow', (_e, seed) => { openComposeWindow(seed) })
  handle('mail:composeSeed', (_e, id) => composeSeeds.get(String(id)) ?? null)
  // Settings, Files, Contacts, Statistics in windows of their own (3 Nov 2026)
  handle('mail:panelWindow', (_e, kind, seed) => { openPanelWindow(String(kind), seed) })
  // what a panel window asks of the main window: it comes forward and does it
  handle('mail:toMain', (_e, action) => { if (!win || win.isDestroyed()) createWindow(); win?.show(); win?.focus(); win?.webContents.send('mail:event', { type: 'panelAction', action }) })
  handle('mail:composeClose', (e) => { const w = BrowserWindow.fromWebContents(e.sender); if (w && w !== win) { (w as any).__allowClose?.(); fadeWin(w, 0, 110, () => { if (!w.isDestroyed()) w.close() }) } })
  // what the message window did, told to the main window (its toasts: sent with Undo, draft saved)
  handle('mail:composeDone', (_e, done) => { win?.webContents.send('mail:event', { type: 'composeDone', outboxId: done?.outboxId || undefined, at: typeof done?.at === 'number' ? done.at : undefined, saved: !!done?.saved }) })
  handle('mail:pickFiles', async (e) => {
    const r = await dialog.showOpenDialog(senderWin(e)!, { properties: ['openFile', 'multiSelections'] })
    return r.canceled ? [] : r.filePaths
  })
  handle('mail:attachmentFiles', (_e, id) => mail.attachmentFiles(String(id || '')))
  handle('mail:openAttachment', async (e, id) => {
    const a = await mail.attachment(id)
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roarmail-'))
    const file = path.join(dir, a.filename)
    fs.writeFileSync(file, a.content)
    markDownloaded(file)
    // a program or script is never started from a mail: it is shown in its folder, marked as from the internet
    if (!SAFE_OPEN.test(a.filename)) { shell.showItemInFolder(file); return }
    // Mac: shown in Quick Look over the window (29 Oct 2026), which also has a button to open it in its app
    // Quick Look over the window that asked (3 Nov 2026: from the Files window it opened behind, over the main one)
    const over = senderWin(e)
    if (process.platform === 'darwin' && over) over.previewFile(file, a.filename)
    else await shell.openPath(file)
  })
  // Settings > General > Downloads folder: saved straight there (a free name), or asked every time
  handle('mail:saveAttachment', async (_e, id) => {
    const a = await mail.attachment(id)
    const dir = mail.settings().downloadsFolder
    if (dir && fs.existsSync(dir)) {
      const ext = path.extname(a.filename), base = path.basename(a.filename, ext)
      let file = path.join(dir, a.filename)
      for (let i = 2; fs.existsSync(file); i++) file = path.join(dir, `${base} ${i}${ext}`)
      fs.writeFileSync(file, a.content)
      markDownloaded(file)
      return file
    }
    const r = await dialog.showSaveDialog(win!, { defaultPath: path.join(app.getPath('downloads'), a.filename) })
    if (r.canceled || !r.filePath) return null
    fs.writeFileSync(r.filePath, a.content)
    markDownloaded(r.filePath)
    return r.filePath
  })

  createWindow()
  if (pendingLink) { const l = pendingLink; pendingLink = null; openLink(l) }
  mail.startAll()
  mail.badge()
  app.on('browser-window-focus', () => mail.lookNow())
  powerMonitor.on('resume', () => setTimeout(() => mail.reconnectAll(), 3e3))
  // Settings > Updates > Update by itself: a downloaded update installs when RoarMail is not being used
  // (window closed or in the background and nobody at the computer for two minutes), then RoarMail opens again
  setInterval(() => {
    if (!mail.settings().autoUpdate || updater.getState().status !== 'ready') return
    // never while a message is being written in a window of its own (28 Dec 2026)
    if (composeWins.size) return
    const away = !win || !win.isVisible() || (!win.isFocused() && powerMonitor.getSystemIdleTime() >= 120)
    if (away) updater.restart(() => { quitting = true })
  }, 60e3)

  const mac = process.platform === 'darwin'
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(mac ? [{ role: 'appMenu' as const }] : []),
    {
      label: 'File',
      submenu: [
        { label: 'New Message', accelerator: 'CmdOrCtrl+N', click: () => emit({ type: 'compose', to: '' }) },
        { label: 'Check Mail', accelerator: 'CmdOrCtrl+Shift+N', click: () => mail.refresh().catch(() => {}) },
        { type: 'separator' },
        mac ? { role: 'close' as const } : { role: 'quit' as const },
      ],
    },
    { role: 'editMenu' },
    // no Developer Tools in the released app (security review 1 Nov 2026): they would open every secret of the window
    app.isPackaged
      ? { label: 'View', submenu: [{ role: 'resetZoom' as const }, { role: 'zoomIn' as const }, { role: 'zoomOut' as const }, { type: 'separator' as const }, { role: 'togglefullscreen' as const }] }
      : { role: 'viewMenu' as const },
    { role: 'windowMenu' },
  ]))
}).catch((e) => {
  // the mail engine could not start (a damaged database, a missing file): the window says so and can update itself
  console.error('RoarMail start-up failed', e)
  broken = /^SQLITE_(CORRUPT|NOTADB|IOERR)|malformed|not a database/i.test(`${e?.code || ''}`) || /malformed|not a database|disk image/i.test(`${e?.message || ''}`)
  try { if (!win) createWindow(); if (win) showRescue(win, `Start-up failed: ${String(e?.message || e).slice(0, 200)}`) } catch { /* nothing more to show */ }
})

/**
 * The right-click menu everywhere the page does not draw its own (Alex, 29 Oct: "right click does nothing anywhere"):
 * in a message, in the writing window and in every field. Copy for a selection, Cut / Copy / Paste and the spelling
 * fixes where one types, Open / Copy Link on a link, Copy Image on a picture. The message list, the folders and the
 * accounts have their own menus (they call preventDefault, so this one does not show there).
 */
/** the language setting, once the mail engine is there (the menu is in English until then) */
let menuLanguage: () => string = () => 'auto'
function editMenu(w: BrowserWindow) {
  w.webContents.on('context-menu', (_e, p) => {
    const set = menuLanguage()
    const el = set === 'el' || (set !== 'en' && app.getLocale().startsWith('el'))
    const L = (en: string, gr: string) => (el ? gr : en)
    const items: Electron.MenuItemConstructorOptions[] = []
    const line = () => { if (items.length && items[items.length - 1].type !== 'separator') items.push({ type: 'separator' }) }
    if (p.isEditable && p.misspelledWord) {
      for (const s of p.dictionarySuggestions.slice(0, 5)) items.push({ label: s, click: () => w.webContents.replaceMisspelling(s) })
      items.push({ label: L('Add to Dictionary', 'Προσθήκη στο λεξικό'), click: () => w.webContents.session.addWordToSpellCheckerDictionary(p.misspelledWord) })
      line()
    }
    if (p.linkURL && /^(https?|mailto):/i.test(p.linkURL)) {
      items.push({ label: L('Open Link', 'Άνοιγμα συνδέσμου'), click: () => openSafe(p.linkURL) })
      items.push({ label: L('Copy Link', 'Αντιγραφή συνδέσμου'), click: () => clipboard.writeText(p.linkURL.replace(/^mailto:/i, '')) })
      line()
    }
    if (p.mediaType === 'image' && p.hasImageContents) {
      items.push({ label: L('Copy Image', 'Αντιγραφή εικόνας'), click: () => w.webContents.copyImageAt(p.x, p.y) })
      line()
    }
    if (p.isEditable) {
      items.push({ role: 'undo', label: L('Undo', 'Αναίρεση'), enabled: p.editFlags.canUndo }, { role: 'redo', label: L('Redo', 'Επανάληψη'), enabled: p.editFlags.canRedo })
      line()
      items.push(
        { role: 'cut', label: L('Cut', 'Αποκοπή'), enabled: p.editFlags.canCut },
        { role: 'copy', label: L('Copy', 'Αντιγραφή'), enabled: p.editFlags.canCopy },
        { role: 'paste', label: L('Paste', 'Επικόλληση'), enabled: p.editFlags.canPaste },
        { role: 'pasteAndMatchStyle', label: L('Paste as Plain Text', 'Επικόλληση ως απλό κείμενο'), enabled: p.editFlags.canPaste },
        { role: 'selectAll', label: L('Select All', 'Επιλογή όλων'), enabled: p.editFlags.canSelectAll },
      )
    } else if (p.selectionText.trim()) {
      items.push({ role: 'copy', label: L('Copy', 'Αντιγραφή') })
      if (process.platform === 'darwin') items.push({ label: L(`Look Up “${p.selectionText.trim().slice(0, 24)}”`, `Αναζήτηση «${p.selectionText.trim().slice(0, 24)}»`), click: () => w.webContents.showDefinitionForSelection() })
      items.push({ label: L('Search with Google', 'Αναζήτηση στο Google'), click: () => openSafe(`https://www.google.com/search?q=${encodeURIComponent(p.selectionText.trim().slice(0, 200))}`) })
    } else if (!items.length) {
      items.push({ role: 'selectAll', label: L('Select All', 'Επιλογή όλων') })
    }
    if (items[items.length - 1]?.type === 'separator') items.pop()
    Menu.buildFromTemplate(items).popup({ window: w })
  })
}

app.on('window-all-closed', () => { if (process.platform !== 'darwin' && !background) app.quit() })

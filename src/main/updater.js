// RoarMail updates itself, the same way RoarMe does: there is no paid Apple certificate yet, so Electron's own
// updater cannot be used. The app looks at the newest GitHub release, downloads the right installer in the
// background, and the page shows "Restart to update". On a Mac a small script swaps the .app; on Windows the
// installer runs silently and opens RoarMail again.
const { app, BrowserWindow, Notification, net, shell } = require('electron')
const { spawn } = require('child_process')
const crypto = require('crypto')
const fs = require('fs')
const path = require('path')

const REPO = 'alexisdigipro-hub/roarmail'
// the Mac App Store copy (TestFlight, the App Store: Alex, 19 Nov 2026) is updated by the App Store, never by this
const APP_STORE = !!process.mas
const EVERY = 2 * 3600e3

// current: this version; checkedAt: the last answer from GitHub (Settings > Updates shows "up to date" from it)
let state = { status: 'idle', version: '', progress: 0, error: '', current: app.getVersion(), checkedAt: 0 }
let file = ''
let timer = null
let busy = false
let notified = ''
let hook = null // main.js: the menu bar's paw shows the update too (1.4.10)

const send = (patch) => {
  state = { ...state, ...patch }
  BrowserWindow.getAllWindows().forEach((w) => { try { w.webContents.send('mail:update', state) } catch { /* closing */ } })
  if (hook) try { hook(state) } catch { /* no menu */ }
}
const newer = (a, b) => {
  const x = a.split('.').map(Number), y = b.split('.').map(Number)
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0)
  return false
}
// The newest release is read from GitHub's public release page, not its API: the API allows only 60 questions
// an hour per internet connection, which an office or a mobile network shares (0.2.1). github.com/<repo>/releases/latest
// forwards to the newest release's page; its address gives the tag and its title the version.
const SUFFIX = () => (process.platform === 'win32' ? 'Windows-Setup.exe' : process.arch === 'arm64' ? 'Mac-arm64.dmg' : 'Mac-x64.dmg')
const dir = () => path.join(app.getPath('userData'), 'updates')

// the newest by version number, not the one GitHub calls Latest: a rebuild of an older version published after a
// newer one became "Latest" (1 Nov 2026: 0.23.3 after 0.24.0), and every copy would have waited on it. The releases
// feed lists the recent ones; the release page stays as the fallback.
async function newestInFeed() {
  const r = await net.fetch(`https://github.com/${REPO}/releases.atom`, { headers: { 'User-Agent': 'RoarMail', Accept: 'application/atom+xml' } })
  if (!r.ok) throw new Error(`GitHub ${r.status}`)
  const xml = await r.text()
  let best = ''
  for (const m of xml.matchAll(/\/releases\/tag\/desktop-v(\d+\.\d+\.\d+)\b/g)) if (!best || newer(m[1], best)) best = m[1]
  return best ? { tag: `desktop-v${best}`, version: best } : { tag: '', version: '' }
}

async function latest() {
  try { const n = await newestInFeed(); if (n.tag) return n } catch { /* the release page below */ }
  const r = await net.fetch(`https://github.com/${REPO}/releases/latest`, { headers: { 'User-Agent': 'RoarMail', Accept: 'text/html' } })
  if (!r.ok) throw new Error(`GitHub ${r.status}`)
  const html = await r.text()
  // only a real release tag counts: the page also carries template links like /releases/tag/*name, and the first
  // match used to be that one, so the download was looked for under a tag that does not exist (fixed in 0.12.1)
  const tag = decodeURIComponent((String(r.url).match(/\/releases\/tag\/(desktop-v\d+\.\d+\.\d+)/) || html.match(/\/releases\/tag\/(desktop-v\d+\.\d+\.\d+)/) || [])[1] || '')
  const title = (html.match(/<title>([^<]*)<\/title>/i) || [])[1] || ''
  const version = (title.match(/RoarMail (\d+\.\d+\.\d+)/) || tag.match(/(\d+\.\d+\.\d+)/) || [])[1] || ''
  return { tag, version }
}

/** the SHA-256 the release lists for one of its files (SHA256SUMS.txt, made by desktop.yml) */
async function expectedSum(tag, name) {
  const r = await net.fetch(`https://github.com/${REPO}/releases/download/${encodeURIComponent(tag)}/SHA256SUMS.txt`, { headers: { 'User-Agent': 'RoarMail' } })
  if (!r.ok) return ''
  const line = (await r.text()).split('\n').find((l) => l.trim().endsWith(` ${name}`) || l.trim().endsWith(`*${name}`))
  return (line && (line.match(/^([0-9a-f]{64})\b/i) || [])[1] || '').toLowerCase()
}
const sha256 = (file) => new Promise((ok, bad) => {
  const h = crypto.createHash('sha256')
  fs.createReadStream(file).on('data', (d) => h.update(d)).on('end', () => ok(h.digest('hex'))).on('error', bad)
})

async function check() {
  if (APP_STORE) { send({ status: 'idle', version: '', checkedAt: Date.now(), store: true }); return state }
  if (busy || state.status === 'ready') return state
  // a copy run from the source has nothing to update: it says so instead of checking
  if (!app.isPackaged) { send({ status: 'idle', error: 'dev', checkedAt: Date.now() }); return state }
  busy = true
  try {
    send({ status: 'checking', error: '' })
    const { tag, version } = await latest()
    if (!tag || !version || !newer(version, app.getVersion())) { send({ status: 'idle', version: '', checkedAt: Date.now() }); return state }
    const name = `RoarMail-${version}-${SUFFIX()}`
    fs.mkdirSync(dir(), { recursive: true })
    // anything older left from before goes
    for (const f of fs.readdirSync(dir())) if (!f.includes(version)) { try { fs.rmSync(path.join(dir(), f), { force: true, recursive: true }) } catch { /* in use */ } }
    const target = path.join(dir(), name)
    // the file only gets its final name once complete, so one that is there is whole
    // one already there is checked against the release's sums again, not trusted for being there (service, 2 Dec 2026)
    if (fs.existsSync(target)) {
      const known = await expectedSum(tag, name).catch(() => '')
      if (!known || known !== await sha256(target)) fs.rmSync(target, { force: true })
    }
    if (!fs.existsSync(target)) {
      send({ status: 'downloading', version, progress: 0 })
      const res = await net.fetch(`https://github.com/${REPO}/releases/download/${encodeURIComponent(tag)}/${name}`, { headers: { 'User-Agent': 'RoarMail' } })
      // the release is there but this computer's file is not (yet): said, not hidden
      if (res.status === 404) { send({ status: 'error', version: '', error: `${name} not found`, checkedAt: Date.now() }); return state }
      if (!res.ok || !res.body) throw new Error(`download ${res.status}`)
      const total = Number(res.headers.get('content-length')) || 0
      const part = `${target}.part`
      const out = fs.createWriteStream(part)
      // a disk with no room: the download stops with its reason, instead of an error nobody catches
      let broke = null
      out.on('error', (e) => { broke = e })
      const reader = res.body.getReader()
      let got = 0, last = 0
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        if (broke) throw broke
        got += value.length
        if (!out.write(Buffer.from(value))) await new Promise((ok) => { out.once('drain', ok); out.once('error', ok) })
        const p = total ? Math.floor((got / total) * 100) : 0
        if (p !== last) { last = p; send({ progress: p }) }
      }
      if (broke) throw broke
      await new Promise((ok, bad) => { out.end(); out.on('finish', ok); out.on('error', bad) })
      if (total && fs.statSync(part).size !== total) throw new Error('incomplete download')
      // the release's own list of SHA-256 sums (4 Nov 2026): a download that does not match it is thrown away, never installed
      const want = await expectedSum(tag, name)
      const sum = await sha256(part)
      if (!want || want !== sum) { fs.rmSync(part, { force: true }); throw new Error(want ? 'the download does not match its checksum' : 'no checksum for this release') }
      fs.renameSync(part, target)
    }
    file = target
    send({ status: 'ready', version, progress: 100, checkedAt: Date.now() })
    if (notified !== version && Notification.isSupported()) {
      notified = version
      const n = new Notification({ title: `RoarMail ${version} is ready`, body: 'Restart RoarMail to update. It takes a few seconds.' })
      n.on('click', () => { BrowserWindow.getAllWindows()[0]?.show() })
      n.show()
    }
  } catch (e) {
    send({ status: 'error', error: String(e?.message || e) })
  } finally {
    busy = false
  }
  return state
}

// where this RoarMail.app lives (…/RoarMail.app/Contents/MacOS/RoarMail)
const macBundle = () => path.resolve(path.dirname(process.execPath), '..', '..')
const canReplace = (bundle) => {
  if (!/\.app$/.test(bundle) || bundle.includes('/Volumes/') || bundle.includes('AppTranslocation')) return false
  try { fs.accessSync(path.dirname(bundle), fs.constants.W_OK); fs.accessSync(bundle, fs.constants.W_OK); return true } catch { return false }
}

/* swap the app for the downloaded one; relaunch after a restart, not after a quit */
function install(relaunch) {
  if (APP_STORE) return false
  if (state.status !== 'ready' || !file || !fs.existsSync(file)) return false
  if (process.platform === 'darwin') {
    const bundle = macBundle()
    if (!canReplace(bundle)) { shell.openPath(file); return false }
    const script = path.join(dir(), 'swap.sh')
    fs.writeFileSync(script, MAC_SWAP, { mode: 0o755 })
    spawn('/bin/bash', [script, String(process.pid), file, bundle, relaunch ? '1' : '0'], { detached: true, stdio: 'ignore' }).unref()
  } else if (process.platform === 'win32') {
    spawn(file, relaunch ? ['/S', '--force-run'] : ['/S'], { detached: true, stdio: 'ignore' }).unref()
  } else return false
  state = { ...state, status: 'installing' }
  return true
}

// whose signature an update must carry (22 Dec 2026): Apple's Developer ID of The Mad Lions, not just any valid one.
// desktop.yml checks every build against this same line, so a release that would not install stops there.
const OURS = 'anchor apple generic and certificate leaf[subject.OU] = "U56B8UZ9SQ"'

// waits for RoarMail to close, puts the new RoarMail.app in place of the old (the old stays if anything fails), opens it
const MAC_SWAP = `#!/bin/bash
PID="$1"; DMG="$2"; APP="$3"; RELAUNCH="$4"
OURS='${OURS}'
for i in $(seq 1 300); do kill -0 "$PID" 2>/dev/null || break; sleep 0.2; done
# never swap the app under a copy that is still running (1 Nov 2026: a copy that took long to close kept running on
# the new files and opened a blank window): after a minute it is stopped
if kill -0 "$PID" 2>/dev/null; then kill -9 "$PID" 2>/dev/null; sleep 1; fi
MNT="$(mktemp -d /tmp/roarmail-update.XXXXXX)"
if hdiutil attach -nobrowse -readonly -noautoopen -mountpoint "$MNT" "$DMG" >/dev/null 2>&1; then
  SRC="$(ls -d "$MNT"/*.app 2>/dev/null | head -1)"
  # only a new app whose Apple signature holds is put in place (3 Dec 2026: signed with Developer ID and notarized)
  if [ -n "$SRC" ] && ditto "$SRC" "$APP.new" && [ -x "$APP.new/Contents/MacOS/RoarMail" ] && codesign --verify --deep --strict -R="$OURS" "$APP.new" 2>/dev/null; then
    rm -rf "$APP.old" && mv "$APP" "$APP.old" && mv "$APP.new" "$APP" && rm -rf "$APP.old"
    [ -d "$APP" ] || mv "$APP.old" "$APP"
    rm -f "$DMG"
  else
    rm -rf "$APP.new"
  fi
  hdiutil detach "$MNT" -quiet -force >/dev/null 2>&1
fi
rmdir "$MNT" 2>/dev/null
[ "$RELAUNCH" = "1" ] && open "$APP"
exit 0
`

// restart into the new version now (the page's Restart to update and the paw's menu)
function restart(onQuitting) {
  if (APP_STORE) return false
  if (!install(true)) return false
  onQuitting()
  setTimeout(() => app.quit(), 200)
  return true
}

function start(ipcMain, onQuitting, onState) {
  hook = onState || null
  ipcMain.handle('mail:update-state', () => state)
  ipcMain.handle('mail:update-check', () => check())
  ipcMain.handle('mail:update-install', () => restart(onQuitting))
  // quitting with an update waiting installs it (no reopening)
  app.on('will-quit', () => { if (state.status === 'ready') install(false) })
  if (APP_STORE) { state = { ...state, store: true }; return }
  setTimeout(check, 15e3)
  timer = setInterval(check, EVERY)
}

module.exports = { start, check, restart, getState: () => state, MAC_SWAP }

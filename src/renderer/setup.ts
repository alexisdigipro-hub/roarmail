// Runs before the screens load: in a browser (no desktop app around) the web demo takes the place of the
// mail engine, and a small pill points to the downloads.
import { createDemo } from './demo'
import { applyLook, LOOK_DEFAULTS } from './look'

const web = !window.roarmail
if (web) (window as any).roarmail = createDemo()
document.documentElement.dataset.platform = window.roarmail.platform || 'web'
// the default look at once (no flash), then the saved one as soon as it is read
applyLook({ ...LOOK_DEFAULTS, appearance: 'system' } as any)
// Every window keeps the saved look (Alex, 4 Nov 2026: "the window is red and Settings say blue"). The first read can come
// before the app is ready (a window opened while it starts, after an update) or while it is locked: then it is tried again
// until it works, and read again after any change, any sync and an unlock, in every window (main, panels, messages).
const wear = (tries = 0) => {
  window.roarmail.settings().then(applyLook).catch(() => { if (tries < 40) setTimeout(() => wear(tries + 1), 500) })
}
wear()
try {
  window.roarmail.on?.((e: any) => {
    // the Settings window wears what is picked in it at once (and its Day/Night reveal): it waits only for a sync or an unlock
    const own = /panel=settings/.test(location.hash)
    if ((e?.type === 'settings' && !own) || e?.type === 'roarSync' || (e?.type === 'lock' && !e.locked)) wear()
  })
} catch { /* the web demo */ }

// ?shot: the App Store's pictures of the demo, without the demo's pill (.github/workflows/appstore.yml)
if (web && !/[?&]shot\b/.test(location.search)) {
  const el = (navigator.language || '').toLowerCase().startsWith('el')
  const pill = document.createElement('a')
  pill.className = 'demo-pill'
  pill.href = 'https://github.com/alexisdigipro-hub/roarmail/releases/latest'
  pill.target = '_blank'
  pill.rel = 'noopener'
  pill.innerHTML = el ? '<b>Demo</b> με δείγματα · Κατέβασε για Mac / Windows' : '<b>Demo</b> with sample mail · Download for Mac / Windows'
  if (document.body) document.body.appendChild(pill)
  else addEventListener('DOMContentLoaded', () => document.body.appendChild(pill))
}

// the web preview only: a switch to try what the arrow under a mail's head does (Alex, 12 Dec 2026)
if (web && !/[?&]shot\b/.test(location.search)) {
  const box = document.createElement('div')
  box.className = 'try-arrow'
  const mode = () => { try { return localStorage.getItem('roarmail.arrowMode') || 'wide' } catch { return 'wide' } }
  const draw = () => {
    box.innerHTML = `<span>Arrow under the head</span><button data-m="wide" class="${mode() === 'wide' ? 'on' : ''}">Whole width</button><button data-m="fold" class="${mode() === 'fold' ? 'on' : ''}">Fold the head</button>`
  }
  box.addEventListener('click', (e) => {
    const m = (e.target as HTMLElement).closest('button')?.dataset.m
    if (!m) return
    try { localStorage.setItem('roarmail.arrowMode', m) } catch { /* ignore */ }
    window.dispatchEvent(new CustomEvent('roarmail-arrowmode', { detail: m }))
    draw()
  })
  draw()
  if (document.body) document.body.appendChild(box)
  else addEventListener('DOMContentLoaded', () => document.body.appendChild(box))
}

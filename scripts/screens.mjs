// The screens, tried in a real Chrome (22 Dec 2026): node scripts/screens.mjs http://localhost:4173/
// The web demo opens at the widths people have, by day and by night, and what has broken before is checked: the mail's
// head on one line with Reply always in sight, the keys with a Greek keyboard and after a click in the mail, nothing
// reading through what floats, a plain mail dark at night. No packages: Chrome's own protocol over Node's WebSocket.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const url = process.argv[2] || 'http://localhost:4173/'
const shots = process.argv[3]
const chrome = process.env.CHROME || ['/opt/pw-browsers/chromium', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => fs.existsSync(p))
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'screens-'))
const child = spawn(chrome, ['--headless=new', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=0', `--user-data-dir=${dir}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] })
const ws = await new Promise((ok, no) => {
  let s = ''
  child.stderr.on('data', (d) => { s += d; const m = s.match(/ws:\/\/127\.0\.0\.1:(\d+)/); if (m) ok(m[1]) })
  setTimeout(() => no(new Error('Chrome did not start')), 20e3).unref()
})
const page = (await (await fetch(`http://127.0.0.1:${ws}/json`)).json()).find((x) => x.type === 'page')
const sock = new WebSocket(page.webSocketDebuggerUrl)
await new Promise((ok) => { sock.onopen = ok })
let id = 0
const waiting = new Map(), errors = []
sock.onmessage = (e) => {
  const m = JSON.parse(e.data)
  if (m.id) { waiting.get(m.id)?.(m); waiting.delete(m.id) }
  if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text)
}
const cdp = (method, params = {}) => new Promise((ok) => { waiting.set(++id, ok); sock.send(JSON.stringify({ id, method, params })) })
const run = async (f, ...a) => {
  const r = (await cdp('Runtime.evaluate', { expression: `(${f})(${a.map((x) => JSON.stringify(x)).join(',')})`, awaitPromise: true, returnByValue: true })).result
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text)
  return r.result.value
}
const rest = (ms) => new Promise((ok) => setTimeout(ok, ms))
const bad = []
const check = (what, ok, got = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : `  ${JSON.stringify(got)}`}`); if (!ok) bad.push(what) }

await cdp('Runtime.enable'); await cdp('Page.enable')
async function open(query, width) {
  await cdp('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: false })
  await cdp('Page.navigate', { url: url + query })
  await rest(300)
  for (let i = 0; i < 60 && !(await run(() => document.querySelectorAll('.rows .msg').length > 2)); i++) await rest(150)
  await run(() => { const s = document.createElement('style'); s.textContent = '.sheet-wrap,.sheet-back{display:none!important}'; document.head.append(s) })
  await run(() => { document.querySelectorAll('.rows .msg')[1].click() })
  for (let i = 0; i < 40 && !(await run(() => !!document.querySelector('iframe.body')?.contentDocument?.body?.textContent.trim())); i++) await rest(150)
  await rest(500)
}
const shot = async (name) => { if (shots) fs.writeFileSync(path.join(shots, `${name}.png`), Buffer.from((await cdp('Page.captureScreenshot')).result.data, 'base64')) }

for (const query of ['', '?dark']) {
  await open(query, 1500)
  const at = query ? 'night' : 'day'
  for (const w of [900, 1000, 1100, 1300, 1500, 1800]) {
    await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: 800, deviceScaleFactor: 1, mobile: false })
    await rest(260)
    const r = await run(() => {
      const box = (s) => document.querySelector(s).getBoundingClientRect()
      const head = box('.read > .card > .head'), seen = []
      for (const b of document.querySelectorAll('.card-tools button')) { const x = b.getBoundingClientRect(); if (x.width >= 24 && x.left >= head.left && x.right <= head.right + 1) seen.push(b.dataset.k) }
      const who = box('.who .addr-name')
      return { seen, name: Math.round(who.width), over: who.right > box('.card-tools').left, gap: Math.round(head.bottom - box('.list-head').bottom), wide: document.documentElement.scrollWidth > innerWidth }
    })
    check(`${at} ${w}: Reply, Reply All, Forward, Trash and ⋯ in sight`, ['reply', 'replyAll', 'forward', 'trash', 'more'].every((k) => r.seen.includes(k)), r)
    check(`${at} ${w}: the head as tall as the search card, nothing over anything`, Math.abs(r.gap) <= 2 && r.name > 40 && !r.over && !r.wide, r)
    await shot(`${at}-${w}`)
  }
}
// still by night: the open mail is a plain one
const night = await run(() => { const d = document.querySelector('iframe.body').contentDocument; return [getComputedStyle(d.body).backgroundColor, getComputedStyle(d.body).color, getComputedStyle(d.querySelector('p')).color] })
check('night: a plain mail is light on dark', night[0] === 'rgb(36, 40, 47)' && night[2] === 'rgb(228, 231, 236)', night)
await run(() => document.querySelector('.body-mode').click()); await rest(500)
check('night: its button shows it as it was sent', await run(() => getComputedStyle(document.querySelector('iframe.body').contentDocument.body).backgroundColor) === 'rgb(255, 255, 255)')
const solid = await run(() => ['.msg .quick'].map((s) => getComputedStyle(document.querySelector(s)).backgroundColor))
check('night: the row buttons are solid', solid.every((c) => /^rgb\(/.test(c)), solid)

await open('', 1500)
check('day: a mail is as it was sent', await run(() => getComputedStyle(document.querySelector('iframe.body').contentDocument.body).backgroundColor === 'rgb(255, 255, 255)' && !document.querySelector('.body-mode')))
const on = () => run(() => [...document.querySelectorAll('.rows .msg')].findIndex((x) => x.classList.contains('on')))
const was = await on()
await run(() => { const d = document.querySelector('iframe.body').contentDocument; d.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', code: 'ArrowDown', bubbles: true, cancelable: true })) }); await rest(400)
check('after a click in the mail the arrows still move', await on() === was + 1, [was, await on()])
const count = () => run(() => document.querySelectorAll('.rows .msg').length)
const n = await count()
await run(() => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ε', code: 'KeyE', bubbles: true }))); await rest(900)
check('E archives with a Greek keyboard', await count() === n - 1, [n, await count()])
await run(() => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', code: 'KeyE', bubbles: true }))); await rest(900)
check('and with a Latin one', await count() === n - 2, [n, await count()])
// 1.0.16: a conversation is one card, small words by day read well, ⌘K, the search's filters, every setting found by name
await open('', 1500)
await run(() => { document.querySelectorAll('.rows .msg')[0].click() }); await rest(700)
const card = await run(() => { const r = [...document.querySelectorAll('.read > .subject, .read > .folded, .read > .card > .head')].map((e) => e.getBoundingClientRect()); return r.slice(1).map((x, i) => [Math.round(x.top - r[i].bottom), Math.round(x.left - r[i].left), Math.round(x.right - r[i].right)]) })
for (const w of [900, 1500]) {
  await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: 800, deviceScaleFactor: 1, mobile: false })
  await run(() => { [...document.querySelectorAll('.head-grow')].pop().click() }); await rest(400)
  const all = await run(() => {
    const h = [...document.querySelectorAll('.read .head')].pop(), r = h.getBoundingClientRect()
    return [...h.querySelectorAll('.head-all .addr')].map((a) => { const x = a.getBoundingClientRect(); return [a.textContent, x.width > 40 && x.right <= r.right && x.bottom <= r.bottom && a.scrollWidth <= a.clientWidth + 1] })
  })
  check(`${w}: the arrow shows every recipient whole`, all.length === 4 && all.every(([a, ok]) => ok && /@/.test(a)), all)
  await run(() => { [...document.querySelectorAll('.head-grow')].pop().click() }); await rest(300)
}
check('a conversation is one card', card.length >= 2 && card.every((g) => g.every((v) => v === 0)), card)
const grey = await run(() => {
  const c = getComputedStyle(document.querySelector('.rows .snip')).color.match(/[\d.]+/g).map(Number), a = c[3] ?? 1
  const l = (v) => { const [r, g, b] = v.map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
  const bg = [243, 244, 246]
  return (l(bg) + 0.05) / (l(bg.map((x, i) => c[i] * a + x * (1 - a))) + 0.05)
})
check('small grey words by day read at 4.5 or more', grey >= 4.5, grey)
const key = (k, code, more = {}) => run((k, code, more) => { document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: k, code, bubbles: true, cancelable: true, ...more })) }, k, code, more)
await key('κ', 'KeyK', { metaKey: true }); await rest(300)
check('⌘K opens, with a Greek keyboard too', await run(() => document.querySelectorAll('.palette-list button').length > 4))
await key('Escape', 'Escape'); await rest(200)
check('and Escape closes it', await run(() => !document.querySelector('.palette')))
await key('/', 'Slash'); await rest(300)
await run(() => document.querySelectorAll('.search-tips .chip')[1].click()); await rest(500)
check('the search keeps to mail with files', await run(() => { const r = [...document.querySelectorAll('.rows .msg')]; return r.length > 0 && r.length < 6 }))
check('the search is as tall as the bar it replaces', await run(() => Math.round(document.querySelector('.list-head').getBoundingClientRect().height)) === 88)
await run(() => { document.querySelectorAll('style').forEach((x) => /sheet-wrap,.sheet-back/.test(x.textContent) && x.remove()); document.querySelectorAll('.rail-tools button')[4].click() }); await rest(500)
const type = (sel, v) => run((sel, v) => { const i = document.querySelector(sel); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, v); i.dispatchEvent(new Event('input', { bubbles: true })) }, sel, v)
const lost = []
for (const letter of ['a', 'e', 'o']) {
  await type('.settings .set-search input', letter); await rest(120)
  const n = await run(() => document.querySelectorAll('.set-hits button').length)
  for (let i = 0; i < n; i++) {
    const name = await run((i) => { const b = document.querySelectorAll('.set-hits button')[i]; b.click(); return b.querySelector('b').textContent }, i)
    let ok = false
    for (let j = 0; j < 14 && !ok; j++) { await rest(50); ok = await run(() => !!document.querySelector('.set-found')) }
    if (!ok) lost.push(name)
  }
}
check('a setting found by name opens on its line', !lost.length, lost)
check('no errors on the page', !errors.length, errors.slice(0, 3))

child.kill(); sock.close()
if (bad.length) { console.error(`\n${bad.length} failed`); process.exit(1) }
process.exit(0)

// The earlier conversation inside a reply folds away (Alex, 8 Dec 2026: "a small arrow that gathers the previous
// conversation that the reply puts in again"). The mail's own words stay; from the first quoted part to the end
// everything is hidden under a small ••• pill, which opens and closes it. A forward is never folded: what it
// carries is the point of it. A copy of this file lives in the TML Hub (src/lib/quoteFold.js); keep them alike.

const START = [
  '.gmail_quote', 'blockquote[type="cite"]', '#divRplyFwdMsg', '#appendonsend', '.moz-cite-prefix', '.yahoo_quoted',
  'div[id^="mail-editor-reference-message"]', '.OutlookMessageHeader', '#Zm-_Id_-Sgn1', 'blockquote',
].join(',')
const WROTE = /(\bwrote:|έγραψε:|a écrit\s*:|schrieb:|escribió:|ha scritto:|написал[а]?:)\s*$/i
const HEADS = /^\s*(-{2,}\s*(original message|forwarded message|αρχικό μήνυμα|προωθημένο μήνυμα)|(from|από|de|von)\s*:\s*.+)/i

export const FOLD_CSS = `body:not(.rm-qopen) .rm-qh{display:none!important}
.rm-qt{margin:14px 0 6px;line-height:1}.rm-qt button{all:unset;cursor:pointer;display:inline-grid;place-items:center;min-width:34px;height:18px;padding:0 7px;border-radius:9px;background:#e8e9ec;color:#555;font:700 13px/1 system-ui,sans-serif;letter-spacing:1px}
.rm-qt button:hover{background:#dcdde1}body.rm-qopen .rm-qt button{background:#d6d8dd}
@media print{.rm-qh{display:revert!important}.rm-qt{display:none}}`

/** is the subject a forward (Fwd:, Fw:, Πρθ:), whose content is the point */
export const isForward = (subject: string) => /^\s*(fwd?|πρθ|tr|wg)\s*:/i.test(subject || '')

const hasWords = (n: Node | null) => !!n && /\S/.test(n.textContent || '')

/** the text in the document before node, any words of the mail's own */
function wordsBefore(body: HTMLElement, node: Node) {
  const r = body.ownerDocument.createRange()
  r.setStart(body, 0); r.setEndBefore(node)
  return /\S/.test(r.toString())
}

/** hide node and everything after it in the body; a toggle goes before it */
function foldFrom(body: HTMLElement, start: Node) {
  const doc = body.ownerDocument
  const hide = (n: Node) => {
    if (n.nodeType === 1) (n as Element).classList.add('rm-qh')
    else if (n.nodeType === 3 && /\S/.test(n.textContent || '')) { const s = doc.createElement('span'); s.className = 'rm-qh'; n.parentNode!.insertBefore(s, n); s.appendChild(n) }
  }
  const t = doc.createElement('div')
  t.className = 'rm-qt'
  t.innerHTML = '<button type="button" title="Show the earlier messages" aria-label="Show the earlier messages">•••</button>'
  start.parentNode!.insertBefore(t, start)
  let cur: Node | null = start
  while (cur && cur !== body) {
    let sib: Node | null = cur
    while (sib) { const next: Node | null = sib.nextSibling; hide(sib); sib = next }
    // the ancestors' later siblings too
    let up: Node | null = cur.parentNode
    while (up && up !== body && !up.nextSibling) up = up.parentNode
    if (!up || up === body) break
    cur = up.nextSibling
  }
}

/** an "On … wrote:" line just before the quote goes with it */
function withIntro(node: Element): Node {
  let p: Node | null = node.previousSibling
  while (p && !hasWords(p)) p = p.previousSibling
  if (p && WROTE.test((p.textContent || '').trim())) return p
  return node
}

/** fold the quoted part of a mail's HTML document; returns true when something was folded */
export function foldQuotes(doc: Document): boolean {
  const body = doc.body
  if (!body) return false
  // a plain-text quote, written as lines: the first "On … wrote:" or "From:" line, or the first > line
  const pre = body.querySelector('pre.plain')
  if (pre) {
    // the pre holds lines of text, the quoted ones as spans (q1..q3); split at the first quote, "wrote:" or "From:" line
    const all = pre.innerHTML.split('\n')
    const txt = (l: string) => l.replace(/<[^>]+>/g, '').trim()
    let at = all.findIndex((l, i) => i > 0 && (/class="q\d"/.test(l) || /^\s*&gt;/.test(l) || WROTE.test(txt(l)) || HEADS.test(txt(l))))
    // "On Mon, 16 Nov … <x@y>" on one line and "wrote:" on the next: both go
    if (at > 1 && /^\s*wrote:|^\s*έγραψε:/i.test(txt(all[at])) && /^(on|στις|le|am|el|il)\b/i.test(txt(all[at - 1]))) at -= 1
    if (at < 1 || !/\S/.test(all.slice(0, at).map(txt).join(''))) return false
    pre.innerHTML = all.slice(0, at).join('\n')
    const rest = doc.createElement('pre'); rest.className = 'plain'; rest.innerHTML = all.slice(at).join('\n')
    pre.after(rest)
    foldFrom(body, rest)
    return true
  }
  for (const el of Array.from(body.querySelectorAll(START))) {
    // a blockquote inside the mail's own words (a citation the writer made) is left alone unless it ends the mail
    let start: Node = el.matches('blockquote') ? withIntro(el) : el
    // Outlook draws a rule just before its "From:" block: it goes with it
    const prev = el.previousElementSibling
    if (start === el && prev && prev.tagName === 'HR') start = prev
    if (el.matches('blockquote:not([type])') && start === el) continue // a citation the writer made, not a reply's quote
    if (!wordsBefore(body, start)) continue
    foldFrom(body, start)
    return true
  }
  // Outlook's own: a line "From: …" after a rule, with no class to find it by
  for (const el of Array.from(body.querySelectorAll('hr, div[style*="border-top"]'))) {
    const next = el.nextElementSibling || el
    if (HEADS.test((next.textContent || el.textContent || '').trim().slice(0, 200)) && wordsBefore(body, el)) { foldFrom(body, el); return true }
  }
  return false
}

/** wired once the mail's frame has loaded: the ••• pill opens and closes the earlier messages */
export function wireFold(doc: Document, onChange?: () => void) {
  doc.addEventListener('click', (e) => {
    const b = (e.target as Element).closest?.('.rm-qt button')
    if (!b) return
    e.preventDefault(); e.stopPropagation()
    const open = doc.body.classList.toggle('rm-qopen')
    b.setAttribute('title', open ? 'Hide the earlier messages' : 'Show the earlier messages')
    onChange?.()
  }, true)
}

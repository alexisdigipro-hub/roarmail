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

// A forward's head ("---------- Forwarded message ----------", From, Date, Subject, To) shrinks to one quiet line,
// "Forwarded from Nik Nik · 5 Dec", which opens the lines under it (Alex, 12 Dec 2026, A of the samples).
const FWD_MARK = /^\s*(-{2,}\s*(forwarded message|original message|προωθημένο μήνυμα|αρχικό μήνυμα|message transféré|weitergeleitete nachricht)\s*-{2,}|(begin forwarded message|έναρξη προωθημένου μηνύματος)\s*:)/i
const FWD_FIELD = /^\s*(from|από|de|von|date|sent|ημερομηνία|στάλθηκε|subject|θέμα|objet|betreff|to|προς|à|an|cc|κοιν\.?)\s*:/i
const FWD_FROM = /^\s*(from|από|de|von)\s*:\s*(.+)$/im
const FWD_DATE = /^\s*(date|sent|ημερομηνία|στάλθηκε)\s*:\s*(.+)$/im

// the text of a block with its lines (a parsed document is not laid out, so innerText has no line breaks)
function linesOf(el: Node): string {
  let out = ''
  const walk = (n: Node) => {
    if (n.nodeType === 3) { out += (n.textContent || '').replace(/\s+/g, ' '); return }
    if (n.nodeType !== 1) return
    const tag = (n as Element).tagName
    if (tag === 'BR') { out += '\n'; return }
    const block = /^(P|DIV|BLOCKQUOTE|TR|LI|H[1-6]|TABLE|PRE)$/.test(tag)
    if (block) out += '\n'
    n.childNodes.forEach(walk)
    if (block) out += '\n'
  }
  walk(el)
  return out.split('\n').map((l) => l.trim()).filter(Boolean).join('\n')
}
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!))
function fwdSummary(text: string, el: boolean, label: string) {
  const from = (FWD_FROM.exec(text)?.[2] || '').trim()
  const name = (from.replace(/<[^>]*>|&lt;.*?&gt;/g, '').replace(/["']/g, '').trim() || from.replace(/[<>]/g, '')).slice(0, 80)
  // the date as written, without its time; RoarMail's own head has the date on a line of its own
  let date = (FWD_DATE.exec(text)?.[2] || text.split('\n').map((l) => l.trim()).find((l) => /\b(19|20)\d\d\b/.test(l) && !FWD_FIELD.test(l) && !FWD_MARK.test(l)) || '').trim()
  date = date.split(/\s+(στις|at|um|à)\s+|,\s*\d{1,2}:\d\d/)[0].replace(/,\s*$/, '').slice(0, 40)
  const icon = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 17l5-5-5-5"/><path d="M4 18v-2a4 4 0 0 1 4-4h12"/></svg>'
  const chev = '<svg class="rm-fchev" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>'
  const inner = `${icon}<span>${label}${name ? ` <b>${esc(name)}</b>` : ''}${date ? ` · ${esc(date)}` : ''}</span>${chev}`
  return el ? `<button type="button" class="rm-fbtn">${inner}</button>` : inner
}

export const FWD_CSS = `.rm-fh{margin:10px 0 8px}.rm-fbtn{all:unset;cursor:pointer;display:flex;align-items:center;gap:7px;width:100%;box-sizing:border-box;padding:7px 2px;border-top:1px solid #e6e7ea;border-bottom:1px solid #e6e7ea;color:#6b6e76;font:13px/1.3 system-ui,-apple-system,sans-serif}
.rm-fbtn b{color:#1a1a1a;font-weight:600}.rm-fbtn span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.rm-fbtn:hover{color:#1a1a1a}
.rm-fchev{flex:none;transition:transform .3s cubic-bezier(.22,1,.36,1)}.rm-fh.open .rm-fchev{transform:rotate(180deg)}
.rm-fhd:not(.rm-fshow){display:none!important}.rm-fhd.rm-fshow{color:#6b6e76;font-size:.9em}
@media print{.rm-fhd{display:revert!important}.rm-fh{display:none}}`

/** shrink every forward head in the document to its one line; returns true when one was found */
export function foldForwardHeads(doc: Document, label = 'Forwarded from'): boolean {
  const body = doc.body
  if (!body) return false
  let n = 0
  const pre = body.querySelector('pre.plain')
  if (pre) {
    const lines = pre.innerHTML.split('\n')
    const txt = (l: string) => l.replace(/<[^>]+>/g, '').replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&').trim()
    for (let i = 0; i < lines.length; i++) {
      if (!FWD_MARK.test(txt(lines[i]))) continue
      let j = i + 1
      while (j < lines.length && (FWD_FIELD.test(txt(lines[j])) || (j - i <= 2 && /\b(19|20)\d\d\b/.test(txt(lines[j]))))) j++
      if (j === i + 1) continue
      const text = lines.slice(i, j).map(txt).join('\n')
      const id = String(n++)
      const head = `<span class="rm-fh" data-fh="${id}">${fwdSummary(text, true, label)}</span><span class="rm-fhd" data-fhd="${id}">${lines.slice(i, j).join('\n')}</span>`
      lines.splice(i, j - i, head)
    }
    if (n) pre.innerHTML = lines.join('\n')
    return n > 0
  }
  const blocks = Array.from(body.querySelectorAll('p,div,td,span,font,blockquote,pre'))
  for (const el of blocks) {
    if (!el.isConnected || el.closest('.rm-fhd,.rm-fh')) continue
    const text = linesOf(el)
    if (!FWD_MARK.test(text)) continue
    // the deepest block that starts with the mark
    if (Array.from(el.children).some((c) => /^(P|DIV|TD|SPAN|FONT|BLOCKQUOTE)$/.test(c.tagName) && FWD_MARK.test(linesOf(c)))) continue
    const hide: Element[] = []
    let headText = text
    const lines = text.split('\n').filter((l) => l.trim())
    if (lines.slice(1).some((l) => FWD_FIELD.test(l))) {
      // the mark and its fields in one block (Gmail, RoarMail): unless the forwarded words follow in it too
      const after = lines.slice(1).findIndex((l) => !FWD_FIELD.test(l) && !/\b(19|20)\d\d\b/.test(l))
      if (after !== -1 && after < lines.length - 2) continue
      hide.push(el)
    } else {
      // the mark alone; its fields follow as blocks (Outlook, Apple's blockquote)
      hide.push(el)
      let sib = el.nextElementSibling
      if (sib && sib.tagName === 'BLOCKQUOTE') sib = sib.firstElementChild
      let k = 0
      while (sib && k < 8) {
        const s = linesOf(sib).trim()
        if (s && !FWD_FIELD.test(s)) break
        hide.push(sib); headText += '\n' + s
        sib = sib.nextElementSibling; k++
      }
      if (hide.length < 2) continue
    }
    const id = String(n++)
    const line = doc.createElement('div')
    line.className = 'rm-fh'; line.setAttribute('data-fh', id)
    line.innerHTML = fwdSummary(headText, true, label)
    hide[0].parentNode!.insertBefore(line, hide[0])
    hide.forEach((h) => { h.classList.add('rm-fhd'); h.setAttribute('data-fhd', id) })
  }
  return n > 0
}

/** the forward line opens and closes its head */
export function wireForwards(doc: Document, onChange?: () => void) {
  doc.addEventListener('click', (e) => {
    const b = (e.target as Element).closest?.('.rm-fbtn')
    if (!b) return
    e.preventDefault(); e.stopPropagation()
    const h = b.closest('.rm-fh')!
    const open = h.classList.toggle('open')
    doc.querySelectorAll(`[data-fhd="${h.getAttribute('data-fh')}"]`).forEach((x) => x.classList.toggle('rm-fshow', open))
    onChange?.()
  }, true)
}

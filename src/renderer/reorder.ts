// Bars whose buttons can be put in any order (Alex, 12 Dec 2026: "right click or hold, they start to tremble, drag
// them left and right"). Each button carries data-k; the order is kept on this computer (localStorage) and laid out
// with CSS order, so React's own markup stays as it is. Right-click on the bar, or hold a button for half a second,
// and the buttons tremble; drag one to its new place; Esc, a click outside or another right-click ends it.
import { useCallback, useLayoutEffect, useRef } from 'react'

// how the bars start on a new install (Alex, 12 Dec 2026, from his own screen); each person then moves them as they like
const START: Record<string, string[]> = {
  mailbar: ['reply', 'replyAll', 'forward', 'sep1', 'flag', 'move', 'snooze', 'unread', 'sep2', 'print', 'pdf', 'sep3', 'archive', 'block', 'trash', 'more'],
  filters: ['person', 'flagged', 'attachments', 'unread', 'day', 'threads', 'promos', 'sort', 'trash', 'all'],
}
const read = (key: string): string[] => {
  try { const v = localStorage.getItem(`roarmail.order.${key}`); return v ? JSON.parse(v) : START[key] || [] } catch { return START[key] || [] }
}
const write = (key: string, v: string[]) => { try { localStorage.setItem(`roarmail.order.${key}`, JSON.stringify(v)) } catch { /* private */ } }

function items(el: HTMLElement) { return Array.from(el.children).filter((c) => (c as HTMLElement).dataset.k) as HTMLElement[] }

/** the full order: what was saved, then anything new in its place in the markup */
function orderOf(el: HTMLElement, key: string) {
  const ks = items(el).map((c) => c.dataset.k!)
  const saved = read(key).filter((k) => ks.includes(k))
  ks.forEach((k, i) => { if (!saved.includes(k)) saved.splice(Math.min(i, saved.length), 0, k) })
  return saved
}

function apply(el: HTMLElement, order: string[]) {
  const pos = new Map(order.map((k, i) => [k, i]))
  items(el).forEach((c) => { c.style.order = String(pos.get(c.dataset.k!) ?? 999) })
}

export function useReorder(key: string) {
  const node = useRef<HTMLElement | null>(null)
  const off = useRef<(() => void) | null>(null)
  // every draw: buttons that came or went take their places again
  useLayoutEffect(() => { if (node.current) apply(node.current, orderOf(node.current, key)) })

  return useCallback((el: HTMLElement | null) => {
    if (el === node.current) return
    off.current?.(); off.current = null
    node.current = el
    if (!el) return
    apply(el, orderOf(el, key))
    let editing = false, hold = 0, eatClick = false
    const stop = () => {
      editing = false; el.classList.remove('reorder-on')
      document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', esc, true)
    }
    const outside = (e: PointerEvent) => { if (!el.contains(e.target as Node)) stop() }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); stop() } }
    const start = () => {
      if (editing) return
      editing = true; el.classList.add('reorder-on')
      document.addEventListener('pointerdown', outside, true); document.addEventListener('keydown', esc, true)
    }
    const menu = (e: MouseEvent) => { e.preventDefault(); e.stopPropagation(); editing ? stop() : start() }
    // a click while trembling, or the one that ends a hold, does nothing
    const click = (e: MouseEvent) => { if (editing || eatClick) { e.preventDefault(); e.stopPropagation(); eatClick = false } }
    const down = (e: PointerEvent) => {
      if (e.button !== 0) return
      const it = (e.target as HTMLElement).closest('[data-k]') as HTMLElement | null
      if (!it || it.parentElement !== el) return
      if (!editing) {
        const x0 = e.clientX, y0 = e.clientY
        const cancel = () => { clearTimeout(hold); window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', cancel) }
        const mv = (ev: PointerEvent) => { if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > 6) cancel() }
        hold = window.setTimeout(() => { cancel(); eatClick = true; start() }, 520)
        window.addEventListener('pointermove', mv); window.addEventListener('pointerup', cancel)
        return
      }
      e.preventDefault(); e.stopPropagation()
      it.setPointerCapture(e.pointerId)
      it.classList.add('reorder-lift')
      let order = orderOf(el, key)
      const x0 = e.clientX
      let shift = 0
      const move = (ev: PointerEvent) => {
        // the others, in their order, with the middle of each
        const others = items(el).filter((c) => c !== it).sort((a, b) => Number(a.style.order) - Number(b.style.order))
        const x = ev.clientX
        let at = others.findIndex((c) => { const r = c.getBoundingClientRect(); return x < r.left + r.width / 2 })
        if (at === -1) at = others.length
        const next = others.map((c) => c.dataset.k!)
        next.splice(at, 0, it.dataset.k!)
        if (next.join() !== order.join()) {
          // the ones that move glide to their new place
          const before = new Map(items(el).map((c) => [c, c.getBoundingClientRect().left]))
          it.style.translate = ''
          const was = it.getBoundingClientRect().left
          order = next; apply(el, order)
          shift += it.getBoundingClientRect().left - was
          items(el).forEach((c) => {
            if (c === it) return
            const d = (before.get(c) ?? 0) - c.getBoundingClientRect().left
            if (!d) return
            c.animate([{ translate: `${d}px 0` }, { translate: '0 0' }], { duration: 220, easing: 'cubic-bezier(.22, 1, .36, 1)' })
          })
        }
        it.style.translate = `${x - x0 - shift}px 0`
      }
      const up = () => {
        it.removeEventListener('pointermove', move); it.removeEventListener('pointerup', up); it.removeEventListener('pointercancel', up)
        it.classList.remove('reorder-lift')
        it.animate([{ translate: it.style.translate || '0 0' }, { translate: '0 0' }], { duration: 200, easing: 'cubic-bezier(.22, 1, .36, 1)' })
        it.style.translate = ''
        write(key, order)
      }
      it.addEventListener('pointermove', move); it.addEventListener('pointerup', up); it.addEventListener('pointercancel', up)
    }
    el.addEventListener('contextmenu', menu)
    el.addEventListener('click', click, true)
    el.addEventListener('pointerdown', down, true)
    off.current = () => { stop(); clearTimeout(hold); el.removeEventListener('contextmenu', menu); el.removeEventListener('click', click, true); el.removeEventListener('pointerdown', down, true) }
  }, [key])
}

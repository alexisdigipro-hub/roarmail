// Escape closes the window on top (service, 2 Dec 2026): a few sheets had their key handler on a box that never
// held the focus, so Escape did nothing there, or reached the list behind and let its selection go. The sheet
// opened last answers first, and the key goes no further.
import { useEffect, useRef } from 'react'

const stack: { close: () => void }[] = []
let bound = false
function onKey(e: KeyboardEvent) {
  if (e.key !== 'Escape' || !stack.length || e.defaultPrevented) return
  e.preventDefault(); e.stopPropagation()
  stack[stack.length - 1].close()
}

export function useEscape(close: () => void, on = true) {
  const ref = useRef(close)
  ref.current = close
  useEffect(() => {
    if (!on) return
    const me = { close: () => ref.current() }
    stack.push(me)
    if (!bound) { bound = true; window.addEventListener('keydown', onKey, true) }
    return () => { const i = stack.indexOf(me); if (i >= 0) stack.splice(i, 1) }
  }, [on])
}

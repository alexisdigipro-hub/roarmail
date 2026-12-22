// Reading at night (Alex, 22 Dec 2026: "at night the mail stays bright white"): a plain mail (words, a signature, a
// quote) is shown light on dark. A designed mail (its own backgrounds, a layout of tables, many pictures) is left as its
// sender made it, since turning its colours over breaks it. The words of the mail never change, only their colours, and
// print and PDF always use the mail as it came.

/** the page a dark mail is read on */
export const NIGHT = '#24282f'
const INK = '#e4e7ec'

const NAMED: Record<string, string> = {
  black: '#000000', windowtext: '#000000', navy: '#000080', darkblue: '#00008b', mediumblue: '#0000cd', blue: '#0000ff', darkgreen: '#006400', green: '#008000', teal: '#008080',
  maroon: '#800000', darkred: '#8b0000', purple: '#800080', indigo: '#4b0082', olive: '#808000', gray: '#808080', grey: '#808080', dimgray: '#696969', dimgrey: '#696969',
  darkgray: '#a9a9a9', darkgrey: '#a9a9a9', red: '#ff0000', brown: '#a52a2a', firebrick: '#b22222', darkslategray: '#2f4f4f', midnightblue: '#191970', white: '#ffffff', silver: '#c0c0c0',
}

type Rgb = [number, number, number]
function rgbOf(value: string): Rgb | null {
  const v = value.trim().toLowerCase()
  const hex = (NAMED[v] || v).match(/^#([0-9a-f]{3,8})$/)?.[1]
  if (hex && [3, 4, 6, 8].includes(hex.length)) {
    const h = hex.length < 6 ? [...hex.slice(0, 3)].map((c) => c + c).join('') : hex.slice(0, 6)
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb
  }
  const m = v.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/)
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null
}
const lum = (c: Rgb) => { const [r, g, b] = c.map((x) => { const v = x / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
/** how well two colours read on each other, 1 to 21 */
export const contrast = (a: string, b: string) => { const [x, y] = [lum(rgbOf(a)!), lum(rgbOf(b)!)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
const hexOf = (c: Rgb) => `#${c.map((x) => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, '0')).join('')}`

/** a colour of words as it reads on the dark page: the same hue, lifted towards white only as far as it needs; black and
 *  the dark greys become the page's own ink. null when it is not a colour this can read (inherit, a variable). */
export function lift(value: string): string | null {
  const c = rgbOf(value)
  if (!c) return null
  if (Math.max(...c) - Math.min(...c) < 24 && Math.max(...c) < 90) return INK
  let out = c
  for (let i = 0; i < 40 && contrast(hexOf(out), NIGHT) < 5.2; i++) out = out.map((x) => x + (255 - x) * 0.08) as Rgb
  return hexOf(out)
}

const COLOR = /(?<![-\w])color\s*:\s*([^;}"!]+)/gi
const BACK = /(?<![-\w])background(?:-color|-image)?\s*:\s*([^;}"]+);?/gi
/** white, none, transparent: a background that says nothing */
const blank = (value: string) => {
  const v = value.replace(/!important/i, '').trim().toLowerCase()
  if (/^(none|transparent|initial|inherit|unset|window|0|0 0)$/.test(v)) return true
  if (/url\(|gradient/.test(v)) return false
  const c = rgbOf(v.match(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)/)?.[0] || v.split(/\s+/)[0])
  if (/rgba\([^)]*,\s*0?\.?0*\)$/.test(v)) return true
  return !!c && Math.min(...c) >= 244
}

/** a style sheet or a style attribute turned over: its words lifted, its (white) backgrounds gone */
export const nightCss = (css: string) => css.replace(BACK, '').replace(COLOR, (all, v: string) => { const n = lift(v); return n ? `color:${n}` : all })

/** words, a signature, a quote: nothing whose design would break on a dark page */
export function isPlain(doc: Document): boolean {
  if (doc.querySelectorAll('table').length > 3 || doc.querySelectorAll('img').length > 4) return false
  for (const e of doc.querySelectorAll('[bgcolor],[background],[style]')) {
    if (e.getAttribute('background')) return false
    const bg = e.getAttribute('bgcolor')
    if (bg && !blank(bg)) return false
    for (const m of (e.getAttribute('style') || '').matchAll(BACK)) if (!blank(m[1])) return false
  }
  for (const s of doc.querySelectorAll('style')) for (const m of (s.textContent || '').matchAll(BACK)) if (!blank(m[1])) return false
  return true
}

/** the colours of a plain mail turned over, in place */
export function toNight(doc: Document) {
  for (const s of doc.querySelectorAll('style')) s.textContent = nightCss(s.textContent || '')
  for (const e of doc.querySelectorAll('[style]')) e.setAttribute('style', nightCss(e.getAttribute('style') || ''))
  for (const e of doc.querySelectorAll('[bgcolor]')) e.removeAttribute('bgcolor')
  for (const a of ['color', 'text', 'link', 'vlink', 'alink']) for (const e of doc.querySelectorAll(`[${a}]`)) { const n = lift(e.getAttribute(a) || ''); if (n) e.setAttribute(a, n) }
}

/** over the mail's own: the page, the links, a pale plate behind pictures (a dark logo on nothing would vanish), the folds */
export const NIGHT_CSS = `html,body{background:${NIGHT}!important;color:${INK}}a{color:#ff9d94}img{background:#fff;border-radius:3px}hr{border-color:#454b55}
  .rm-qt button{background:#3a404a!important;color:#c9ced6!important}.rm-fbtn{border-color:#3b414b!important;color:#aab0ba!important}.rm-fbtn b,.rm-fbtn:hover{color:${INK}!important}::selection{background:#5b6472}`

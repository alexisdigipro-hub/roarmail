// What is typed in the search, read (Alex, 22 Dec 2026): plain words as before, and filters in Greek or English:
// from:/από:, to:/προς:, subject:/θέμα:, has:file / έχει:αρχείο, is:unread / είναι:αδιάβαστο, is:starred, before:/πριν:,
// after:/μετά:, on:/στις: with a day (15/10, 15/10/2026, 2026-10-15), a month (October, Οκτώβριο 2025), a year, today, yesterday.
export interface Query {
  words: string[]; from: string[]; to: string[]; subject: string[]
  file: boolean; unread: boolean; starred: boolean
  /** from this moment (included) and until this one (not included) */
  after: number; before: number
}

const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/ς/g, 'σ')
const NAMES: Record<string, 'from' | 'to' | 'subject' | 'has' | 'is' | 'before' | 'after' | 'on'> = {
  from: 'from', απο: 'from', to: 'to', προσ: 'to', subject: 'subject', θεμα: 'subject', has: 'has', εχει: 'has', is: 'is', ειναι: 'is',
  before: 'before', πριν: 'before', after: 'after', μετα: 'after', on: 'on', στισ: 'on', στη: 'on', στην: 'on',
}
const MONTHS: [string, string][] = [['jan', 'ιαν'], ['feb', 'φεβ'], ['mar', 'μαρ'], ['apr', 'απρ'], ['may', 'μαι'], ['jun', 'ιουν'], ['jul', 'ιουλ'], ['aug', 'αυγ'], ['sep', 'σεπ'], ['oct', 'οκτ'], ['nov', 'νοε'], ['dec', 'δεκ']]
const monthOf = (w: string) => (w.length < 3 ? -1 : MONTHS.findIndex(([en, el]) => w.startsWith(en) || w.startsWith(el) || (el === 'μαι' && w.startsWith('μαη'))))

/** the span of time a word means: [start, end) */
export function when(value: string, now = new Date()): [number, number] | null {
  const v = plain(value.trim())
  const day = (y: number, m: number, d: number): [number, number] | null => {
    const s = new Date(y, m, d)
    return s.getMonth() === m && s.getDate() === d ? [s.getTime(), new Date(y, m, d + 1).getTime()] : null
  }
  if (v === 'today' || v === 'σημερα') return day(now.getFullYear(), now.getMonth(), now.getDate())
  if (v === 'yesterday' || v === 'χθεσ' || v === 'χτεσ') { const y = new Date(now); y.setDate(y.getDate() - 1); return day(y.getFullYear(), y.getMonth(), y.getDate()) }
  let m = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)
  if (m) return day(+m[1], +m[2] - 1, +m[3])
  m = v.match(/^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2}|\d{4}))?$/)
  if (m) {
    const y = m[3] ? (+m[3] < 100 ? 2000 + +m[3] : +m[3]) : now.getFullYear()
    const r = day(y, +m[2] - 1, +m[1])
    // a day with no year is the last one that has come
    return r && !m[3] && r[0] > now.getTime() ? day(y - 1, +m[2] - 1, +m[1]) : r
  }
  m = v.match(/^(\d{4})$/)
  if (m && +m[1] > 1970) return [new Date(+m[1], 0, 1).getTime(), new Date(+m[1] + 1, 0, 1).getTime()]
  m = v.match(/^([a-zα-ω]+)\s*(\d{4})?$/)
  const mo = m ? monthOf(m[1]) : -1
  if (!m || mo < 0) return null
  const y = m[2] ? +m[2] : mo > now.getMonth() ? now.getFullYear() - 1 : now.getFullYear()
  return [new Date(y, mo, 1).getTime(), new Date(y, mo + 1, 1).getTime()]
}

export function readQuery(text: string, now = new Date()): Query {
  const q: Query = { words: [], from: [], to: [], subject: [], file: false, unread: false, starred: false, after: 0, before: 0 }
  // name:value, name:"many words", or a word
  const parts = [...text.matchAll(/([\p{L}]+):\s?(?:"([^"]*)"?|(\S*))|"([^"]*)"?|(\S+)/gu)]
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i]
    const name = p[1] ? NAMES[plain(p[1])] : undefined
    const value = p[1] ? (p[2] ?? p[3] ?? '') : (p[4] ?? p[5] ?? '')
    if (!name) { if (p[1] && /^\/\//.test(value)) q.words.push(p[0]); else for (const w of (p[1] ? `${p[1]} ${value}` : value).split(/\s+/)) if (w) q.words.push(w); continue }
    if (!value.trim()) continue // still being typed
    const v = plain(value)
    if (name === 'from' || name === 'to' || name === 'subject') q[name].push(v)
    else if (name === 'has') { if (/^(file|attach|pdf|αρχει|συνημμ)/.test(v)) q.file = true }
    else if (name === 'is') { if (/^(unread|αδιαβ|μη)/.test(v)) q.unread = true; else if (/^(star|flag|αστερ|σημαι)/.test(v)) q.starred = true }
    else {
      // "October 2025" typed without quotes: the year is the next word
      const next = parts[i + 1]?.[5]
      const both = next && /^\d{4}$/.test(next) && monthOf(v) >= 0 ? when(`${v} ${next}`, now) : null
      const t = both || when(value, now)
      if (both) i++
      if (!t) continue
      if (name === 'before') q.before = t[0]
      // after a day is from the next one; after a month or a year is from its start ("after October" has October in it)
      else if (name === 'after') q.after = t[1] - t[0] < 2 * 864e5 ? t[1] : t[0]
      else { q.after = t[0]; q.before = t[1] }
    }
  }
  return q
}

export const filtered = (q: Query) => !!(q.from.length || q.to.length || q.subject.length || q.file || q.unread || q.starred || q.after || q.before)

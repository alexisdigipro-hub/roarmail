// Two questions before a mail goes (Alex, 22 Dec 2026): it speaks of an attachment and has none; it goes to an address
// that is almost, but not quite, one you already write to (how money is sent to the wrong IBAN).
const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/ς/g, 'σ')

/** what was written (without the signature and the quote) promises a file */
export const speaksOfFile = (text: string) => {
  const s = plain(text)
  return /(^|[^a-zα-ω])(επισυναπτ|επισυναψ|συνημμεν|σου στελνω το αρχειο|σασ στελνω το αρχειο|(i('| a)m |i have |please find |find |see |is |are )?attached|attaching|(see|find|in) (the )?attachment)/.test(s)
    && !/(χωρισ|without|no|δεν (εχει|υπαρχει)) (καποιο |any )?(συνημμεν|attachment)/.test(s)
}

/** the addresses in To, Cc, Bcc as typed */
export const addressesIn = (...lines: string[]) => [...new Set(lines.join(',').split(/[,;\n]/).map((x) => (x.match(/<([^>]+)>/)?.[1] || x).trim().toLowerCase()).filter((x) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x)))]

function distance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 1) return 9
  // two letters changed places count as one slip
  if (a.length === b.length) { const d = [...a].flatMap((c, i) => (c === b[i] ? [] : [i])); if (d.length === 2 && d[1] === d[0] + 1 && a[d[0]] === b[d[1]] && a[d[1]] === b[d[0]]) return 1 }
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    prev = cur
  }
  return prev[b.length]
}
/** letters that look alike read as one: paypa1, rn for m, Greek and Cyrillic letters */
const looks = (s: string) => plain(s).replace(/[01οоаεеρрсντκімх]/g, (c) => ({ 0: 'o', 1: 'l', ο: 'o', о: 'o', а: 'a', ε: 'e', е: 'e', ρ: 'p', р: 'p', с: 'c', ν: 'v', τ: 't', κ: 'k', і: 'i', м: 'm', х: 'x' } as Record<string, string>)[c] || c).replace(/rn/g, 'm').replace(/vv/g, 'w')

/** the known address this new one is made to look like, or is a slip of; null when it is fine */
export function almost(address: string, known: string[], shared: (domain: string) => boolean): string | null {
  const [local, domain] = address.split('@')
  if (known.includes(address) || !domain) return null
  let hit: string | null = null
  const domains = new Set(known.map((k) => k.split('@')[1]))
  for (const k of known) {
    const [l, d] = k.split('@')
    if (!d) continue
    if (d !== domain && !domains.has(domain)) {
      if (looks(domain) === looks(d) || (d.length >= 7 && distance(domain, d) <= 1)) { if (l === local) return k; hit ||= k }
      // the same person at the same name with another ending (north.gr, north.com)
      else if (l === local && !shared(d) && !shared(domain) && d.split('.')[0].length >= 4 && d.split('.')[0] === domain.split('.')[0]) hit ||= k
    } else if (d === domain && l !== local) {
      if (looks(l) === looks(local)) return k
      // in a company one letter off is a slip; at gmail it is another person, and info1 / info2 are two boxes
      if (!shared(d) && l.length >= 6 && distance(l, local) <= 1 && l.replace(/\d/g, '') !== local.replace(/\d/g, '')) hit ||= k
    }
  }
  return hit
}

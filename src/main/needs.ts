// "Waiting for you" (28 Dec 2026): does a mail ask something of the person who reads it? Read here, on this computer,
// from the words themselves; nothing is sent anywhere. Careful rather than eager: a missed one is still in the Inbox.
const QUOTE = /^(>|On .{5,200} wrote:|Στις .{5,200} (έγραψε|wrote):?|-{2,}\s*(Original|Forwarded|Αρχικό)|From: |Από: |_{8,})/m
const ASKS = /(μπορείς|μπορείτε|μπορούμε|στείλε μου|στείλτε μου|πες μου|πείτε μου|επιβεβαίωσ|περιμένω (την |τη |το |νέα|απάντησ)|ενημέρωσ[εέ] με|ενημερώστε με|could you|can you|would you|please (send|confirm|let|reply|advise|sign)|let me know|waiting (for|to hear))/i

/** only what this mail itself says: no quoted answer, no addresses of pages (they carry question marks) */
export function ownWords(text: string): string {
  const s = String(text || '').replace(/\r/g, '')
  const at = s.search(QUOTE)
  return (at > 0 ? s.slice(0, at) : at === 0 ? '' : s).replace(/https?:\/\/\S+/g, ' ').slice(0, 6000)
}
export function asksSomething(text: string): boolean {
  const s = ownWords(text)
  return /[?\u037e]/.test(s) || /[α-ωά-ώϊϋΐΰ]\s?;(\s|$)/i.test(s) || ASKS.test(s)
}

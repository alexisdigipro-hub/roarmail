// The main process's side of the reader (reader.ts): asks, and answers itself when the reader cannot
import { utilityProcess, type UtilityProcess } from 'electron'

export const READS = ['listNow', 'search', 'promotionsNow', 'files', 'contactList', 'contactDomains', 'needsYou'] as const
export type Read = typeof READS[number]
/** an answer slower than this means a reader that is stuck: it is let go and the main process answers */
const WAIT = 8e3

export class Reader {
  private child: UtilityProcess | null = null
  private ready = false
  private n = 0
  private falls = 0
  private asked = new Map<number, { ok: (v: any) => void; no: (e: Error) => void; h: ReturnType<typeof setTimeout> }>()
  /** the last answers, kept while nothing in the database changed (the key says so) */
  private kept = new Map<string, Promise<unknown>>()

  constructor(private script: string, private db: string, private version: () => string) { this.start() }

  get on() { return this.ready }

  private start() {
    try {
      const c = utilityProcess.fork(this.script, [this.db], { serviceName: 'RoarMail Reader', stdio: 'ignore' })
      this.child = c
      c.on('message', (m: { id: number; ok?: unknown; error?: string }) => {
        if (m.id === 0) { this.ready = true; return }
        const a = this.asked.get(m.id)
        if (!a) return
        this.asked.delete(m.id); clearTimeout(a.h)
        if (m.error) a.no(new Error(m.error)); else a.ok(m.ok)
      })
      c.on('exit', () => this.fell(c))
    } catch { this.child = null }
  }

  private fell(c: UtilityProcess) {
    if (this.child !== c) return
    this.child = null; this.ready = false; this.kept.clear()
    for (const a of this.asked.values()) { clearTimeout(a.h); a.no(new Error('reader gone')) }
    this.asked.clear()
    // it starts again, a few times; after that the main process reads by itself until the next start
    if (++this.falls <= 3) setTimeout(() => this.start(), 2000 * this.falls)
  }

  stop() { const c = this.child; this.child = null; this.ready = false; c?.kill() }

  private ask(name: Read, args: unknown[]): Promise<unknown> {
    return new Promise((ok, no) => {
      const id = ++this.n
      const c = this.child!
      this.asked.set(id, { ok, no, h: setTimeout(() => { this.asked.delete(id); no(new Error('reader slow')); c.kill() }, WAIT) })
      c.postMessage({ id, name, args })
    })
  }

  /** the reader's answer, or own() when there is none */
  async read<T>(name: Read, args: unknown[], own: () => T): Promise<T> {
    if (!this.ready || !this.child) return own()
    const key = `${this.version()}|${name}|${JSON.stringify(args)}`
    let p = this.kept.get(key)
    if (!p) {
      p = this.ask(name, args)
      this.kept.set(key, p)
      p.catch(() => this.kept.delete(key))
      if (this.kept.size > 16) this.kept.delete(this.kept.keys().next().value!)
    }
    try { return await p as T } catch { return own() }
  }
}

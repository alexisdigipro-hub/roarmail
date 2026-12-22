// The reader (Alex, 22 Dec 2026): a process of its own that only reads the database. The long questions (the list, the
// search, Files, Contacts, Promotions) are asked here, so the app's main process, which draws the menus, moves the
// window and talks to the servers, never waits for them. It is the same MailService code on a read-only connection;
// everything that writes stays in the main process. Without it (it did not start, it died) the main process answers itself.
import { MailService } from './mail'
import { openReading } from './store'
import { READS } from './readClient'

const db = openReading(process.argv[2])
const mail: any = Object.assign(Object.create(MailService.prototype), {
  db, memo: new Map(), ownKept: null, knownKept: null, waitingKept: null, listingFiles: false, filesListed: true, emit() {},
})
process.parentPort.on('message', ({ data }: { data: { id: number; name: string; args: unknown[] } }) => {
  let out: { id: number; ok?: unknown; error?: string }
  try {
    if (!(READS as readonly string[]).includes(data.name)) throw new Error('not a read')
    out = { id: data.id, ok: mail[data.name](...data.args) }
  } catch (e: any) { out = { id: data.id, error: String(e?.message || e) } }
  process.parentPort.postMessage(out)
})
process.parentPort.postMessage({ id: 0, ok: 'ready' })

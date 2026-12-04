// What Claude can do in the Roar apps, as the signed-in person. Step 1 (Alex, 4 Dec 2026): RoarMail and RoarTransfer.
// Nothing leaves for anyone else: a mail is only ever saved as a draft, which the person sends themselves
// (Alex: "drafts for sending").

const ROLES = ['inbox', 'sent', 'drafts', 'spam', 'trash', 'archive']
const ROLE_WORDS = { junk: 'spam', spam: 'spam', deleted: 'trash', bin: 'trash', trash: 'trash', archive: 'archive', archived: 'archive', sent: 'sent', drafts: 'drafts', draft: 'drafts', inbox: 'inbox' }

const strip = (h) => String(h || '').replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>|<head[\s\S]*?<\/head>/gi, ' ')
  .replace(/<br\s*\/?>|<\/p>|<\/div>|<\/tr>|<\/li>|<\/h\d>/gi, '\n').replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/[ \t]+/g, ' ').replace(/\n\s*\n\s*\n+/g, '\n\n').trim()
const who = (a) => (a ? (a.name ? `${a.name} <${a.address}>` : a.address) : '')
const people = (v) => (Array.isArray(v) ? v : String(v || '').split(/[,;]/)).map((x) => String(x).trim()).filter(Boolean).map((x) => {
  const m = x.match(/^(.*)<([^>]+)>$/)
  return m ? { name: m[1].replace(/"/g, '').trim(), address: m[2].trim() } : { name: '', address: x }
})

/** the person's mail accounts in RoarMe, with each one's folders found once per call */
function mailbox(sb) {
  let accounts = null
  const folders = new Map()
  const list = async () => {
    if (!accounts) accounts = ((await sb.fn('roarmail-cloud', { action: 'state' })).accounts || [])
    return accounts
  }
  const account = async (v) => {
    const all = await list()
    if (!all.length) throw new Error('No mail accounts in RoarMe yet. In RoarMail on the computer: Settings > Roar Account > My mail in RoarMe > Send to RoarMe; or add one in RoarMe on the phone (ROARMAIL > Add Account).')
    if (!v) { if (all.length === 1) return all[0]; throw new Error(`Say which account: ${all.map((a) => a.email).join(', ')}`) }
    const k = String(v).toLowerCase()
    const a = all.find((x) => x.account_id === v || String(x.email).toLowerCase() === k)
    if (!a) throw new Error(`No account ${v}. The accounts are: ${all.map((a) => a.email).join(', ')}`)
    return a
  }
  const foldersOf = async (a) => {
    if (!folders.has(a.account_id)) folders.set(a.account_id, (await sb.fn('roarmail-cloud', { action: 'folders', account: a.account_id })).folders || [])
    return folders.get(a.account_id)
  }
  /** a folder by its role (inbox, sent, junk...) or its own path */
  const path = async (a, f) => {
    const want = String(f || 'inbox')
    const role = ROLE_WORDS[want.toLowerCase()]
    if (role === 'inbox') return 'INBOX'
    const all = await foldersOf(a)
    if (role) {
      const hit = all.find((x) => x.role === role) || all.find((x) => new RegExp(role === 'spam' ? 'junk|spam' : role, 'i').test(x.path))
      if (!hit) throw new Error(`${a.email} has no ${want} folder.`)
      return hit.path
    }
    const hit = all.find((x) => x.path === want) || all.find((x) => x.path.toLowerCase() === want.toLowerCase() || String(x.name).toLowerCase() === want.toLowerCase())
    if (!hit) throw new Error(`${a.email} has no folder "${want}". Its folders: ${all.map((x) => x.path).join(', ')}`)
    return hit.path
  }
  return { list, account, foldersOf, path }
}

const ACCOUNT = { type: 'string', description: 'The mail account: its email address (or id). May be left out when there is only one.' }
const FOLDER = { type: 'string', description: 'inbox, sent, drafts, junk, trash, archive, or a folder\'s own path as mail_folders gives it. Default inbox.' }
const UID = { type: 'integer', description: 'The mail\'s uid, as mail_list gives it.' }

export const TOOLS = [
  // ---- RoarMail ----------------------------------------------------------------------------------------------------
  {
    name: 'mail_accounts',
    title: 'RoarMail: accounts',
    description: 'The mail accounts the person has in RoarMail through RoarMe, with whether each one works and its unread count in the inbox.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { title: 'Mail Accounts', readOnlyHint: true, openWorldHint: false },
    async run(sb) {
      const box = mailbox(sb)
      const all = await box.list()
      if (!all.length) return { accounts: [], note: 'No mail accounts in RoarMe yet. In RoarMail on the computer: Settings > Roar Account > My mail in RoarMe > Send to RoarMe.' }
      const counts = await sb.fn('roarmail-cloud', { action: 'counts', items: all.filter((a) => a.status !== 'auth').map((a) => ({ account: a.account_id, path: 'INBOX' })) }).catch(() => ({ counts: {} }))
      return {
        accounts: all.map((a) => ({
          email: a.email, id: a.account_id, name: a.own?.name || undefined, working: a.status !== 'auth', problem: a.error || undefined,
          inbox_unread: counts.counts?.[`${a.account_id}|INBOX`]?.unseen, inbox_total: counts.counts?.[`${a.account_id}|INBOX`]?.messages,
        })),
      }
    },
  },
  {
    name: 'mail_folders',
    title: 'RoarMail: folders',
    description: 'The folders of one mail account, with their role (inbox, sent, drafts, spam, trash, archive) and unread counts.',
    inputSchema: { type: 'object', properties: { account: ACCOUNT } },
    annotations: { title: 'Mail Folders', readOnlyHint: true, openWorldHint: false },
    async run(sb, a) {
      const box = mailbox(sb)
      const acc = await box.account(a.account)
      const list = await box.foldersOf(acc)
      const counts = await sb.fn('roarmail-cloud', { action: 'counts', items: list.slice(0, 30).map((f) => ({ account: acc.account_id, path: f.path })) }).catch(() => ({ counts: {} }))
      return { account: acc.email, folders: list.map((f) => ({ path: f.path, role: f.role || undefined, ...(counts.counts?.[`${acc.account_id}|${f.path}`] || {}) })) }
    },
  },
  {
    name: 'mail_list',
    title: 'RoarMail: list or search mail',
    description: 'The newest mail of a folder, or a search in it: unread only, starred only, from someone, words in the mail, or one day. Without an account it looks in every account. Each mail comes with its account, folder and uid, which mail_read, mail_move and mail_mark take.',
    inputSchema: {
      type: 'object',
      properties: {
        account: { type: 'string', description: 'One account (its email). Leave out for all accounts.' },
        folder: FOLDER,
        unread_only: { type: 'boolean' },
        starred_only: { type: 'boolean' },
        from: { type: 'string', description: 'A sender\'s address or name.' },
        text: { type: 'string', description: 'Words to look for in the subject and the mail.' },
        date: { type: 'string', description: 'One day, YYYY-MM-DD.' },
        limit: { type: 'integer', minimum: 1, maximum: 60, description: 'How many, at most per account. Default 20.' },
        page: { type: 'integer', minimum: 0, description: '0 for the newest, 1 for the ones before, and so on.' },
      },
    },
    annotations: { title: 'List Mail', readOnlyHint: true, openWorldHint: false },
    async run(sb, a) {
      const box = mailbox(sb)
      const accs = a.account ? [await box.account(a.account)] : (await box.list()).filter((x) => x.status !== 'auth')
      if (!accs.length) await box.account()
      const items = []
      for (const acc of accs) items.push({ account: acc.account_id, path: await box.path(acc, a.folder).catch((e) => { if (a.account) throw e; return null }) })
      const find = { unseen: !!a.unread_only, flagged: !!a.starred_only, from: a.from || undefined, text: a.text || undefined, on: a.date || undefined }
      const r = await sb.fn('roarmail-cloud', { action: 'list', items: items.filter((x) => x.path), limit: Math.min(60, Math.max(1, a.limit || 20)), page: a.page || 0, find })
      const email = Object.fromEntries(accs.map((x) => [x.account_id, x.email]))
      return {
        mail: (r.items || []).map((m) => ({
          account: email[m.account] || m.account, folder: m.path, uid: m.uid, date: m.date, from: who(m.from), to: (m.to || []).map(who),
          subject: m.subject, unread: !m.seen, starred: m.flagged || undefined, answered: m.answered || undefined, files: m.files || undefined, preview: m.snippet,
        })),
        totals: Object.fromEntries(Object.entries(r.totals || {}).map(([k, v]) => [`${email[k.split('|')[0]] || k.split('|')[0]} ${k.split('|').slice(1).join('|')}`, v])),
        problems: Object.keys(r.errors || {}).length ? Object.fromEntries(Object.entries(r.errors).map(([k, v]) => [email[k] || k, v])) : undefined,
      }
    },
  },
  {
    name: 'mail_read',
    title: 'RoarMail: read a mail',
    description: 'The whole of one mail: who, when, the text and the names of its files. Opening it does not mark it read unless mark_read is true.',
    inputSchema: { type: 'object', required: ['uid'], properties: { account: ACCOUNT, folder: FOLDER, uid: UID, mark_read: { type: 'boolean' } } },
    annotations: { title: 'Read Mail', readOnlyHint: true, openWorldHint: false },
    async run(sb, a) {
      const box = mailbox(sb)
      const acc = await box.account(a.account)
      const path = await box.path(acc, a.folder)
      const m = await sb.fn('roarmail-cloud', { action: 'get', account: acc.account_id, path, uid: a.uid, seen: !!a.mark_read })
      let text = String(m.text || '').trim() || strip(m.html)
      if (text.length > 40000) text = `${text.slice(0, 40000)}\n\n[... the rest of this long mail is left out]`
      return {
        account: acc.email, folder: path, uid: m.uid, date: m.date, subject: m.subject, from: who(m.from), to: (m.to || []).map(who), cc: (m.cc || []).map(who),
        reply_to: (m.replyTo || []).map(who), files: (m.files || []).map((f) => `${f.name} (${f.mime}, ${Math.round((f.size || 0) / 1024)} KB)`), text,
      }
    },
  },
  {
    name: 'mail_draft',
    title: 'RoarMail: write a draft',
    description: 'Writes a mail and keeps it in the account\'s Drafts folder. It is NOT sent: the person opens it in RoarMail (or any mail app), checks it and sends it. For a reply give reply_to (the folder and uid of the mail answered): the draft then answers it in the same conversation, its subject starting with Re: unless one is given.',
    inputSchema: {
      type: 'object',
      required: ['body'],
      properties: {
        account: { type: 'string', description: 'The account it is from (its email). With reply_to, default the account of that mail.' },
        to: { type: 'array', items: { type: 'string' }, description: 'Addresses, as "Name <a@b.com>" or "a@b.com". With reply_to, default the sender of that mail.' },
        cc: { type: 'array', items: { type: 'string' } },
        bcc: { type: 'array', items: { type: 'string' } },
        subject: { type: 'string' },
        body: { type: 'string', description: 'The text of the mail, plain text with line breaks.' },
        reply_to: { type: 'object', properties: { folder: FOLDER, uid: UID, all: { type: 'boolean', description: 'Reply to everyone on it.' } }, required: ['uid'] },
      },
    },
    annotations: { title: 'Draft a Mail', readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    async run(sb, a) {
      const box = mailbox(sb)
      const acc = await box.account(a.account)
      let to = people(a.to), cc = people(a.cc), subject = a.subject || '', inReplyTo, references
      if (a.reply_to?.uid) {
        const path = await box.path(acc, a.reply_to.folder)
        const m = await sb.fn('roarmail-cloud', { action: 'get', account: acc.account_id, path, uid: a.reply_to.uid, seen: false })
        if (!to.length) to = (m.replyTo?.length ? m.replyTo : [m.from]).filter(Boolean)
        if (a.reply_to.all && !a.cc) cc = [...(m.to || []), ...(m.cc || [])].filter((p) => p.address && p.address.toLowerCase() !== acc.email.toLowerCase() && !to.some((t) => t.address === p.address))
        if (!subject) subject = /^re:/i.test(m.subject || '') ? m.subject : `Re: ${m.subject || ''}`
        inReplyTo = m.msgid || undefined
        references = m.msgid || undefined
      }
      if (!to.length && !cc.length) throw new Error('Say who it goes to.')
      const html = `<div>${String(a.body).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>')}</div>`
      const r = await sb.fn('roarmail-cloud', { action: 'draft', account: acc.account_id, to, cc, bcc: people(a.bcc), subject, text: a.body, html, inReplyTo, references })
      return { saved: true, sent: false, account: acc.email, folder: r.path, to: to.map(who), cc: cc.map(who), subject, note: 'Kept in Drafts. Nothing was sent: open it in RoarMail to check and send it.' }
    },
  },
  {
    name: 'mail_mark',
    title: 'RoarMail: read, unread, star',
    description: 'Marks a mail read or unread, starred or not.',
    inputSchema: { type: 'object', required: ['uid'], properties: { account: ACCOUNT, folder: FOLDER, uid: UID, read: { type: 'boolean' }, starred: { type: 'boolean' } } },
    annotations: { title: 'Mark Mail', readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    async run(sb, a) {
      const box = mailbox(sb)
      const acc = await box.account(a.account)
      const path = await box.path(acc, a.folder)
      if (typeof a.read === 'boolean') await sb.fn('roarmail-cloud', { action: 'flag', account: acc.account_id, path, uid: a.uid, flag: 'seen', on: a.read })
      if (typeof a.starred === 'boolean') await sb.fn('roarmail-cloud', { action: 'flag', account: acc.account_id, path, uid: a.uid, flag: 'flagged', on: a.starred })
      return { ok: true }
    },
  },
  {
    name: 'mail_move',
    title: 'RoarMail: move mail',
    description: 'Moves mail of one folder to another: archive, trash, junk, inbox or a folder\'s path. Several uids of the same folder go together. Trash keeps them, as in any mail app; nothing is deleted for good.',
    inputSchema: {
      type: 'object', required: ['uids', 'to'],
      properties: { account: ACCOUNT, folder: FOLDER, uids: { type: 'array', items: { type: 'integer' }, description: 'The uids, as mail_list gives them.' }, to: { type: 'string', description: 'archive, trash, junk, inbox, or a folder\'s path.' } },
    },
    annotations: { title: 'Move Mail', readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    async run(sb, a) {
      const box = mailbox(sb)
      const acc = await box.account(a.account)
      const path = await box.path(acc, a.folder)
      const to = await box.path(acc, a.to)
      if (to === path) return { ok: true, moved: 0, note: 'Already there.' }
      const uids = (a.uids || []).map(Number).filter((n) => n > 0).slice(0, 500)
      await sb.fn('roarmail-cloud', { action: 'bulk', account: acc.account_id, path, op: 'move', to, uids })
      return { ok: true, moved: uids.length, from: path, to }
    },
  },
  // ---- RoarTransfer ------------------------------------------------------------------------------------------------
  {
    name: 'transfers_list',
    title: 'RoarTransfer: my transfers',
    description: 'The files the person sent with RoarTransfer (from roartransfer.com, RoarMe or RoarMail): name, size, when, until when the link works, how many opened and downloaded it, the last download, and the link.',
    inputSchema: {
      type: 'object',
      properties: {
        include_expired: { type: 'boolean', description: 'Also the ones whose link has ended or was stopped. Default false.' },
        search: { type: 'string', description: 'Words in the file\'s name.' },
        limit: { type: 'integer', minimum: 1, maximum: 200, description: 'Default 50.' },
      },
    },
    annotations: { title: 'RoarTransfer Transfers', readOnlyHint: true, openWorldHint: false },
    async run(sb, a) {
      const rows = (await sb.rpc('roar_my_transfers')) || []
      const now = Date.now()
      const q = String(a.search || '').toLowerCase()
      const live = (r) => !r.stopped && !r.deleted && (!r.expires || new Date(r.expires).getTime() > now)
      const list = rows.filter((r) => (a.include_expired || live(r)) && (!q || String(r.name || '').toLowerCase().includes(q)))
        .sort((x, y) => String(y.created_at).localeCompare(String(x.created_at))).slice(0, Math.min(200, a.limit || 50))
      return {
        transfers: list.map((r) => ({
          name: r.name, size_mb: Math.round((Number(r.size) || 0) / 1048576 * 10) / 10, sent: r.created_at, until: r.expires,
          working: live(r), opens: Number(r.opens) || 0, downloads: Number(r.downloads) || 0, last_download: r.last_download || undefined,
          from: r.source || undefined, chat: r.room_title || undefined, link: r.token ? `https://roartransfer.com/${r.token}` : undefined,
        })),
        total: rows.length,
      }
    },
  },
]

export const ROLE_LIST = ROLES

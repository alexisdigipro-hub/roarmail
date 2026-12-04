// RoarMe and PROjects for Claude (Alex, 4 Dec 2026: "put them all"): chats read and searched, a reply put in a chat's
// writing box (roar_drafts; RoarMe takes it into the box, nothing is ever sent from here), PROjects read and their
// tasks added or changed. Every call is made as the person, so RoarMe's own rules (members only, the three chats of a
// project, Show Earlier Messages, notices for one person) decide what is seen.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const fold = (s) => String(s || '').normalize('NFKD').replace(/[̀-̶̲ͯ]/g, '').toLowerCase().replace(/ς/g, 'σ').trim()
const ids = (list) => [...new Set(list.filter((x) => UUID.test(String(x))))]
const DEFAULT_STAGES = [{ id: 'dev', name: 'Development' }, { id: 'prep', name: 'Pre-production' }, { id: 'shoot', name: 'Shooting' }, { id: 'post', name: 'Post-production' }, { id: 'done', name: 'Delivered' }]
const TASK_ST = { todo: 'To do', doing: 'In progress', blocked: 'Blocked', done: 'Done' }
const CHANNELS = { pre: 'Pre Production', prod: 'Production', post: 'Post Production' }

/** the person's chats with readable names, and the people in them */
async function world(sb) {
  const rooms = (await sb.rpc('roar_my_rooms')) || []
  const pids = ids(rooms.flatMap((r) => r.members || []))
  const [people, saved] = await Promise.all([
    pids.length ? sb.select('roar_people', `select=id,username,display_name,last_seen&id=in.(${pids.join(',')})`) : [],
    sb.select('roar_contacts', 'select=person,nickname').catch(() => []),
  ])
  const nick = Object.fromEntries((saved || []).filter((c) => c.nickname).map((c) => [c.person, c.nickname]))
  const ppl = Object.fromEntries((people || []).map((p) => [p.id, p]))
  const nameOf = (id) => (id === sb.me ? 'Me' : nick[id] || ppl[id]?.display_name || (ppl[id]?.username ? `@${ppl[id].username}` : 'Someone'))
  const roomName = (r) => {
    if (r.kind !== 'direct' && r.title) return r.title
    const other = (r.members || []).find((m) => m !== sb.me)
    return other ? nameOf(other) : r.title || 'Saved Messages'
  }
  const handles = (r) => {
    const other = r.kind === 'direct' ? (r.members || []).find((m) => m !== sb.me) : null
    return [roomName(r), r.title, other && ppl[other]?.username, other && `@${ppl[other]?.username}`, other && ppl[other]?.display_name].filter(Boolean).map(fold)
  }
  return { rooms, ppl, nameOf, roomName, handles }
}

/** one chat by its id or its name ("Maria", "@maria", "Night Shoot") */
function pick(w, chat, only) {
  const list = only ? w.rooms.filter(only) : w.rooms
  if (!chat) throw new Error('Say which chat (its name or id; chats_list gives them).')
  const byId = list.find((r) => r.room_id === chat)
  if (byId) return byId
  const q = fold(chat)
  const exact = list.filter((r) => w.handles(r).includes(q))
  if (exact.length === 1) return exact[0]
  const some = (exact.length ? exact : list.filter((r) => w.handles(r).some((h) => h.includes(q))))
  if (some.length === 1) return some[0]
  if (!some.length) throw new Error(`No chat called "${chat}". chats_list shows them all.`)
  throw new Error(`More than one chat fits "${chat}": ${some.slice(0, 8).map((r) => `${w.roomName(r)} (${r.room_id})`).join(', ')}. Use its id.`)
}

/** what a message says, in words (pictures, files, polls and the rest named) */
function said(m) {
  if (typeof m.body === 'string' && m.body.startsWith('e2e1.')) return '[Encrypted message: it can only be read on the person\'s own devices]'
  const f = m.file || {}
  const body = String(m.body || '')
  if (f.poll) return `[Poll] ${f.poll.q || body.replace(/^📊\s*/, '')}${Array.isArray(f.poll.options) ? `: ${f.poll.options.map((o) => o.t || o).join(' / ')}` : ''}`
  if (f.location || f.live) return `[${f.live ? 'Live location' : 'Location'}] ${f.location?.name || f.location?.address || ''} ${f.location?.lat != null ? `(${f.location.lat}, ${f.location.lng ?? f.location.lon})` : ''}`.trim()
  if (f.contact) return `[Contact] ${f.contact.name || ''} @${f.contact.username || ''}`
  if (f.groupcall) return `[Video chat${f.groupcall.link ? ' link' : ''}]`
  if (f.capsule) return '[Locked message]'
  if (f.ordino) return `[Ordino] ${body}`
  if (f.moji) return `[Sticker ${f.moji}]`
  if (m.kind === 'image') return `[Photo${f.name ? ` ${f.name}` : ''}]${body ? ` ${body}` : ''}`
  if (m.kind === 'file' || f.path) {
    const what = f.round ? 'Round video' : /^audio\//.test(f.type || '') || f.voice ? 'Voice or sound' : /^video\//.test(f.type || '') ? 'Video' : 'File'
    return `[${what}${f.name ? `: ${f.name}` : ''}${f.size ? `, ${Math.round(f.size / 1024)} KB` : ''}]${body && body !== f.name ? ` ${body}` : ''}`
  }
  if (m.kind && m.kind !== 'text' && !body) return `[${m.kind}]`
  return body
}

const tidy = (m, w) => ({
  id: m.id, from: w.nameOf(m.user_id), at: m.created_at, text: said(m),
  edited: m.edited_at ? true : undefined, reply_to: m.reply_to || undefined, chat_tab: m.channel ? CHANNELS[m.channel] : undefined,
})

async function hidden(sb, roomId) {
  const q = roomId ? `select=message_id&room_id=eq.${roomId}` : 'select=message_id'
  return new Set(((await sb.select('roar_msg_hides', q).catch(() => [])) || []).map((h) => h.message_id))
}

// ---- PROjects ----------------------------------------------------------------------------------------------------------
async function project(sb, w, name) {
  const room = pick(w, name, (r) => r.project)
  const rows = await sb.select('roar_pro_projects', `select=*&room_id=eq.${room.room_id}`)
  if (!rows?.length) throw new Error('That project\'s workspace is seen only by its Pre Production chat and its admins.')
  return { room, p: rows[0] }
}
const stagesOf = (p) => (Array.isArray(p.stages) && p.stages.length ? p.stages : DEFAULT_STAGES)
const stageName = (p) => (stagesOf(p).find((s) => s.id === p.status) || stagesOf(p)[0])?.name
const field = (p, re) => (Array.isArray(p.fields) ? p.fields : []).find((f) => re.test(f.k || f.name || ''))?.v
const taskOut = (t, w) => ({
  id: t.id, task: t.t, status: TASK_ST[t.s] || t.s, due: t.due || undefined, priority: t.pri && t.pri !== 'normal' ? t.pri : undefined,
  for: Array.isArray(t.who) && t.who.length ? t.who.map(w.nameOf) : undefined,
  subtasks: Array.isArray(t.subs) && t.subs.length ? t.subs.map((s) => ({ task: s.t, done: !!s.d })) : undefined,
})
const tid = () => `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`
async function saveTasks(sb, roomId, tasks) {
  await sb.patch('roar_pro_projects', `room_id=eq.${roomId}`, { tasks, updated_by: sb.me || undefined, updated_at: new Date().toISOString() })
  await sb.fn('roar-hub', { action: 'sync', room: roomId }).catch(() => {}) // a project tied to the TML Hub hears it too
}
function whoIds(w, room, names) {
  if (!Array.isArray(names) || !names.length) return undefined
  const out = []
  for (const n of names) {
    const q = fold(n).replace(/^@/, '')
    const hit = (room.members || []).find((id) => [w.nameOf(id), w.ppl[id]?.username, w.ppl[id]?.display_name].filter(Boolean).map((x) => fold(x).replace(/^@/, '')).some((x) => x === q || x.split(' ')[0] === q))
    if (!hit) throw new Error(`${n} is not in this project's group.`)
    out.push(hit)
  }
  return out
}
const CHAT = { type: 'string', description: 'The chat: its name (a person\'s name or @username, a group\'s title) or its id from chats_list.' }
const PROJECT = { type: 'string', description: 'The project: its group\'s name or id, as projects_list gives it.' }

export const ROARME_TOOLS = [
  {
    name: 'chats_list',
    title: 'RoarMe: chats',
    description: 'The person\'s RoarMe chats, newest first: name, kind (direct, group), whether it is a PROject, unread count and the last message.',
    inputSchema: {
      type: 'object',
      properties: {
        search: { type: 'string', description: 'Words in the chat\'s name.' },
        unread_only: { type: 'boolean' },
        kind: { type: 'string', enum: ['direct', 'group', 'project'] },
        include_archived: { type: 'boolean', description: 'Default false.' },
        limit: { type: 'integer', minimum: 1, maximum: 200, description: 'Default 30.' },
      },
    },
    annotations: { title: 'List Chats', readOnlyHint: true, openWorldHint: false },
    async run(sb, a) {
      const w = await world(sb)
      const q = fold(a.search)
      const list = w.rooms.filter((r) => (a.include_archived || !r.archived) && (!a.unread_only || r.unread > 0)
        && (!a.kind || (a.kind === 'project' ? r.project : a.kind === 'group' ? r.kind !== 'direct' : r.kind === 'direct'))
        && (!q || w.handles(r).some((h) => h.includes(q))))
      return {
        chats: list.slice(0, Math.min(200, a.limit || 30)).map((r) => ({
          id: r.room_id, name: w.roomName(r), kind: r.kind === 'direct' ? 'direct' : 'group', project: r.project || undefined,
          unread: r.unread || 0, muted: r.muted || undefined, archived: r.archived || undefined, members: (r.members || []).length,
          last: r.last_deleted ? '[deleted]' : r.last_body ? `${r.last_user ? `${w.nameOf(r.last_user)}: ` : ''}${said({ body: r.last_body, kind: r.last_kind }).slice(0, 160)}` : undefined,
          last_at: r.last_message_at,
        })),
        total: list.length,
      }
    },
  },
  {
    name: 'chat_read',
    title: 'RoarMe: read a chat',
    description: 'The messages of one chat, oldest to newest, the newest ones by default; before goes further back. Pictures, files, polls and places are named in brackets. Encrypted Chat messages cannot be read here.',
    inputSchema: {
      type: 'object',
      required: ['chat'],
      properties: {
        chat: CHAT,
        limit: { type: 'integer', minimum: 1, maximum: 200, description: 'Default 40.' },
        before: { type: 'string', description: 'Only messages before this time (ISO), to read further back.' },
        since: { type: 'string', description: 'Only messages after this time (ISO).' },
      },
    },
    annotations: { title: 'Read a Chat', readOnlyHint: true, openWorldHint: false },
    async run(sb, a) {
      const w = await world(sb)
      const r = pick(w, a.chat)
      const n = Math.min(200, a.limit || 40)
      let q = `select=id,user_id,body,kind,file,reply_to,created_at,edited_at,channel&room_id=eq.${r.room_id}&deleted_at=is.null&order=created_at.desc&limit=${n + 20}`
      if (a.before) q += `&created_at=lt.${encodeURIComponent(a.before)}`
      if (a.since) q += `&created_at=gt.${encodeURIComponent(a.since)}`
      const [rows, hide] = await Promise.all([sb.select('roar_messages', q), hidden(sb, r.room_id)])
      const msgs = (rows || []).filter((m) => !hide.has(m.id)).slice(0, n).reverse()
      return {
        chat: { id: r.room_id, name: w.roomName(r), kind: r.kind === 'direct' ? 'direct' : 'group', project: r.project || undefined, unread: r.unread || 0 },
        messages: msgs.map((m) => tidy(m, w)),
        more_before: (rows || []).length > n ? msgs[0]?.at : undefined,
      }
    },
  },
  {
    name: 'chats_search',
    title: 'RoarMe: search messages',
    description: 'Messages with these words, newest first, in every chat or in one.',
    inputSchema: {
      type: 'object',
      required: ['text'],
      properties: { text: { type: 'string' }, chat: CHAT, from: { type: 'string', description: 'Only what this person wrote (name or @username).' }, limit: { type: 'integer', minimum: 1, maximum: 100, description: 'Default 30.' } },
    },
    annotations: { title: 'Search Chats', readOnlyHint: true, openWorldHint: false },
    async run(sb, a) {
      const w = await world(sb)
      const words = String(a.text || '').replace(/[*,()%]/g, ' ').trim()
      if (!words) throw new Error('Say what to look for.')
      const r = a.chat ? pick(w, a.chat) : null
      const n = Math.min(100, a.limit || 30)
      let q = `select=id,room_id,user_id,body,kind,file,created_at,channel&deleted_at=is.null&body=ilike.${encodeURIComponent(`*${words}*`)}&order=created_at.desc&limit=${n + 20}`
      if (r) q += `&room_id=eq.${r.room_id}`
      const [rows, hide] = await Promise.all([sb.select('roar_messages', q), hidden(sb, r?.room_id)])
      const byId = Object.fromEntries(w.rooms.map((x) => [x.room_id, x]))
      const who = a.from ? fold(a.from).replace(/^@/, '') : ''
      const hits = (rows || []).filter((m) => !hide.has(m.id) && byId[m.room_id] && (!who || [w.nameOf(m.user_id), w.ppl[m.user_id]?.username].filter(Boolean).some((x) => fold(x).replace(/^@/, '').includes(who))))
      return { found: hits.slice(0, n).map((m) => ({ chat: w.roomName(byId[m.room_id]), chat_id: m.room_id, ...tidy(m, w) })) }
    },
  },
  {
    name: 'chat_draft',
    title: 'RoarMe: write a reply (not sent)',
    description: 'Puts words in a chat\'s writing box in RoarMe as a draft, after anything already waiting there. It is never sent from here: the person opens the chat, reads it and sends it themselves.',
    inputSchema: { type: 'object', required: ['chat', 'text'], properties: { chat: CHAT, text: { type: 'string', description: 'The message, as the person would write it.' } } },
    annotations: { title: 'Draft a Chat Message', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    async run(sb, a) {
      const w = await world(sb)
      const r = pick(w, a.chat)
      const text = String(a.text || '').trim().slice(0, 8000)
      if (!text) throw new Error('Nothing to write.')
      const had = await sb.select('roar_drafts', `select=body&room_id=eq.${r.room_id}`).catch(() => [])
      const body = had?.[0]?.body ? `${had[0].body}\n\n${text}`.slice(0, 8000) : text
      await sb.insert('roar_drafts', { room_id: r.room_id, body }, true)
      return { chat: w.roomName(r), sent: false, note: 'In the chat\'s writing box in RoarMe, waiting for the person to send it.' }
    },
  },
  // ---- PROjects ----------------------------------------------------------------------------------------------------
  {
    name: 'projects_list',
    title: 'PROjects: list',
    description: 'The person\'s PROjects (groups made projects in RoarMe): stage, shoot day, artist or client, title, category and open tasks.',
    inputSchema: { type: 'object', properties: { include_delivered: { type: 'boolean', description: 'Default false.' } } },
    annotations: { title: 'List PROjects', readOnlyHint: true, openWorldHint: false },
    async run(sb, a) {
      const w = await world(sb)
      const mine = w.rooms.filter((r) => r.project)
      if (!mine.length) return { projects: [], note: 'No PROjects. In RoarMe: Settings > PROjects, then a group\'s long press > Make It a Project.' }
      const rows = (await sb.select('roar_pro_projects', `select=room_id,status,stages,due,fields,tasks&room_id=in.(${mine.map((r) => r.room_id).join(',')})`)) || []
      const by = Object.fromEntries(rows.map((p) => [p.room_id, p]))
      const out = mine.map((r) => {
        const p = by[r.room_id]
        if (!p) return { id: r.room_id, name: w.roomName(r), note: 'Its workspace is seen only by Pre Production and the admins.' }
        const tasks = Array.isArray(p.tasks) ? p.tasks : []
        return {
          id: r.room_id, name: w.roomName(r), stage: stageName(p), shoot_day: p.due || undefined,
          artist_or_client: field(p, /artist|client/i), title: field(p, /^title$/i), category: field(p, /category/i),
          open_tasks: tasks.filter((t) => t.s !== 'done').length, unread: r.unread || 0,
        }
      })
      return { projects: a.include_delivered ? out : out.filter((x) => !/deliver/i.test(x.stage || '')) }
    },
  },
  {
    name: 'project_read',
    title: 'PROjects: read a project',
    description: 'One PROject\'s workspace: stage, shoot day, details, brief, tasks (with their ids), locations, ordinos, songs, and the newest files and photos sent in its chats.',
    inputSchema: { type: 'object', required: ['project'], properties: { project: PROJECT } },
    annotations: { title: 'Read a PROject', readOnlyHint: true, openWorldHint: false },
    async run(sb, a) {
      const w = await world(sb)
      const { room, p } = await project(sb, w, a.project)
      const files = (await sb.select('roar_messages', `select=id,user_id,body,kind,file,created_at,channel&room_id=eq.${room.room_id}&deleted_at=is.null&kind=in.(image,file)&order=created_at.desc&limit=40`).catch(() => [])) || []
      const ord = [...(Array.isArray(p.hub_ordinos) ? p.hub_ordinos : []), ...(Array.isArray(p.ordinos) ? p.ordinos : [])]
      return {
        id: room.room_id, name: w.roomName(room), stage: stageName(p), stages: stagesOf(p).map((s) => s.name), shoot_day: p.due || undefined,
        details: (Array.isArray(p.fields) ? p.fields : []).filter((f) => f.v).map((f) => ({ [f.k || f.name || 'field']: f.v })),
        brief: p.brief || undefined,
        team: (room.members || []).map(w.nameOf),
        tasks: (Array.isArray(p.tasks) ? p.tasks : []).map((t) => taskOut(t, w)),
        locations: (Array.isArray(p.scouts) ? p.scouts : []).map((s) => ({ name: s.name, address: s.address || undefined, type: s.type || undefined, status: s.st === 'yes' || s.st === 'confirmed' ? 'Confirmed' : s.st === 'no' || s.st === 'rejected' ? 'Rejected' : 'Option', contact: s.contact || undefined, phone: s.phone || undefined, permit: s.permit || undefined, notes: s.notes || undefined, map: s.mapsUrl || undefined, photos: Array.isArray(s.photos) ? s.photos.length : 0 })),
        ordinos: ord.map((o) => ({ name: [o.artist, o.title].filter(Boolean).join(' – ') || o.label || 'Ordino', date: o.date || undefined, call: o.call || undefined, place: o.place || undefined, link: o.link || o.url || undefined })),
        songs: (Array.isArray(p.hub_music) ? p.hub_music : []).map((t) => t.name).filter(Boolean),
        files: files.map((m) => ({ from: w.nameOf(m.user_id), at: m.created_at, what: said(m), chat_tab: m.channel ? CHANNELS[m.channel] : undefined })),
      }
    },
  },
  {
    name: 'project_task_add',
    title: 'PROjects: add a task',
    description: 'Adds a task to a PROject\'s Tasks, with a due date, a priority and who it is for when given. A project tied to the TML Hub gets it too.',
    inputSchema: {
      type: 'object',
      required: ['project', 'task'],
      properties: {
        project: PROJECT,
        task: { type: 'string', description: 'What has to be done, in a few words.' },
        due: { type: 'string', description: 'YYYY-MM-DD' },
        priority: { type: 'string', enum: ['normal', 'high', 'urgent'] },
        for: { type: 'array', items: { type: 'string' }, description: 'Names or @usernames of people in the project\'s group.' },
        subtasks: { type: 'array', items: { type: 'string' } },
      },
    },
    annotations: { title: 'Add a PROject Task', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    async run(sb, a) {
      const w = await world(sb)
      const { room, p } = await project(sb, w, a.project)
      const words = String(a.task || '').trim().slice(0, 200)
      if (!words) throw new Error('Say what the task is.')
      if (a.due && !/^\d{4}-\d{2}-\d{2}$/.test(a.due)) throw new Error('The due date is YYYY-MM-DD.')
      const who = whoIds(w, room, a.for)
      const t = { id: tid(), t: words, s: 'todo', ...(a.due ? { due: a.due } : {}), ...(a.priority && a.priority !== 'normal' ? { pri: a.priority } : {}), ...(who ? { who } : {}),
        ...(Array.isArray(a.subtasks) && a.subtasks.length ? { subs: a.subtasks.slice(0, 30).map((x) => ({ id: tid(), t: String(x).slice(0, 200), d: false })) } : {}) }
      await saveTasks(sb, room.room_id, [...(Array.isArray(p.tasks) ? p.tasks : []), t])
      return { project: w.roomName(room), added: taskOut(t, w) }
    },
  },
  {
    name: 'project_task_update',
    title: 'PROjects: change a task',
    description: 'Changes one task of a PROject: done, its status, words, due date, priority or who it is for. Find the task by its id from project_read, or by its words.',
    inputSchema: {
      type: 'object',
      required: ['project', 'task'],
      properties: {
        project: PROJECT,
        task: { type: 'string', description: 'The task\'s id, or words from it.' },
        done: { type: 'boolean' },
        status: { type: 'string', enum: ['todo', 'doing', 'blocked', 'done'] },
        rename: { type: 'string' },
        due: { type: 'string', description: 'YYYY-MM-DD, or empty to clear it.' },
        priority: { type: 'string', enum: ['normal', 'high', 'urgent'] },
        for: { type: 'array', items: { type: 'string' } },
      },
    },
    annotations: { title: 'Update a PROject Task', readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    async run(sb, a) {
      const w = await world(sb)
      const { room, p } = await project(sb, w, a.project)
      const tasks = Array.isArray(p.tasks) ? [...p.tasks] : []
      const q = fold(a.task)
      let i = tasks.findIndex((t) => t.id === a.task)
      if (i < 0) {
        const fits = tasks.map((t, k) => [t, k]).filter(([t]) => fold(t.t).includes(q))
        if (fits.length > 1) throw new Error(`More than one task fits: ${fits.slice(0, 6).map(([t]) => `${t.t} (${t.id})`).join(', ')}.`)
        i = fits[0]?.[1] ?? -1
      }
      if (i < 0) throw new Error('No such task in this project.')
      const t = { ...tasks[i] }
      if (a.done != null) t.s = a.done ? 'done' : (t.s === 'done' ? 'todo' : t.s)
      if (a.status) t.s = a.status
      if (a.rename) t.t = String(a.rename).slice(0, 200)
      if (a.due !== undefined) { if (a.due && !/^\d{4}-\d{2}-\d{2}$/.test(a.due)) throw new Error('The due date is YYYY-MM-DD.'); if (a.due) t.due = a.due; else delete t.due }
      if (a.priority) { if (a.priority === 'normal') delete t.pri; else t.pri = a.priority }
      if (a.for) t.who = whoIds(w, room, a.for)
      tasks[i] = t
      await saveTasks(sb, room.room_id, tasks)
      return { project: w.roomName(room), task: taskOut(t, w) }
    },
  },
]

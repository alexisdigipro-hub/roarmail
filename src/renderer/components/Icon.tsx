// RoarMail's own line icons (24px grid, 1.6 stroke).
const P: Record<string, string> = {
  // New message (Alex, 3 Nov 2026: a clearer, bigger one): a sheet with a pen over its corner
  newmail: 'M11 4.5H6.5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V13M17.6 3.9a2 2 0 0 1 2.8 2.8L12.8 14.3l-3.6.9.9-3.6z',
  sun: 'M12 12m-4 0a4 4 0 1 0 8 0a4 4 0 1 0-8 0M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4',
  moon: 'M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z',
  compose: 'M4 20h4L19 9a2.1 2.1 0 0 0-3-3L5 17v3zM14 7l3 3',
  reply: 'M10 8 5 12.5l5 4.5M5 12.5h9a5 5 0 0 1 5 5V19',
  replyAll: 'M11 8l-5 4.5 5 4.5M7 8l-5 4.5L7 17M6 12.5h8a5 5 0 0 1 5 5V19',
  forward: 'M14 8l5 4.5-5 4.5M19 12.5h-9a5 5 0 0 0-5 5V19',
  archive: 'M4 5h16v4H4zM5.5 9v10h13V9M10 13h4',
  trash: 'M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12M10.5 11v5M13.5 11v5',
  star: 'M12 4l2.4 5 5.4.6-4 3.7 1.1 5.3L12 16l-4.9 2.6 1.1-5.3-4-3.7 5.4-.6z',
  dot: 'M12 12m-4 0a4 4 0 1 0 8 0a4 4 0 1 0-8 0',
  search: 'M11 11m-6 0a6 6 0 1 0 12 0a6 6 0 1 0-12 0M20 20l-4.5-4.5',
  refresh: 'M19 12a7 7 0 1 1-2.1-5M19 4v4h-4',
  inbox: 'M4 13l2.5-7h11L20 13v6H4zM4 13h5l1 2h4l1-2h5',
  sent: 'M4 12l16-8-6 16-2.5-6.5z',
  drafts: 'M6 3h9l4 4v14H6zM14 3v5h5',
  spam: 'M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7zM12 8v5M12 16v.5',
  folder: 'M3.5 7V18h17V8.5h-9L9.5 6h-6z',
  all: 'M5 6h14M5 12h14M5 18h14',
  clip: 'M16.5 7.5 9 15a2 2 0 0 0 3 3l7.5-7.5a4 4 0 0 0-6-6L6 12a6 6 0 0 0 8.5 8.5L20 15',
  plus: 'M12 5v14M5 12h14',
  close: 'M6 6l12 12M18 6 6 18',
  chevron: 'M9 6l6 6-6 6',
  image: 'M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5M15.5 9.5m-1.5 0a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0',
  download: 'M12 4v11M7 10.5 12 15l5-4.5M5 19h14',
  more: 'M6 12h.01M12 12h.01M18 12h.01',
  unread: 'M4 7l8 6 8-6M4 6h16v12H4z',
  shield: 'M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6zM8.5 12l2.5 2.5 4.5-5',
  shieldAlert: 'M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6zM12 8v5M12 16v.5',
  info: 'M12 12m-9 0a9 9 0 1 0 18 0a9 9 0 1 0-18 0M12 11v5M12 8v.5',
  block: 'M12 12m-8 0a8 8 0 1 0 16 0a8 8 0 1 0-16 0M6.4 6.4l11.2 11.2',
  lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  clock: 'M12 12m-8.5 0a8.5 8.5 0 1 0 17 0a8.5 8.5 0 1 0-17 0M12 7.5V12l3 2',
  recent: 'M3.5 12a8.5 8.5 0 1 0 2.6-6.1L3.5 8.4M3.5 4v4.4h4.4M12 7.8V12l3 1.8',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0',
  palette: 'M12 3a9 9 0 1 0 0 18c1.2 0 1.8-.8 1.8-1.7 0-.5-.2-.9-.5-1.2-.3-.3-.5-.7-.5-1.2 0-1 .8-1.7 1.8-1.7H17a4 4 0 0 0 4-4C21 6.6 17 3 12 3zM7.5 11.5h.01M10 7.5h.01M14.5 7.5h.01M17 11h.01',
  keyboard: 'M3 7h18v11H3zM7 11h.01M11 11h.01M15 11h.01M8 15h8',
  type: 'M4 19 9.5 5h1L16 19M6.2 14h7.6M16.5 19l2.5-7 2.5 7M17.4 16.7h3.2',
  // a four-pointed spark: the AI in a new message
  spark: 'M12 3.5l1.9 5.6 5.6 1.9-5.6 1.9L12 18.5l-1.9-5.6L4.5 11l5.6-1.9zM18.5 3.5v3M17 5h3',
  // half dark, half light: the white page behind the text (Composer, dark mode)
  paper: 'M12 12m-8.5 0a8.5 8.5 0 1 0 17 0a8.5 8.5 0 1 0-17 0M12 3.5v17M12 7.5h4.6M12 12h6.4M12 16.5h4.6',
  aa: 'M3 18 7.5 6h1L13 18M4.6 14h6.8M15.5 18c0-2.5 1.5-3.5 3.5-3.5h2V18M21 14.5V13c0-1.7-1-2.5-2.6-2.5-1 0-1.9.4-2.4 1',
  emoji: 'M12 12m-8.5 0a8.5 8.5 0 1 0 17 0a8.5 8.5 0 1 0-17 0M8.5 14.5c.9 1.3 2.1 2 3.5 2s2.6-.7 3.5-2M9 9.5h.01M15 9.5h.01',
  roarUp: 'M12 15V4M7.5 8.5 12 4l4.5 4.5M5 14v5h14v-5',
  clearFmt: 'M6 5h11M11.5 5 8 19M5 19h6M15 14l5 5M20 14l-5 5',
  alignL: 'M4 6h16M4 10h10M4 14h16M4 18h10',
  alignC: 'M4 6h16M7 10h10M4 14h16M7 18h10',
  alignR: 'M4 6h16M10 10h10M4 14h16M10 18h10',
  listUl: 'M9 7h11M9 12h11M9 17h11M5 7h.01M5 12h.01M5 17h.01',
  listOl: 'M10 7h10M10 12h10M10 17h10M4 5.5h1.5V9M4 9h3M4 14.5c.4-.6 1-.9 1.6-.9.8 0 1.3.5 1.3 1.1 0 .9-1.2 1.6-2.9 2.8h3',
  indent: 'M4 6h16M11 10h9M11 14h9M4 18h16M4 9.5l3 2.5-3 2.5',
  outdent: 'M4 6h16M11 10h9M11 14h9M4 18h16M7 9.5 4 12l3 2.5',
  check: 'M5 12.5l4.5 4.5L19 7',
  chat: 'M5 5h14v10H10l-4 4v-4H5z',
  phone: 'M6.5 4h3l1.5 4-2 1.3a10 10 0 0 0 5.7 5.7L16 13l4 1.5v3A2 2 0 0 1 18 19.5 15.5 15.5 0 0 1 4.5 6 2 2 0 0 1 6.5 4z',
  person: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20a7.5 7.5 0 0 1 15 0',
  target: 'M12 12m-8 0a8 8 0 1 0 16 0a8 8 0 1 0-16 0M12 12m-4 0a4 4 0 1 0 8 0a4 4 0 1 0-8 0M12 12h.01',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3.5v4M16 3.5v4M12 14h.01',
  sort: 'M7 5v14M4 16l3 3 3-3M14 7h6M14 12h4.5M14 17h3',
  sliders: 'M4 7h9M17 7h3M15 5v4M4 17h3M11 17h9M9 15v4M4 12h13M20 12h0',
  roar: 'M8 10.5a1.6 2 0 1 0 0-.01M12 8a1.6 2 0 1 0 0-.01M16 10.5a1.6 2 0 1 0 0-.01M6.5 14.5a1.5 1.8 0 1 0 0-.01M12 13c-2.6 0-4.5 2.6-4.5 4.4 0 1.4 1.2 2.1 2.4 2.1.9 0 1.4-.4 2.1-.4s1.2.4 2.1.4c1.2 0 2.4-.7 2.4-2.1C16.5 15.6 14.6 13 12 13zM17.5 14.5a1.5 1.8 0 1 0 0-.01',
  chart: 'M4 20h16M7 16v-5M12 16V6M17 16v-8',
  alignJ: 'M5 7h14M5 11h14M5 15h14M5 19h14',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  unlink: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1M4 4l16 16',
  quote: 'M6 17c-1.5 0-2-1.2-2-2.6C4 11 6 8 9 7M14 17c-1.5 0-2-1.2-2-2.6C12 11 14 8 17 7M6 17a2 2 0 1 0 0-4M14 17a2 2 0 1 0 0-4',
  rule: 'M4 12h16M7 8h10M7 16h10',
  undo: 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
  redo: 'M15 14l5-5-5-5M20 9H10a6 6 0 0 0 0 12h3',
  marker: 'M15 4l5 5-9 9H6v-5zM4 21h16',
  sidebar: 'M4 5h16v14H4zM9.5 5v14M6 8.5h1.5M6 11.5h1.5',
  // a funnel (Settings > Rules), a page of lines (Templates), a printer
  funnel: 'M4 5h16l-6 7.5V19l-4-2v-4.5z',
  template: 'M5 4h14v16H5zM8 8h8M8 12h8M8 16h5',
  print: 'M7 9V4h10v5M7 17H4v-8h16v8h-3M7 14h10v6H7z',
  up: 'M12 19V5M6 11l6-6 6 6',
  down: 'M12 5v14M6 13l6 6 6-6',
  tasks: 'M9 6h11M9 12h11M9 18h11M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2',
  // a cog: eight teeth round a ring, the hole in the middle
  gear: 'M10.3 3h3.4l.5 2.4 1.6.9 2.3-.8 1.7 2.9-1.8 1.6v1.9l1.8 1.6-1.7 2.9-2.3-.8-1.6.9-.5 2.4h-3.4l-.5-2.4-1.6-.9-2.3.8-1.7-2.9 1.8-1.6v-1.9L4.2 8.4l1.7-2.9 2.3.8 1.6-.9zM12 9.2a2.8 2.8 0 1 0 0 5.6a2.8 2.8 0 1 0 0-5.6',
}

/** an icon as a small PNG for the system's menus (3 Nov 2026): drawn in black on a clear square, the Mac tints it */
export function iconPng(name: string, px = 32): string {
  const c = document.createElement('canvas')
  c.width = c.height = px
  const g = c.getContext('2d')
  if (!g || !P[name]) return ''
  g.scale(px / 24, px / 24)
  g.lineWidth = 1.7; g.lineCap = 'round'; g.lineJoin = 'round'
  g.strokeStyle = navigator.platform.startsWith('Mac') ? '#000' : '#808080'
  g.stroke(new Path2D(P[name]))
  return c.toDataURL('image/png')
}
/** every icon's name */
export const ICON_NAMES = Object.keys(P)

export function Icon({ name, size = 18, filled = false }: { name: keyof typeof P | string; size?: number; filled?: boolean }) {
  return (
    <svg className="ic" width={size} height={size} viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor"
      strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={P[name] || P.folder} />
    </svg>
  )
}

export const folderIcon = (role: string | null) =>
  role === 'inbox' ? 'inbox' : role === 'sent' ? 'sent' : role === 'drafts' ? 'drafts' : role === 'trash' ? 'trash'
    : role === 'spam' ? 'spam' : role === 'archive' ? 'archive' : role === 'flagged' ? 'star' : role === 'all' ? 'all' : role === 'snoozed' ? 'clock' : role === 'recent' ? 'recent' : role === 'waiting' ? 'reply' : 'folder'

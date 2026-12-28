// The one door between the RoarMail screens and the mail engine. The desktop app implements it over
// Electron IPC (src/preload). A later Hub version can implement the same interface over a server bridge,
// so the screens never change.

export type Tls = 'tls' | 'starttls' | 'none'
export type FolderRole = 'inbox' | 'sent' | 'drafts' | 'trash' | 'spam' | 'archive' | 'all' | 'flagged' | 'snoozed' | 'waiting' | 'recent'

export interface ServerConfig {
  email: string
  displayName: string
  username: string
  imapHost: string; imapPort: number; imapTls: Tls
  smtpHost: string; smtpPort: number; smtpTls: Tls
  provider: 'imap' | 'gmail' | 'microsoft' | 'icloud' | 'yahoo'
  /** shown under the password field, e.g. "Gmail needs an app password" */
  hint?: string
}

export interface Account {
  id: string
  email: string
  displayName: string
  color: string
  provider: ServerConfig['provider']
  imapHost: string; imapPort: number; imapTls: Tls
  smtpHost: string; smtpPort: number; smtpTls: Tls
  username: string
  signatureId: string | null
  state: 'connecting' | 'online' | 'offline' | 'error'
  error?: string
  /** off: kept on this computer but not synced, hidden from the lists (Settings > Accounts) */
  enabled: boolean
  /** a name for the account itself, shown above its folders ("Work", "Studio"); empty = the sender name */
  description: string
  /** other addresses this account sends as (the From picker) */
  aliases: Alias[]
  /** what is downloaded ahead: every message with its attachments, the newest ones, or attachments only when opened */
  attachments: 'all' | 'recent' | 'none'
  /** the folders RoarMail uses for each role, chosen in Settings > Accounts (path, or '' for the server's choice) */
  roles: Partial<Record<'drafts' | 'sent' | 'spam' | 'trash' | 'archive', string>>
  /** erase what sat in Trash / Junk longer than this many days (0 = never) */
  trashDays: number
  junkDays: number
  /** unread in this account's inbox (the number on its icon in the rail) */
  unread: number
  /** the account's picture (a small PNG data URL), shown in the rail; null = its initials */
  avatar: string | null
}

export interface Alias { id: string; email: string; name: string }

/** Settings > Accounts > Server: what can be changed after the account is added */
export interface AccountPatch {
  displayName?: string; color?: string; signatureId?: string | null
  enabled?: boolean; description?: string; attachments?: Account['attachments']
  roles?: Account['roles']; trashDays?: number; junkDays?: number
  /** null removes the picture */
  avatar?: null
}

export interface Folder {
  id: string
  accountId: string
  path: string
  name: string
  role: FolderRole | null
  unread: number
  total: number
  depth: number
  /** the colour chosen in its right-click menu; none = grey */
  color?: string | null
}

/** what a folder's right-click menu asks for (the window then asks for a name, a colour or a yes) */
export type FolderMenuChoice = 'new' | 'sub' | 'rename' | 'custom' | 'hide' | 'read' | 'empty' | 'sync' | 'rules' | 'delete' | 'nocolor' | `c:${string}`

/**
 * Settings > Rules (Oct 2026): what new mail is checked for, and what is then done with it. A rule runs on mail
 * arriving in an inbox, top rule first, and by hand on a folder (its right-click menu, Run Rules).
 */
export type RuleField = 'from' | 'to' | 'subject' | 'attachment' | 'list'
/** "contains" for from (name or address), to (To and Cc), subject and list (the List-Id header); attachment needs no value */
export interface RuleCondition { field: RuleField; value: string }
/** move goes to a folder of the same account as the message (other accounts' mail is left where it is) */
export interface RuleAction { kind: 'move' | 'read' | 'flag' | 'archive'; folderId?: string }
export interface Rule {
  id: string; name: string; enabled: boolean
  /** every condition must hold, or any one of them */
  match: 'all' | 'any'
  conditions: RuleCondition[]; actions: RuleAction[]
}

/** Settings > Templates: a saved text to drop into a message; {name} {first} {project} {date} are filled in */
export interface Template { id: string; name: string; subject: string; html: string }

/** a calendar invitation in a message (a text/calendar part or an .ics file), read by src/main/ics.ts */
/** one line of the "Waiting for you" card: an invitation with no answer, a mail that asks you something, a question of yours with no reply */
export interface NeedItem { kind: 'invite' | 'asks' | 'silent'; key: string; row: MessageRow; at: number }
export interface Invite {
  method: 'REQUEST' | 'CANCEL' | 'REPLY' | 'PUBLISH' | string
  uid: string
  title: string
  /** UTC ms; for an all-day event, midnight UTC of its first day */
  start: number
  end: number | null
  allDay: boolean
  location: string
  organizer: Address | null
  /** how this account answered: on the server's copy, or what was sent from here */
  answer: InviteAnswer | null
}
export type InviteAnswer = 'accepted' | 'tentative' | 'declined'

/** Statistics (29 Oct 2026); sizes in bytes, from what is downloaded except quota (the server's own count) */
export interface MailStats {
  accounts: {
    id: string; email: string; name: string; color: string
    quota: { used: number; limit: number } | null
    messages: number; unread: number; bytes: number; withAttachments: number; attachmentBytes: number
    folders: { name: string; role: FolderRole | null; count: number; onServer: number; bytes: number }[]
  }[]
  senders: { email: string; name: string; count: number; bytes: number; withAttachments: number }[]
  biggest: { id: string; accountId: string; subject: string; from: string; bytes: number; date: number; attachments: boolean }[]
  /** what RoarMail keeps on this computer (downloaded messages) */
  cache: number
}

export interface Address { name?: string; address: string }

/** a line of a right-click menu (popMenu): null is a separator; sub opens a submenu; checked draws a tick */
/** icon: one of the app's line icons by name (components/Icon.tsx), drawn in the menu (3 Nov 2026) */
export type MenuItem = { id?: string; label: string; enabled?: boolean; checked?: boolean; icon?: string; sub?: MenuItem[] } | null

/** Contacts (29 Oct 2026): a person in the address book; built from mail, signatures, imports and what was typed */
export type ContactGroup = 'people' | 'vip' | 'team' | 'clients' | 'crew' | 'blocked' | 'written' | 'recent' | `@${string}`
export interface Contact {
  email: string; name: string; phone: string; company: string; title: string; website: string; notes: string
  groups: string[]; vip: boolean; blocked: boolean
  /** messages from them, and the newest one's time */
  count: number; last: number
}
export interface ContactFull extends Contact {
  /** a photo was chosen for them by hand */
  hasPhoto?: boolean
  recent: MessageRow[]
  files: { id: string; filename: string; size: number; mime: string; date: number }[]
}
/** Files (29 Oct 2026): every attachment in every account, with the message it came in */
export type FileKind = 'pdf' | 'image' | 'video' | 'audio' | 'doc' | 'sheet' | 'slides' | 'script' | 'archive' | 'other'
export interface MailFile {
  id: string; filename: string; size: number; mime: string; kind: FileKind
  date: number; fromName: string; fromEmail: string; subject: string; accountId: string; messageId: string
}
export type ContactPatch = Partial<Pick<Contact, 'name' | 'phone' | 'company' | 'title' | 'website' | 'notes' | 'groups' | 'vip'>>

/** a row of the list: a whole conversation (its newest message), or a single message in search */
export interface MessageRow {
  id: string
  accountId: string
  threadId: string | null
  fromName: string
  fromEmail: string
  subject: string
  snippet: string
  date: number
  seen: boolean
  flagged: boolean
  answered: boolean
  hasAttachments: boolean
  /** messages of the conversation in this view (what an action on the row applies to) */
  ids: string[]
  count: number
}

export interface Attachment { id: string; filename: string; mime: string; size: number; inline: boolean }

export interface MessageFull extends MessageRow {
  to: Address[]
  cc: Address[]
  replyTo?: string
  messageId?: string
  references?: string
  html?: string
  text?: string
  attachments: Attachment[]
  inlineImages: Record<string, string>
  imagesAllowed: boolean
  listUnsubscribe?: string
  /** the list offers RFC 8058 one-click unsubscribe */
  oneClickUnsubscribe?: boolean
  security: Security
  senderBlocked: boolean
  /** a calendar invitation (or its cancellation) carried by the message */
  invite?: Invite | null
}

/** what the reader warns about: failed sender checks, a display name posing as another address, replies going elsewhere;
 *  since 1 Nov 2026 also a brand from the wrong address, an address made to look like a brand's, a dangerous file,
 *  links that show one site and open another, and a first mail that pushes (password, payment, "urgent") */
export type SecurityWarning = 'auth' | 'nameSpoof' | 'replyTo' | 'brand' | 'lookalike' | 'attachment' | 'links' | 'urgent'
export interface Security {
  auth: 'pass' | 'fail' | 'none'
  warnings: SecurityWarning[]
  replyTo?: string
  /** danger: the red "Careful" banner, every link asks first, no pictures from the web; notice: one milder warning */
  level: 'ok' | 'notice' | 'danger'
  /** the brand the mail claims to be, or whose address it imitates */
  brand?: string
  /** the files that could run something or hide what they are */
  files?: string[]
  /** how many links show one site and open another */
  links?: number
}

/** a block in Settings > Privacy: an address, a sender's name (from any address) or a whole domain */
export interface BlockItem { kind: 'email' | 'name' | 'domain' | 'brand'; value: string; label: string }

/** what a panel window asks of the main window */
export type PanelAction =
  | { do: 'scope'; accountId: string; person?: string; role?: FolderRole }
  | { do: 'addAccount' }
  | { do: 'contacts'; email?: string }
  | { do: 'openMail'; id: string; subject: string }

/** the Roar Account's sync of RoarMail's setup (Settings > Roar Account) */
export interface SyncState { on: boolean; signedIn: boolean; at: number; error: string; /** accounts that came from another computer and need their password here */ added?: number }
export type AiProvider = 'roar' | 'claude' | 'openai'
export interface AiStatus { provider: AiProvider; claude: boolean; openai: boolean; signedIn?: boolean }

/** the Promotions pill above the Inbox (1 Nov 2026): unread and all promotions there, and the senders never opened */
export interface PromoCount { unread: number; total: number; senders: number }

/** what the list shows: one folder, or the unified inbox (accountId 'all') */
export interface ListScope {
  accountId: string | 'all'; folderId?: string; role?: FolderRole
  /** the filter buttons above the list (Airmail's): only unread, starred, with attachments, or from today */
  filter?: ListFilter
  /** newest first (default) or oldest first; with another sort, reversed */
  oldest?: boolean
  /** Airmail's sort menu: by date (default), sender, subject, unread first, attachments first, account */
  sort?: ListSort
  /** the calendar button: only mail from this day (any time in it) */
  day?: number
  /** the person button: all mail from or to this address, in every folder but Trash and Junk */
  person?: string
  /** a Roar Account project (3 Nov 2026): the mail from and to its senders */
  project?: string
}
/** a Roar Account project as RoarMail sees it: its name, colour and the senders whose mail belongs to it */
export interface RoarProject { id: string; name: string; color: string; senders: string[] }
/** promos: mail from lists (List-Unsubscribe) and quiet senders, kept apart from the Inbox (1 Nov 2026) */
export type ListFilter = 'unread' | 'flagged' | 'attachments' | 'today' | 'threads' | 'promos'
export type ListSort = 'date' | 'sender' | 'subject' | 'unread' | 'attachments' | 'account'

export interface Draft {
  /** local draft id, set once saved */
  id?: string
  accountId: string
  to: string
  cc?: string
  bcc?: string
  subject: string
  html: string
  text: string
  inReplyTo?: string
  references?: string
  replyToMessageId?: string
  /** an alias of the account to send as (identities); none = the account's own address */
  identityId?: string
  /** the ! next to the subject: sent as the X-Priority / Importance headers */
  priority?: 'high' | 'normal' | 'low'
  /** where answers go, when not the sender (the header-fields menu's Reply-To) */
  replyTo?: string
  /** the server draft (a message in Drafts) this one replaces */
  replacesMessageId?: string
  attachments?: string[] // local file paths
}

export interface OutboxItem { id: string; to: string; subject: string; sendAt: number; status: 'queued' | 'sending' | 'failed'; error?: string; scheduled: boolean }

export interface SnoozedItem { id: string; accountId: string; subject: string; fromName: string; until: number | null }

export interface Signature { id: string; name: string; html: string }

export interface Settings {
  undoSendSeconds: number; swipeLeft: SwipeAction; swipeRight: SwipeAction
  /** where a new message opens (Alex, 4 Dec 2026): a window of its own, or the reading pane on the right */
  composeIn: 'window' | 'pane'
  /** remove tracking pixels even when images are shown */
  blockTrackers: boolean
  /** take utm_ and similar tracking tags off links before opening them */
  stripTracking: boolean
  /** ask for Touch ID on start, after sleep and after lockAfter minutes away */
  lock: boolean
  lockAfter: number
  /** start with the computer (in the menu bar), so snoozes, scheduled sends and reminders happen on time */
  runAtLogin: boolean
  /** follow the system, or always dark / always light */
  appearance: 'system' | 'dark' | 'light'
  // the look, as in RoarMe's Settings > Appearance
  theme: 'simba' | 'pumba' | 'liquid' | 'aura'
  /** a key of ACCENTS, or '' for the theme's own colour */
  accent: string
  font: 'system' | 'inter' | 'manrope' | 'dmsans' | 'grotesk' | 'serif' | 'mono' | 'roboto' | 'opensans' | 'notosans' | 'fira' | 'plex' | 'ubuntu' | 'commissioner' | 'sourcesans' | 'comfortaa' | 'notoserif'
  density: 'relaxed' | 'standard' | 'tight'
  /** room between the mails in the list, 0 (tight) to 10 (airy); 5 is the old Standard (Alex, 12 Dec 2026) */
  rowSpace: number
  /** corner radius in px, 4 to 16 */
  radius: number
  motion: boolean
  focusRings: boolean
  /** glass panels with blur, or solid */
  glass: boolean
  /** reading text size, 0 to 4 */
  textSize: number
  /** at night plain mail is read light on dark (22 Dec 2026); designed mail stays as its sender made it */
  darkRead: boolean
  /** power saving: no blur, no animation */
  lite: boolean

  // Settings > General (Oct 2026, from Apple Mail's)
  /** minutes between checks of every folder; the inbox also listens live (IDLE). 0 = only when asked */
  checkEvery: number
  /** the sound for new mail: the system's notification sound, one of RoarMail's, or none */
  newMailSound: 'system' | 'none' | NewMailSound
  /** short sounds on send, archive and delete */
  actionSounds: boolean
  /** the number on the Dock / taskbar icon: unread in the inboxes, unread everywhere, or nothing */
  dockBadge: 'inbox' | 'all' | 'none'
  /** notifications for new mail: every inbox, only people you have written to, or none */
  notifyFor: 'inbox' | 'known' | 'none'
  /** where attachments are saved; '' = ask every time */
  downloadsFolder: string
  /** sending again later when the outgoing server cannot be reached */
  retrySending: boolean
  /** pictures from the web in messages: shown at once (Alex, 29 Oct), or hidden until Show */
  remoteImages: boolean
  /** search also looks in Trash and Junk */
  searchTrash: boolean
  searchJunk: boolean

  // Settings > Fonts & colours: a FONTS key, or 'local:<family>' for a font installed on this computer
  listFont: string
  /** list text size in px */
  listSize: number
  /** the font of messages without their own (plain text and simple mail) */
  messageFont: string
  /** Settings > Fonts > New messages (3 Nov 2026): the font mail you write starts in and is sent in ('safe:Arial', 'local:Futura', '' for none) */
  composeFont: string
  monoFont: string
  /** plain text messages in the fixed-width font */
  plainMono: boolean
  /** quoted text coloured by level, with these three colours */
  quoteColors: boolean
  quote1: string; quote2: string; quote3: string

  // Airmail's settings (Oct 2026): General
  /** the app's language: the system's, Greek or English (the window reloads) */
  language: 'auto' | 'el' | 'en'
  /** the "all inboxes" button in the rail */
  unifiedInbox: boolean
  /** Waiting for a reply in the side list (off until turned on, Alex 19 Nov 2026) */
  waitingOn: boolean
  /** the card over the Inbox with what waits for you */
  needsCard: boolean
  /** links open in the browser without bringing it to the front (Mac) */
  linksInBackground: boolean
  /** Mac: in the Dock and the menu bar, only the Dock, or only the menu bar */
  dockMode: 'both' | 'dock' | 'menubar'
  /** a Reply field in new mail notifications (Mac) */
  notifyReply: boolean
  /** when a message counts as read: on opening, after a few seconds open, or only when marked */
  markRead: 'open' | 'delay' | 'never'
  // Appearance
  /** the account's colour on the list rows */
  accountColours: boolean
  /** unread count on each account in the rail */
  accountBadges: boolean
  /** the numbers next to the inbox and the other folders */
  inboxCounter: 'unread' | 'total' | 'none'
  folderCounter: 'unread' | 'total' | 'none'
  // Advanced
  /** everything at its most private: no remote images ever, trackers blocked, clean links */
  privacyMode: boolean
  /** search shows whole conversations, not single messages */
  searchConversations: boolean
  /** whole words only (otherwise "γυρ" finds "γύρισμα") */
  exactSearch: boolean
  /** search also asks the mail servers, for mail older than what is on this computer */
  onlineSearch: boolean
  /** links, email addresses and phone numbers in plain text become clickable */
  detectLinks: boolean
  /** Appearance > List: pictures of senders from the web (Gravatar, company icons); off in privacy mode */
  senderPictures: boolean
  /** Appearance > List: lines of the message shown under the subject (0 = name and subject only) */
  previewLines: number
  /** the subject under the sender in the list; off: only the sender, one line a message (Alex, 10 Nov 2026) */
  listSubject: boolean
  /** the pictures and initials as see-through glass with a trace of colour (Alex, 10 Nov 2026) */
  glassAvatars: boolean
  /** Appearance > List: the round picture or initials at the start of each row */
  listAvatars: boolean
  /** Appearance > List > Conversations: the messages of a conversation from the oldest down, or the newest on top */
  threadOrder: 'oldest' | 'newest'
  /** the unified folders shown under All accounts (roles, comma separated; the inbox always shows) */
  unifiedShown: string
  /** the order of All Inboxes, All Sent and the rest under All accounts (dragged in Edit); '' = the usual order */
  unifiedOrder: string
  /** the accounts' order down the rail, dragged by hand (account ids, comma separated; new ones go last) */
  accountOrder: string
  /** Settings > General > Inboxes (1 Nov 2026): mail from lists and quiet senders stays out of the Inbox, under Promotions */
  promosApart: boolean
  /** a sender whose mail you delete or archive unread 3 times, and never open, becomes quiet (counted on this computer) */
  learnQuiet: boolean
  /** Settings > Privacy (2 Nov 2026): new mail the shield is sure is phishing goes straight to Junk */
  junkDanger: boolean
  /** Settings > Privacy (2 Nov 2026): the shared spam list. Fingerprints of what you block go to RoarMe's project, and
   *  senders at least 3 RoarMail users blocked go to Junk here too */
  shareBlocks: boolean
  /** Settings > Roar Account (3 Nov 2026): RoarMail's setup kept in the Roar Account and brought to every computer signed in */
  syncSetup: boolean
  /** the ✦ button's AI: RoarMail AI through the Roar Account, or the person's own Claude or ChatGPT key */
  aiProvider: AiProvider
  /** asked once before any text goes to an AI (Apple 5.1.2(i), 19 Nov 2026): yes from the person, revocable in Settings */
  aiConsent: boolean
  /** the same yes for a whole conversation (the summary) */
  aiConsentThread: boolean
  /** the model for an own key ('' = RoarMail's choice) */
  aiClaudeModel: string
  aiOpenaiModel: string
  /** Settings > Updates: a downloaded update installs by itself when RoarMail is not in use */
  autoUpdate: boolean
}

/** the updater (src/main/updater.js), as Settings > Updates shows it */
export interface UpdateState {
  status: 'idle' | 'checking' | 'downloading' | 'ready' | 'installing' | 'error'
  version: string; progress: number; error: string
  /** this RoarMail's version */
  current: string
  /** when GitHub last answered (0 = not yet) */
  checkedAt: number
  /** the Mac App Store copy: the App Store updates it */
  store?: boolean
}

export type NewMailSound = 'roar' | 'chime' | 'drop' | 'pop' | 'breeze'

export interface LockState { available: boolean; enabled: boolean; locked: boolean; method: 'touchid' | 'none' }
export type SwipeAction = 'archive' | 'trash' | 'flag' | 'seen' | 'snooze' | 'none'

// ---------- RoarMe (optional sign-in; see src/main/roarme.ts) ----------
export interface RoarPerson { id: string; name: string; username: string; avatar?: string }
export interface RoarMeStatus { signedIn: boolean; needsMfa: boolean; email?: string; me?: RoarPerson
  /** waiting for Allow on themadlions.com/account (Sign in with Roar Account); expired when the code ran out */
  connecting?: { code: string; url: string; expired?: boolean } }
export interface RoarRoom { id: string; kind: string; title: string; avatar?: string; members: RoarPerson[]; unread: number }
export interface RoarTask { id: string; title: string; notes: string; due: string | null; priority: 'low' | 'normal' | 'high'; status: 'pending' | 'open' | 'doing' | 'done' | 'declined'; mine: boolean; from?: string; to?: string }
/** one file up on RoarTransfer (Cloudflare R2), before its email's link is made */
/** what an account can send by RoarTransfer: how many days a link stays and up to how many bytes then */
export interface RoarTransferPlans { pro: boolean; plans: { days: number; max: number }[] }
export interface RoarTransferFile { token: string; name: string; size: number; type: string; expires: string }
/** the big attachments of an email sent as ONE RoarTransfer link instead of inside the email (22 Oct 2026) */
export interface RoarTransferLink { url: string; name: string; size: number; expires: string; files?: RoarTransferFile[]; locked?: boolean }
export interface RoarTaskInput { title: string; notes: string; due?: string; priority?: 'low' | 'normal' | 'high'; assignee?: string }
export interface RoarWork {
  tasks: RoarTask[]
  events: { id: string; roomId: string; title: string; start: string; video: boolean }[]
  hub: { linked: boolean; tasks: { id: string; title: string; due?: string; status?: string; project?: string; projectId?: string }[]; events: { id: string; title?: string; typeLabel?: string; date: string; endDate?: string; start?: string; project?: string; location?: string; color?: string }[] }
}

export type Action = 'seen' | 'unseen' | 'flag' | 'unflag' | 'archive' | 'trash' | 'move' | 'junk'

export type MailEvent =
  | { type: 'accounts' }
  | { type: 'folders'; accountId: string }
  | { type: 'messages'; accountId: string }
  | { type: 'newMail'; accountId: string; messageId: string }
  | { type: 'sync'; accountId: string; busy: boolean }
  | { type: 'open'; messageId: string; subject?: string }
  | { type: 'compose'; to: string; subject?: string; body?: string }
  /** a message window was closed by the system (red button, Cmd+W): the page keeps the draft, then closes */
  | { type: 'composeCloseAsk' }
  /** the Roar Account's sync changed state (Settings > Roar Account) */
  | { type: 'roarSync' }
  /** a setting changed (in the Settings window): every window reads them again */
  | { type: 'settings' }
  | { type: 'contactPhoto'; email: string }
  /** a panel window (Settings, Files, Contacts, Statistics) asks the main window to do something */
  | { type: 'panelAction'; action: PanelAction }
  | { type: 'appear' }
  /** an open panel window gets a new starting point (a rule from a sender, a contact) */
  | { type: 'panelSeed'; seed: unknown }
  /** a message window sent or saved: the main window shows its toast (Undo send, Draft saved) */
  | { type: 'composeDone'; outboxId?: string; at?: number; saved?: boolean }
  | { type: 'outbox' }
  | { type: 'opFailed'; error: string }
  | { type: 'lock'; locked: boolean }
  | { type: 'roarme' }
  | { type: 'transfer'; file: string; progress: number }
  | { type: 'sound'; sound: NewMailSound }

export interface MailApi {
  platform: string
  autodetect(email: string): Promise<ServerConfig>
  testAccount(cfg: ServerConfig, password: string, approve?: string): Promise<{ ok: true; cfg: ServerConfig } | { ok: false; error: string; suggest?: string }>
  addAccount(cfg: ServerConfig, password: string): Promise<Account>
  /** Sign in with Microsoft in the browser, then the account is added (or an existing one signs in again) */
  addMicrosoft(cfg: ServerConfig): Promise<{ ok: true } | { ok: false; error: string }>
  updateAccount(id: string, patch: AccountPatch): Promise<void>
  /** every account, the switched-off ones too (Settings > Accounts); accounts() lists only the ones on */
  allAccounts(): Promise<Account[]>
  /** Settings > Accounts > Server: tests the new servers (and password, when given) before keeping them */
  updateServer(id: string, cfg: ServerConfig, password?: string): Promise<{ ok: true } | { ok: false; error: string }>
  addAlias(accountId: string, email: string, name: string): Promise<void>
  removeAlias(id: string): Promise<void>
  /** every folder of an account, for the role pickers (hidden ones too) */
  serverFolders(accountId: string): Promise<{ path: string; name: string }[]>
  /** asks for an image, makes it a round-ready square and keeps it as the account's picture; false = cancelled */
  pickAvatar(accountId: string): Promise<boolean>
  /** Contacts: the address book (search on name, address, company; a group), at most 400 */
  contactList(query: string, group?: ContactGroup | ''): Promise<Contact[]>
  /** one person's card with their latest mail and files; a signature not read yet is read first */
  contactCard(email: string): Promise<ContactFull | null>
  /** Files: attachments of every account, newest first (or biggest); a search on file name, sender or subject */
  files(query: string, kind: FileKind | '', sort: 'date' | 'size', accountId: string): Promise<{ files: MailFile[]; counts: Record<string, number>; indexing?: boolean }>
  /** the companies (address endings that are not free mail services) and how many people at each */
  contactDomains(): Promise<{ domain: string; count: number }[]>
  saveContact(email: string, patch: ContactPatch): Promise<void>
  /** a .vcf or .csv from another address book; how many people came, or null if cancelled */
  importContacts(): Promise<number | null>
  /** Move to another computer: saves the whole setup to a file sealed with this passphrase; the file's path, or null if cancelled */
  exportSetup(passphrase: string): Promise<string | null>
  /** opens such a file with its passphrase and puts everything in it here; what came, or null if cancelled */
  importSetup(passphrase: string): Promise<{ accounts: number; signatures: number; templates: number; rules: number } | null>
  /** asks for an image file and gives it back as a PNG data URL (at most 1200 px), for the crop window; null = cancelled */
  pickImage(): Promise<string | null>
  /** keeps a picture made in the crop window as the account's picture (made again into a small square PNG) */
  setAvatar(accountId: string, dataUrl: string): Promise<void>
  /** pictures for these senders (Gravatar for people, the company's icon for its domain), kept on this computer; null = none */
  senderIcons(emails: string[]): Promise<Record<string, string | null>>
  /** a contact's own photo (a small image data URL), or null to take it away (19 Nov 2026) */
  setContactPhoto?(email: string, photo: string | null): Promise<void>
  /** the system's emoji picker, typing into the focused field (Mac and Windows) */
  emojiPanel(): Promise<void>
  /** a message's right-click menu (the Mac's own): null is a line between groups; resolves with the picked id, or null */
  popMenu(items: MenuItem[]): Promise<string | null>
  /** a folder's right-click menu (the Mac's own); resolves with what was picked, or null */
  folderMenu(folderId: string, labels: Record<string, string>): Promise<FolderMenuChoice | null>
  createFolder(accountId: string, parentId: string | null, name: string): Promise<void>
  renameFolder(folderId: string, name: string): Promise<void>
  /** 'hidden' when the server will not let the folder go (it is hidden instead) */
  deleteFolder(folderId: string): Promise<'deleted' | 'hidden'>
  setFolderColor(folderId: string, color: string | null): Promise<void>
  hideFolder(folderId: string, hidden: boolean): Promise<void>
  hiddenFolders(accountId: string): Promise<Folder[]>
  markFolderRead(folderId: string): Promise<void>
  /** Empty Trash / Empty Junk: one account's folder, or with a role the folder of every account */
  emptyFolder(target: { folderId?: string; role?: 'trash' | 'spam' }): Promise<void>
  /** every message of every folder of the account ('all' = every account) downloaded now; how many came */
  syncEverything(accountId: string): Promise<number>
  /** Statistics: mailbox fullness on the server, messages, senders, attachments, the biggest messages */
  stats(accountId: string): Promise<MailStats>
  /** every message of the folder, not only the recent ones the first sync takes */
  syncFolderAll(folderId: string): Promise<number>
  /** the unified folders (All Inboxes, All Sent, All Trash…): every switched-on account's folder of that role together */
  unifiedFolders(): Promise<Folder[]>
  /** RoarMail as the computer's mail app (mailto: links) */
  isDefaultMail(): Promise<boolean>
  makeDefaultMail(): Promise<boolean>
  pickFolder(): Promise<string | null>
  removeAccount(id: string): Promise<void>
  accounts(): Promise<Account[]>
  folders(accountId: string): Promise<Folder[]>
  messages(scope: ListScope, before?: number): Promise<MessageRow[]>
  /** the messages of a conversation, oldest first; key is a thread id or a message id */
  thread(key: string): Promise<MessageRow[]>
  message(id: string): Promise<MessageFull>
  search(query: string, accountId?: string): Promise<MessageRow[]>
  /** asks the servers too and keeps what they find here; then the same as search */
  searchOnline(query: string, accountId?: string): Promise<MessageRow[]>
  /** Settings > Advanced */
  resetSettings(): Promise<void>
  /** removes the downloaded copies of messages (they come back from the server when opened); bytes freed */
  clearCache(): Promise<number>
  contacts(query: string): Promise<Address[]>
  /** new addresses that are almost one you already write to (22 Dec 2026) */
  checkRecipients(list: string[]): Promise<{ address: string; like: string }[]>
  /** is the Mac's disk locked with FileVault */
  diskLock(): Promise<'on' | 'off' | 'unknown'>
  openDiskLock(): Promise<void>
  /** archive / trash / move wait a few seconds before reaching the server; the token undoes them */
  act(ids: string[], action: Action, targetFolderId?: string): Promise<string | null>
  undo(token: string): Promise<boolean>
  /** until null = set aside (no wake-up) */
  snooze(ids: string[], until: number | null): Promise<string | null>
  snoozed(): Promise<SnoozedItem[]>
  unsnooze(id: string): Promise<void>
  allowImages(sender: string): Promise<void>
  /** one-click (RFC 8058) when offered, else a mail to the list's address, else the web page */
  unsubscribe(messageId: string): Promise<'done' | 'sent' | 'opened' | 'none'>
  /** the Promotions pill: counts in the inbox of this account ('all' = every inbox) */
  promotions(accountId: string): Promise<PromoCount>
  /** Unsubscribe from unopened: once per sender whose promotions there were never opened, one after another; how many went */
  unsubscribeUnopened(accountId: string): Promise<number>
  /** what RoarMail learned about a sender: quiet (counts as a promotion), kept (Not promotions) */
  senderLearn(email: string): Promise<{ quiet: boolean; keep: boolean }>
  /** Not promotions: this sender's mail stays in the Inbox from now on */
  notPromotions(email: string): Promise<void>
  /** Forget what it learned: every sender back to the start */
  forgetLearned(): Promise<void>
  /** Block (2 Nov 2026): the address, and with a name the same name from any address; their mail goes to Junk.
   *  Resolves true when the name was blocked too */
  blockSender(email: string, blocked: boolean, name?: string): Promise<boolean>
  /** Not spam: the sender is unblocked and counted as someone you know from now on */
  notSpam?(email: string, name?: string): Promise<boolean>
  blockedSenders(): Promise<string[]>
  /** Waiting for a reply (4 Nov 2026): take sent mail off that list */
  notWaiting?(ids: string[]): Promise<void>
  /** the conversation stayed open a moment: it goes on top of Recently seen */
  sawMail?(key: string): Promise<void>
  /** the few things that wait for you, over the Inbox (Settings > Reading turns it off) */
  needsYou?(accountId: string): Promise<NeedItem[]>
  needsDone?(key: string): Promise<void>
  /** Block everyone at a domain (never gmail.com and the like); false when that domain cannot be blocked */
  blockDomain(domain: string, on: boolean): Promise<boolean>
  /** Settings > Privacy: every blocked address, name and domain */
  blockList(): Promise<BlockItem[]>
  unblock(item: { kind: BlockItem['kind']; value: string }): Promise<void>
  lockState(): Promise<LockState>
  unlock(): Promise<boolean>
  lockNow(): Promise<void>
  /** at: send later (ms); remindDays: remind me if nobody answers within that many days */
  send(draft: Draft, opts?: { at?: number; remindDays?: number }): Promise<string>
  cancelSend(outboxId: string): Promise<Draft | null>
  retrySend(outboxId: string): Promise<void>
  rescheduleSend(outboxId: string, at: number): Promise<void>
  outbox(): Promise<OutboxItem[]>
  saveDraft(draft: Draft, toServer: boolean): Promise<string>
  discardDraft(id: string): Promise<void>
  draftFromMessage(id: string): Promise<Draft>
  signatures(): Promise<Signature[]>
  saveSignature(sig: Signature): Promise<Signature>
  deleteSignature(id: string): Promise<void>
  settings(): Promise<Settings>
  setSetting<K extends keyof Settings>(key: K, value: Settings[K]): Promise<void>
  /** Settings > Rules, in their order */
  rules(): Promise<Rule[]>
  /** a new rule (no id) goes last */
  saveRule(rule: Rule): Promise<Rule>
  deleteRule(id: string): Promise<void>
  /** the rules in this order (ids) */
  orderRules(ids: string[]): Promise<void>
  /** every switched-on rule over the messages of the folder now; how many messages a rule changed */
  runRules(folderId: string): Promise<number>
  templates(): Promise<Template[]>
  saveTemplate(tpl: Template): Promise<Template>
  deleteTemplate(id: string): Promise<void>
  /** answers a calendar invitation: an iMIP REPLY to the organizer through the account's outgoing server */
  answerInvite(messageId: string, answer: InviteAnswer): Promise<void>
  /** the message's .ics opened with the system's calendar app */
  inviteToCalendar(messageId: string): Promise<void>
  /** the message as shown (a full HTML page with its header) to the printer, or to a PDF chosen in a save dialog */
  printMessage(html: string): Promise<void>
  saveMessagePdf(html: string, name: string): Promise<string | null>
  /** the message's raw source as an .eml file, chosen in a save dialog; null = cancelled */
  saveMessageEml(messageId: string): Promise<string | null>
  roarmeStatus(): Promise<RoarMeStatus>
  roarmeSignIn(email: string, password: string): Promise<RoarMeStatus>
  roarmeVerify(code: string): Promise<RoarMeStatus>
  roarmeSignOut(): Promise<void>
  /** Sign in with Roar Account: a code, the account page opens in the browser, Allow there signs RoarMail in */
  roarmeConnect?(cancel?: boolean): Promise<RoarMeStatus>
  roarmeConnectOpen?(): Promise<void>
  roarProjects?(): Promise<RoarProject[]>
  roarmeRooms(): Promise<RoarRoom[]>
  roarmeContacts(): Promise<RoarPerson[]>
  /** an email into a RoarMe chat, with a note and (optionally) its attachments */
  roarmeShare(roomId: string, messageId: string, note: string, withFiles: boolean): Promise<{ skipped: number }>
  roarmeTask(task: RoarTaskInput): Promise<void>
  roarmeTaskStatus(id: string, status: RoarTask['status']): Promise<void>
  roarmeWork(): Promise<RoarWork>
  /** RoarMe's app (roarme://) when installed, else the RoarMe site; a chat, a message in it, or the hub */
  roarmeOpen(where: { roomId?: string; messageId?: string; hub?: 'tasks' | 'calendar' }): Promise<void>
  /** sends a local file up to RoarTransfer (progress comes as 'transfer' events) and returns its link, for the days picked */
  roarmeTransfer(file: string, days?: number): Promise<RoarTransferFile>
  roarmeTransferPlans(): Promise<RoarTransferPlans>
  /** one link for the email's transfers: the subject as title, a password, an email when downloaded */
  roarmeTransferBundle(files: RoarTransferFile[], opts: { title?: string; password?: string; notify?: boolean }): Promise<RoarTransferLink>
  roarmeCancelTransfer(file: string): Promise<void>
  /** the size in bytes of local files (attachments in the composer); -1 when missing */
  fileSizes(files: string[]): Promise<number[]>
  pickFiles(): Promise<string[]>
  openAttachment(id: string): Promise<void>
  /** a mail's files written to temporary files, for a forward */
  attachmentFiles(messageId: string): Promise<string[]>
  /** into Settings' downloads folder (returns where it went), or asks where; null = cancelled */
  saveAttachment(id: string): Promise<string | null>
  openExternal(url: string): Promise<void>
  /** the desktop window's own background, kept in step with day and night */
  windowColor?(color: string): Promise<void>
  refresh(accountId?: string): Promise<void>
  on(cb: (e: MailEvent) => void): () => void
  /** the app's line icons as small pictures, handed once to the main process for the system menus */
  menuIcons?(icons: Record<string, string>): Promise<void>
  /** the Roar Account (3 Nov 2026): sync of RoarMail's setup, and the ✦ AI in a new message */
  syncState?(): Promise<SyncState>
  syncNow?(): Promise<SyncState>
  cloudState?(): Promise<CloudState>
  cloudSend?(id: string): Promise<{ ok: boolean; error?: string }>
  cloudRemove?(id: string): Promise<{ ok: boolean; error?: string }>
  aiStatus?(): Promise<AiStatus>
  aiSetKey?(provider: 'claude' | 'openai', key: string): Promise<AiStatus>
  ai?(req: import('./aiPrompt').AiRequest): Promise<string>
  /** a new message in a window of its own (3 Nov 2026; the desktop app only, the web demo keeps it in the window) */
  composeWindow?(seed: unknown): Promise<void>
  /** Settings, Files, Contacts, Statistics in a window of their own; the seed is where to start */
  panelWindow?(kind: 'settings' | 'files' | 'contacts' | 'stats', seed?: unknown): Promise<void>
  /** from a panel window: the main window does it */
  toMain?(action: PanelAction): Promise<void>
  composeSeed?(id: string): Promise<unknown>
  composeClose?(): Promise<void>
  composeDone?(done: { outboxId?: string; at?: number; saved?: boolean }): Promise<void>
}

/** Mail on RoarMe (24 Nov 2026): each account and whether RoarMe can read it through the cloud */
export interface CloudState { signedIn: boolean; error?: string; accounts: { id: string; email: string; name: string; on: boolean; status: string; error: string }[] }

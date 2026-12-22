// Every setting by name, for the search inside Settings and for ⌘K (22 Dec 2026): where it is and what its line says.
// A new setting adds its key here; scripts/screens.mjs finds each one on its page.
import { t, type Key } from './i18n'
import type { Page } from './components/SettingsSheet'

const ALL: [Page, string, string][] = [
  ['general', '', 'g_language g_defaultApp runAtLoginShort g_unified g_waiting g_checkEvery pm_apart pm_learn pm_forget mv_title'],
  ['mail', 'reading', 'g_markRead ad_detect g_linksBg swipeLeft swipeRight g_downloads'],
  ['writing', 'sending', 'g_composeIn undoSend g_retry'],
  ['notify', '', 'g_notify g_notifyReply g_sound g_actionSounds g_badge ap_accBadges'],
  ['mail', 'reading', 'ad_searchSpam ad_searchTrash ad_online ad_conversations ad_exact'],
  ['look', 'theme', 'theme dayNight accent font motion glassLook focusRings lite'],
  ['look', 'list', 'ap_subject ap_preview ap_avatars ap_glassAv ap_senderPics ap_accColours ap_threadOrder ap_inboxCounter ap_folderCounter'],
  ['look', 'fonts', 'f_list f_message f_mono f_compose darkRead f_plainMono f_quoteColors'],
  ['roar', '', 'ra_syncOn ra_aiWho ra_aiConsent'],
  ['privacy', '', 'ad_privacy pv_images blockTrackersShort stripTrackingShort appLock blockedSenders bl_danger bl_share'],
  ['about', '', 'up_auto ad_clearCache ad_resetSettings'],
]
export interface SettingAt { page: Page; tab: string; label: string }
export const SETTINGS_INDEX: SettingAt[] = ALL.flatMap(([page, tab, keys]) => keys.split(' ').filter((k) => k !== 'g_linksBg' || window.roarmail?.platform === 'darwin').map((k) => ({ page, tab, label: String(t[k as Key] || '') })).filter((x) => x.label))

/** without accents, any case, final sigma as sigma: how both searches compare */
export const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/ς/g, 'σ')
/** every word typed is in it, the ones that start with the first word on top */
export function findIn<T>(q: string, list: T[], text: (x: T) => string): T[] {
  const words = plain(q).split(/\s+/).filter(Boolean)
  if (!words.length) return []
  return list.map((x) => ({ x, s: plain(text(x)) })).filter(({ s }) => words.every((w) => s.includes(w)))
    .sort((a, b) => Number(b.s.startsWith(words[0]) || b.s.includes(` ${words[0]}`)) - Number(a.s.startsWith(words[0]) || a.s.includes(` ${words[0]}`))).map(({ x }) => x)
}

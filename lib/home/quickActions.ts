/**
 * Web side of the Home quick actions: where each tile opens, its icon and colour, and the layout saved in this browser.
 * Which tiles exist, their words, who gets each one, the default order and what a saved layout shows are rulebook
 * 1.126.0 §38 (`homeQuickActionEligible`, `homeQuickActionDefaults`, `homeQuickActionLayout`); never decide them here.
 */

import type { User } from '@/types'
import { HOME_QUICK_ACTION_TILES, homeQuickActionLayout, homeQuickActionOrderStorageKey, homeQuickActionTitle } from '@/lib/canonical'
import { getNavigationLabel } from '@/lib/navigation/sharedUiLabels'
import { withOrganizationSuperAdmin } from '@/lib/staff/activeOrganizationIdentity'

export type QuickActionChip = 'blue' | 'green' | 'amber' | 'purple' | 'rose' | 'coral' | 'grey'

export interface HomeQuickActionMeta {
  id: string
  title: string
  href: string
  chip: QuickActionChip
  icon: string
}

type NavSettings = Record<string, unknown> | undefined

const LOOKS: Record<string, Pick<HomeQuickActionMeta, 'href' | 'chip' | 'icon'>> = {
  'op-projects': { href: '/dashboard/projects', chip: 'green', icon: 'folder' },
  'op-small': { href: '/dashboard/small-works', chip: 'amber', icon: 'hammer' },
  'op-leave': { href: '/dashboard/annual-leave', chip: 'coral', icon: 'sun' },
  'op-audit': { href: '/dashboard/site-audit', chip: 'blue', icon: 'scan' },
  'op-schedule': { href: '/dashboard/my-schedule', chip: 'rose', icon: 'calendar' },
  'op-settings': { href: '/dashboard/settings', chip: 'grey', icon: 'cog' },
  'staff-weekly': { href: '/dashboard/weekly-report', chip: 'blue', icon: 'chart' },
  'staff-daily': { href: '/dashboard/daily-overview', chip: 'purple', icon: 'clock-cal' },
  'staff-projects': { href: '/dashboard/projects', chip: 'green', icon: 'folder' },
  'staff-small': { href: '/dashboard/small-works', chip: 'amber', icon: 'hammer' },
  'staff-leave': { href: '/dashboard/annual-leave', chip: 'coral', icon: 'sun' },
  'staff-schedule': { href: '/dashboard/my-schedule', chip: 'rose', icon: 'calendar' },
  'staff-audit': { href: '/dashboard/site-audit', chip: 'blue', icon: 'scan' },
  'staff-managers': { href: '/dashboard/managers', chip: 'purple', icon: 'shield' },
  'staff-operatives': { href: '/dashboard/operatives', chip: 'green', icon: 'users' },
  'staff-subs': { href: '/dashboard/sub-contractors', chip: 'grey', icon: 'handshake' },
  'staff-map': { href: '/dashboard/site-map', chip: 'green', icon: 'map' },
  'staff-settings': { href: '/dashboard/settings', chip: 'grey', icon: 'cog' },
  'staff-clients': { href: '/dashboard/clients', chip: 'blue', icon: 'briefcase' },
  'staff-create-project': { href: '/dashboard/projects/new', chip: 'green', icon: 'plus-square' },
  'staff-create-small': { href: '/dashboard/small-works/new', chip: 'amber', icon: 'hammer' },
  'staff-qualifications': { href: '/dashboard/qualifications', chip: 'blue', icon: 'grad' },
  'staff-my-qualifications': { href: '/dashboard/my-qualifications', chip: 'blue', icon: 'grad' },
  'staff-job-types': { href: '/dashboard/job-types', chip: 'green', icon: 'grid' },
  'staff-wholesalers': { href: '/dashboard/wholesalers', chip: 'grey', icon: 'building' },
  'staff-material-catalogue': { href: '/dashboard/materials', chip: 'blue', icon: 'box' },
  'staff-add-user': { href: '/dashboard/settings/users/new', chip: 'purple', icon: 'user-plus' },
  'staff-manage-users': { href: '/dashboard/settings/users', chip: 'blue', icon: 'users' },
  'staff-help': { href: '/dashboard/help', chip: 'grey', icon: 'help' },
  'staff-tasks': { href: '/dashboard/tasks', chip: 'blue', icon: 'tasks' },
  'staff-invoicing': { href: '/dashboard/timesheets', chip: 'blue', icon: 'doc' },
}

export function quickActionMeta(id: string, user: User | null | undefined, settings?: NavSettings): HomeQuickActionMeta | null {
  const tile = HOME_QUICK_ACTION_TILES.find((row) => row.id === id)
  const look = LOOKS[id]
  const words = homeQuickActionTitle(id, user)
  if (!tile || !look || words == null) return null
  const title = tile.labelKey ? getNavigationLabel(settings, tile.labelKey, words.replace(/\n/g, ' ')) : words
  return { id, title, ...look }
}

export function loadSavedQuickActionOrder(uid: string, user: User): string[] {
  let saved: unknown = null
  if (typeof window !== 'undefined') {
    try {
      saved = JSON.parse(window.localStorage.getItem(homeQuickActionOrderStorageKey(uid)) ?? 'null')
    } catch {
      /* unreadable: the defaults */
    }
  }
  return homeQuickActionLayout(saved, withOrganizationSuperAdmin(user))
}

export function saveQuickActionOrder(uid: string, ids: string[]): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(homeQuickActionOrderStorageKey(uid), JSON.stringify(ids))
  } catch {
    /* storage is full or blocked: the order holds on this page */
  }
}

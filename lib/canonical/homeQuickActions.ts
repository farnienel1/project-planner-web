/**
 * Rulebook 1.126.0 §38 (P207 from the Android chat): the Home quick actions — which tiles exist, who gets each one, the
 * default order, what a saved layout shows, and the gates behind them. Moved from web `lib/home/quickActions.ts`; iOS
 * `HomeQuickActionRegistry.swift` held a second copy. Icons, colours and where a tile opens stay in each app.
 *
 * Owner decisions 16 Dec 2026:
 *   - "General app" is not a tile on any app (the website offered it to admins; it opened Settings).
 *   - An operative's standard tiles always show: one missing from a saved layout goes back at the end, so an operative
 *     can reorder them but not remove them (the iPhone before 1.126.0; the website kept it off).
 * Manage users stays admins only (owner 17 Nov: an Operatives manager's people page is Operatives).
 *
 * Plain JSON in and out. `user` is the users document, or the same fields on a roster row, as `navigationPages` reads it.
 */

import { canOpenClients, canOpenJobTypes, canOpenNavigationPage, staffAccountRoleOf } from './navigationPages'
import { canManageMaterialCatalogue } from './materialOrderAccess'
import { canManageOperatives, canOpenWeeklyReport, effectivePermissions, permissionLevelOf } from './permissionLevels'
import { canEditWorkCatalogue, isStaffAccount } from './staffAccess'
import { documentOrganizationId } from './peopleDocuments'
import { normalizeEmploymentType } from './userProfile'

export type HomeQuickActionTile = {
  id: string
  /** The tile's words. A line break marks where a two-line tile wraps; show a space where the app has one line. */
  title: string
  /** `settings.uiLabels.navigationLabels` key that renames the tile, or null when it is never renamed. */
  labelKey: string | null
}

/** Every Home tile. Ids are saved on people's devices: never rename one. */
export const HOME_QUICK_ACTION_TILES: ReadonlyArray<HomeQuickActionTile> = [
  { id: 'op-projects', title: 'Projects', labelKey: 'dashboard_projects' },
  { id: 'op-small', title: 'Small\nworks', labelKey: 'dashboard_small_works' },
  { id: 'op-leave', title: 'Annual\nleave', labelKey: null },
  { id: 'op-audit', title: 'Site\naudit', labelKey: 'site_audit' },
  { id: 'op-schedule', title: 'My\nSchedule', labelKey: 'dashboard_schedule' },
  { id: 'op-settings', title: 'Settings', labelKey: 'dashboard_settings' },
  { id: 'staff-weekly', title: 'Weekly\nreport', labelKey: null },
  { id: 'staff-daily', title: 'Daily\noverview', labelKey: null },
  { id: 'staff-projects', title: 'Projects', labelKey: 'dashboard_projects' },
  { id: 'staff-small', title: 'Small\nworks', labelKey: 'dashboard_small_works' },
  { id: 'staff-leave', title: 'Annual\nleave', labelKey: null },
  { id: 'staff-schedule', title: 'My\nSchedule', labelKey: 'dashboard_schedule' },
  { id: 'staff-audit', title: 'Site\naudit', labelKey: 'site_audit' },
  { id: 'staff-managers', title: 'Managers', labelKey: 'dashboard_managers' },
  { id: 'staff-operatives', title: 'Operatives', labelKey: 'dashboard_operatives' },
  { id: 'staff-subs', title: 'Sub\ncontractors', labelKey: null },
  { id: 'staff-map', title: 'Site\nmap', labelKey: null },
  { id: 'staff-settings', title: 'Settings', labelKey: 'dashboard_settings' },
  { id: 'staff-clients', title: 'Clients', labelKey: null },
  { id: 'staff-create-project', title: 'Create\nproject', labelKey: null },
  { id: 'staff-create-small', title: 'Create\nsmall works', labelKey: null },
  { id: 'staff-qualifications', title: 'Qualifi-\ncations', labelKey: null },
  { id: 'staff-my-qualifications', title: 'My\nqualifications', labelKey: null },
  { id: 'staff-job-types', title: 'Job\ntypes', labelKey: null },
  { id: 'staff-wholesalers', title: 'Whole-\nsalers', labelKey: null },
  { id: 'staff-material-catalogue', title: 'Material\ncatalogue', labelKey: null },
  { id: 'staff-add-user', title: 'Add\nuser', labelKey: null },
  { id: 'staff-manage-users', title: 'Manage\nusers', labelKey: null },
  { id: 'staff-help', title: 'Help', labelKey: null },
  { id: 'staff-tasks', title: 'Tasks', labelKey: null },
  { id: 'staff-invoicing', title: 'Timesheets', labelKey: null },
]

/**
 * A tile's words for this person (point 83): "Add user" reads "Add operative" for a manager, who may add operatives
 * only (`canAddPeople`). Null for an id that is not a tile. `labelKey` still renames a tile that has one.
 */
export function homeQuickActionTitle(id: string, user: unknown): string | null {
  const tile = HOME_QUICK_ACTION_TILES.find((row) => row.id === id)
  if (!tile) return null
  return id === 'staff-add-user' && known(user) && permissionLevelOf(user) !== 'admin' ? 'Add\noperative' : tile.title
}

/** Ids that are never a Home tile, even when an old saved layout holds them. */
export const HOME_QUICK_ACTIONS_BARRED: ReadonlyArray<string> = [
  'account-reset-password',
  'account-sign-out',
  'staff-holiday',
  'staff-skills',
  'staff-general-app',
]

const OPERATIVE_DEFAULT_ORDER: ReadonlyArray<string> = [
  'op-projects',
  'op-small',
  'op-leave',
  'op-audit',
  'staff-invoicing',
  'op-schedule',
  'op-settings',
]

const STAFF_DEFAULT_ORDER: ReadonlyArray<string> = [
  'staff-weekly',
  'staff-daily',
  'staff-tasks',
  'staff-projects',
  'staff-small',
  'staff-leave',
  'staff-schedule',
  'staff-audit',
  'staff-managers',
  'staff-operatives',
  'staff-subs',
  'staff-map',
  'staff-settings',
  'staff-invoicing',
]

/** Shown while the person is not known yet: what nearly everyone gets. Opening a page asks its own rule again. */
const LOADING_TILES: ReadonlySet<string> = new Set([
  'staff-weekly',
  'staff-daily',
  'staff-tasks',
  'staff-projects',
  'staff-small',
  'staff-leave',
  'staff-schedule',
  'staff-audit',
  'staff-settings',
  'staff-clients',
  'staff-help',
])

export type HomeQuickActionOptions = {
  /** The person's users document is still being read. */
  profileLoading?: boolean
  /** The person has a My Timesheets for the open pay run (`showsMyTimesheets`). Missing: self-employed now. */
  hasMyTimesheets?: boolean | null
  /** The open organisation's id (`canAddPeople`). Missing: the one on `user`. */
  organizationId?: string | null
}

function known(user: unknown): user is Record<string, unknown> {
  return Boolean(user) && typeof user === 'object' && !Array.isArray(user)
}

// MARK: - Gates

/** Site audits: everyone above operative level; an operative with the Site audit toggle in effect. */
export function canOpenSiteAudit(user: unknown): boolean {
  if (!known(user)) return false
  const level = permissionLevelOf(user)
  return level !== 'operative' || effectivePermissions(user, level).siteAudit === true
}

/**
 * The Qualifications page: admins, and anyone above operative level with the manager flag or the Qualifications toggle
 * in effect. The toggle decides who manages the library, not who opens the page. Operatives have My Qualifications.
 */
export function canOpenQualificationsHub(user: unknown): boolean {
  if (!known(user)) return false
  const level = permissionLevelOf(user)
  if (level === 'operative') return false
  const flags = effectivePermissions(user, level)
  return level === 'admin' || flags.manager === true || flags.qualifications === true
}

/**
 * Rulebook 1.156.0 §38 (P27 item 44): who adds, edits and deletes the company's qualification library. Above operative
 * level with the Qualifications toggle in effect, so every admin. Others with the page (`canOpenQualificationsHub`) see
 * the people's qualifications, not the library.
 */
export function canManageOrganisationQualifications(user: unknown): boolean {
  if (!known(user)) return false
  const level = permissionLevelOf(user)
  return level !== 'operative' && effectivePermissions(user, level).qualifications === true
}

/** Add a project or small works (§16 `canCreateJob`): admins, and managers with that kind's toggle. */
export function canAddWork(user: unknown, kind: 'projects' | 'smallWorks'): boolean {
  if (!known(user)) return false
  const flags = effectivePermissions(user)
  return canEditWorkCatalogue(staffAccountRoleOf(user), kind, {
    projects: flags.projects === true,
    smallWorks: flags.smallWorks === true,
  })
}

/**
 * The Timesheets page: everyone with a level (a PAYE person sees the note that they have no timesheet), and a person
 * with no level who has a My Timesheets.
 */
export function canOpenTimesheets(user: unknown, options?: HomeQuickActionOptions | null): boolean {
  if (!known(user)) return false
  if (permissionLevelOf(user) === 'operative' || isStaffAccount(staffAccountRoleOf(user))) return true
  return options?.hasMyTimesheets ?? normalizeEmploymentType(user.employmentType) === 'self_employed'
}

function storedTrue(value: unknown): boolean {
  return value === true || value === 1
}

/**
 * Whether the security rules accept an Operatives manager's people writes: `manager` and `operatives` stored on at the
 * TOP level of their users document (a flag only in the `permissions` map does not count) with `operativeMode` not on,
 * and that document's organisation is the open one. An app that passes a
 * parsed user passes the stored top-level values as `storedTopLevelFlags`.
 */
export function operativesManagerWritesAccepted(user: unknown, options?: HomeQuickActionOptions | null): boolean {
  if (!known(user)) return false
  const flags = known(user.storedTopLevelFlags) ? user.storedTopLevelFlags : user
  if (!storedTrue(flags.manager) || !storedTrue(flags.operatives) || storedTrue(flags.operativeMode)) return false
  const own = documentOrganizationId(user.organizationId)
  const home = documentOrganizationId(user.homeOrganizationId) ?? own
  const open = documentOrganizationId(options?.organizationId) ?? own
  return !home || (open !== null && home.toLowerCase() === open.toLowerCase())
}

/** Add user: admins (any level); an Operatives manager, operatives only, where the security rules accept it. */
export function canAddPeople(user: unknown, options?: HomeQuickActionOptions | null): boolean {
  if (!known(user)) return false
  const level = permissionLevelOf(user)
  if (level !== 'manager') return level === 'admin'
  return effectivePermissions(user, level).manager === true && canManageOperatives(user) && operativesManagerWritesAccepted(user, options)
}

// MARK: - Tiles

/** Whether this person may have the tile on Home. An unknown or barred id is never offered. */
export function homeQuickActionEligible(id: string, user: unknown, options?: HomeQuickActionOptions | null): boolean {
  if (HOME_QUICK_ACTIONS_BARRED.includes(id) || !HOME_QUICK_ACTION_TILES.some((tile) => tile.id === id)) return false
  if (!known(user) || options?.profileLoading === true) return LOADING_TILES.has(id)

  const level = permissionLevelOf(user)
  const operative = level === 'operative'
  const admin = level === 'admin'
  const flags = effectivePermissions(user, level)

  if (id === 'staff-invoicing') return canOpenTimesheets(user, options)
  if (id === 'staff-my-qualifications') return operative
  if (id.startsWith('op-')) {
    if (id === 'op-leave') return operative && canOpenNavigationPage(user, 'annualLeave')
    if (id === 'op-audit') return operative && canOpenSiteAudit(user)
    return operative
  }
  if (operative) return false

  switch (id) {
    case 'staff-weekly':
      return canOpenWeeklyReport(user)
    case 'staff-daily':
      return flags.dailyOverview === true
    case 'staff-projects':
    case 'staff-schedule':
      return canOpenNavigationPage(user, 'projects')
    case 'staff-small':
      return canOpenNavigationPage(user, 'smallWorks')
    case 'staff-leave':
      return canOpenNavigationPage(user, 'annualLeave') && (admin || flags.manager === true)
    case 'staff-audit':
      return canOpenSiteAudit(user)
    case 'staff-managers':
      return canOpenNavigationPage(user, 'managers')
    case 'staff-operatives':
      return canOpenNavigationPage(user, 'operatives')
    case 'staff-subs':
      return canOpenNavigationPage(user, 'subContractors')
    case 'staff-wholesalers':
      return canOpenNavigationPage(user, 'wholesalers')
    case 'staff-help':
      return canOpenNavigationPage(user, 'help')
    case 'staff-clients':
      return canOpenClients(user)
    case 'staff-job-types':
      return canOpenJobTypes(user)
    case 'staff-map':
    case 'staff-manage-users':
      return admin
    case 'staff-create-project':
      return canAddWork(user, 'projects')
    case 'staff-create-small':
      return canAddWork(user, 'smallWorks')
    case 'staff-qualifications':
      return canOpenQualificationsHub(user)
    case 'staff-material-catalogue':
      return canManageMaterialCatalogue(staffAccountRoleOf(user))
    case 'staff-add-user':
      return canAddPeople(user, options)
    // Settings and Tasks: everyone above operative level.
    default:
      return true
  }
}

/** The tiles a person starts with, in order: an operative's standard tiles, or up to 14 staff tiles. */
export function homeQuickActionDefaults(user: unknown, options?: HomeQuickActionOptions | null): string[] {
  const operative = known(user) && options?.profileLoading !== true && permissionLevelOf(user) === 'operative'
  return (operative ? OPERATIVE_DEFAULT_ORDER : STAFF_DEFAULT_ORDER).filter((id) => homeQuickActionEligible(id, user, options))
}

/** Every tile this person may have, in id order (the Add list is these without the ones on Home). */
export function homeQuickActionChoices(user: unknown, options?: HomeQuickActionOptions | null): string[] {
  return HOME_QUICK_ACTION_TILES.map((tile) => tile.id)
    .filter((id) => homeQuickActionEligible(id, user, options))
    .sort()
}

/**
 * The tiles to show, in order, from the layout saved on the device (null or not a list: none saved). Each id once and
 * only where the person may still have it; nothing left gives the defaults. An operative's missing standard tiles go at
 * the end (owner 16 Dec). The saved layout itself is not changed: a tile lost with a permission comes back with it.
 */
export function homeQuickActionLayout(saved: unknown, user: unknown, options?: HomeQuickActionOptions | null): string[] {
  const defaults = homeQuickActionDefaults(user, options)
  const ids = Array.isArray(saved) ? saved.filter((id): id is string => typeof id === 'string') : []
  const shown = [...new Set(ids)].filter((id) => homeQuickActionEligible(id, user, options))
  if (shown.length === 0) return defaults
  const operative = known(user) && options?.profileLoading !== true && permissionLevelOf(user) === 'operative'
  return operative ? [...shown, ...defaults.filter((id) => !shown.includes(id))] : shown
}

/** Whether Customise offers to remove the tile: never an operative's standard tiles (they always show). */
export function homeQuickActionRemovable(id: string, user: unknown, options?: HomeQuickActionOptions | null): boolean {
  const operative = known(user) && permissionLevelOf(user) === 'operative'
  return !operative || !homeQuickActionDefaults(user, options).includes(id)
}

// MARK: - Device storage

function deviceKey(prefix: string, uid: unknown): string {
  return `${prefix}.${typeof uid === 'string' && uid.trim() ? uid.trim() : 'anonymous'}`
}

/** 1.141.0 (P301): the device key the saved tile order is kept under, per signed-in account. Never rename it. */
export function homeQuickActionOrderStorageKey(uid: unknown): string {
  return deviceKey('homeQuickActionOrder', uid)
}

/** 1.141.0 (P301): the device key that says the "Quick actions" hint was shown, per signed-in account. */
export function homeQuickActionHintStorageKey(uid: unknown): string {
  return deviceKey('homeQuickActionCustomizeHint', uid)
}

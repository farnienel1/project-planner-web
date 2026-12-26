/**
 * Rulebook 1.119.0 §35 (P17 from the Android chat): which of the main pages a person gets — the iPhone tab bar, the
 * Android tabs and the web menu entries for the same pages, and the page guards behind them. One rule for every
 * platform, built only from the rulebook's own building blocks (`permissionLevelOf`, `effectivePermissions`,
 * `isStaffAccount`, `isSuperAdminAccount`, `canManageOperatives`, `canManageSubcontractors`). Plain JSON in and out.
 *
 * Owner decisions 8 Dec 2026 (P17 step 2, "yes, recommendations"):
 *   - Q1 (revised the same day, "no feature drops off"): Operatives follows `canManageOperatives` — anyone above
 *     operative level with the Operatives toggle in effect, a person with no level flag included (iPhone before
 *     1.119.0; web also asked for a manager flag or role, so those people gain it on web). Super admin always.
 *   - Q2: Managers — admins and super admins only.
 *   - Q3: Wholesalers — super admin; else a staff account (`isStaffAccount`) with the Wholesalers toggle in effect.
 *   - Q4: Sub Contractors follows `canManageSubcontractors` on its own; it does not need the Wholesalers page
 *     (web before 1.119.0; iPhone showed it only beside Wholesalers).
 *   - Q5: Help — everyone except operatives.
 *   - Q6: until the person is known (no users document yet, or the profile still loading) only the pages everyone
 *     gets, plus Help; Sub Contractors waits for the profile (before 1.119.0 it read "yes" while loading).
 * Home, Projects, Small Works, Annual Leave and Settings are everyone's (which jobs a list holds is `seesEveryJob` /
 * `visibleWorks`, not this).
 */

import { canManageOperatives, effectivePermissions, permissionLevelOf } from './permissionLevels'
import { isStaffAccount, type StaffAccountRole } from './staffAccess'
import { canManageSubcontractors } from './subcontractorDocuments'
import { isSuperAdminAccount } from './leaveRequests'

/** Every page key, in the iPhone's order. A platform shows the keys `navigationPages` returns, in this order. */
export const NAVIGATION_PAGE_KEYS = [
  'home',
  'projects',
  'smallWorks',
  'operatives',
  'annualLeave',
  'managers',
  'wholesalers',
  'subContractors',
  'settings',
  'help',
] as const

export type NavigationPageKey = (typeof NAVIGATION_PAGE_KEYS)[number]

export type NavigationPagesOptions = {
  /** The person's users document is still being read (Q6: show only what everyone gets, plus Help). */
  profileLoading?: boolean
}

const EVERYONE: ReadonlyArray<NavigationPageKey> = ['home', 'projects', 'smallWorks', 'annualLeave', 'settings']

function roleToken(user: object): string {
  const role = (user as { role?: unknown }).role
  return typeof role === 'string' ? role.trim().toLowerCase().replace(/[\s-]/g, '_') : ''
}

function inOrder(keys: Iterable<NavigationPageKey>): NavigationPageKey[] {
  const set = new Set(keys)
  return NAVIGATION_PAGE_KEYS.filter((key) => set.has(key))
}

/** The account flags the staff rules work from (`StaffAccountRole`), read from the users document. */
export function staffAccountRoleOf(user: object): StaffAccountRole {
  const level = permissionLevelOf(user)
  return {
    isSuperAdmin: isSuperAdminAccount(user as Parameters<typeof isSuperAdminAccount>[0]),
    isAdmin: level === 'admin',
    isManager: effectivePermissions(user, level).manager === true || roleToken(user) === 'manager',
    isOperativeMode: level === 'operative',
  }
}

/**
 * The pages this person gets, in `NAVIGATION_PAGE_KEYS` order. `user` is the users document (or a roster row or
 * the same fields: `role`, `isSuperAdmin`, `organizationSuperAdmin`, the permission flags at the top level or in
 * `permissions`). The Super Admin gets every page, the company's creator with no mark stored on them included when the app
 * passes `organizationSuperAdmin` (point 73). Null, a non-object or `profileLoading` gives the pages everyone gets plus Help.
 */
export function navigationPages(user: unknown, options?: NavigationPagesOptions | null): NavigationPageKey[] {
  if (!user || typeof user !== 'object' || Array.isArray(user) || options?.profileLoading === true) {
    return inOrder([...EVERYONE, 'help'])
  }
  const role = staffAccountRoleOf(user)
  if (role.isSuperAdmin) return [...NAVIGATION_PAGE_KEYS]
  const level = permissionLevelOf(user)
  if (level === 'operative') return inOrder(EVERYONE)

  const flags = effectivePermissions(user, level)
  const staff = isStaffAccount(role)

  const pages: NavigationPageKey[] = [...EVERYONE, 'help']
  if (canManageOperatives(user)) pages.push('operatives')
  if (level === 'admin') pages.push('managers')
  if (staff && flags.wholesalersOrderHistory === true) pages.push('wholesalers')
  if (canManageSubcontractors(user)) pages.push('subContractors')
  return inOrder(pages)
}

/** One page: `navigationPages(user, options).includes(page)`. */
export function canOpenNavigationPage(
  user: unknown,
  page: NavigationPageKey,
  options?: NavigationPagesOptions | null
): boolean {
  return navigationPages(user, options).includes(page)
}

/** The person is not known: no users document yet, or it is still being read. */
function unknownPerson(user: unknown, options?: NavigationPagesOptions | null): boolean {
  return !user || typeof user !== 'object' || Array.isArray(user) || options?.profileLoading === true
}

/**
 * 1.141.0 (P36): the Clients page, its menu row and its Home tile. Everyone above operative level, a person with no
 * level included. Until the person is known: yes, as both apps show it.
 */
export function canOpenClients(user: unknown, options?: NavigationPagesOptions | null): boolean {
  return unknownPerson(user, options) || permissionLevelOf(user as object) !== 'operative'
}

/**
 * 1.141.0 (P36): the Job types page, its menu row and its Home tile. Admins and super admins; never until the person
 * is known. It is not the gate of a job form's own "Manage job types" (rulebook §35).
 */
export function canOpenJobTypes(user: unknown, options?: NavigationPagesOptions | null): boolean {
  return !unknownPerson(user, options) && permissionLevelOf(user as object) === 'admin'
}

/**
 * 1.158.0 (P565): the Delete client button and the delete itself: admin level. The security rules also need this to be the
 * person's home company, so an admin here whose home is another company sees the button and the server refuses.
 */
export function canDeleteClient(user: unknown): boolean {
  return !unknownPerson(user) && permissionLevelOf(user as object) === 'admin'
}

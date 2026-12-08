/**
 * P17: which of the iPhone's ten pages web shows, per kind of person. Step 1 (a5acd057) recorded web BEFORE the rule
 * moved into the rulebook (1.119.0 §35 `navigationPages`). Each case is a raw `users/{uid}` document read the way the
 * app reads it (`parseAppUserDocument`), then asked through the web menu (`getDashboardNavItems`), the page-guard
 * checks, and the rulebook itself (on the raw document and on the parsed user). Only three expectations changed, each
 * an owner decision of 8 Dec 2026, marked CHANGED below; every other line is exactly what step 1 recorded.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { User } from '../../types/index.ts'
import { parseAppUserDocument } from '../ios-parity/converters.ts'
import { getDashboardNavItems } from './dashboardNavigation.ts'
import {
  canAccessWholesalers,
  canManageSubcontractors,
  canViewHelp,
  canViewManagers,
  canViewOperatives,
  canViewProjects,
  isAnnualLeaveFeatureEnabled,
} from '../permissions.ts'
import { navigationPages } from '../canonical/navigationPages.ts'

type PageKey =
  | 'home'
  | 'projects'
  | 'smallWorks'
  | 'operatives'
  | 'annualLeave'
  | 'managers'
  | 'wholesalers'
  | 'subContractors'
  | 'settings'
  | 'help'

const MENU_ID: Record<PageKey, string> = {
  home: 'dashboard_home',
  projects: 'dashboard_projects',
  smallWorks: 'dashboard_small_works',
  operatives: 'dashboard_operatives',
  annualLeave: 'dashboard_annual_leave',
  managers: 'dashboard_managers',
  wholesalers: 'dashboard_wholesalers',
  subContractors: 'dashboard_sub_contractors',
  settings: 'dashboard_settings',
  help: 'dashboard_help',
}
const ORDER = Object.keys(MENU_ID) as PageKey[]

function read(doc: Record<string, unknown>): User {
  const parsed = parseAppUserDocument('U1', { email: 'person@example.com', organizationId: 'ORG', firstName: 'A', surname: 'B', ...doc })
  assert.equal(parsed.ok, true)
  return (parsed as { ok: true; value: User }).value
}

/** The ten pages in the web menu (sidebar, palette, prefetch all use `getDashboardNavItems`). */
function menuPages(user: User): PageKey[] {
  const ids = new Set(getDashboardNavItems(user, null, []).map((item) => item.id))
  return ORDER.filter((key) => ids.has(MENU_ID[key]))
}

/** The same ten pages from the checks the page guards call (route guard = menu). */
function guardPages(user: User | null, profileLoading = false): PageKey[] {
  const open: Record<PageKey, boolean> = {
    home: true,
    projects: canViewProjects(user),
    smallWorks: canViewProjects(user),
    operatives: canViewOperatives(user),
    annualLeave: isAnnualLeaveFeatureEnabled(user),
    managers: canViewManagers(user),
    wholesalers: canAccessWholesalers(user),
    subContractors: canManageSubcontractors(user, profileLoading),
    settings: true,
    help: canViewHelp(user),
  }
  return ORDER.filter((key) => open[key])
}

const EVERYONE: PageKey[] = ['home', 'projects', 'smallWorks', 'annualLeave', 'settings']
const pages = (...extra: PageKey[]) => ORDER.filter((key) => EVERYONE.includes(key) || extra.includes(key))

const MANAGER = { role: 'manager', manager: true, operatives: true, wholesalersOrderHistory: true, subContractors: true }

const CASES: Array<{ name: string; doc: Record<string, unknown>; expected: PageKey[] }> = [
  {
    name: 'admin',
    doc: { role: 'admin', adminAccess: true },
    expected: pages('operatives', 'managers', 'wholesalers', 'subContractors', 'help'),
  },
  {
    name: 'super admin',
    doc: { role: 'admin', adminAccess: true, isSuperAdmin: true },
    expected: pages('operatives', 'managers', 'wholesalers', 'subContractors', 'help'),
  },
  {
    name: 'manager with Operatives, Wholesalers and Sub Contractors on',
    doc: MANAGER,
    expected: pages('operatives', 'wholesalers', 'subContractors', 'help'),
  },
  {
    name: 'manager with Operatives off',
    doc: { ...MANAGER, operatives: false },
    expected: pages('wholesalers', 'subContractors', 'help'),
  },
  {
    name: 'manager with Wholesalers off',
    doc: { ...MANAGER, wholesalersOrderHistory: false },
    expected: pages('operatives', 'subContractors', 'help'),
  },
  {
    name: 'manager with Sub Contractors off',
    doc: { ...MANAGER, subContractors: false },
    expected: pages('operatives', 'wholesalers', 'help'),
  },
  {
    name: 'manager with every toggle off',
    doc: { ...MANAGER, operatives: false, wholesalersOrderHistory: false, subContractors: false },
    expected: pages('help'),
  },
  {
    name: 'manager with nothing stored but the flag (Wholesalers reads on by default)',
    doc: { role: 'manager', manager: true },
    expected: pages('wholesalers', 'help'),
  },
  {
    name: 'operative',
    doc: { role: 'operative', operativeMode: true },
    expected: pages(),
  },
  {
    name: 'operative with stray staff toggles stored',
    doc: { role: 'operative', operativeMode: true, manager: true, operatives: true, subContractors: true, wholesalersOrderHistory: true },
    expected: pages(),
  },
  {
    name: 'operative by role only (no operativeMode flag)',
    doc: { role: 'operative' },
    expected: pages(),
  },
  {
    name: 'legacy user with no permission level and no toggles',
    doc: { role: 'basic' },
    expected: pages('help'),
  },
  {
    name: 'legacy user with no permission level, Operatives / Sub Contractors / Wholesalers toggles on',
    doc: { role: 'basic', operatives: true, subContractors: true, wholesalersOrderHistory: true },
    // CHANGED (owner Q1, 8 Dec, "no feature drops off"): Operatives follows `canManageOperatives`, as on iPhone.
    // Step 1: pages('help').
    expected: pages('operatives', 'help'),
  },
  {
    name: 'admin whose stored toggles are off and operativeMode stray on (effectivePermissions: all on)',
    doc: { role: 'admin', adminAccess: true, operatives: false, wholesalersOrderHistory: false, subContractors: false, operativeMode: true },
    expected: pages('operatives', 'managers', 'wholesalers', 'subContractors', 'help'),
  },
  {
    name: 'admin by the adminAccess flag only (role basic)',
    doc: { role: 'basic', adminAccess: true },
    expected: pages('operatives', 'managers', 'wholesalers', 'subContractors', 'help'),
  },
  {
    name: 'manager role with the manager flag stored off, toggles on',
    doc: { role: 'manager', manager: false, operatives: true, wholesalersOrderHistory: true, subContractors: true },
    expected: pages('operatives', 'wholesalers', 'help'),
  },
  {
    name: 'manager flag with role basic, toggles on',
    doc: { role: 'basic', manager: true, operatives: true, wholesalersOrderHistory: true, subContractors: true },
    expected: pages('operatives', 'wholesalers', 'subContractors', 'help'),
  },
  {
    name: 'manager whose toggles live only in the permissions map',
    doc: { role: 'manager', permissions: { manager: true, operatives: true, wholesalersOrderHistory: false, subContractors: true } },
    expected: pages('operatives', 'subContractors', 'help'),
  },
  {
    name: 'manager whose top-level toggle disagrees with the permissions map (top level wins)',
    doc: { role: 'manager', manager: true, operatives: false, permissions: { operatives: true, subContractors: true }, subContractors: false },
    expected: pages('wholesalers', 'help'),
  },
]

for (const row of CASES) {
  test(`P17 — web pages: ${row.name}`, () => {
    const user = read(row.doc)
    assert.deepEqual(menuPages(user), row.expected, 'menu')
    assert.deepEqual(guardPages(user), row.expected, 'page guards')
    assert.deepEqual(navigationPages(row.doc), row.expected, 'rulebook, raw document')
    assert.deepEqual(navigationPages(user), row.expected, 'rulebook, parsed user')
  })
}

test('P17 — profile still loading: Sub Contractors waits for the profile', () => {
  const manager = read({ ...MANAGER, subContractors: false, wholesalersOrderHistory: false })
  // CHANGED (owner Q6, 8 Dec): Sub Contractors no longer reads "yes" while loading. Step 1: pages('operatives',
  // 'subContractors', 'help'). Only the Sub Contractors check takes `profileLoading` on web, so Operatives stays.
  assert.deepEqual(guardPages(manager, true), pages('operatives', 'help'))
  assert.deepEqual(navigationPages(manager, { profileLoading: true }), pages('help'))
  const operative = read({ role: 'operative', operativeMode: true })
  assert.deepEqual(guardPages(operative, true), pages())
})

test('P17 — no user (signed out or not read yet): the checks answer this, and the web menu is not drawn', () => {
  // AppShell returns null without a user, so no menu is shown; these are the answers a page guard or Home tile gets.
  // CHANGED (owner Q6, 8 Dec): Sub Contractors waits for the person. Step 1: pages('subContractors', 'help').
  assert.deepEqual(guardPages(null), pages('help'))
  assert.deepEqual(guardPages(null, true), pages('help'))
  assert.deepEqual(navigationPages(null), pages('help'))
})

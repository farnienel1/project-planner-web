/**
 * Rulebook 1.141.0 (Android P35, P111b, P36, P301): what web answered BEFORE the rules moved into `lib/canonical`,
 * recorded in `r2Golden.json` from rulebook 1.140.0. The same calls must give the same answers.
 * Re-record only from that commit: `R2_GOLDEN_WRITE=1 npx tsx --test lib/home/r2Golden.test.ts`.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import type { User } from '../../types/index.ts'
import { parseAppUserDocument } from '../ios-parity/converters.ts'
import { canManageJobTypes, canViewClients } from '../permissions.ts'
import { canCreateMenuItem } from '../navigation/createMenu.ts'
import { getDashboardNavItems } from '../navigation/dashboardNavigation.ts'
import {
  HOME_QUICK_ACTION_TILES,
  homeQuickActionEligible,
  homeQuickActionHintStorageKey,
  homeQuickActionOrderStorageKey,
} from '../canonical/homeQuickActions.ts'
import { companyLogoStoragePath } from '../canonical/companyLogo.ts'

const FILE = new URL('./r2Golden.json', import.meta.url)

const LEVELS: Record<string, Record<string, unknown>> = {
  superAdmin: { isSuperAdmin: true },
  adminFlag: { adminAccess: true },
  adminRole: { role: 'admin' },
  adminStrayOperativeMode: { adminAccess: true, operativeMode: true },
  managerFlag: { manager: true },
  managerRole: { role: 'manager' },
  managerNested: { permissions: { manager: true, projects: true } },
  managerOperativeMode: { manager: true, operativeMode: true },
  operativeFlag: { operativeMode: true },
  operativeRole: { role: 'operative' },
  noLevel: {},
}

function people(): Record<string, User | null> {
  const out: Record<string, User | null> = { notKnownYet: null }
  for (const [name, doc] of Object.entries(LEVELS)) {
    const parsed = parseAppUserDocument('U1', { email: 'person@example.com', organizationId: 'ORG', firstName: 'A', surname: 'B', ...doc })
    assert.equal(parsed.ok, true)
    out[name] = (parsed as { ok: true; value: User }).value
  }
  return out
}

function logoObjectName(fileName: string): string {
  const path = companyLogoStoragePath({ organizationId: 'ORG', uid: 'uidA', fileName, nowMs: 1793750000000 })
  assert.ok(path.startsWith('organizations/ORG/branding/company_logo/'))
  return path.slice('organizations/ORG/branding/company_logo/'.length)
}

function answers() {
  const pages: Record<string, unknown> = {}
  for (const [name, user] of Object.entries(people())) {
    const menu = user ? new Set(getDashboardNavItems(user, null, []).map((item) => item.id)) : null
    pages[name] = {
      clientsPage: canViewClients(user),
      jobTypesPage: canManageJobTypes(user),
      clientsMenu: menu?.has('dashboard_clients') ?? null,
      jobTypesMenu: menu?.has('dashboard_job_types') ?? null,
      createClient: canCreateMenuItem(user, 'client'),
      createJobType: canCreateMenuItem(user, 'job-type'),
      tiles: HOME_QUICK_ACTION_TILES.map((tile) => tile.id).filter((id) => homeQuickActionEligible(id, user)),
      tilesWhileLoading: HOME_QUICK_ACTION_TILES.map((tile) => tile.id).filter((id) => homeQuickActionEligible(id, user, { profileLoading: true })),
    }
  }
  // Before 1.141.0 `companyLogoPath` was `organizations/{orgId}/branding/company_logo/` + this object name.
  const logoNames = ['Logo.PNG', 'logo.final.jpeg', 'brochure.pdf', 'logo', 'a/b\\c.webp', '.png', 'photo.HEIC']
  return {
    pages,
    logoObjectNames: Object.fromEntries(logoNames.map((name) => [name, logoObjectName(name)])),
    storageKeys: { order: homeQuickActionOrderStorageKey('uidA'), hint: homeQuickActionHintStorageKey('uidA') },
  }
}

if (process.env.R2_GOLDEN_WRITE === '1') writeFileSync(FILE, `${JSON.stringify(answers(), null, 1)}\n`)

test('1.141.0: web answers what it answered before the move', () => {
  assert.deepEqual(answers(), JSON.parse(readFileSync(FILE, 'utf8')))
})

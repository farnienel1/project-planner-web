/**
 * Owner decision 8 Dec 2026 ("Any admin or manager"): who may book labour from Daily Overview is rulebook §2
 * `canScheduleOperatives` — the iOS behaviour (`DailyOverviewView` → `UserStore.canOpenJobScheduling`). The screen's
 * gate is `canOpenJobScheduling(user)` (no user yet → false). Before, web read
 * `hasAdminAccess(user) || user.permissions?.manager`, which disagreed both ways: a manager-level person without the
 * stored `manager` flag could not book, and an operative-mode person carrying that flag could. Warnings' Book labour
 * buttons use the same gate (applied 8 Dec, owner to confirm).
 */

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import type { User, UserPermissions } from '@/types'
import { UserRole } from '@/types'
import { canOpenJobScheduling } from '@/lib/permissions'
import { canScheduleOperatives } from '@/lib/canonical'

function user(partial: Omit<Partial<User>, 'permissions'> & { permissions?: Partial<UserPermissions> }): User {
  return {
    id: 'U1',
    email: 'u1@site.test',
    firstName: 'Ann',
    surname: 'Person',
    organizationId: 'ORG',
    role: UserRole.BASIC,
    isActive: true,
    passwordSet: true,
    isSuperAdmin: false,
    policyAccepted: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...partial,
    permissions: {
      adminAccess: false,
      manager: false,
      operatives: false,
      skills: false,
      qualifications: false,
      materials: false,
      projects: false,
      smallWorks: false,
      operativeMode: false,
      annualLeaveSelfBook: false,
      weeklyReports: false,
      dailyOverview: true,
      subContractors: false,
      siteAudit: true,
      wholesalersOrderHistory: true,
      ...(partial.permissions ?? {}),
    },
  }
}

const CASES: { name: string; user: User | null; mayBook: boolean }[] = [
  { name: 'admin', user: user({ role: UserRole.ADMIN, permissions: { adminAccess: true } }), mayBook: true },
  { name: 'super admin', user: user({ role: UserRole.ADMIN, isSuperAdmin: true }), mayBook: true },
  {
    name: 'manager with permissions.manager',
    user: user({ role: UserRole.MANAGER, permissions: { manager: true } }),
    mayBook: true,
  },
  // Manager level without the stored flag (role manager, and a legacy user with no level flag, §11).
  { name: 'manager without permissions.manager', user: user({ role: UserRole.MANAGER }), mayBook: true },
  { name: 'legacy user with no level flag', user: user({ role: UserRole.BASIC }), mayBook: true },
  {
    name: 'operative',
    user: user({ role: UserRole.OPERATIVE, permissions: { operativeMode: true } }),
    mayBook: false,
  },
  {
    name: 'operative-mode user with permissions.manager',
    user: user({ role: UserRole.MANAGER, permissions: { operativeMode: true, manager: true } }),
    mayBook: false,
  },
  { name: 'no user', user: null, mayBook: false },
]

test('Daily Overview and Warnings Book labour gate equals rulebook canScheduleOperatives (owner decision 8 Dec 2026)', () => {
  for (const row of CASES) {
    const gate = canOpenJobScheduling(row.user)
    assert.equal(gate, row.mayBook, row.name)
    assert.equal(gate, row.user != null && canScheduleOperatives(row.user), `${row.name}: gate matches the rulebook`)
  }
})

// Both screens' Book labour buttons open the same Book labour flow (`canBookWork` → `canScheduleOperatives`), so the
// owner's answer covers Warnings too (applied 8 Dec, owner to confirm); iOS `WarningsDetailView` already does this.
for (const screen of ['components/daily-overview/DailyOverviewScreen.tsx', 'components/warnings/WarningsScreen.tsx']) {
  test(`${screen} gates Book labour with canOpenJobScheduling, not its own manager-flag check`, () => {
    const source = readFileSync(path.join(process.cwd(), screen), 'utf8')
    assert.match(source, /const canBook = canOpenJobScheduling\(user\)/)
    assert.doesNotMatch(source, /permissions\??\.manager/)
  })
}

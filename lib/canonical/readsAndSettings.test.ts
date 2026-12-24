/** P718, P703, P713, P676, P677, P727. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { createContext, runInContext } from 'node:vm'
import {
  annualLeaveBalance,
  bookingIdsForAccount,
  notificationInboxQueryPlan,
  ownReadIdsForAccount,
  schedulablePeople,
  SETTINGS_CLOCK_OPTIONS,
  TIMESHEET_REVISION_DIFFERENCE_UNKNOWN,
  TIMESHEET_REVISION_TOTAL_UNKNOWN,
} from './index.ts'
import { P727_JO, P727_ROWS_B, readsAndSettingsCases } from './readsAndSettings.samples.ts'

test('P718: the inbox reads the newest 150 of the signed-in uid', () => {
  assert.deepEqual(notificationInboxQueryPlan('U-1').queries, [
    { collection: 'notifications', kind: 'own', field: 'userId', op: '==', values: ['U-1'], orderBy: 'createdAt', direction: 'desc', limit: 150 },
  ])
  for (const uid of ['', '  ', null, undefined]) assert.deepEqual(notificationInboxQueryPlan(uid).queries, [])
})

test('P703, P677: the words and the times are the ones the website showed', () => {
  assert.equal(TIMESHEET_REVISION_TOTAL_UNKNOWN, TIMESHEET_REVISION_DIFFERENCE_UNKNOWN.replace('Difference', 'Total'))
  assert.deepEqual([...SETTINGS_CLOCK_OPTIONS], Array.from({ length: 48 }, (_, index) => index * 30))
})

test('P676: allowance is the pot screens added up themselves', () => {
  let adjusted = 0
  for (const sample of readsAndSettingsCases().filter((row) => row.function === 'annualLeaveBalance')) {
    const balance = annualLeaveBalance(sample.input as never)
    // What the website's Allowance tile added up before 1.170.0.
    assert.equal(balance.allowance, balance.allowanceBeforeAdjustments - balance.carriedForward + balance.carriedForward + balance.adjustmentDays, sample.name)
    if (!balance.hasAllowance) assert.equal(balance.allowance, 0)
    else assert.equal(balance.remaining, balance.allowance - balance.shownTaken - balance.shownPending)
    if (balance.adjustmentDays) adjusted += 1
  }
  assert.equal(adjusted, 3)
})

test('P713: a manager is on the job through their own booking; labour bookings read as before', () => {
  const users = [
    { id: 'M-1', email: 'm1@x.test', firstName: 'Mo', surname: 'Lee', role: 'manager', manager: true, formerUserIds: ['M-OLD'] },
    { id: 'M-2', email: 'm2@x.test', firstName: 'Nat', surname: 'Orr', role: 'manager', manager: true },
  ]
  const onJob = (bookings: unknown[], managerSiteBookings?: unknown[]) =>
    schedulablePeople({ jobId: 'J', users, operatives: [], bookings, managerSiteBookings } as never).filter((person) => person.hasBookingOnJob).map((person) => person.id)
  assert.deepEqual(onJob([]), [])
  assert.deepEqual(onJob([{ operativeId: 'M-2', projectId: 'j' }]), ['M-2'])
  assert.deepEqual(onJob([], [{ userId: 'm-old', locationType: 'project', locationId: 'j' }]), ['M-1'])
  assert.deepEqual(onJob([], [{ userId: 'M-1', locationType: 'small_work', locationId: 'J', status: 'Cancelled' }, { userId: 'M-2', locationType: 'office', locationId: 'J' }]), [])
  // Labour rows keep reading `projectId` only.
  assert.deepEqual(onJob([{ operativeId: 'M-2', locationType: 'project', locationId: 'J' }]), [])
})

test('P727: former and same-email ids are left out only in another company, and only while the switch is on', () => {
  const all = bookingIdsForAccount(P727_JO, P727_ROWS_B)
  assert.deepEqual(all, ['U-JO', 'U-JO-OLD', 'G-JO', 'U-JO-2', 'ROW-JO'])
  const ids = (organizationId: unknown, ownReadsOnly: boolean, account = P727_JO) => ownReadIdsForAccount(account, P727_ROWS_B, { organizationId, ownReadsOnly })
  for (const organizationId of ['ORG-A', 'org-a', 'ORG-B', '', null]) assert.deepEqual(ids(organizationId, false), all)
  for (const organizationId of ['ORG-A', ' org-a ', '', null]) assert.deepEqual(ids(organizationId, true), all)
  // A row on her email in B is hers there, also the one filed under a former id (as stored on the row).
  assert.deepEqual(ids('ORG-B', true), ['U-JO', 'ROW-JO', 'g-jo'])
  assert.deepEqual(ids('ORG-B', true, { ...P727_JO, homeOrganizationId: '' }), ['U-JO', 'ROW-JO', 'g-jo'])
  assert.deepEqual(ownReadIdsForAccount(P727_JO, [], { organizationId: 'ORG-B', ownReadsOnly: true }), ['U-JO'])
})

test('the packed script exposes them', () => {
  const sandbox: { ProjectPlannerCanonical?: Record<string, unknown> } = {}
  runInContext(readFileSync(new URL('./dist/canonical-business.js', import.meta.url), 'utf8'), createContext(sandbox))
  const bundle = sandbox.ProjectPlannerCanonical
  assert.equal(bundle?.TIMESHEET_REVISION_TOTAL_UNKNOWN, TIMESHEET_REVISION_TOTAL_UNKNOWN)
  assert.equal((bundle?.SETTINGS_CLOCK_OPTIONS as number[]).length, 48)
  for (const name of ['notificationInboxQueryPlan', 'ownReadIdsForAccount']) assert.equal(typeof bundle?.[name], 'function', name)
})

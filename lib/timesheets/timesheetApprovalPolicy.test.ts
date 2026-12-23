import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { User } from '../../types/index.ts'
import {
  awaitingManagerSignOff,
  hoursWarningCopy,
  isTimesheetFullyApproved,
  requiresLineManagerCounterSign,
  userHasLineManager,
} from './timesheetApprovalPolicy.ts'
import { emptyTimesheetDraft } from './timesheetDraft.ts'
import { entryChangeWarning } from './timesheetOwnerSave.ts'
import { TIMESHEET_ENTRY_CHANGE_CLEARS_SIGNATURE_MESSAGE } from '../canonical/timesheetOwnerSign.ts'

function user(partial: Partial<User> & { id: string }): User {
  return {
    email: `${partial.id}@test.com`,
    firstName: 'Test',
    surname: 'User',
    organizationId: 'org',
    role: 'admin',
    passwordSet: true,
    policyAccepted: true,
    permissions: {
      adminAccess: true,
      manager: false,
      operatives: false,
      skills: false,
      qualifications: false,
      materials: false,
      projects: false,
      smallWorks: false,
      operativeMode: false,
      annualLeaveSelfBook: false,
      // Rulebook 1.28.0: the admin's own signature completes the sheet only with Timesheet self-sign on.
      timesheetSelfSign: true,
      weeklyReports: false,
      dailyOverview: true,
      subContractors: false,
      siteAudit: true,
      wholesalersOrderHistory: true,
    },
    isSuperAdmin: false,
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...partial,
  } as User
}

test('1.28.0: an admin with no line manager and Timesheet self-sign off still needs a counter-signature', () => {
  const admin = user({ id: 'admin' })
  const off = user({ id: 'admin-off', permissions: { ...admin.permissions, timesheetSelfSign: false } })
  assert.equal(requiresLineManagerCounterSign(off), true)
  const signed = { ...emptyTimesheetDraft(), operativeSignedAt: new Date(), operativeSignedByName: 'Test User' }
  assert.equal(isTimesheetFullyApproved(signed, off), false)
})

test('admin with Timesheet self-sign (1.28.0) is fully approved after self-sign', () => {
  const admin = user({ id: 'admin' })
  assert.equal(userHasLineManager(admin), false)
  assert.equal(requiresLineManagerCounterSign(admin), false)
  const unsigned = emptyTimesheetDraft()
  assert.equal(isTimesheetFullyApproved(unsigned, admin), false)
  const signed = { ...emptyTimesheetDraft(), operativeSignedAt: new Date(), operativeSignedByName: 'Test User' }
  assert.equal(isTimesheetFullyApproved(signed, admin), true)
  assert.equal(awaitingManagerSignOff(signed, admin), false)
  assert.match(hoursWarningCopy(admin), /amend your booking schedule/)
})

test('operative with a line manager only appears in awaiting after they have signed', () => {
  const operative = user({
    id: 'op1',
    assignedManagerUserIds: ['mgr'],
    permissions: {
      adminAccess: false,
      manager: false,
      operatives: false,
      skills: false,
      qualifications: false,
      materials: false,
      projects: false,
      smallWorks: false,
      operativeMode: true,
      annualLeaveSelfBook: false,
      weeklyReports: false,
      dailyOverview: true,
      subContractors: false,
      siteAudit: true,
      wholesalersOrderHistory: true,
    },
  })
  const draft = emptyTimesheetDraft()
  assert.equal(awaitingManagerSignOff(draft, operative), false)
  assert.equal(isTimesheetFullyApproved(draft, operative), false)
  const signed = { ...draft, operativeSignedAt: new Date(), operativeSignedByName: 'Op One' }
  assert.equal(awaitingManagerSignOff(signed, operative), true)
  assert.equal(isTimesheetFullyApproved(signed, operative), false)
  const countersigned = { ...signed, managerSignedAt: new Date() }
  assert.equal(awaitingManagerSignOff(countersigned, operative), false)
  assert.equal(isTimesheetFullyApproved(countersigned, operative), true)
  assert.match(hoursWarningCopy(operative), /contact your line manager/)
})

test('hasNoLineManager wins over leftover assigned manager ids', () => {
  const founder = user({ id: 'founder', assignedManagerUserIds: ['ghost'], hasNoLineManager: true })
  assert.equal(userHasLineManager(founder), false)
})

test('a bare operativeSignedAt or a date on or before 1 Jan 2020 is not signed', () => {
  const admin = user({ id: 'admin' })
  const bare = { ...emptyTimesheetDraft(), operativeSignedAt: new Date() }
  assert.equal(isTimesheetFullyApproved(bare, admin), false)
  const old = {
    ...emptyTimesheetDraft(),
    operativeSignedAt: new Date('2019-12-31T00:00:00.000Z'),
    operativeSignedByName: 'Old',
  }
  assert.equal(isTimesheetFullyApproved(old, admin), false)
  const image = {
    ...emptyTimesheetDraft(),
    operativeSignedAt: new Date('2026-03-02T09:00:00.000Z'),
    operativeSignatureImageBase64: 'abc',
  }
  assert.equal(isTimesheetFullyApproved(image, admin), true)
})

test('changing price work or an expense says beforehand that the signature goes, self-signed or not', () => {
  const admin = user({ id: 'admin' })
  // 1.28.0: Timesheet self-sign off, so their line manager counter-signs.
  const operative = user({ id: 'op', assignedManagerUserIds: ['mgr'], permissions: { ...admin.permissions, timesheetSelfSign: false } })
  const unsigned = emptyTimesheetDraft()
  const signed = { ...unsigned, operativeSignedAt: new Date(), operativeSignedByName: 'Test User' }
  const countersigned = { ...signed, managerSignedAt: new Date() }
  const exported = { ...signed, exportedAt: new Date() }
  assert.match(TIMESHEET_ENTRY_CHANGE_CLEARS_SIGNATURE_MESSAGE, /sign it again/)
  for (const person of [admin, operative]) {
    assert.equal(entryChangeWarning(unsigned, person, []), null)
    assert.equal(entryChangeWarning(signed, person, []), TIMESHEET_ENTRY_CHANGE_CLEARS_SIGNATURE_MESSAGE)
    assert.equal(entryChangeWarning(exported, person, []), null)
  }
  // Counter-signed: the entries are closed for them (late extras), but a self-signed person may still change theirs.
  assert.equal(entryChangeWarning(countersigned, operative, []), null)
  assert.equal(entryChangeWarning(countersigned, admin, []), TIMESHEET_ENTRY_CHANGE_CLEARS_SIGNATURE_MESSAGE)
})

import assert from 'node:assert/strict'
import test from 'node:test'
import { leftoverRowRemovalConfirm, leftoverRowRemovalPlan, type LeftoverRowRemovalInput } from './leftoverRowRemoval'
import { BOOKING_SCAN_INFO_KINDS, bookingScanProblemRows } from './bookingScanKinds'
import { bookingHealthRows } from '../canonical/bookings'

const base: LeftoverRowRemovalInput = {
  rowExists: true,
  personFound: false,
  futureBookings: 0,
  recordExists: false,
  recordNeeded: false,
  usersDocumentWithRowId: false,
  recordBuilt: true,
}

test('Remove row: nothing filed under the row id → the row alone', () => {
  assert.deepEqual(leftoverRowRemovalPlan(base), { action: 'delete' })
})

test('Remove row: history under the row id → the row with its former-person record, never alone', () => {
  assert.deepEqual(leftoverRowRemovalPlan({ ...base, recordNeeded: true }), { action: 'deleteWithRecord' })
  // A record already there (the person's own account delete wrote one under this id) keeps the name.
  assert.deepEqual(leftoverRowRemovalPlan({ ...base, recordNeeded: true, recordExists: true }), { action: 'delete' })
  // The rules would check a record against users/{id}, not the row → refuse rather than lose the name.
  assert.deepEqual(leftoverRowRemovalPlan({ ...base, recordNeeded: true, usersDocumentWithRowId: true }), {
    action: 'refuse',
    reason: 'cannotKeepName',
  })
  assert.deepEqual(leftoverRowRemovalPlan({ ...base, recordNeeded: true, recordBuilt: false }), {
    action: 'refuse',
    reason: 'cannotKeepName',
  })
})

test('Remove row: refused when gone, in use, unknown or a current person uses it', () => {
  assert.equal((leftoverRowRemovalPlan({ ...base, rowExists: false }) as { reason?: string }).reason, 'gone')
  assert.equal((leftoverRowRemovalPlan({ ...base, personFound: true }) as { reason?: string }).reason, 'personFound')
  assert.equal((leftoverRowRemovalPlan({ ...base, futureBookings: 2 }) as { reason?: string }).reason, 'inUse')
  assert.equal((leftoverRowRemovalPlan({ ...base, futureBookings: null }) as { reason?: string }).reason, 'unknownBookings')
  assert.match(leftoverRowRemovalConfirm({ kind: 'manager', name: 'P N' }), /Managers list/)
})

test('Bookings scan: a login-account id (non-UUID) is information, not a problem; missing people stay problems', () => {
  const bookingDoc = (operativeId: string) => ({
    operativeId,
    projectId: 'A1B2C3D4-0000-4000-8000-000000000002',
    date: { seconds: 1793750400, nanoseconds: 0 },
    timeSlot: 'FULL DAY',
    status: 'Confirmed',
    bookedBy: 'x',
  })
  const rows = bookingHealthRows({
    docs: [
      { id: 'uid', data: bookingDoc('dul1tDjfQFMX6ruXPHb8kJX5P7g2') },
      { id: 'gone', data: bookingDoc('missingUid123') },
    ],
    operativeIds: [],
    userIds: ['dul1tDjfQFMX6ruXPHb8kJX5P7g2'],
    projectIds: ['A1B2C3D4-0000-4000-8000-000000000002'],
  })
  assert.ok(BOOKING_SCAN_INFO_KINDS.has('ios_cannot_read'))
  assert.deepEqual(
    bookingScanProblemRows(rows).map((row) => `${row.id}:${row.kind}`),
    ['gone:missing_operative']
  )
})

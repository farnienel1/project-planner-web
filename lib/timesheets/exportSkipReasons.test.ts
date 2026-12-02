import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  SIGNED_TIMESHEET_EXPORT_SKIPPED_MESSAGE,
  SIGNED_TIMESHEET_PAY_CHANGED_COUNTERSIGN_MESSAGE,
  SIGNED_TIMESHEET_PAY_CHANGED_REVIEWER_MESSAGE,
  TIMESHEET_LATE_EXTRAS_EXPORT_SKIPPED_MESSAGE,
  type TimesheetChanges,
} from '@/lib/canonical'
import { exportSkipReason, exportSkipSummaryLines } from './exportSkipReasons'

const change = (fields: Partial<TimesheetChanges>): TimesheetChanges =>
  ({
    changed: true,
    reopened: true,
    exported: false,
    waitingFor: 'person',
    bookingsChanged: true,
    lateExtrasWaiting: false,
    signedEntriesChanged: false,
    changedBookingIds: [],
    addedBookingIds: [],
    removedBookingIds: [],
    snapshotGapBookingIds: [],
    payChangedBookingIds: [],
    ...fields,
  }) as unknown as TimesheetChanges

test('Export names why it skipped a sheet: bookings, pay, late extras, signed price work / expenses', () => {
  assert.equal(exportSkipReason(change({ changedBookingIds: ['b1'] })), 'bookingsChanged')
  assert.equal(exportSkipReason(change({ changedBookingIds: ['b1'], waitingFor: 'lineManager' })), 'bookingsCounterSign')
  assert.equal(exportSkipReason(change({ payChangedBookingIds: ['b1'] })), 'payChanged')
  assert.equal(exportSkipReason(change({ payChangeMarked: true, waitingFor: 'lineManager' })), 'payCounterSign')
  // A booking change with a pay change is a booking change.
  assert.equal(exportSkipReason(change({ payChangedBookingIds: ['b1'], addedBookingIds: ['b2'] })), 'bookingsChanged')
  assert.equal(exportSkipReason(change({ bookingsChanged: false, lateExtrasWaiting: true, waitingFor: 'lineManager' })), 'lateExtras')
  assert.equal(exportSkipReason(change({ bookingsChanged: false, signedEntriesChanged: true, waitingFor: 'lineManager' })), 'signedEntriesChanged')
  assert.equal(exportSkipReason(null), 'bookingsChanged')
})

test('one line per reason, naming the people, with the rulebook messages', () => {
  const lines = exportSkipSummaryLines([
    { name: 'Sam', reason: 'payChanged' },
    { name: 'Pat', reason: 'bookingsChanged' },
    { name: 'Jo', reason: 'payCounterSign' },
    { name: 'Lee', reason: 'lateExtras' },
    { name: 'Ann', reason: 'payChanged' },
  ])
  assert.deepEqual(lines, [
    `${SIGNED_TIMESHEET_EXPORT_SKIPPED_MESSAGE} (Pat)`,
    `Not exported — ${SIGNED_TIMESHEET_PAY_CHANGED_REVIEWER_MESSAGE} (Sam, Ann)`,
    `Not exported — ${SIGNED_TIMESHEET_PAY_CHANGED_COUNTERSIGN_MESSAGE} (Jo)`,
    `${TIMESHEET_LATE_EXTRAS_EXPORT_SKIPPED_MESSAGE} (Lee)`,
  ])
  assert.deepEqual(exportSkipSummaryLines([]), [])
})

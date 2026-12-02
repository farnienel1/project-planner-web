import { test } from 'node:test'
import assert from 'node:assert/strict'
import { signedTimesheetChangeForReports, timesheetReportWaiting } from '@/lib/canonical'
import { reportChangeFields } from './reportChangeFields'

test('1.103.0: the report change carries the pay signals, so a pay change alone waiting for the line manager keeps the signed figures', () => {
  const full = {
    reopened: true, changed: true, exported: false, waitingFor: 'lineManager' as const, bookingsChanged: true, lateExtrasWaiting: false,
    snapshotGapOnly: false, changedBookingIds: [], addedBookingIds: [], removedBookingIds: [], snapshotGapBookingIds: [], payChangedBookingIds: ['b2'],
    message: null, reviewerMessage: 'x', basis: 'fingerprint',
  }
  const fields = reportChangeFields(full)
  assert.deepEqual(fields.payChangedBookingIds, ['b2'])
  assert.equal('message' in fields, false)
  assert.equal(signedTimesheetChangeForReports(fields)?.bookingsChanged, false)
  assert.equal(timesheetReportWaiting(fields), 'lineManager')
  // A booking change with it: live figures, as before.
  const combined = reportChangeFields({ ...full, changedBookingIds: ['b1'] })
  assert.equal(signedTimesheetChangeForReports(combined)?.bookingsChanged, true)
})

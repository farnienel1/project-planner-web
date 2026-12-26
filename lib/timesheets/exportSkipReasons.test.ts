import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  SIGNED_TIMESHEET_EXPORT_SKIPPED_MESSAGE,
  SIGNED_TIMESHEET_PAY_CHANGED_COUNTERSIGN_MESSAGE,
  TIMESHEET_LATE_EXTRAS_EXPORT_SKIPPED_MESSAGE,
  overtimeBookingFingerprint,
  signedTimesheetBookingChanges,
  signedTimesheetChangesWithPayMarker,
  timesheetChangesWithLateExtras,
  timesheetReviewBookingAfterEdit,
  timesheetReviewBookingEditWrites,
  timesheetReviewerBookingEditRecord,
  type SignedTimesheetSheet,
  type TimesheetChanges,
} from '@/lib/canonical'
import { EXPORT_SKIP_REASON_MESSAGES, exportSkipReason, exportSkipSummaryLines } from './exportSkipReasons'

// Every change below is the rulebook's own answer (`signedTimesheetBookingChanges`, `timesheetChangesWithLateExtras`,
// `signedTimesheetChangesWithPayMarker`), never a hand-made shape.

const SIGNED = '2026-11-20T08:00:00Z'
const COUNTER = '2026-11-20T09:00:00Z'
const RESIGNED = '2026-11-22T09:00:00Z'
const BEFORE = '2026-11-15T08:00:00Z'
const AFTER = '2026-11-21T08:00:00Z'

const fp = (over: Record<string, unknown> = {}) =>
  overtimeBookingFingerprint({ id: 'b1', personId: '', dayKey: '2026-11-18', timeSlot: 'CUSTOM', workStartTime: '07:00', workEndTime: '16:00', ...over } as Parameters<
    typeof overtimeBookingFingerprint
  >[0])
const live = (fingerprint: string, extra: Record<string, unknown> = {}) => ({
  id: 'op-b1-normal',
  bookingCollection: 'bookings',
  bookingFingerprint: fingerprint,
  paidHours: 8.5,
  bookingCreatedAt: BEFORE,
  bookingUpdatedAt: BEFORE,
  ...extra,
})
const doc = (over: Record<string, unknown> = {}) => ({
  bookingId: 'b1', collection: 'bookings', dayKey: '2026-11-18', timeSlot: 'CUSTOM', workStartTime: '07:00', workEndTime: '16:00', status: 'Confirmed', personId: 'op1', projectId: 'j1', ...over,
})
const snapshotLine = (fingerprint: string) => ({ id: 'op-b1-normal', bookingId: 'b1', paidHours: 8.5, isPayeDay: false, isLeave: false, bookingFingerprint: fingerprint })
const record = (fingerprint: string, at = SIGNED) => ({
  operativeSignedAt: at,
  operativeSignedBookingsSignedAt: at,
  operativeSignedBookingsAt: at,
  operativeSignedBookings: [{ bookingId: 'b1', collection: 'bookings', fingerprint, personId: 'op1', place: 'job|j1' }],
})

function changes(sheet: Record<string, unknown>, liveLines: Array<Record<string, unknown>>, docs: Array<Record<string, unknown>>): TimesheetChanges {
  const change = signedTimesheetBookingChanges({ sheet, liveLines, liveLoaded: true, liveBookings: docs } as Parameters<typeof signedTimesheetBookingChanges>[0])
  return timesheetChangesWithLateExtras(change, null) as TimesheetChanges
}

test('a booking changed after signing: back with the person', () => {
  const sheet = { ...record(fp()), managerSignedAt: COUNTER, weeklyReportOverride: { approvedAt: COUNTER, lines: [snapshotLine(fp())] } }
  const change = changes(sheet, [live(fp({ workEndTime: '18:00' }), { bookingUpdatedAt: AFTER })], [doc({ workEndTime: '18:00' })])
  assert.equal(change.waitingFor, 'person')
  assert.equal(exportSkipReason(change, sheet as SignedTimesheetSheet), 'bookingsChanged')
})

test('the person signed the new bookings after the counter-signature: counter-sign again', () => {
  const after = fp({ workEndTime: '18:00' })
  const sheet = { ...record(after, RESIGNED), managerSignedAt: COUNTER, weeklyReportOverride: { approvedAt: COUNTER, lines: [snapshotLine(fp())] } }
  const change = changes(sheet, [live(after, { bookingUpdatedAt: AFTER })], [doc({ workEndTime: '18:00' })])
  assert.equal(change.waitingFor, 'lineManager')
  assert.equal(exportSkipReason(change, sheet as SignedTimesheetSheet), 'bookingsCounterSign')
})

test('a snapshot gap (1.57.0): waiting for the line manager to sign off again, never "the person has signed"', () => {
  const now = Date.now()
  const line = (id: string) => ({ id: `op-${id}-normal`, bookingId: id, bookingCollection: 'bookings', bookingFingerprint: `${id}|2026-11-10|FULL DAY||||0|`, bookingCreatedAt: now - 86_400_000, bookingUpdatedAt: now - 86_400_000 })
  const signedAt = new Date(now - 120_000)
  const sheet = {
    operativeSignedAt: signedAt,
    operativeSignedBookings: ['a', 'b'].map((id) => ({ bookingId: id, collection: 'bookings', fingerprint: line(id).bookingFingerprint, personId: 'u1', place: '' })),
    operativeSignedBookingsAt: signedAt,
    operativeSignedBookingsSignedAt: signedAt,
    managerSignedAt: new Date(now - 60_000),
    weeklyReportOverride: { approvedAt: new Date(now - 60_000), lines: [{ id: 'op-b-normal', bookingId: 'b', bookingFingerprint: line('b').bookingFingerprint }] },
  }
  const change = timesheetChangesWithLateExtras(signedTimesheetBookingChanges({ sheet, liveLines: [line('a'), line('b')], liveLoaded: true }), null) as TimesheetChanges
  assert.equal(change.snapshotGapOnly, true)
  assert.equal(change.waitingFor, 'lineManager')
  assert.equal(exportSkipReason(change, sheet as SignedTimesheetSheet), 'bookingsSignOffAgain')
})

test('the reviewer’s own booking edit after the counter-signature (1.74.0 / 1.76.0): sign it off again', () => {
  const stored = doc()
  const edit = timesheetReviewBookingEditWrites({
    booking: { ...stored, id: 'b1', collection: 'bookings' } as never,
    startTime: '07:00', endTime: '19:00', isBreakRemoved: false, otMultiplierOverride: 2,
  } as never)
  assert.ok(edit.ok && edit.changed)
  const afterDoc = timesheetReviewBookingAfterEdit(stored as never, edit as never)
  const base = { ...record(fp()), managerSignedAt: COUNTER, weeklyReportOverride: { approvedAt: COUNTER, lines: [snapshotLine(fp())] } }
  const rec = timesheetReviewerBookingEditRecord({ sheet: base, booking: { collection: 'bookings', bookingId: 'b1' }, after: afterDoc as never, deleted: false, editedBy: 'lm1' })
  assert.ok(rec)
  const sheet = { ...base, reviewerBookingEdits: { [rec!.key]: rec!.value } }
  const change = changes(sheet, [live(fp({ workEndTime: '19:00', otMultiplierOverride: 2 }), { bookingUpdatedAt: AFTER })], [afterDoc as Record<string, unknown>])
  assert.equal(change.waitingFor, 'lineManager')
  assert.equal(exportSkipReason(change, sheet as SignedTimesheetSheet), 'bookingsSignOffAgain')
})

test('a pay change: before the counter-signature with the person, after it with the line manager', () => {
  const marker = (counterSigned: boolean) => ({
    ...record(fp()),
    ...(counterSigned ? { managerSignedAt: COUNTER } : {}),
    payChangeMarker: { forSignedAtMs: Date.parse(SIGNED), forManagerSignedAtMs: counterSigned ? Date.parse(COUNTER) : 0, waitingFor: counterSigned ? 'lineManager' : 'person', dayKeys: ['2026-11-18'], source: 'payRate', sourceId: 'h2' },
  })
  const list = (sheet: Record<string, unknown>) => signedTimesheetChangesWithPayMarker(timesheetChangesWithLateExtras(null, null), sheet) as TimesheetChanges
  assert.equal(exportSkipReason(list(marker(false)), marker(false) as SignedTimesheetSheet), 'payChanged')
  assert.equal(exportSkipReason(list(marker(true)), marker(true) as SignedTimesheetSheet), 'payCounterSign')
})

test('late extras waiting, and signed price work / expenses changed in Make changes (1.76.0)', () => {
  const late = timesheetChangesWithLateExtras(null, { waitingForLineManager: true, pending: 1, snapshotInStep: true, signedEntriesChanged: false })
  assert.equal(exportSkipReason(late), 'lateExtras')
  const entries = timesheetChangesWithLateExtras(null, { waitingForLineManager: true, pending: 0, snapshotInStep: true, signedEntriesChanged: true })
  assert.equal(entries?.lateExtrasWaiting, true) // the rulebook marks both as waiting; the reason comes from its prompt
  assert.equal(exportSkipReason(entries), 'signedEntriesChanged')
  assert.equal(exportSkipReason(null), 'bookingsChanged')
})

test('one line per reason, naming the people, with the rulebook messages and lower case after the prefix', () => {
  const lines = exportSkipSummaryLines([
    { name: 'Sam', reason: 'payCounterSign' },
    { name: 'Pat', reason: 'bookingsChanged' },
    { name: 'Lee', reason: 'lateExtras' },
    { name: 'Ann', reason: 'payCounterSign' },
  ])
  const pay = SIGNED_TIMESHEET_PAY_CHANGED_COUNTERSIGN_MESSAGE
  assert.deepEqual(lines, [
    `${SIGNED_TIMESHEET_EXPORT_SKIPPED_MESSAGE} (Pat)`,
    `Not exported — ${pay.charAt(0).toLowerCase()}${pay.slice(1)} (Sam, Ann)`,
    `${TIMESHEET_LATE_EXTRAS_EXPORT_SKIPPED_MESSAGE} (Lee)`,
  ])
  for (const message of Object.values(EXPORT_SKIP_REASON_MESSAGES)) assert.match(message, /^Not exported( —|:) [a-z]/)
  assert.deepEqual(exportSkipSummaryLines([]), [])
})

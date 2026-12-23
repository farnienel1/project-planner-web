import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  payrunSnapshotBookingChanges,
  payrunSnapshotRowHasUnreadSheet,
  payrunSnapshotRows,
  payrunSnapshotSheetRun,
  payrunSnapshotSheetWithChange,
  parsePayrunSnapshotSheet,
  reportChangeFields,
  signedTimesheetBookingRecord,
  timesheetBookingDocuments,
  timesheetOwnerIdResolver,
  timesheetPayrollLines,
  timesheetSignedLiveLines,
  timesheetSignedSnapshot,
  type PayrunSnapshotBookingChangesInput,
} from './index'

const TZ = 'Europe/London'
const WEEKLY = { paymentRunMode: 'recurring_timeframe', recurringRunStartDay: 'monday', recurringRunEndDay: 'sunday', recurringPaymentDay: 'friday' }
const POLICY = {
  standardDayStart: '07:30', standardDayEnd: '16:00', unpaidBreakMinutes: 30, breakWindowStart: '12:00', breakWindowEnd: '12:30',
  standardPaidHours: 8, weekdayOvertimeMultiplier: 1.5,
}
const STATE = { current: POLICY, prior: null, effectiveFrom: null, scheduled: null }
const sam = { id: 'U-1', email: 'sam@x.com', firstName: 'Sam', surname: 'Lee', isActive: true, passwordSet: true, role: 'operative', operativeMode: true, employmentType: 'self_employed', payBasis: 'day', dayRate: 240, assignedManagerUserIds: ['M-9'] }
const pat = { id: 'M-9', email: 'pat@x.com', firstName: 'Pat', surname: 'Lee', isActive: true, passwordSet: true, role: 'manager', manager: true, employmentType: 'paye' }
const booking = (id: string, day: string, extra = {}) => ({ id, operativeId: 'U-1', projectId: 'job-1', date: `${day}T00:00:00.000Z`, timeSlot: 'FULL DAY', status: 'Confirmed', createdAt: '2026-10-30T09:00:00.000Z', updatedAt: '2026-10-30T09:00:00.000Z', ...extra })
const BOOKINGS = [booking('B-1', '2026-11-02'), booking('B-2', '2026-11-03')]
const JOBS = [{ id: 'job-1', jobNumber: 'J-1', siteName: 'Station Rd' }]
const period = { startDayKey: '2026-11-02', endDayKey: '2026-11-08' }
const base = { managerSiteBookings: [], operatives: [], jobs: JOBS, payRateHistory: [], policyState: STATE, timeZone: TZ }

/** A sheet signed by both people over BOOKINGS, stored as the apps store it. */
function signedSheet(): Record<string, unknown> {
  const lines = timesheetPayrollLines({ person: sam, bookings: BOOKINGS, period, ...base } as never).lines
  const signed = {
    userId: 'U-1', weekStartKey: period.startDayKey, weekEndKey: period.endDayKey,
    operativeSignedAt: '2026-11-09T09:00:00.000Z', operativeSignedByName: 'Sam Lee',
    managerSignedAt: '2026-11-09T10:00:00.000Z', managerSignedByName: 'Pat Lee', managerSignedByUserId: 'M-9',
    payrollLineReviews: {}, extraEntryReviews: {}, priceWorkEntries: [], expenseEntries: [],
  }
  const copy = timesheetSignedSnapshot({ sheet: signed, lines, approver: { userId: 'M-9', name: 'Pat Lee' }, person: { id: 'U-1', name: 'Sam Lee' }, approvedAtMs: Date.UTC(2026, 10, 9, 10), selfSigned: false, policyState: STATE, timeZone: TZ } as never)?.signedCopy
  const record = signedTimesheetBookingRecord(timesheetSignedLiveLines(lines), timesheetBookingDocuments(BOOKINGS as never, [], TZ))
  return { ...signed, operativeSignedBookings: record, operativeSignedBookingsSignedAt: signed.operativeSignedAt, operativeSignedBookingsAt: signed.operativeSignedAt, weeklyReportOverride: copy }
}

const stored = signedSheet()
const parsed = parsePayrunSnapshotSheet('timesheet_U-1_1762041600', stored, TZ)!
const input = (extra: Record<string, unknown> = {}): PayrunSnapshotBookingChangesInput =>
  ({ sheets: [{ ...parsed, sheet: stored }], roster: [sam, pat], bookings: BOOKINGS, invoicing: WEEKLY, todayKey: '2026-12-10', nowMs: Date.UTC(2026, 11, 10, 9), bookingsLoadedFrom: 'all', ...base, ...extra }) as unknown as PayrunSnapshotBookingChangesInput
const cell = (sheets: unknown[], personId = 'U-1', roster: unknown[] = [sam, pat]) =>
  payrunSnapshotRows({ roster, organization: { invoicing: WEEKLY }, period: { start: '2026-11-02', end: '2026-11-08' }, timeZone: TZ, sheets, overtimeRequests: [], overtimeReports: [], payeClaimReports: [], priceWork: [], expenses: [] } as never).find((row) => row.personId === personId)!.cells.timesheet

test('P84: one call gives payrunSnapshotRows its sheets; an unchanged signed sheet reads Signed', () => {
  const out = payrunSnapshotBookingChanges(input())
  assert.equal(out.unread.length, 0)
  assert.deepEqual(out.unreadPersonIds, [])
  assert.equal(out.sheets[0].bookingsChange?.changed, false)
  assert.equal(cell(out.sheets).label, 'Signed')
})

test('P84: without a real time now, a sheet the rulebook still has to read is listed as unread, never read as 1970', () => {
  for (const nowMs of [null, 0, Number.NaN]) {
    const out = payrunSnapshotBookingChanges(input({ nowMs }))
    assert.equal(out.unread.length, 1)
    assert.deepEqual(out.unreadPersonIds, ['u-1'])
    assert.equal(out.sheets[0].bookingsChange, undefined)
  }
})

test('P84: a booking changed after signing puts the cell back with the person; bookings not loaded that far never do', () => {
  const bookings = [BOOKINGS[0], booking('B-2', '2026-11-04', { updatedAt: '2026-11-20T09:00:00.000Z' })]
  const out = payrunSnapshotBookingChanges(input({ bookings }))
  assert.equal(out.sheets[0].bookingsChange?.waitingFor, 'person')
  assert.equal(cell(out.sheets).label, 'Awaiting re-sign')
  for (const bookingsLoadedFrom of [null, '2026-11-03']) {
    assert.equal(cell(payrunSnapshotBookingChanges(input({ bookings, bookingsLoadedFrom })).sheets).label, 'Signed')
  }
  // Loaded from the run's first day is far enough.
  assert.equal(cell(payrunSnapshotBookingChanges(input({ bookings, bookingsLoadedFrom: '2026-11-02' })).sheets).label, 'Awaiting re-sign')
})

test('P84: plain JSON in and out gives the same answer', () => {
  const plain = JSON.parse(JSON.stringify(input()))
  assert.deepEqual(JSON.parse(JSON.stringify(payrunSnapshotBookingChanges(plain))), JSON.parse(JSON.stringify(payrunSnapshotBookingChanges(input()))))
})

test('P84: a sheet that cannot be read keeps its stored state and marks only its person, under every id they go by', () => {
  const rehired = { ...sam, id: 'U-7', formerUserIds: ['U-1'] }
  const out = payrunSnapshotBookingChanges(input({ roster: [rehired, pat], sheets: [{ ...parsed, sheet: stored, endDayKey: '2026-10-01' }] }))
  assert.deepEqual(out.unread, [{ documentId: 'timesheet_U-1_1762041600', message: 'Payrun Snapshot: a timesheet has no readable pay run' }])
  assert.equal(out.sheets[0].bookingsChange, undefined)
  const roster = [rehired, pat]
  assert.equal(payrunSnapshotRowHasUnreadSheet({ personId: 'U-7', roster, unreadPersonIds: out.unreadPersonIds }), true)
  assert.equal(payrunSnapshotRowHasUnreadSheet({ personId: 'M-9', roster, unreadPersonIds: out.unreadPersonIds }), false)
  assert.equal(payrunSnapshotRowHasUnreadSheet({ personId: 'U-7', roster, unreadPersonIds: [] }), false)
})

test('P84: whose sheet it is — any id they go by, any letter case; nobody else', () => {
  const owner = timesheetOwnerIdResolver([{ id: 'U-7', email: 'sam@x.com', formerUserIds: ['OLD-1'] }, { id: 'M-9', email: 'pat@x.com' }])
  assert.equal(owner('old-1'), 'U-7')
  assert.equal(owner('m-9'), 'M-9')
  assert.equal(owner('nobody'), null)
})

test('P84: the pay run a stored sheet covers', () => {
  const run = (startDayKey: string, endDayKey: string, todayKey: string) => payrunSnapshotSheetRun({ sheet: { startDayKey, endDayKey }, invoicing: WEEKLY, todayKey, timeZone: TZ })
  assert.deepEqual(run('2026-11-02', '2026-11-08', '2026-12-10'), { startDayKey: '2026-11-02', endDayKey: '2026-11-08' })
  assert.deepEqual(run('2026-11-02', '', '2026-11-04'), { startDayKey: '2026-11-02', endDayKey: '2026-11-08' })
  assert.deepEqual(run('2026-11-02', '', '2026-12-10'), { startDayKey: '2026-11-02', endDayKey: '2026-11-02' })
  assert.equal(run('', '2026-11-08', '2026-11-04'), null)
  assert.equal(run('2026-11-02', '2026-10-01', '2026-11-04'), null)
})

test('1.90.0 on the Snapshot: a draft revision is with the line manager, never "waiting for Sam" (the website dropped the draft mark)', () => {
  const draft = (extra = {}) =>
    parsePayrunSnapshotSheet('timesheet_U-1_1762041600_rev1', { userId: 'U-1', weekStartKey: '2026-11-02', weekEndKey: '2026-11-08', revisionOf: 'timesheet_U-1_1762041600', revision: 1, revisionCreatedBy: 'M-9', revisionDraft: true, ...extra }, TZ)!
  assert.equal(draft().revisionDraft, true)
  assert.equal(payrunSnapshotSheetWithChange(draft()).revisionDraft, true)
  assert.equal(cell([payrunSnapshotSheetWithChange(draft())]).label, 'REV 1 · waiting for line manager')
  // Once sent, the person must sign it, as before.
  assert.equal(cell([payrunSnapshotSheetWithChange(draft({ revisionDraft: null }))]).label, 'REV 1 · waiting for Sam')
})

test('the change fields both reports read: every one of them, nothing else', () => {
  const fields = reportChangeFields({ changed: true, exported: false, reopened: true, waitingFor: 'person', somethingElse: 1 } as never)
  assert.equal(fields.waitingFor, 'person')
  assert.equal('somethingElse' in fields, false)
})

test('P84: the stored document and an app’s parsed sheet give the same cell when exportedAt is a Generate invoice leftover', () => {
  const bookings = [BOOKINGS[0], booking('B-2', '2026-11-04', { updatedAt: '2026-11-20T09:00:00.000Z' })]
  // An old web build copied the invoice's time onto exportedAt (20 seconds apart): not an export (resolveTimesheetExportedAtMs).
  const raw = { ...stored, invoiceGeneratedAt: '2026-11-10T10:00:00.000Z', exportedAt: '2026-11-10T10:00:20.000Z' }
  const parsedRaw = parsePayrunSnapshotSheet('timesheet_U-1_1762041600', raw, TZ)!
  const run = (sheet: unknown, extra = {}) => payrunSnapshotBookingChanges(input({ bookings, sheets: [{ ...parsedRaw, sheet, ...extra }] }))
  const fromRaw = run(raw)
  const fromDraft = run({ ...stored, exportedAt: null }, { exportedAtStored: true })
  assert.equal(cell(fromDraft.sheets).label, 'Awaiting re-sign')
  assert.equal(cell(fromRaw.sheets).label, 'Awaiting re-sign')
  assert.deepEqual(fromRaw, fromDraft)
  // A real export stays frozen: a revision is due, never "sign again", whichever shape is passed.
  const exported = { ...stored, invoiceGeneratedAt: '2026-11-10T10:00:00.000Z', exportedAt: '2026-11-12T10:00:00.000Z' }
  const parsedExported = parsePayrunSnapshotSheet('timesheet_U-1_1762041600', exported, TZ)!
  const out = payrunSnapshotBookingChanges(input({ bookings, sheets: [{ ...parsedExported, sheet: exported }] }))
  assert.equal(out.sheets[0].bookingsChange?.exported, true)
  assert.equal(out.sheets[0].bookingsChange?.reopened, false)
})

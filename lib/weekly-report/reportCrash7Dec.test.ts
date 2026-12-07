/**
 * Owner 7 Dec: the Weekly report crashed (dashboard error screen) and crashed again when the Payrun Snapshot was opened.
 *
 * Root cause: the Snapshot read each stored timesheet's booking changes over the run `startDayKey → endDayKey`. A sheet
 * stored with no `weekEndKey` / `weekEnd` (older iOS documents) has `endDayKey: ''`, which became an Invalid Date, and
 * `collectTimesheetPayroll` threw `RangeError: Invalid time value` while the page was drawing. It only happened once the
 * full booking history had answered (before that the change is not read), which is why the page "worked, then crashed".
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Booking, User } from '../../types/index.ts'
import { parsePayrunSnapshotSheet, payrunSnapshotRows } from '../canonical/index.ts'
import { periodBookingChanges, type BookingChangeCatalogue } from '../timesheets/timesheetBookingChanges.ts'
import { draftFromFirestoreMap } from '../timesheets/timesheetStorage.ts'
import { dateFromDayKeyInZone, dayKeyInZone } from '../orgTime/zoneTime.ts'
import { DEFAULT_INVOICING, DEFAULT_MY_SCHEDULE, DEFAULT_PAYROLL_POLICY, type OrgInvoicingSettings } from '../settings/organizationSettings.ts'
import { emptyDayRateHistory } from '../timesheets/dayRateHistoryStorage.ts'
import { reportChangeFields } from './reportChangeFields.ts'
import { rulebookPerson } from '../staff/rulebookPeople.ts'
import {
  payrunSnapshotChangeReader,
  payrunSnapshotRowHasUnreadSheet,
  payrunSnapshotSheetRun,
} from './payrunSnapshotChanges.ts'
import { guardedReportBuild } from './reportGuard.ts'
import { escapeHtml } from '../security/htmlEscape.ts'

const tz = 'Europe/London'
const day = new Date('2026-10-08T08:00:00Z')
const ts = (d: Date) => ({ seconds: Math.floor(d.getTime() / 1000), nanoseconds: 0, toDate: () => d, toMillis: () => d.getTime() })
const weekly: OrgInvoicingSettings = { ...DEFAULT_INVOICING, paymentRunMode: 'recurring_timeframe', recurringRunStartDay: 'monday', recurringRunEndDay: 'sunday' } as OrgInvoicingSettings

function user(id: string, extra: Record<string, unknown> = {}): User {
  return {
    id,
    email: `${id}@x.com`,
    firstName: id,
    surname: 'Person',
    organizationId: 'org',
    role: 'operative',
    passwordSet: true,
    isActive: true,
    employmentType: 'self_employed',
    permissions: { operativeMode: true },
    createdAt: day,
    updatedAt: day,
    ...extra,
  } as unknown as User
}

const ada = user('ada', { lineManagerIds: ['boss'] })
const boss = user('boss', { role: 'admin' })
const users = [ada, boss]
const bookings = [
  { id: 'b1', operativeId: 'ada', projectId: 'p1', date: day, timeSlot: 'FULL DAY', status: 'Confirmed', createdAt: day, updatedAt: day },
] as unknown as Booking[]

/** A signed sheet as older iOS builds stored it: a start, no `weekEndKey` and no `weekEnd`. */
const sheetNoEnd: Record<string, unknown> = {
  userId: 'ada',
  weekStart: ts(new Date('2026-10-04T23:00:00Z')),
  operativeSignedAt: ts(day),
  operativeSignedByName: 'ada Person',
  managerSignedAt: ts(day),
  managerSignedByName: 'boss Person',
  managerSignedByUserId: 'boss',
  operativeSignedBookings: [{ bookingId: 'b1', collection: 'bookings', fingerprint: 'old' }],
}
const docId = 'timesheet_ada_1791158400'

const catalogue: BookingChangeCatalogue = {
  users,
  liveLoaded: true,
  coversPeriod: () => true,
  bookings,
  managerSiteBookings: [],
  operatives: [],
  projects: [],
  smallWorks: [],
  payrollPolicy: DEFAULT_PAYROLL_POLICY,
  payrollPolicyState: null,
  scheduleOptions: DEFAULT_MY_SCHEDULE,
  history: emptyDayRateHistory(),
  timeZone: tz,
}

function loadedSheet(data: Record<string, unknown>, id = docId) {
  const sheet = parsePayrunSnapshotSheet(id, data, tz)
  assert.ok(sheet)
  return { ...sheet, draft: draftFromFirestoreMap(data, { includeSignatures: false, sheetDocId: id, timeZone: tz }) }
}

test('the crash: a sheet with no stored end read over "start → Invalid Date" throws RangeError (the old Snapshot path)', () => {
  const sheet = loadedSheet(sheetNoEnd)
  assert.equal(sheet.endDayKey, '')
  assert.throws(
    () =>
      periodBookingChanges(catalogue, ada, sheet.draft, {
        start: dateFromDayKeyInZone(sheet.startDayKey, tz),
        end: dateFromDayKeyInZone(sheet.endDayKey, tz),
      }),
    RangeError
  )
})

test('a sheet with no stored end is read over its payment run (as User Timesheets and iOS read it)', () => {
  const run = payrunSnapshotSheetRun({ startDayKey: '2026-10-05', endDayKey: '' }, weekly, tz)
  assert.ok(run)
  assert.equal(dayKeyInZone(run.start, tz), '2026-10-05')
  assert.equal(dayKeyInZone(run.end, tz), '2026-10-11')
  // A stored end wins; nothing readable is null, never an Invalid Date.
  assert.equal(dayKeyInZone(payrunSnapshotSheetRun({ startDayKey: '2026-10-05', endDayKey: '2026-10-09' }, weekly, tz)!.end, tz), '2026-10-09')
  assert.equal(payrunSnapshotSheetRun({ startDayKey: '2026-10-05', endDayKey: '' }, null, tz), null)
  assert.equal(payrunSnapshotSheetRun({ startDayKey: '', endDayKey: '2026-10-09' }, weekly, tz), null)
  assert.equal(payrunSnapshotSheetRun({ startDayKey: '2026-10-05', endDayKey: '2026-09-01' }, weekly, tz), null)
})

test('the Snapshot rows build with a no-end sheet, and the booking change is read (not dropped)', () => {
  const sheet = loadedSheet(sheetNoEnd)
  const reader = payrunSnapshotChangeReader<typeof sheet, NonNullable<typeof sheet.draft>, ReturnType<typeof periodBookingChanges>>({
    users,
    invoicing: weekly,
    timeZone: tz,
    read: (person, draft, run) => periodBookingChanges(catalogue, person, draft, run),
  })
  const change = reader.change(sheet)
  assert.ok(change, 'the change over the payment run is read')
  assert.equal(reader.unreadOwnerIds.size, 0)
  const rows = payrunSnapshotRows({
    roster: users.map((row) => ({ ...rulebookPerson(row, users), firstName: row.firstName, surname: row.surname, passwordSet: true, isActive: true, employmentType: 'self_employed' })) as never,
    organization: { invoicing: weekly },
    period: { start: '2026-10-05', end: '2026-10-11' },
    timeZone: tz,
    sheets: [{ userId: sheet.userId, startDayKey: sheet.startDayKey, endDayKey: sheet.endDayKey, status: sheet.status, documentId: sheet.documentId, signedOff: sheet.signedOff, bookingsChange: change ? reportChangeFields(change) : null }],
  })
  assert.ok(rows.find((row) => row.personId === 'ada'))
})

test('one sheet whose change cannot be read keeps its stored state and marks only its person (any id they go by)', () => {
  const reportedErrors: unknown[] = []
  const rehired = user('ada-new', { email: 'ada@x.com', formerUserIds: ['ada'] })
  const people = [rehired, boss]
  const sheet = loadedSheet(sheetNoEnd) // filed under the former id "ada"
  const reader = payrunSnapshotChangeReader<typeof sheet, NonNullable<typeof sheet.draft>, null>({
    users: people,
    invoicing: weekly,
    timeZone: tz,
    read: () => {
      throw new RangeError('Invalid time value')
    },
    onError: (error) => reportedErrors.push(error),
  })
  assert.equal(reader.change(sheet), null)
  assert.equal(reportedErrors.length, 1)
  assert.equal(payrunSnapshotRowHasUnreadSheet('ada-new', people, reader.unreadOwnerIds), true)
  assert.equal(payrunSnapshotRowHasUnreadSheet('boss', people, reader.unreadOwnerIds), false)
  // No payment runs set up and no stored end: not read, and said so on the row.
  const noRuns = payrunSnapshotChangeReader<typeof sheet, NonNullable<typeof sheet.draft>, null>({ users, invoicing: null, timeZone: tz, read: () => null })
  assert.equal(noRuns.change(sheet), null)
  assert.equal(payrunSnapshotRowHasUnreadSheet('ada', users, noRuns.unreadOwnerIds), true)
})

test('a sheet filed under a former id still gets its booking change (owner through personIdSet, as iOS)', () => {
  const rehired = user('ada-new', { email: 'ada@x.com', formerUserIds: ['ada'], lineManagerIds: ['boss'] })
  const people = [rehired, boss]
  const seen: string[] = []
  const sheet = loadedSheet({ ...sheetNoEnd, weekEndKey: '2026-10-11' })
  const reader = payrunSnapshotChangeReader<typeof sheet, NonNullable<typeof sheet.draft>, null>({
    users: people,
    invoicing: weekly,
    timeZone: tz,
    read: (person) => {
      seen.push(person.id)
      return null
    },
  })
  reader.change(sheet)
  assert.deepEqual(seen, ['ada-new'])
})

test('a build that throws comes back as an error, not a page crash; printing a blank cell never throws', () => {
  const failed = guardedReportBuild(() => {
    throw new RangeError('Invalid time value')
  })
  assert.equal(failed.value, null)
  assert.ok(failed.error instanceof RangeError)
  assert.deepEqual(guardedReportBuild(() => 3), { value: 3, error: null })
  assert.equal(escapeHtml(null), '')
  assert.equal(escapeHtml(undefined), '')
  assert.equal(escapeHtml('<a & "b">'), '&lt;a &amp; &quot;b&quot;&gt;')
})

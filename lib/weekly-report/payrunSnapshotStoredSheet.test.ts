/**
 * Release F review: a phone passes the STORED timesheet document to `payrunSnapshotBookingChanges`; the website reads
 * its draft (`draftFromFirestoreMap`). Both must give the same change, whatever shape the document has.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { TimesheetDraft } from '../timesheets/timesheetDraft.ts'
import { draftFromFirestoreMap } from '../timesheets/timesheetStorage.ts'
import { draftEntryFingerprints, draftStoredExported } from '../timesheets/timesheetAdjustments.ts'
import {
  parsePayrunSnapshotSheet,
  payrunSnapshotBookingChanges,
  signedTimesheetBookingRecord,
  timesheetBookingDocuments,
  timesheetEntryFingerprint,
  timesheetPayrollLines,
  timesheetSignedLiveLines,
  timesheetSignedSnapshot,
} from '../canonical/index.ts'

const TZ = 'Europe/London'
const NOW = Date.UTC(2026, 11, 10, 9)
const POLICY = { standardDayStart: '07:30', standardDayEnd: '16:00', unpaidBreakMinutes: 30, breakWindowStart: '12:00', breakWindowEnd: '12:30', standardPaidHours: 8, weekdayOvertimeMultiplier: 1.5 }
const STATE = { current: POLICY, prior: null, effectiveFrom: null, scheduled: null }
const sam = { id: 'U-1', email: 'sam@x.com', employmentType: 'self_employed', payBasis: 'day', dayRate: 240 }
const booking = (id: string, day: string, extra = {}) => ({ id, operativeId: 'U-1', projectId: 'job-1', date: `${day}T00:00:00.000Z`, timeSlot: 'FULL DAY', status: 'Confirmed', createdAt: '2026-10-30T09:00:00.000Z', updatedAt: '2026-10-30T09:00:00.000Z', ...extra })
const BOOKINGS = [booking('B-1', '2026-11-02'), booking('B-2', '2026-11-03')]
const base = { managerSiteBookings: [], operatives: [], jobs: [{ id: 'job-1', jobNumber: 'J-1', siteName: 'Station Rd' }], payRateHistory: [], policyState: STATE, timeZone: TZ }
const lines = timesheetPayrollLines({ person: sam, bookings: BOOKINGS, period: { startDayKey: '2026-11-02', endDayKey: '2026-11-08' }, ...base } as never).lines
const record = signedTimesheetBookingRecord(timesheetSignedLiveLines(lines), timesheetBookingDocuments(BOOKINGS as never, [], TZ))

test('a stored timesheet and the website’s draft of it give the same booking change (600 random documents)', () => {
  let seed = 11
  const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n
  const chance = (percent: number) => next(100) < percent
  const seen = { changed: 0, reopened: 0, exported: 0, late: 0, entries: 0, leftover: 0, undated: 0 }
  for (let round = 0; round < 600; round += 1) {
    const entry = (id: string, title: string) => ({ ...(chance(75) ? { id } : {}), title, details: '', jobNumber: 'J-1', amount: 10 + next(5), ...(chance(10) ? { managerDecision: 'declined' } : {}) })
    const expenseEntries = chance(60) ? [{ ...entry('E-1', 'Parking'), date: '2026-11-03T00:00:00.000Z' }] : []
    const priceWorkEntries = chance(40) ? [{ ...entry('P-1', 'Tiles'), startDate: '2026-11-02T00:00:00.000Z' }] : []
    const lateExtras = chance(40) ? [{ id: chance(80) ? 'L-1' : 'e-1', kind: 'expense', title: 'Fuel', details: '', jobNumber: '', amount: 20, date: '2026-11-04T00:00:00.000Z' }] : null
    const review = (row: Record<string, unknown>, kind: 'expense' | 'priceWork', late: boolean) => {
      const amount = Number(row.amount)
      const decision = ['approved', 'declined', 'edited'][next(3)]
      return { decision, revisedAmount: decision === 'edited' ? amount - 1 : null, reviewedAmount: chance(85) ? amount : amount + 1, reviewedByUserId: 'M-9', reviewedAtMs: 1, ...(chance(70) ? { reviewedFingerprint: chance(80) ? timesheetEntryFingerprint(row, kind) : 'old' } : {}), ...(late ? { lateExtra: true } : {}) }
    }
    const extraEntryReviews: Record<string, unknown> = {}
    if (expenseEntries[0]?.id && chance(70)) extraEntryReviews[chance(80) ? 'E-1' : 'e-1'] = review(expenseEntries[0], 'expense', false)
    if (priceWorkEntries[0]?.id && chance(70)) extraEntryReviews['P-1'] = review(priceWorkEntries[0], 'priceWork', false)
    if (lateExtras && chance(70)) extraEntryReviews['L-1'] = review(lateExtras[0], 'expense', true)
    const signed: Record<string, unknown> = {
      userId: 'U-1', weekStartKey: '2026-11-02', weekEndKey: '2026-11-08',
      operativeSignedAt: '2026-11-09T09:00:00.000Z', operativeSignedByName: 'Sam Lee',
      managerSignedAt: '2026-11-09T10:00:00.000Z', managerSignedByName: 'Pat Lee', managerSignedByUserId: 'M-9',
      payrollLineReviews: {}, extraEntryReviews, priceWorkEntries, expenseEntries, ...(lateExtras ? { lateExtras } : {}),
    }
    const copy = timesheetSignedSnapshot({ sheet: { ...signed, ...draftFromFirestoreMap(signed, { sheetDocId: 'timesheet_U-1_1762041600', timeZone: TZ }) }, lines, approver: { userId: 'M-9', name: 'Pat Lee' }, person: { id: 'U-1', name: 'Sam Lee' }, approvedAtMs: Date.UTC(2026, 10, 9, 10), selfSigned: false, policyState: STATE, timeZone: TZ } as never)?.signedCopy
    const stored: Record<string, unknown> = JSON.parse(JSON.stringify({ ...signed, operativeSignedBookings: record, operativeSignedBookingsSignedAt: signed.operativeSignedAt, operativeSignedBookingsAt: signed.operativeSignedAt, ...(chance(85) ? { weeklyReportOverride: copy } : {}) }))
    // An entry changed after the sign-off; an older sheet that stores only `approvedAt`; exports, real and left over.
    if (chance(15) && expenseEntries[0]) (stored.expenseEntries as Array<Record<string, unknown>>)[0].amount = 99
    // A decision made after the sign-off on an entry, one stored without an id included (its review is under the derived id).
    if (chance(20) && expenseEntries[0]) {
      const id = draftFromFirestoreMap(stored, { sheetDocId: 'timesheet_U-1_1762041600', timeZone: TZ }).expenseEntries[0].id
      stored.extraEntryReviews = { ...(stored.extraEntryReviews as Record<string, unknown>), [id]: { decision: 'declined', revisedAmount: null, reviewedAmount: (stored.expenseEntries as Array<{ amount: number }>)[0].amount, reviewedByUserId: 'M-9', reviewedAtMs: 2, reviewedFingerprint: chance(50) ? 'made-up' : timesheetEntryFingerprint((stored.expenseEntries as Array<Record<string, unknown>>)[0], 'expense') } }
      // A fingerprint stored on the entry itself is never trusted.
      if (chance(50)) (stored.expenseEntries as Array<Record<string, unknown>>)[0].reviewFingerprint = 'made-up'
    }
    if (chance(15)) { delete stored.managerSignedAt; stored.approvedAt = '2026-11-09T10:00:00.000Z' }
    if (chance(10)) { delete stored.managerSignedAt; delete stored.approvedAt; delete stored.weeklyReportOverride }
    // A signed copy stored with no approval time reads as signed off now, so no booking counts as added since.
    if (chance(15) && stored.weeklyReportOverride) {
      delete (stored.weeklyReportOverride as Record<string, unknown>).approvedAt
      if (chance(70)) { delete stored.operativeSignedBookings; delete stored.operativeSignedBookingsAt }
      seen.undated += 1
    }
    if (chance(20)) { stored.invoiceGeneratedAt = '2026-11-10T10:00:00.000Z'; stored.exportedAt = '2026-11-10T10:00:20.000Z'; seen.leftover += 1 }
    else if (chance(20)) stored.exportedAt = '2026-11-12T10:00:00.000Z'
    const bookings = chance(35) ? [BOOKINGS[0], booking('B-2', '2026-11-04', { updatedAt: '2026-11-20T09:00:00.000Z' })] : chance(20) ? [...BOOKINGS, booking('B-3', '2026-11-05', { createdAt: '2026-11-20T09:00:00.000Z', updatedAt: '2026-11-20T09:00:00.000Z' })] : BOOKINGS
    const docId = chance(85) ? 'timesheet_U-1_1762041600' : 'timesheet_U-1_1762041600_rev1'
    const parsed = parsePayrunSnapshotSheet(docId, stored, TZ)!
    const draft: TimesheetDraft = draftFromFirestoreMap(stored, { includeSignatures: false, sheetDocId: docId, timeZone: TZ })
    const run = (sheet: Record<string, unknown>) =>
      payrunSnapshotBookingChanges({ sheets: [{ ...parsed, ...sheet }], roster: [sam, { id: 'M-9', email: 'pat@x.com' }], bookings, ...base, invoicing: {}, todayKey: '2026-12-10', nowMs: NOW, bookingsLoadedFrom: round % 5 === 0 ? null : 'all' } as never)
    const fromDraft = run({ sheet: draft, entryFingerprints: draftEntryFingerprints(draft), exportedAtStored: draftStoredExported(draft) })
    const fromStored = run({ sheet: stored })
    assert.deepEqual(fromStored, fromDraft, `round ${round}: ${JSON.stringify(stored).slice(0, 1500)}`)
    const change = fromDraft.sheets[0].bookingsChange
    if (change?.changed) seen.changed += 1
    if (change?.reopened) seen.reopened += 1
    if (change?.exported) seen.exported += 1
    if (lateExtras) seen.late += 1
    // Late extras or a changed price work / expense entry alone: only the entries' readers can tell.
    if (change?.reopened && change.bookingsChanged === false) seen.entries += 1
  }
  for (const [key, count] of Object.entries(seen)) assert.ok(count > 10, `${key} covered (${count})`)
})

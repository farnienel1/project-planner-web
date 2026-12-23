import { test } from 'node:test'
import assert from 'node:assert/strict'
import { timesheetFeedCovers, weeklyReportFeedKeepsSignedWeek, weeklyReportTimesheetFeed, type TimesheetChanges } from '@/lib/canonical'
import type { User } from '@/types'
import { emptyTimesheetDraft, type TimesheetDraft, type WeeklyReportOverride } from '@/lib/timesheets/timesheetDraft'
import { periodBookingChanges } from '@/lib/timesheets/timesheetBookingChanges'

// Rulebook 1.103.0 §7 (owner 2 Dec, (d)): a pay change alone (a rate or working-hours change, every booking as signed)
// that sent a signed-off sheet back to the LINE MANAGER keeps the signed week in the weekly report feed — the signed £,
// not the live £ — until it is signed off again. One waiting for the PERSON keeps the live figures, as before.

const person = {
  id: 'u1',
  email: 'sam@x.com',
  firstName: 'Sam',
  surname: 'Paid',
  organizationId: 'org',
  role: 'operative',
  passwordSet: true,
  permissions: { operativeMode: true },
  isActive: true,
  employmentType: 'self_employed',
  assignedManagerUserIds: ['lm'],
} as unknown as User
const lineManager = { ...person, id: 'lm', email: 'lm@x.com', role: 'manager', permissions: { manager: true }, assignedManagerUserIds: [] } as unknown as User
const users = [person, lineManager]

const period = { start: new Date('2026-11-16T00:00:00Z'), end: new Date('2026-11-30T00:00:00Z') }
const signedAt = new Date('2026-11-27T09:00:00Z')
const counterSignedAt = new Date('2026-11-27T12:00:00Z')

const override = {
  approvedAt: counterSignedAt,
  approvedByUserId: 'lm',
  approvedByName: 'Pat',
  selfSigned: false,
  // Signed at £250; the live booking would now pay more after a rate change.
  lines: [{ id: 'op-B1', bookingId: 'B1', date: new Date('2026-11-19T00:00:00Z'), hours: 8, days: 1, amount: 250, details: 'FULL DAY' }],
  priceWork: [],
  expenses: [],
} as unknown as WeeklyReportOverride

function signedDraft(markerFor: 'lineManager' | 'person'): TimesheetDraft {
  const counterSigned = markerFor === 'lineManager'
  return {
    ...emptyTimesheetDraft(),
    operativeSignedAt: signedAt,
    managerSignedAt: counterSigned ? counterSignedAt : null,
    weeklyReportOverride: counterSigned ? override : null,
    payChangeMarker: {
      forSignedAtMs: signedAt.getTime(),
      forManagerSignedAtMs: counterSigned ? counterSignedAt.getTime() : 0,
      waitingFor: markerFor,
      dayKeys: ['2026-11-19'],
      source: 'payRate',
      sourceId: 'h2',
    },
  } as TimesheetDraft
}

// The list path (bookings not loaded) — the server's marker is the only pay signal, as on the weekly report.
const catalogue = { users, liveLoaded: false } as unknown as Parameters<typeof periodBookingChanges>[0]

/**
 * What the weekly report gets for one fully approved sheet, step by step (`weeklyReportFeedKeepsSignedWeek` and the canonical feed; the whole rule is `weeklyReportTimesheetInputs`): the
 * signed week joins the feed only when `weeklyReportFeedKeepsSignedWeek` says so, and the report then reads the signed lines
 * (`weeklyReportTimesheetFeed`) and treats the person's days as covered (`timesheetFeedCovers`, so live bookings on
 * those days are not reported). Dropped: no signed rows and the days not covered (the live bookings are reported).
 */
function reportFor(draft: TimesheetDraft, change: TimesheetChanges | null) {
  const kept = weeklyReportFeedKeepsSignedWeek({ revision: draft.revision ?? 0, exported: Boolean(draft.exportedAt), change })
  const weeks = kept ? [{ userId: person.id, weekStart: period.start, weekEnd: period.end, override: draft.weeklyReportOverride ?? override }] : []
  const feed = weeklyReportTimesheetFeed({
    weeks,
    people: users.map((user) => ({ id: user.id, email: user.email })),
    range: { start: period.start, end: period.end },
    timeZone: 'Europe/London',
  })
  return {
    kept,
    labour: feed.labour.map((row) => [row.line.bookingId, row.line.amount]),
    coversSignedDay: timesheetFeedCovers(feed.weeks, [person.id], new Date('2026-11-19T12:00:00Z'), 'Europe/London'),
  }
}

/** A change shaped as the rulebook returns it (`timesheetChangesWithLateExtras`), with the given fields set. */
function changeOf(fields: Partial<TimesheetChanges>): TimesheetChanges {
  return {
    changed: false,
    exported: false,
    reopened: false,
    waitingFor: null,
    basis: 'none',
    changedBookingIds: [],
    addedBookingIds: [],
    removedBookingIds: [],
    message: null,
    reviewerMessage: null,
    snapshotGapBookingIds: [],
    snapshotGapOnly: false,
    payChangedBookingIds: [],
    lateExtrasWaiting: false,
    bookingsChanged: false,
    signedEntriesChanged: false,
    ...fields,
  } as TimesheetChanges
}

const KEPT_SIGNED = { kept: true, labour: [['B1', 250]], coversSignedDay: true }
const DROPPED = { kept: false, labour: [], coversSignedDay: false }

test('1.103.0: a pay change waiting for the line manager keeps the signed week (signed £) in the feed', () => {
  const draft = signedDraft('lineManager')
  const change = periodBookingChanges(catalogue, person, draft, period)
  assert.equal(change?.reopened, true)
  assert.equal(change?.waitingFor, 'lineManager')
  assert.equal(change?.payChangeMarked, true)
  assert.deepEqual(change?.changedBookingIds, [])
  // The signed £250 line is reported and the signed day is covered (the higher live figure is not used).
  assert.deepEqual(reportFor(draft, change), KEPT_SIGNED)
})

test('1.103.0: a pay change waiting for the person leaves the feed (live figures)', () => {
  const personWaiting = signedDraft('person')
  const change = periodBookingChanges(catalogue, person, personWaiting, period)
  assert.equal(change?.reopened, true)
  assert.equal(change?.waitingFor, 'person')
  assert.deepEqual(reportFor({ ...personWaiting, weeklyReportOverride: override }, change), DROPPED)
})

test('1.103.0: the same pay change plus a booking change leaves the feed', () => {
  const draft = signedDraft('lineManager')
  const change = periodBookingChanges(catalogue, person, draft, period)
  assert.ok(change)
  assert.deepEqual(reportFor(draft, { ...change!, changedBookingIds: ['B1'] }), DROPPED)
})

test('feed: a real booking change (reopened, bookings changed) leaves the feed; no change keeps it', () => {
  const draft = signedDraft('lineManager')
  assert.deepEqual(reportFor(draft, changeOf({ changed: true, reopened: true, waitingFor: 'person', bookingsChanged: true, changedBookingIds: ['B1'] })), DROPPED)
  assert.deepEqual(reportFor(draft, null), KEPT_SIGNED)
  assert.deepEqual(reportFor(draft, changeOf({})), KEPT_SIGNED)
})

test('feed: late extras waiting for the line manager keep the signed week (1.54.0)', () => {
  const draft = signedDraft('lineManager')
  const change = changeOf({ changed: true, reopened: true, waitingFor: 'lineManager', lateExtrasWaiting: true, bookingsChanged: false })
  assert.deepEqual(reportFor(draft, change), KEPT_SIGNED)
})

test('feed: a change that is only a snapshot gap keeps the signed week (J1, 1.57.0)', () => {
  const draft = signedDraft('lineManager')
  const gap = changeOf({ changed: true, reopened: true, waitingFor: 'lineManager', bookingsChanged: true, snapshotGapOnly: true, snapshotGapBookingIds: ['B2'] })
  assert.deepEqual(reportFor(draft, gap), KEPT_SIGNED)
  // The same booking ids changed for real (not a gap): dropped.
  assert.deepEqual(reportFor(draft, { ...gap, snapshotGapOnly: false, changedBookingIds: ['B2'] }), DROPPED)
})

test('feed: an exported sheet whose bookings changed has a revision due and leaves the feed (J4, 1.55.0)', () => {
  const exportedDraft = { ...signedDraft('lineManager'), exportedAt: new Date('2026-11-28T09:00:00Z') } as TimesheetDraft
  const exportedChange = changeOf({ changed: true, exported: true, reopened: false, bookingsChanged: true, changedBookingIds: ['B1'] })
  assert.deepEqual(reportFor(exportedDraft, exportedChange), DROPPED)
  // Not exported (no revision can be due) and not reopened: the signed week stays.
  const notExportedChange = changeOf({ changed: true, exported: false, reopened: false, bookingsChanged: true, changedBookingIds: ['B1'] })
  assert.deepEqual(reportFor(signedDraft('lineManager'), notExportedChange), KEPT_SIGNED)
  // Exported with nothing changed: the signed week stays.
  assert.deepEqual(reportFor(exportedDraft, changeOf({ exported: true })), KEPT_SIGNED)
})

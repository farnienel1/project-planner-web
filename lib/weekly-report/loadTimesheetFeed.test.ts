import { test } from 'node:test'
import assert from 'node:assert/strict'
import { weeklyReportTimesheetFeed } from '@/lib/canonical'
import type { User } from '@/types'
import { emptyTimesheetDraft, type TimesheetDraft, type WeeklyReportOverride } from '@/lib/timesheets/timesheetDraft'
import { periodBookingChanges } from '@/lib/timesheets/timesheetBookingChanges'
import { feedKeepsSignedWeek } from './loadTimesheetFeed'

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

test('1.103.0: a pay change waiting for the line manager keeps the signed week (signed £) in the feed', () => {
  const draft = signedDraft('lineManager')
  const change = periodBookingChanges(catalogue, person, draft, period)
  assert.equal(change?.reopened, true)
  assert.equal(change?.waitingFor, 'lineManager')
  assert.equal(change?.payChangeMarked, true)
  assert.equal(feedKeepsSignedWeek(draft, change), true)

  const feed = weeklyReportTimesheetFeed({
    weeks: [{ userId: person.id, weekStart: period.start, weekEnd: period.end, override: draft.weeklyReportOverride! }],
    people: users.map((user) => ({ id: user.id, email: user.email })),
    range: { start: period.start, end: period.end },
    timeZone: 'Europe/London',
  })
  assert.deepEqual(feed.labour.map((row) => row.line.amount), [250])
})

test('1.103.0: a pay change waiting for the person, or with a booking change, leaves the feed (live figures)', () => {
  const personWaiting = signedDraft('person')
  assert.equal(feedKeepsSignedWeek(personWaiting, periodBookingChanges(catalogue, person, personWaiting, period)), false)
  const draft = signedDraft('lineManager')
  const change = periodBookingChanges(catalogue, person, draft, period)
  assert.equal(feedKeepsSignedWeek(draft, change ? { ...change, changedBookingIds: ['B1'] } : null), false)
  // No change at all: the signed week stays.
  assert.equal(feedKeepsSignedWeek({ ...emptyTimesheetDraft(), revision: 0 }, null), true)
})

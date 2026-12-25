import assert from 'node:assert/strict'
import test from 'node:test'
import { bookingQueryPlan, ownTimesheetManagerBookings } from './index.ts'

// Rulebook 1.183.0 (fault 94, owner 24 Dec): the days booked while somebody was a manager, on the timesheet they sign now.

const AT = Date.parse('2026-12-20T18:00:00Z')
const mgr = (bookingId: string) => ({ bookingId, collection: 'managerSiteBookings', fingerprint: 'f' })
const copy = (...ids: string[]) => ({ weeklyReportOverride: { lines: ids.map((id) => ({ id: `mgr-${id}-normal`, bookingId: id, bookingCollection: 'managerSiteBookings' })) } })
const days = [
  { id: 'D1', userId: 'SAM' },
  { id: 'D2', userId: 'sam' },
  { id: 'OLD1', userId: 'SAM-OLD' },
  { id: 'BLANK', userId: '' },
]
const on = (more: Partial<Parameters<typeof ownTimesheetManagerBookings>[0]>) =>
  ownTimesheetManagerBookings({ personId: 'SAM', sheet: null, change: null, otherSheets: [], managerSiteBookings: days, ...more }).map((row) => row.id)

test('a sheet still to be signed holds the days under their account, not the ones under an id from before', () => {
  assert.deepEqual(on({}), ['D1', 'D2'])
  assert.deepEqual(on({ sheet: { operativeSignedAt: null } }), ['D1', 'D2'])
  // Somebody never booked as a manager; nobody known.
  assert.deepEqual(on({ managerSiteBookings: [] }), [])
  assert.deepEqual(on({ personId: '' }), [])
})

test('a sheet that stands as signed keeps the days it was signed with', () => {
  assert.deepEqual(on({ sheet: { operativeSignedAt: AT } }), [], 'signed before 1.183.0, with no such day')
  assert.deepEqual(on({ sheet: { operativeSignedAtMs: AT } }), [])
  assert.deepEqual(on({ sheet: { operativeSignedAt: AT, operativeSignedBookings: [mgr('d1')] } }), ['D1'])
  // The line manager's signed copy, and an id from before when the sheet was signed with it.
  assert.deepEqual(on({ sheet: { operativeSignedAt: AT, managerSignedAt: AT, ...copy('OLD1') } }), ['OLD1'])
  assert.deepEqual(on({ sheet: { exportedAt: AT, ...copy('D2') } }), ['D2'])
  assert.deepEqual(on({ sheet: { operativeSignedAt: AT, managerSignedAt: AT, ...copy('D1') }, change: { waitingFor: 'lineManager' } }), ['D1'])
  // A copy left on a sheet nobody has signed says nothing.
  assert.deepEqual(on({ sheet: copy('OLD1') }), ['D1', 'D2'])
})

test('back with the person to sign again, it holds every day under their account and what it was signed with', () => {
  const sheet = { operativeSignedAt: AT, operativeSignedBookings: [mgr('OLD1')] }
  assert.deepEqual(on({ sheet, change: { waitingFor: 'person' } }), ['D1', 'D2', 'OLD1'])
})

test('never a day another signed or exported sheet of theirs holds', () => {
  assert.deepEqual(on({ otherSheets: [{ operativeSignedAt: AT, operativeSignedBookings: [mgr('D1')] }] }), ['D2'])
  assert.deepEqual(on({ otherSheets: [{ exportedAt: AT, ...copy('d2') }, null] }), ['D1'])
  assert.deepEqual(on({ otherSheets: [{ operativeSignedAt: null, operativeSignedBookings: [mgr('D1')] }] }), ['D1', 'D2'], 'not signed: nothing is paid there')
  // What the open sheet was signed with stays, also when another one holds it.
  assert.deepEqual(on({ sheet: { operativeSignedAt: AT, operativeSignedBookings: [mgr('D1')] }, otherSheets: [{ exportedAt: AT, ...copy('D1') }] }), ['D1'])
  // The other sheets could not be read: only what the open one was signed with.
  assert.deepEqual(on({ otherSheets: null }), [])
  assert.deepEqual(on({ sheet: { operativeSignedAt: AT, operativeSignedBookings: [mgr('D1')] }, change: { waitingFor: 'person' }, otherSheets: null }), ['D1'])
})

test('a booking put back under a new id counts as the one it replaces', () => {
  const back = [{ id: 'NEW', userId: 'SAM', restoredFrom: 'D1' }]
  assert.deepEqual(on({ managerSiteBookings: back as never, sheet: { operativeSignedAt: AT, operativeSignedBookings: [mgr('D1')] } }), ['NEW'])
  assert.deepEqual(on({ managerSiteBookings: back as never, otherSheets: [{ exportedAt: AT, ...copy('D1') }] }), [])
  const edits = { reviewerBookingEdits: { x: { bookingId: 'NEW', collection: 'managerSiteBookings', restoredFrom: 'D1' }, y: null } }
  const plain = [{ id: 'NEW', userId: 'SAM' }]
  assert.deepEqual(on({ managerSiteBookings: plain, sheet: { operativeSignedAt: AT, operativeSignedBookings: [mgr('D1')], ...edits } }), ['NEW'])
  assert.deepEqual(on({ managerSiteBookings: plain, sheet: { operativeSignedAt: AT, ...edits } }), [])
})

test('bookingQueryPlan: an operative’s own manager bookings are asked for only when the app gives ownManagerBookingIds', () => {
  const operative = { role: { isOperativeMode: true }, uid: 'o', ids: ['o', 'old'] } as never
  const asked = (options: Parameters<typeof bookingQueryPlan>[2], viewer = operative) =>
    bookingQueryPlan(viewer, [], options).queries.map((q) => (q.kind === 'own' ? `${q.collection}.${q.field}=${q.values.join('+')}` : `${q.collection}:all`))
  const before = ['bookings.operativeId=o+row']
  assert.deepEqual(asked({ ownBookingIds: ['o', 'row'] }), before)
  assert.deepEqual(asked({ ownBookingIds: ['o', 'row'], ownManagerBookingIds: null }), before)
  assert.deepEqual(asked({ ownBookingIds: ['o', 'row'], ownManagerBookingIds: [] }), [...before, 'managerSiteBookings.userId=o'])
  assert.deepEqual(asked({ ownBookingIds: ['o'], ownManagerBookingIds: ['old', ' o ', '', 'a', 'b', 'c'] }), [
    'bookings.operativeId=o', 'managerSiteBookings.userId=o+old+a+b', 'managerSiteBookings.userId=c',
  ])
  // Whoever reads every booking is not changed by it.
  const manager = { role: { isManager: true }, uid: 'm', ids: ['m'] } as never
  assert.deepEqual(asked({ ownManagerBookingIds: ['x'] }, manager), ['bookings:all', 'managerSiteBookings:all', 'subcontractorBookings:all'])
})

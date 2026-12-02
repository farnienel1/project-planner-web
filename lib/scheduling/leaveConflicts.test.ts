import { test } from 'node:test'
import assert from 'node:assert/strict'
import { leaveCheckPersonForBookingId, leaveConflictsForBooking } from './leaveConflicts.ts'
import type { HolidayBooking, User } from '@/types'

const users = [{ id: 'acct-a', email: 'rae@example.com', formerUserIds: [] }] as unknown as User[]
const operatives = [{ id: 'ROW-R', email: 'Rae@Example.com' }]

function leave(partial: Partial<HolidayBooking>): HolidayBooking {
  return {
    id: 'hol-1',
    startDate: new Date('2026-12-02T00:00:00Z'),
    endDate: new Date('2026-12-02T00:00:00Z'),
    startDayKey: '2026-12-02',
    endDayKey: '2026-12-02',
    timeSlot: 'FULL DAY',
    status: 'approved',
    ...partial,
  } as unknown as HolidayBooking
}

// Rulebook 1.101.0: a booking filed under the login account resolves to the person's Operatives row too, and the
// reverse — so leave filed under either id is found.
test('1.101.0: a booking under the login account checks leave filed under the Operatives row', () => {
  const person = leaveCheckPersonForBookingId('acct-a', 'Rae', users, operatives)
  assert.equal(person.userId, 'acct-a')
  assert.ok(person.operativeIds?.map((id) => id.toLowerCase()).includes('row-r'))
  const rows = leaveConflictsForBooking({
    people: [person],
    dayKeys: ['2026-12-02'],
    holidays: [leave({ operativeId: 'ROW-R', userId: undefined })],
    users,
    timeZone: 'Europe/London',
    timeSlot: 'FULL DAY',
  })
  assert.equal(rows.length, 1)
  assert.equal(rows[0].personId, 'acct-a')
})

test('1.101.0: a booking under the Operatives row checks leave filed under the login account', () => {
  const person = leaveCheckPersonForBookingId('ROW-R', 'Rae', users, operatives)
  assert.equal(person.userId, 'acct-a')
  const rows = leaveConflictsForBooking({
    people: [person],
    dayKeys: ['2026-12-02'],
    holidays: [leave({ userId: 'acct-a', operativeId: undefined })],
    users,
    timeZone: 'Europe/London',
    timeSlot: 'FULL DAY',
  })
  assert.equal(rows.length, 1)
})

test('1.101.0: someone else’s leave is never matched', () => {
  const person = leaveCheckPersonForBookingId('acct-a', 'Rae', users, operatives)
  const rows = leaveConflictsForBooking({
    people: [person],
    dayKeys: ['2026-12-02'],
    holidays: [leave({ userId: 'acct-b', operativeId: 'ROW-B' })],
    users,
    timeZone: 'Europe/London',
    timeSlot: 'FULL DAY',
  })
  assert.equal(rows.length, 0)
})

// My Schedule self-booking (follow-up 2 Dec): the viewer is checked as `personForBooking(userId)`, so leave filed under
// their Operatives row is found, not only leave under the login id. (Leave stored with the email as `userId` is not a
// key `bookingLeaveConflicts` reads — rulebook §5 matches ids only; the email is passed for the roster fold.)
test('My Schedule: the viewer’s own leave under their Operatives row is found', () => {
  const person = leaveCheckPersonForBookingId('acct-a', 'You', users, operatives)
  assert.equal(person.email?.toLowerCase(), 'rae@example.com')
  for (const holiday of [leave({ operativeId: 'ROW-R', userId: undefined }), leave({ operativeId: 'row-r', userId: undefined })]) {
    const rows = leaveConflictsForBooking({ people: [person], dayKeys: ['2026-12-02'], holidays: [holiday], users, timeZone: 'Europe/London', timeSlot: 'FULL DAY' })
    assert.equal(rows.length, 1)
    assert.equal(rows[0].personId, 'acct-a')
  }
})

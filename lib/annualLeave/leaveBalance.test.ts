import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import type { HolidayBooking } from '../../types/index.ts'
import { holidayToLeaveDay, userLeaveBalance, userLeaveSlotChangeCheck } from './leaveBalance.ts'

// Mon 9 – Fri 13 Nov 2026 stored at Sydney midnight (AEDT, UTC+11): 8 Nov 13:00Z – 12 Nov 13:00Z.
function sydneyLeave(): HolidayBooking {
  return {
    id: 'h1',
    userId: 'u1',
    startDate: new Date('2026-11-08T13:00:00Z'),
    endDate: new Date('2026-11-12T13:00:00Z'),
    timeSlot: 'FULL DAY',
    status: 'approved',
  } as unknown as HolidayBooking
}

test('holidayToLeaveDay reads the days in the organisation zone, not London', () => {
  assert.deepEqual(
    { start: holidayToLeaveDay(sydneyLeave(), 'Australia/Sydney').startDayKey, end: holidayToLeaveDay(sydneyLeave(), 'Australia/Sydney').endDayKey },
    { start: '2026-11-09', end: '2026-11-13' }
  )
})

test('userLeaveBalance counts Mon–Fri leave as 5 days in a Sydney organisation', () => {
  const balance = userLeaveBalance({
    user: { annualLeaveEnabled: true } as never,
    bookings: [sydneyLeave()],
    now: new Date('2026-11-20T00:00:00Z'),
    timeZone: 'Australia/Sydney',
  })
  assert.equal(balance.taken, 5)
})

// Changing one's own leave from half to full day: the check uses the figures the page shows, adjustments included.
test('a longer day has to fit the days left the page shows, with the adjustments and bank holidays counted', () => {
  const half = {
    id: 'h1',
    userId: 'u1',
    startDate: new Date('2026-12-10T00:00:00Z'),
    endDate: new Date('2026-12-10T00:00:00Z'),
    timeSlot: 'AM',
    status: 'approved',
  } as unknown as HolidayBooking
  const input = {
    user: { annualLeaveEnabled: true, annualLeaveDaysPerYear: 1 } as never,
    employment: null,
    bookings: [half],
    now: new Date('2026-12-01T00:00:00Z'),
    timeZone: 'Europe/London',
    booking: half,
    newTimeSlot: 'FULL DAY' as const,
  }
  // One day a year, half of it used: the other half fits.
  assert.equal(userLeaveSlotChangeCheck(input), null)
  // The company took half a day off: 0 left, and 0.5 more would be needed.
  const { yearKey } = userLeaveBalance(input)
  const taken = [{ days: -0.5, yearKey }]
  assert.equal(userLeaveBalance({ ...input, adjustments: taken }).remaining, 0)
  assert.equal(
    userLeaveSlotChangeCheck({ ...input, adjustments: taken }),
    'In Jan 2026 – Dec 2026 you have 0 days of annual leave left; changing to FULL DAY would need 0.5 more days than you have available.'
  )
  // A shorter day is never refused, and nobody without an allowance is checked.
  assert.equal(userLeaveSlotChangeCheck({ ...input, adjustments: taken, booking: { ...half, timeSlot: 'FULL DAY' }, newTimeSlot: 'AM' }), null)
  assert.equal(userLeaveSlotChangeCheck({ ...input, adjustments: taken, user: { annualLeaveEnabled: false } as never }), null)
})

test('My leave asks the rulebook before a change of day is saved', () => {
  const source = readFileSync(new URL('../../components/annual-leave/PersonalLeave.tsx', import.meta.url), 'utf8')
  assert.match(source, /const refusal = slotChangeRefusal\(editBooking\)\s+setNotice\(refusal\)\s+if \(refusal\) return\s+setConfirm\(/)
})

test('My leave shows and warns about the days left only once they have been counted', () => {
  const source = readFileSync(new URL('../../components/annual-leave/PersonalLeave.tsx', import.meta.url), 'utf8')
  assert.match(source, /const balanceKnown = settingsRead && !figuresLoading\n/)
  // The figure after the days picked (1.201.0 `leavePicksAfter`) waits for the count too.
  assert.match(source, /const picksOver = balanceKnown && picksAfter\.over/)
  assert.match(source, /\{!balanceKnown \? null : \(\s+<span[^>]*>\s+\{picksAfter\.hasAllowance/)
  assert.match(source, /\{requestCheck\.warning && balanceKnown \?/)
})

test('My leave says so when a change, a removal or a cancellation request did not save', () => {
  const source = readFileSync(new URL('../../components/annual-leave/PersonalLeave.tsx', import.meta.url), 'utf8')
  assert.match(source, /void job\(\)\s+\.catch\(\(error: unknown\) => setSaveError\(leaveDecisionErrorText\(error\) \?\? LEAVE_NOT_SAVED_MESSAGE\)\)/)
})

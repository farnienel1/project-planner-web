import { test } from 'node:test'
import assert from 'node:assert/strict'
import { UserRole, type Booking, type HolidayBooking, type User } from '../../types/index.ts'
import { DEFAULT_PAYROLL_POLICY, DEFAULT_WARNING_DETECTION } from '../settings/organizationSettings.ts'
import { BANK_HOLIDAY_DEFAULT_REGION, bankHolidayRequestKey, orgBankHolidaysLoaded } from '../annualLeave/bankHolidays.ts'
import { computeUnbookedScanWindow, warningBankHolidayRange } from './warningLookahead.ts'
import { computeUnbookedLabourWarnings } from './unbookedLabourWarnings.ts'
import { dayKey } from '../ios-parity/londonTime.ts'

/** Review of #551: bank holidays are awaited, reset on an organisation switch, and loaded for the scan's own range. */

const FULL_WEEK = { ...DEFAULT_WARNING_DETECTION, clashLookaheadMode: 'endOfWorkingWeek' as const }

function person(): User {
  return {
    id: 'U-OP',
    email: 'ada@site.test',
    firstName: 'Ada',
    surname: 'Operative',
    organizationId: 'org',
    role: UserRole.OPERATIVE,
    isActive: true,
    passwordSet: true,
    isSuperAdmin: false,
    policyAccepted: true,
    permissions: { adminAccess: false, manager: false, operatives: false, skills: false, operativeMode: true },
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
  } as unknown as User
}

test('item 2: an organisation switch is never loaded with the previous company\'s answer, even with the same region', () => {
  // 1.121.5: the default names England & Wales (a bare GB is every nation since the owner's decision of 8 Dec).
  assert.equal(BANK_HOLIDAY_DEFAULT_REGION, 'GB-ENG-WLS')
  const years = [2026, 2027]
  const a = bankHolidayRequestKey('ORG-A', 'GB', years)
  const b = bankHolidayRequestKey('ORG-B', 'GB', years)
  assert.notEqual(a, b)
  assert.equal(bankHolidayRequestKey('org-a', 'gb', years), a, 'ids and regions read without case')
  // Company A loaded; the hook switched to company B (region resolved, but B's request has not answered yet).
  assert.equal(orgBankHolidaysLoaded({ organizationId: 'ORG-A', regionResolved: true, loadedKey: a, requestKey: a }), true)
  assert.equal(orgBankHolidaysLoaded({ organizationId: 'ORG-B', regionResolved: true, loadedKey: a, requestKey: b }), false)
  assert.equal(orgBankHolidaysLoaded({ organizationId: 'ORG-B', regionResolved: false, loadedKey: b, requestKey: b }), false)
  assert.equal(orgBankHolidaysLoaded({ organizationId: 'ORG-B', regionResolved: true, loadedKey: b, requestKey: b }), true)
  // No organisation: nothing to resolve.
  const none = bankHolidayRequestKey(null, 'GB', years)
  assert.equal(orgBankHolidaysLoaded({ organizationId: null, regionResolved: false, loadedKey: none, requestKey: none }), true)
})

test('item 3: Home and Warnings load the same bank-holiday range, which reaches back into the Full week across New Year', () => {
  const newYearsDay = new Date('2027-01-01T12:00:00Z') // Friday; Full week runs from Monday 28 December 2026
  const range = warningBankHolidayRange(newYearsDay, FULL_WEEK, null, 'Europe/London')
  assert.ok(dayKey(range.start) <= '2026-12-28', `range starts ${dayKey(range.start)}`)
  assert.ok(range.start.getUTCFullYear() === 2026)
  assert.ok(range.end.getTime() >= newYearsDay.getTime())
  // The default (number of days ahead) still covers the 62 days back and the days ahead.
  const days = warningBankHolidayRange(newYearsDay, null, null, 'Europe/London')
  assert.ok(days.start.getTime() <= newYearsDay.getTime() - 62 * 24 * 3600 * 1000)
  assert.ok(dayKey(days.end) >= '2027-01-07')
})

test('item 5 and the rule: the unbooked scan skips bank holidays (Monday 28 December 2026 in a New Year Full week)', () => {
  const referenceDate = new Date('2027-01-01T12:00:00Z')
  const window = computeUnbookedScanWindow(referenceDate, FULL_WEEK, undefined, 'Europe/London', ['2026-12-28', '2027-01-01'])
  assert.equal(window.startDayKey, '2026-12-28')
  const base = {
    bookings: [] as Booking[],
    operatives: [],
    users: [person()],
    holidays: [] as HolidayBooking[],
    payrollPolicy: DEFAULT_PAYROLL_POLICY,
    referenceDate,
    warningDetection: FULL_WEEK,
    timeZone: 'Europe/London',
  }
  const without = new Set(computeUnbookedLabourWarnings(base).map((warning) => dayKey(warning.date)))
  const withHolidays = new Set(
    computeUnbookedLabourWarnings({ ...base, bankHolidayDayKeys: ['2026-12-25', '2026-12-28', '2027-01-01'] }).map((warning) =>
      dayKey(warning.date)
    )
  )
  assert.ok(without.has('2026-12-28') && without.has('2027-01-01'))
  assert.equal(withHolidays.has('2026-12-28'), false)
  assert.equal(withHolidays.has('2027-01-01'), false)
  assert.ok(withHolidays.has('2026-12-29'))
})

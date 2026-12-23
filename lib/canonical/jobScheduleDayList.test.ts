// A job's scheduling day list (P157) and the PAYE note on Edit booking (P73).
import assert from 'node:assert/strict'
import test from 'node:test'

import * as R from './index.ts'
import type { JobScheduleDayListInput } from './index.ts'

const POLICY = R.DEFAULT_PAYROLL_POLICY
const labour = (id: string, extra: Record<string, unknown> = {}) => ({
  id, operativeId: `op-${id}`, projectId: 'JOB-1', dayKey: '2026-11-17', status: 'Confirmed', timeSlot: 'FULL_DAY', ...extra,
})
const list = (extra: Partial<JobScheduleDayListInput>) =>
  R.jobScheduleDayList({ dayKeys: ['2026-11-17'], jobId: 'job-1', settings: { payrollPolicy: POLICY }, timeZone: 'Europe/London', ...extra })

test('P157: managers by start time, then groups, then single bookings, then firms', () => {
  const [day] = list({
    bookings: [
      labour('B9'),
      labour('B2', { bookingGroupId: 'G-2', timeSlot: 'PM' }),
      labour('B1', { bookingGroupId: ' g-2 ', timeSlot: 'AM' }),
      labour('B0', { bookingGroupId: 'G-1' }),
      labour('B5', { timeSlot: 'CUSTOM_HOURS', workStartTime: '06:00', workEndTime: '09:00', isBreakRemoved: true }),
    ],
    managerSiteBookings: [
      { id: 'M2', userId: 'pat', locationType: 'project', locationId: 'JOB-1', dayKey: '2026-11-17', timeSlot: 'PM' },
      { id: 'M1', userId: 'sam', locationType: 'small_work', locationId: 'job-1', dayKey: '2026-11-17', timeSlot: 'AM' },
      { id: 'M3', userId: 'pat', locationType: 'office', locationId: 'JOB-1', dayKey: '2026-11-17', timeSlot: 'AM' },
    ],
    subcontractorBookings: [
      { id: 'S2', subcontractorId: 'firm-b', projectId: 'JOB-1', status: 'Confirmed', dayKey: '2026-11-17', timeSlot: 'FULL DAY' },
      { id: 'S1', subcontractorId: 'firm-a', projectId: 'JOB-1', status: 'Tentative', dayKey: '2026-11-17', timeSlot: 'AM' },
    ],
  })
  assert.deepEqual(day.rows.map((row) => row.bookingId), ['M1', 'M2', 'B0', 'B1', 'B2', 'B5', 'B9', 'S1', 'S2'])
  assert.deepEqual(day.rows.map((row) => row.timesText), [
    'AM', 'PM', 'FULL DAY', '07:30–12:00', '12:30–16:00', '06:00–09:00 · no break', 'FULL DAY', '07:30–12:00', '07:30–16:00',
  ])
  assert.equal(day.countText, '9 booked')
  const group = { id: 'g-2', size: 2, headerText: 'Group booking · 2 people', editLabel: 'Edit group' }
  assert.deepEqual(day.rows.filter((row) => row.group).map((row) => [row.bookingId, row.group, row.startsGroup]), [
    ['B1', group, true],
    ['B2', group, false],
  ])
  assert.equal(day.rows.find((row) => row.bookingId === 'B0')?.group, null, 'one of a group on this day stands alone')
})

test('P157: a firm shows start to finish only and never counts in the day\'s overtime', () => {
  const long = { timeSlot: 'CUSTOM_HOURS', workStartTime: '07:30', workEndTime: '19:00' }
  const [firmOnly] = list({ subcontractorBookings: [{ id: 'S', subcontractorId: 'f', projectId: 'JOB-1', status: 'Confirmed', dayKey: '2026-11-17', ...long }] })
  assert.deepEqual(firmOnly.rows[0], {
    kind: 'subcontractor', collection: 'subcontractorBookings', bookingId: 'S', personId: 'f', timesText: '07:30–19:00',
    hoursText: null, hasOvertime: false, group: null, startsGroup: false,
  })
  assert.equal(firmOnly.overtimeHours, 0)
  assert.equal(firmOnly.overtimeText, null)
  const [both] = list({
    bookings: [labour('B1', long)],
    subcontractorBookings: [{ id: 'S', subcontractorId: 'f', projectId: 'JOB-1', status: 'Confirmed', dayKey: '2026-11-17', ...long }],
  })
  assert.equal(both.overtimeText, '+3h OT (x1.5)')
  assert.equal(both.rows[0].hoursText, '12.5h (8h + 3h × 1.5)')
  assert.equal(both.rows[0].hasOvertime, true)
})

test('P157: overtime to the nearest half hour, at the organisation\'s rate that day', () => {
  const until = (workEndTime: string) => labour(`B${workEndTime}`, { timeSlot: 'CUSTOM_HOURS', workStartTime: '07:30', workEndTime })
  assert.equal(list({ bookings: [until('16:00')] })[0].overtimeText, null)
  assert.equal(list({ bookings: [until('16:15')] })[0].overtimeText, '+0.5h OT (x1.5)')
  assert.equal(list({ bookings: [until('17:15'), until('17:00')] })[0].overtimeText, '+2.5h OT (x1.5)')
  assert.equal(list({ bookings: [until('16:05')] })[0].overtimeText, null, 'five minutes rounds to nothing')
  const quarter = { ...POLICY, weekdayOutsideStandardMultiplier: 1.25 }
  assert.equal(list({ bookings: [until('18:00')], settings: { payrollPolicy: quarter } })[0].overtimeText, '+2h OT (x1.25)')
})

test('P157: each day under its own working hours', () => {
  const later = { ...POLICY, standardDayEnd: '17:00' }
  const state = R.parsePayrollTimePolicyState(
    { payrollTimePolicy: later, payrollTimePolicyPrior: POLICY, payrollTimePolicyEffectiveFrom: '2026-11-18' },
    'Europe/London'
  )
  const hours = { timeSlot: 'CUSTOM_HOURS', workStartTime: '07:30', workEndTime: '17:00' }
  const days = list({
    dayKeys: ['2026-11-17', '2026-11-18'],
    settings: { payrollPolicyState: state },
    bookings: [labour('A', hours), labour('B', { ...hours, dayKey: '2026-11-18' })],
  })
  assert.deepEqual(days.map((day) => day.overtimeText), ['+1h OT (x1.5)', null])
})

test('P157: the day a booking is on is the organisation\'s, across a clock change and in another zone', () => {
  const days = list({
    dayKeys: ['2026-10-24', '2026-10-25', '2026-10-26'],
    bookings: [
      labour('SUM', { dayKey: undefined, date: '2026-10-24T23:00:00Z' }),
      labour('WIN', { dayKey: undefined, dateMs: Date.parse('2026-10-26T00:00:00Z') }),
    ],
  })
  assert.deepEqual(days.map((day) => day.rows.map((row) => row.bookingId)), [[], ['SUM'], ['WIN']])
  const auckland = R.jobScheduleDayList({
    dayKeys: ['2026-11-18'], timeZone: 'Pacific/Auckland', bookings: [labour('NZ', { dayKey: undefined, date: '2026-11-17T11:00:00Z' })],
  })
  assert.equal(auckland[0].bookedCount, 1)
})

test('P157: another job, a cancelled booking and a broken day are left out; empty days stay', () => {
  const days = list({
    dayKeys: ['2026-11-17', '2026-11-18', '', '2026-11-17'],
    todayKey: '2026-11-17',
    bookings: [labour('B1', { projectId: 'other' }), labour('B2', { status: 'Cancelled' })],
    managerSiteBookings: [{ id: 'M', userId: 'pat', locationType: 'project', locationId: 'JOB-1', dayKey: '2026-11-17', timeSlot: 'AM', status: 'Cancelled' }],
  })
  assert.deepEqual(days.map((day) => [day.title, day.shortTitle, day.isToday, day.countText]), [
    ['Tue · 17 Nov · Today', 'Tue 17', true, 'No bookings'],
    ['Wed · 18 Nov', 'Wed 18', false, 'No bookings'],
  ])
  assert.deepEqual(list({ jobId: '', bookings: [labour('B1')] })[0].rows, [], 'a blank job matches nothing')
  assert.equal(list({ jobId: undefined, bookings: [labour('B1')] })[0].bookedCount, 1)
})

test('P157: the order never depends on the order the bookings came in', () => {
  const bookings = [labour('b3'), labour('B1'), labour('b2', { bookingGroupId: 'G' }), labour('B4', { bookingGroupId: 'G' })]
  const ids = (rows: typeof bookings) => list({ bookings: rows })[0].rows.map((row) => row.bookingId)
  assert.deepEqual(ids(bookings), ['b2', 'B4', 'B1', 'b3'])
  assert.deepEqual(ids([...bookings].reverse()), ids(bookings))
})

test('P157: leaving a group is one removed field, and nothing for a booking in none', () => {
  assert.deepEqual(R.bookingLeaveGroupWriteFields({ bookingGroupId: 'G-1' }), { set: {}, remove: ['bookingGroupId'] })
  assert.deepEqual(R.bookingLeaveGroupWriteFields({ bookingGroupId: '  ' }), { set: {}, remove: [] })
  assert.deepEqual(R.bookingLeaveGroupWriteFields(null), { set: {}, remove: [] })
})

test('P73: PAYE on the booking\'s day, by any id the person goes by', () => {
  const users = [
    { id: 'U-1', email: 'ann@site.test', employmentType: 'paye', formerUserIds: ['old-ann'] },
    {
      id: 'U-2', email: 'bo@site.test', employmentType: 'self_employed', employmentTypeTransitionFrom: 'paye',
      employmentTypeEffectiveAt: '2026-11-18T00:00:00Z',
    },
    { id: 'U-3', email: 'cy@site.test' },
  ]
  const operatives = [{ id: 'OP-2', email: 'BO@site.test' }]
  const ask = (operativeId: string, dayKey = '2026-11-17') =>
    R.bookingPersonIsPayeOnDay({ booking: { operativeId }, users, operatives, dayKey, timeZone: 'Europe/London' } as never)
  assert.equal(ask('u-1'), true)
  assert.equal(ask('OLD-ANN'), true)
  assert.equal(ask('op-2'), true, 'PAYE until the change')
  assert.equal(ask('op-2', '2026-11-18'), false)
  assert.equal(ask('U-3'), null, 'no employment type to read')
  assert.equal(ask('nobody'), null)
  assert.equal(ask('U-1', '17/11/2026'), null)
  assert.equal(ask('U-1', '2026-02-31'), null, 'not a day')
  assert.equal(ask('U-1', '2026-13-01'), null, 'not a month')
  assert.equal(R.BOOKING_PERSON_PAYE_NOTE, 'This user is PAYE and is not paid hourly.')
})

test('P157: the day\'s overtime is the iPhone\'s figure: clock hours less the unpaid break divided by the multiplier', () => {
  const payrollPolicy = {
    ...R.DEFAULT_PAYROLL_POLICY,
    sunday: { ...R.DEFAULT_PAYROLL_POLICY.sunday, mode: 'allHoursMultiplier', allHoursMultiplier: 2, breakPaid: false, breakMinutes: 30, breakWindowStart: '12:00', breakWindowEnd: '12:30' },
    sundaySameAsSaturday: false,
  }
  const booking = (id: string) => ({ id, operativeId: id, dayKey: '2026-11-15', status: 'Confirmed', timeSlot: 'CUSTOM_HOURS', workStartTime: '07:30', workEndTime: '14:00' })
  const [day] = R.jobScheduleDayList({ dayKeys: ['2026-11-15'], bookings: [booking('a'), booking('b')], settings: { payrollPolicy } as never, timeZone: 'Europe/London' })
  assert.deepEqual(day.rows.map((row) => row.hoursText), ['12.5h (6.5h × 2 − 0.5h break)', '12.5h (6.5h × 2 − 0.5h break)'])
  assert.equal(day.overtimeHours, 12.5)
  assert.equal(day.overtimeText, '+12.5h OT (x2)')
})

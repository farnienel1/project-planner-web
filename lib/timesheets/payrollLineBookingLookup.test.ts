import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_PAYROLL_POLICY } from '../settings/organizationSettings.ts'
import type { Booking } from '../../types/index.ts'
import { weekendCustomHoursDefault } from '../canonical/index.ts'
import { paidBookedHours } from './timesheetHours.ts'
import { timesheetReviewBookingEditWrites } from '../canonical/timesheetReviewBookingWrites.ts'
import type { TimesheetPayrollLineItem } from './timesheetPayrollCollector.ts'
import {
  bookingIdFromLineId,
  bookingLinesAmount,
  initialHoursChoice,
  payrollLineEdit,
  timesFromPayrollLineDetails,
  untouchedHalfDay,
  type PayrollHoursChoice,
} from './payrollLineBookingLookup.ts'

function line(partial: Partial<TimesheetPayrollLineItem> & { id: string }): TimesheetPayrollLineItem {
  return {
    date: new Date('2026-09-21T08:00:00Z'),
    jobNumber: 'J-1',
    projectName: 'Site One',
    details: '07:30–16:00',
    paidHours: 8,
    payrollBasis: 'day',
    dayRate: 200,
    amount: 200,
    isPayeDay: false,
    isOvertimeLine: false,
    hasRate: true,
    ...partial,
  }
}

test('bookingIdFromLineId keeps hyphenated booking ids', () => {
  assert.equal(
    bookingIdFromLineId('op-550e8400-e29b-41d4-a716-446655440000-normal'),
    '550e8400-e29b-41d4-a716-446655440000'
  )
  assert.equal(bookingIdFromLineId('mgr-abc-ot'), 'abc')
  assert.equal(bookingIdFromLineId('other-id'), null)
})

test('timesFromPayrollLineDetails reads start, end and no-break', () => {
  assert.deepEqual(timesFromPayrollLineDetails('07:30–16:00'), {
    startTime: '07:30',
    endTime: '16:00',
    breakRemoved: false,
  })
  assert.deepEqual(timesFromPayrollLineDetails('08:00-17:00 · no break'), {
    startTime: '08:00',
    endTime: '17:00',
    breakRemoved: true,
  })
  assert.equal(timesFromPayrollLineDetails('OT 2h'), null)
})

test('initialHoursChoice prefers the live booking then the line details', () => {
  const fromBooking = initialHoursChoice({
    row: line({ id: 'op-b1-normal', details: 'OT 2h' }),
    operativeBooking: {
      id: 'b1',
      operativeId: 'op1',
      projectId: 'p1',
      date: new Date('2026-09-21T08:00:00Z'),
      timeSlot: 'FULL DAY',
      bookedBy: 'Ada',
      status: 'Confirmed',
      workStartTime: '08:00',
      workEndTime: '17:00',
      isBreakRemoved: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    policy: DEFAULT_PAYROLL_POLICY,
  })
  assert.deepEqual(fromBooking, {
    startTime: '08:00',
    endTime: '17:00',
    breakRemoved: true,
  })

  const fromDetails = initialHoursChoice({
    row: line({ id: 'op-b1-normal' }),
    policy: DEFAULT_PAYROLL_POLICY,
  })
  assert.deepEqual(fromDetails, {
    startTime: '07:30',
    endTime: '16:00',
    breakRemoved: false,
  })
})

const MONDAY = '2026-09-21'
const SATURDAY = '2026-09-26'
const storedSlot = (timeSlot: string, dayKey = MONDAY, isBreakRemoved = false) => ({
  id: 'b1',
  operativeId: 'op1',
  projectId: 'p1',
  date: new Date(`${dayKey}T08:00:00Z`),
  timeSlot: timeSlot as Booking['timeSlot'],
  bookedBy: 'Ada',
  status: 'Confirmed' as const,
  isBreakRemoved,
  createdAt: new Date(),
  updatedAt: new Date(),
})
const openedOn = (timeSlot: string, dayKey = MONDAY, isBreakRemoved = false) =>
  initialHoursChoice({
    row: line({ id: 'op-b1-normal', details: timeSlot }),
    operativeBooking: storedSlot(timeSlot, dayKey, isBreakRemoved),
    policy: DEFAULT_PAYROLL_POLICY,
  })!
const writesFor = (timeSlot: string, opened: PayrollHoursChoice, change: Partial<PayrollHoursChoice> = {}, isBreakRemoved = false) => {
  const now = { ...opened, ...change }
  const answer = timesheetReviewBookingEditWrites({
    booking: { id: 'b1', collection: 'bookings', timeSlot, date: MONDAY, status: 'Confirmed', isBreakRemoved },
    startTime: now.startTime,
    endTime: now.endTime,
    isBreakRemoved: now.breakRemoved,
    slotWindow: { start: opened.startTime, end: opened.endTime },
    timeZone: 'Europe/London',
  })
  assert.ok(answer.ok)
  return { changed: answer.changed, set: answer.set }
}

test('a stored AM or PM with no times opens on its own half, and a new finish keeps its start', () => {
  assert.deepEqual(openedOn('AM'), { startTime: '07:30', endTime: '12:00', breakRemoved: false, halfDay: 'AM' })
  assert.deepEqual(openedOn('PM'), { startTime: '12:30', endTime: '16:00', breakRemoved: false, halfDay: 'PM' })
  const pm = openedOn('PM')
  assert.equal(writesFor('PM', pm).changed, false)
  assert.deepEqual(writesFor('PM', pm, { endTime: '17:00' }).set, { timeSlot: 'CUSTOM_HOURS', workStartTime: '12:30', workEndTime: '17:00' })
})

test('a stored Full day opens on its own day and its own break, and an untouched save writes nothing', () => {
  assert.deepEqual(openedOn('FULL DAY'), { startTime: '07:30', endTime: '16:00', breakRemoved: false })
  // The person worked through the break: it opened with the break on, and Save took 0.5 hours away.
  const noBreak = openedOn('FULL DAY', MONDAY, true)
  assert.equal(noBreak.breakRemoved, true)
  assert.equal(writesFor('FULL DAY', noBreak, {}, true).changed, false)
  assert.equal(writesFor('FULL DAY', openedOn('FULL DAY'), {}, true).set.isBreakRemoved, false, 'what it did before')
  // A Saturday opens on Saturday's hours, not Monday to Friday's.
  const saturday = openedOn('FULL DAY', SATURDAY)
  const own = weekendCustomHoursDefault(DEFAULT_PAYROLL_POLICY, SATURDAY, 'Europe/London')
  assert.ok(own)
  assert.deepEqual([saturday.startTime, saturday.endTime], [own.start, own.end])
  assert.notEqual(saturday.endTime, '16:00')
})

test('an AM or PM is shown as it is paid until its times are changed', () => {
  const am = openedOn('AM')
  assert.equal(untouchedHalfDay(am, am), 'AM')
  assert.equal(untouchedHalfDay(am, { ...am, endTime: '13:00' }), null)
  // Only the break switched: Save keeps the slot, which is paid the same.
  assert.equal(untouchedHalfDay(am, { ...am, breakRemoved: true } as PayrollHoursChoice), 'AM')
  assert.deepEqual(writesFor('AM', am, { breakRemoved: true }).set, { timeSlot: 'AM', isBreakRemoved: true })
  assert.equal(untouchedHalfDay(openedOn('FULL DAY'), openedOn('FULL DAY')), null)
  const monday = new Date(`${MONDAY}T08:00:00Z`)
  assert.equal(paidBookedHours('AM', am.startTime, am.endTime, DEFAULT_PAYROLL_POLICY, false, monday), 4)
  const normal = line({ id: 'op-b1-normal', amount: 100 })
  const lines = [normal, line({ id: 'op-b1-ot', amount: 25 }), line({ id: 'op-b2-normal', amount: 999 })]
  assert.equal(bookingLinesAmount(normal, lines), 125)
  assert.equal(bookingLinesAmount(line({ id: 'typed-by-hand', amount: 7 }), lines), 0)
})

test('an AM or PM stored with times of its own is shown as its half too, until they are changed', () => {
  const own = (timeSlot: string, workStartTime: string, workEndTime: string) => ({ ...storedSlot(timeSlot), workStartTime, workEndTime })
  const row = line({ id: 'op-b1-normal' })
  const open = (booking: ReturnType<typeof own>) => initialHoursChoice({ row, operativeBooking: booking, policy: DEFAULT_PAYROLL_POLICY })!
  const am = open(own('AM', '08:00', '11:00'))
  assert.deepEqual(am, { startTime: '08:00', endTime: '11:00', breakRemoved: false, halfDay: 'AM' })
  assert.equal(paidBookedHours('AM', '08:00', '11:00', DEFAULT_PAYROLL_POLICY, false, new Date(`${MONDAY}T08:00:00Z`)), 4)
  assert.equal(untouchedHalfDay(am, { startTime: '08:00', endTime: '12:00' }), null)
  // Save leaves it that half; other times make it custom hours.
  const save = (endTime: string) =>
    timesheetReviewBookingEditWrites({
      booking: { id: 'b1', collection: 'bookings', timeSlot: 'AM', date: MONDAY, status: 'Confirmed', isBreakRemoved: false, workStartTime: '08:00', workEndTime: '11:00' },
      startTime: '08:00',
      endTime,
      isBreakRemoved: false,
      slotWindow: { start: am.startTime, end: am.endTime },
      timeZone: 'Europe/London',
    })
  const same = save('11:00')
  assert.ok(same.ok && !same.changed)
  const later = save('12:00')
  assert.ok(later.ok && later.set.timeSlot === 'CUSTOM_HOURS')
  assert.equal('halfDay' in open(own('CUSTOM_HOURS', '08:00', '11:00')), false)
  assert.equal('halfDay' in open(own('FULL DAY', '07:30', '16:00')), false)
})

// Rulebook 1.46.0 owner case: working day 07:00–16:00, 30 min unpaid 12:00–12:30, booking ×2, £250 a day.
const OWNER_POLICY = {
  ...DEFAULT_PAYROLL_POLICY,
  standardDayStart: '07:00',
  standardDayEnd: '16:00',
  unpaidBreakMinutes: 30,
  breakWindowStart: '12:00',
  breakWindowEnd: '12:30',
  breakPaid: false,
  paidHoursDerived: true,
  standardPaidHours: 8.5,
}

test('payrollLineEdit re-prices the booking: 07:00–16:00 edited to 07:00–19:00 pays the overtime (1.46.0)', () => {
  const row = line({
    id: 'op-b1-normal',
    dayKey: '2026-11-18',
    paidHours: 8.5,
    dayRate: 250,
    amount: 250,
    standardDayHours: 8.5,
    bookingOtMultiplierOverride: 2,
  })
  const edit = payrollLineEdit({
    row,
    lines: [row],
    startTime: '07:00',
    endTime: '19:00',
    breakRemoved: false,
    policy: OWNER_POLICY,
    timeZone: 'Europe/London',
  })
  assert.equal(edit.amounts!.standardAmount, 250)
  assert.equal(edit.amounts!.overtimeAmount, 176.47)
  // No overtime line on the sheet: the standard line carries the overtime.
  assert.deepEqual(Object.fromEntries(Object.entries(edit.reviewFieldsByLineId).map(([id, fields]) => [id, fields.revisedAmount])), { 'op-b1-normal': 426.47 })
  assert.equal(edit.reviewFieldsByLineId['op-b1-normal'].revisedOvertimeHours, 3)
  assert.equal(edit.amounts!.total, 426.47)
})

test('payrollLineEdit writes each line of a booking that has an overtime line, at the standard line rate', () => {
  const normal = line({ id: 'op-b2-normal', dayKey: '2026-11-18', paidHours: 8.5, dayRate: 250, amount: 250, bookingOtMultiplierOverride: 2 })
  const ot = line({
    id: 'op-b2-ot',
    dayKey: '2026-11-18',
    paidHours: 1,
    dayRate: 500,
    otMultiplier: 2,
    amount: 58.82,
    isOvertimeLine: true,
    bookingOtMultiplierOverride: 2,
  })
  const edit = payrollLineEdit({
    row: ot,
    lines: [normal, ot],
    startTime: '07:00',
    endTime: '19:00',
    breakRemoved: false,
    policy: OWNER_POLICY,
    timeZone: 'Europe/London',
  })
  assert.deepEqual(Object.fromEntries(Object.entries(edit.reviewFieldsByLineId).map(([id, fields]) => [id, fields.revisedAmount])), { 'op-b2-normal': 250, 'op-b2-ot': 176.47 })
})

test('payrollLineEdit shortens the day to a part day', () => {
  const row = line({ id: 'op-b1-normal', dayKey: '2026-09-21', paidHours: 8, amount: 200 })
  const edit = payrollLineEdit({
    row,
    lines: [row],
    startTime: '07:30',
    endTime: '12:00',
    breakRemoved: true,
    policy: DEFAULT_PAYROLL_POLICY,
    timeZone: 'Europe/London',
  })
  assert.ok(edit.amounts!.total < 200)
  assert.ok(edit.amounts!.total > 0)
  assert.equal(edit.amounts!.total, Math.round(edit.amounts!.total * 100) / 100)
})

test('payrollLineEdit refuses blank times or start equal to finish (1.46.0 review)', () => {
  const row = line({ id: 'op-b1-normal', dayKey: '2026-09-21', paidHours: 8, amount: 200 })
  for (const [startTime, endTime] of [['', '16:00'], ['07:30', '07:30']]) {
    const edit = payrollLineEdit({ row, lines: [row], startTime, endTime, breakRemoved: false, policy: DEFAULT_PAYROLL_POLICY, timeZone: 'Europe/London' })
    assert.equal(edit.amounts, null)
    assert.ok(edit.error)
    assert.deepEqual(edit.reviewFieldsByLineId, {})
  }
})

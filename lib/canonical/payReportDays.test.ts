import assert from 'node:assert/strict'
import test from 'node:test'
import { listInvoicingPeriodOptions } from '../weekly-report/invoicingPeriodUtils'
import { eachDayKey, PAY_REPORT_MAX_DAYS } from './dayKeys'
import { parseInvoicing, paymentRunStepBackDays, timesheetPaymentRunPeriodsFromWindow, weeklyReportPayRows } from '.'

const LONDON = 'Europe/London'

test('1.200.0: a pay report over two years counts the bookings of the second year too', () => {
  const booking = (id: string, dayKey: string) => ({
    id, personId: 'SAM', dayKey, timeSlot: 'CUSTOM_HOURS', workStartTime: '07:00', workEndTime: '16:00', status: 'Confirmed',
    jobId: 'J', jobNumber: 'C1', jobName: 'Mill', locationKind: 'project',
  })
  const sam = {
    id: 'SAM', name: 'Sam Stone', role: 'Operative', ids: ['SAM'], hasLineManager: true,
    user: { id: 'SAM', payBasis: 'day', dayRate: 250, employmentType: 'self_employed' },
    paySubject: { id: 'SAM', email: 'sam@site.test', role: 'operative', isActive: true },
  }
  const total = (end: string) =>
    weeklyReportPayRows({
      people: [sam], bookings: [booking('b1', '2025-02-03'), booking('b2', '2026-11-02')],
      organization: { standardDayStart: '07:00', standardDayEnd: '16:00', unpaidBreakMinutes: 30, standardPaidHours: 8.5, paidHoursDerived: true },
      payRateHistory: [], range: { start: '2025-01-01', end }, timeZone: LONDON, currency: 'GBP', showAllPay: true,
    } as never).grandTotal
  assert.ok(total('2025-12-31') > 0)
  assert.equal(total('2026-12-31'), 2 * total('2025-12-31'))
  assert.ok(eachDayKey('2020-01-01', '2029-12-31', LONDON, PAY_REPORT_MAX_DAYS).length > 3650)
})

test('1.200.0: earlier runs of a weekly run of fewer than seven days are listed', () => {
  const week = { paymentRunMode: 'recurring_timeframe' as const, recurringRunStartDay: 'monday', recurringRunEndDay: 'friday' }
  assert.deepEqual([paymentRunStepBackDays('recurring_timeframe'), paymentRunStepBackDays('date_ranges'), paymentRunStepBackDays(null)], [7, 1, 1])
  assert.deepEqual(
    timesheetPaymentRunPeriodsFromWindow({ ...week, referenceDayKey: '2026-06-16', lookbackCount: 2, timeZone: LONDON }).map((run) => `${run.startDayKey}|${run.endDayKey}`),
    ['2026-06-15|2026-06-19', '2026-06-08|2026-06-12', '2026-06-01|2026-06-05']
  )
  const invoicing = parseInvoicing({ ...week, paymentDateMode: 'recurring_date', recurringPaymentDay: 'friday' })
  assert.equal(listInvoicingPeriodOptions(invoicing as never, new Date('2026-06-16T10:00:00Z'), 3, LONDON).length, 3)
})

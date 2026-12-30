import { test } from 'node:test'
import assert from 'node:assert/strict'
import { currentPaymentRunCopy, listPreviousPayPeriods, listSelectablePayPeriods, payDateForPeriodEnd, payRunHoldingDay, payRunOfFirstDay, recurringRunDisplaySummary } from './paymentRunCopy.ts'
import { DEFAULT_INVOICING } from '../settings/organizationSettings.ts'
import { dayKey } from '../ios-parity/londonTime.ts'

const HALF_MONTH = {
  ...DEFAULT_INVOICING,
  paymentRunMode: 'date_ranges' as const,
  paymentDateMode: 'specific_dates' as const,
  paymentRunDateRanges: [
    { startDay: 1, endDay: 15 },
    { startDay: 16, endDay: 31 },
  ],
  paymentDates: ['19', '5'],
  noteToUsers:
    "If your timesheet displays 0 against your rate, then your day/hourly rate hasn't been set by your line manager",
}

test('currentPaymentRunCopy uses the period containing today, not the first range', () => {
  const copy = currentPaymentRunCopy(HALF_MONTH, new Date(Date.UTC(2026, 8, 21, 12, 0, 0)))
  assert.equal(copy.periodLine, '16 – 30 September 2026')
  assert.equal(copy.paidLine, 'Paid on 5 October 2026')
  assert.match(copy.note, /day\/hourly rate/)
})

test('currentPaymentRunCopy first half of month uses 1–15 and the 19th pay date', () => {
  const copy = currentPaymentRunCopy(HALF_MONTH, new Date(Date.UTC(2026, 8, 10, 12, 0, 0)))
  assert.equal(copy.periodLine, '1 – 15 September 2026')
  assert.equal(copy.paidLine, 'Paid on 19 September 2026')
})

test('payDateForPeriodEnd skips payment days before period end and rolls to next month', () => {
  const pay = payDateForPeriodEnd(new Date(Date.UTC(2026, 8, 30, 12, 0, 0)), HALF_MONTH)
  assert.ok(pay)
  assert.equal(dayKey(pay!), '2026-10-05')
})

test('currentPaymentRunCopy formats recurring runs with this-run pay date', () => {
  const copy = currentPaymentRunCopy(
    { ...DEFAULT_INVOICING, paymentRunMode: 'recurring_timeframe' },
    new Date(Date.UTC(2026, 8, 21, 12, 0, 0))
  )
  assert.match(copy.periodLine, /September 2026/)
  assert.match(copy.paidLine, /^Paid on /)
})

test('listPreviousPayPeriods walks backwards from the current half-month', () => {
  const previous = listPreviousPayPeriods(HALF_MONTH, new Date(Date.UTC(2026, 8, 21, 12, 0, 0)), 3)
  assert.equal(previous.length, 3)
  assert.equal(dayKey(previous[0].start), '2026-09-01')
  assert.equal(dayKey(previous[1].start), '2026-08-16')
})

test('recurringRunDisplaySummary matches iOS in-arrears wording', () => {
  assert.equal(
    recurringRunDisplaySummary(DEFAULT_INVOICING),
    'In arrears: Monday to Sunday (of the previous week)'
  )
})

test('listPreviousPayPeriods can walk 120 prior runs like iOS My Timesheets', () => {
  const periods = listPreviousPayPeriods(HALF_MONTH, new Date(Date.UTC(2026, 8, 21, 12, 0, 0)), 120)
  assert.equal(periods.length, 120)
  assert.equal(dayKey(periods[0].start), '2026-09-01')
})

// Rulebook 1.134.0 (row 15): web's period line moved into the rulebook unchanged (`paymentRunPeriodText`). These are
// the texts `formatPaymentPeriodLine` printed before the move.
test('1.134.0 formatPaymentPeriodLine prints exactly what it printed before (organisation zone)', async () => {
  const { formatPaymentPeriodLine } = await import('./paymentRunCopy.ts')
  const { dateFromDayKeyInZone } = await import('../orgTime/zoneTime.ts')
  const cases: Array<[string, string, string, string]> = [
    ['2026-12-01', '2026-12-15', 'Europe/London', '1 – 15 December 2026'],
    ['2026-11-16', '2026-12-15', 'Europe/London', '16 November – 15 December 2026'],
    ['2026-12-16', '2027-01-15', 'Europe/London', '16 December 2026 – 15 January 2027'],
    ['2026-12-01', '2026-12-15', 'Pacific/Auckland', '1 – 15 December 2026'],
    ['2026-12-01', '2026-12-15', 'America/New_York', '1 – 15 December 2026'],
    ['2026-09-01', '2026-09-15', 'Europe/London', '1 – 15 September 2026'],
  ]
  for (const [start, end, zone, expected] of cases) {
    assert.equal(formatPaymentPeriodLine(dateFromDayKeyInZone(start, zone), dateFromDayKeyInZone(end, zone), zone), expected)
  }
})

test('1.204.0: the current pay run after the payment runs were changed begins where the old ones ended', () => {
  const changed = {
    ...HALF_MONTH,
    paymentRunHistory: [{ paymentRunMode: 'recurring_timeframe', ranges: [], recurringRunStartDay: 'monday', recurringRunEndDay: 'sunday', recordedAtDayKey: '2026-09-09' }],
  } as unknown as typeof HALF_MONTH
  const today = new Date(Date.UTC(2026, 8, 10, 12))
  const key = (date: Date) => dayKey(date, 'Europe/London')
  const run = payRunHoldingDay(today, changed, 'Europe/London')
  assert.deepEqual([key(run.start), key(run.end)], ['2026-09-07', '2026-09-15'], 'the week to 6 September had ended')
  assert.equal(currentPaymentRunCopy(changed, today, 'Europe/London').periodStart.getTime(), run.start.getTime())
  const same = payRunHoldingDay(today, HALF_MONTH, 'Europe/London')
  assert.deepEqual([key(same.start), key(same.end)], ['2026-09-01', '2026-09-15'], 'never changed')
  // A link that names a day of the week the old run holds opens that old run, not a second sheet of the same days.
  const link = payRunOfFirstDay({ startDayKey: '2026-09-01', stored: null, runs: listSelectablePayPeriods(changed, today, 6, 'Europe/London'), invoicing: changed, timeZone: 'Europe/London' })
  assert.deepEqual([key(link.start), key(link.end)], ['2026-08-31', '2026-09-06'])
})

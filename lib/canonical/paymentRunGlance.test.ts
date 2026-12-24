import assert from 'node:assert/strict'
import test from 'node:test'
import { ordinalDay } from '../settings/settingsHeader'
import { parseInvoicing, paymentRunGlanceLines } from './index'
import type { PaymentRunInvoicing } from './paymentRuns'

// P586: the "At a glance" lines of the payment run settings, as web worded them (`PaymentRunsPanel.tsx`).

/** Web's own code before this rule. */
function before(draft: PaymentRunInvoicing): string[] {
  const capital = (day: string) => (day ? day.charAt(0).toUpperCase() + day.slice(1) : day)
  const paidOn = (index: number) => {
    const day = Number(draft.paymentDates[index]) || 0
    return day ? `paid on the ${ordinalDay(day)}` : 'pay date not set'
  }
  return draft.paymentRunMode === 'date_ranges'
    ? draft.paymentRunDateRanges.map((range, index) => {
        const span = range.startDay && range.endDay ? `${ordinalDay(range.startDay)}–${ordinalDay(range.endDay)}` : 'not set'
        return `Run ${index + 1}: work from the ${span}, ${draft.paymentDateMode === 'specific_dates' ? paidOn(index) : 'pay date not set'}`
      })
    : [
        `Weekly in arrears: work ${capital(draft.recurringRunStartDay)} to ${capital(draft.recurringRunEndDay)}`,
        draft.paymentDateMode === 'recurring_date'
          ? `Paid on the ${capital(draft.recurringPaymentDay)} after the week ends`
          : `Paid on ${draft.paymentDates.filter((d) => Number(d) > 0).map((d) => `the ${ordinalDay(Number(d))}`).join(' and ') || 'dates not set'}`,
      ]
}

const base = parseInvoicing({ paymentRunMode: 'date_ranges', paymentDateMode: 'specific_dates' })

test('P586: the same lines as web’s own code, for every day of the month and both kinds of run', () => {
  let compared = 0
  for (const paymentRunMode of ['date_ranges', 'recurring_timeframe'] as const) {
    for (const paymentDateMode of ['specific_dates', 'recurring_date'] as const) {
      for (let day = 0; day <= 31; day += 1) {
        for (const paymentDates of [[], [''], [String(day)], ['', String(day)], [String(day), '28'], ['0', '5']]) {
          const draft = {
            ...base, paymentRunMode, paymentDateMode, paymentDates, recurringRunStartDay: 'monday', recurringRunEndDay: day % 2 ? 'sunday' : '', recurringPaymentDay: 'friday',
            paymentRunDateRanges: [{ startDay: 1, endDay: day }, { startDay: day, endDay: 31 }],
          }
          assert.deepEqual(paymentRunGlanceLines(draft), before(draft))
          compared += 1
        }
      }
    }
  }
  assert.equal(compared, 2 * 2 * 32 * 6)
})

test('P586: two runs a month, a weekly run, and nothing set', () => {
  const ranges = { ...base, paymentDates: ['20'], paymentRunDateRanges: [{ startDay: 1, endDay: 15 }, { startDay: 16, endDay: 31 }] }
  assert.deepEqual(paymentRunGlanceLines(ranges), ['Run 1: work from the 1st–15th, paid on the 20th', 'Run 2: work from the 16th–31st, pay date not set'])
  const weekly = { ...base, paymentRunMode: 'recurring_timeframe' as const, recurringRunStartDay: 'monday', recurringRunEndDay: 'sunday', recurringPaymentDay: 'friday' }
  assert.deepEqual(paymentRunGlanceLines({ ...weekly, paymentDateMode: 'recurring_date' }), ['Weekly in arrears: work Monday to Sunday', 'Paid on the Friday after the week ends'])
  assert.equal(paymentRunGlanceLines({ ...weekly, paymentDates: ['5', '20'] })[1], 'Paid on the 5th and the 20th')
  assert.equal(paymentRunGlanceLines({ ...weekly, paymentDates: [] })[1], 'Paid on dates not set')
  assert.deepEqual(paymentRunGlanceLines(null), [])
})

/** Contract cases (1.200.0 §4.5): the earlier runs of a weekly payment run, whole or shorter than seven days, and of date ranges. */
import { paymentRunStepBackDays, timesheetPaymentRunPeriodsFromWindow } from './timesheetPeriod'

type Case = { function: string; name: string; input: unknown; expected: unknown }

const RUNS: [name: string, input: Parameters<typeof timesheetPaymentRunPeriodsFromWindow>[0]][] = [
  ['Monday to Friday', { referenceDayKey: '2026-10-28', timeZone: 'Europe/London', paymentRunMode: 'recurring_timeframe', recurringRunStartDay: 'Monday', recurringRunEndDay: 'Friday', lookbackCount: 4 }],
  ['Friday to Monday in New York', { referenceDayKey: '2026-11-04', timeZone: 'America/New_York', paymentRunMode: 'recurring_timeframe', recurringRunStartDay: 'Friday', recurringRunEndDay: 'Monday', lookbackCount: 3 }],
  ['a whole week', { referenceDayKey: '2026-10-28', timeZone: 'Europe/London', paymentRunMode: 'recurring_timeframe', recurringRunStartDay: 'Monday', recurringRunEndDay: 'Sunday', lookbackCount: 3 }],
  ['two halves of the month', { referenceDayKey: '2026-03-20', timeZone: 'Europe/London', paymentRunMode: 'date_ranges', ranges: [{ startDay: 1, endDay: 15 }, { startDay: 16, endDay: 31 }], lookbackCount: 3 }],
]

export function shortWeeklyRunCases(): Case[] {
  return [
    ...RUNS.map(([name, input]) => ({ function: 'timesheetPaymentRunPeriodsFromWindow', name, input, expected: timesheetPaymentRunPeriodsFromWindow(input) })),
    ...['recurring_timeframe', 'date_ranges'].map((mode) => ({ function: 'paymentRunStepBackDays', name: mode, input: mode, expected: paymentRunStepBackDays(mode) })),
  ]
}

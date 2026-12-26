/**
 * Payment runs: when a run is paid, and the run that is active today.
 *
 * A run is the work period. Recurring runs (e.g. Monday–Sunday) are paid in arrears on the pay
 * weekday after the period ends (the following Friday). Date-range runs (e.g. 1st–15th) are paid
 * on that run's payment day: the first such day on or after the run ends, else that day next
 * month (short months clamp). This is the same payday the timesheet reminders use
 * (`paymentDateAfterPeriodEnd`, `paymentWeekdayAfterPeriodEnd` in `timesheetSubmission.ts`).
 *
 * The active run is the work period containing today in the organisation zone (`invoicingPeriod`).
 * When no date-range run contains today, `invoicingPeriod` falls back to the run with the latest
 * end day; that is the canonical answer (iOS used to show "Not configured" there).
 */
import { zoneOrLondon } from './dayKeys'
import { invoicingPeriod, normalizePaymentRunRange, type DayWindow } from './engine'
import { capitalizeWeekday, parseInvoicing, type OrgInvoicingSettings } from './organizationSettings'
import { documentInstantMs } from './peopleDocuments'
import { dayKeyInZone } from '../orgTime/zoneTime'
import { monthDayOrdinal, paymentDateAfterPeriodEnd, paymentWeekdayAfterPeriodEnd } from './timesheetSubmission'

const DEFAULT_ZONE = 'Europe/London'
const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export type PaymentRunInvoicing = Pick<
  OrgInvoicingSettings,
  | 'paymentRunMode'
  | 'paymentDateMode'
  | 'recurringRunStartDay'
  | 'recurringRunEndDay'
  | 'recurringPaymentDay'
  | 'paymentRunDateRanges'
  | 'paymentDates'
>

export type ActivePaymentRunSummary =
  | { notConfigured: true }
  | {
      notConfigured: false
      /** Work period start, organisation-zone `YYYY-MM-DD`. */
      start: string
      /** Work period end, inclusive. */
      end: string
      /** Pay date, or null when no payment day is set for this run. */
      payDate: string | null
      /** e.g. `Mon 26 Oct – Sun 1 Nov · paid Fri 6 Nov` */
      label: string
    }

function zone(timeZone?: string | null): string {
  return String(timeZone || '').trim() || DEFAULT_ZONE
}

function monthDay(value: unknown): number {
  const n = Number(value)
  return Number.isInteger(n) && n >= 1 && n <= 31 ? n : 0
}

function dayOfKey(dayKey: string): number {
  return Number(dayKey.slice(8, 10)) || 0
}

/** `2026-11-06` → `Fri 6 Nov`. Pure calendar arithmetic, no device zone. */
export function formatPaymentRunDay(dayKey: string): string {
  const [y, m, d] = dayKey.split('-').map((part) => Number(part))
  if (!y || !m || !d) return dayKey
  const weekday = WEEKDAY_SHORT[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]
  return `${weekday} ${d} ${MONTH_SHORT[m - 1]}`
}

/** Which date-range run (0 or 1) a period belongs to, by its start day. */
function dateRangeRunIndex(invoicing: PaymentRunInvoicing, period: DayWindow): number {
  const startDay = dayOfKey(period.startDayKey)
  const ranges = (invoicing.paymentRunDateRanges ?? []).slice(0, 2).map((range) => normalizePaymentRunRange(range))
  const exact = ranges.findIndex((range) => range?.startDay === startDay)
  if (exact >= 0) return exact
  const containing = ranges.findIndex((range) =>
    range ? (range.startDay <= range.endDay ? startDay >= range.startDay && startDay <= range.endDay : startDay >= range.startDay || startDay <= range.endDay) : false
  )
  return containing >= 0 ? containing : 0
}

/** Pay date (organisation-zone day key) for the run `period`, or null when no pay day is set. */
export function paymentRunPayDate(
  invoicing: PaymentRunInvoicing,
  period: DayWindow,
  timeZone?: string | null
): string | null {
  const tz = zone(timeZone)
  if (!period?.endDayKey) return null
  const paymentDays = (invoicing.paymentDates ?? []).map((day) => monthDay(day))
  if (invoicing.paymentRunMode === 'recurring_timeframe') {
    if (invoicing.paymentDateMode === 'specific_dates') {
      const days = paymentDays.filter((day) => day > 0).sort((a, b) => a - b)
      if (days.length === 0) return null
      // In arrears: the first payment day after the period ends.
      const [y, m, d] = period.endDayKey.split('-').map(Number)
      const next = new Date(Date.UTC(y, m - 1, d + 1))
      const nextDay = `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}-${String(next.getUTCDate()).padStart(2, '0')}`
      return paymentDateAfterPeriodEnd(nextDay, days, tz)
    }
    return paymentWeekdayAfterPeriodEnd(period.endDayKey, invoicing.recurringPaymentDay || 'friday', tz)
  }
  const index = dateRangeRunIndex(invoicing, period)
  const day = paymentDays[index] ?? 0
  if (day <= 0) return null
  return paymentDateAfterPeriodEnd(period.endDayKey, [day], tz)
}

export function paymentRunLabel(period: DayWindow, payDate: string | null): string {
  const span = `${formatPaymentRunDay(period.startDayKey)} – ${formatPaymentRunDay(period.endDayKey)}`
  return payDate ? `${span} · paid ${formatPaymentRunDay(payDate)}` : span
}

/**
 * The payment run active at `now` (the work period containing today, organisation zone) with its
 * pay date. `{ notConfigured: true }` only when the organisation has no `invoicing` map at all.
 * Accepts the raw `organizations/{orgId}.invoicing` map or parsed settings.
 */
export function activePaymentRunSummary(
  invoicing: Record<string, unknown> | PaymentRunInvoicing | null | undefined,
  now: Date | string,
  timeZone?: string | null
): ActivePaymentRunSummary {
  if (!invoicing || typeof invoicing !== 'object' || Array.isArray(invoicing)) return { notConfigured: true }
  const reference = now instanceof Date ? now : new Date(now)
  if (Number.isNaN(reference.getTime())) return { notConfigured: true }
  const tz = zone(timeZone)
  const settings = parseInvoicing(invoicing as Record<string, unknown>)
  const period = invoicingPeriod({
    referenceIso: reference.toISOString(),
    timeZone: tz,
    paymentRunMode: settings.paymentRunMode,
    ranges: settings.paymentRunDateRanges,
    recurringRunStartDay: settings.recurringRunStartDay,
    recurringRunEndDay: settings.recurringRunEndDay,
  })
  const payDate = paymentRunPayDate(settings, period, tz)
  return {
    notConfigured: false,
    start: period.startDayKey,
    end: period.endDayKey,
    payDate,
    label: paymentRunLabel(period, payDate),
  }
}

/**
 * Android P586: the "At a glance" lines at the top of the payment run settings, from the settings as they are being
 * edited. One line per date range ("Run 1: work from the 1st–15th, paid on the 20th"), or two for a weekly run (what is
 * covered, when it is paid). The run in progress is the app's own line under them (`activePaymentRunSummary`).
 */
export function paymentRunGlanceLines(settings: PaymentRunInvoicing | null | undefined): string[] {
  if (!settings) return []
  const dates = settings.paymentDates ?? []
  if (settings.paymentRunMode === 'date_ranges') {
    return (settings.paymentRunDateRanges ?? []).map((range, index) => {
      const [start, end] = [monthDayOrdinal(range.startDay), monthDayOrdinal(range.endDay)]
      const paid = settings.paymentDateMode === 'specific_dates' ? monthDayOrdinal(Number(dates[index])) : ''
      return `Run ${index + 1}: work from the ${start && end ? `${start}–${end}` : 'not set'}, ${paid ? `paid on the ${paid}` : 'pay date not set'}`
    })
  }
  const paidDays = dates.map((day) => monthDayOrdinal(Number(day))).filter(Boolean)
  return [
    `Weekly in arrears: work ${capitalizeWeekday(settings.recurringRunStartDay)} to ${capitalizeWeekday(settings.recurringRunEndDay)}`,
    settings.paymentDateMode === 'recurring_date'
      ? `Paid on the ${capitalizeWeekday(settings.recurringPaymentDay)} after the week ends`
      : `Paid on ${paidDays.map((day) => `the ${day}`).join(' and ') || 'dates not set'}`,
  ]
}

/**
 * Android P773: the payment runs as the phones' "Invoicing Period" card on Weekly report lists them: a row per date
 * range ("Period 1", "1st – 15th of each month"), or one row for a weekly run. A range that is not set has no row.
 */
export function paymentRunScheduleRows(settings: PaymentRunInvoicing | null | undefined): Array<{ label: string; text: string }> {
  if (!settings) return []
  if (settings.paymentRunMode !== 'date_ranges')
    return [{
      label: 'Schedule',
      text: `In arrears: ${capitalizeWeekday(settings.recurringRunStartDay)} to ${capitalizeWeekday(settings.recurringRunEndDay)} (of the previous week)`,
    }]
  return (settings.paymentRunDateRanges ?? []).slice(0, 2).flatMap((range, index) => {
    const [start, end] = [monthDayOrdinal(range.startDay), monthDayOrdinal(range.endDay)]
    if (!start || !end) return []
    return [{ label: `Period ${index + 1}`, text: `${start} – ${end} of ${range.startDay <= range.endDay ? 'each' : 'the following'} month` }]
  })
}

/**
 * Moved from the website (its item 6, 17 Nov): the first day a list of pay runs goes back to, the organisation's creation
 * day (`organizations/{orgId}.createdAt` as stored, in its zone); without one, the earliest stored timesheet or booking
 * day given; else null (no bound). A run with a stored sheet is always listed whatever this says (guardrail 3).
 */
export function payRunListStartDayKey(input: {
  createdAt?: unknown
  storedDayKeys?: ReadonlyArray<string | null | undefined> | null
  timeZone?: string | null
}): string | null {
  const created = documentInstantMs(input.createdAt)
  // A missing or placeholder creation time (the epoch) is no bound.
  if (created != null && created > Date.UTC(2000, 0, 1)) return dayKeyInZone(new Date(created), zoneOrLondon(input.timeZone))
  const stored = (input.storedDayKeys ?? []).filter((key): key is string => typeof key === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(key))
  return stored.length > 0 ? stored.reduce((earliest, key) => (key < earliest ? key : earliest)) : null
}

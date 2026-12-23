/**
 * Shared day-or-hourly pay contract. One person is on one basis.
 * An organisation can mix both. Organisation day length is
 * payrollTimePolicy.standardPaidHours and is never replaced with 8.
 */

import { historyPayRowOnDay, readStoredRates, type PayBasis } from '@/lib/canonical/payRate'
import { formatMoney } from '@/lib/canonical/money'

export type { PayBasis, StoredPay } from '@/lib/canonical/payRate'

export type HistoryPayRow = {
  /** null on a "rate cleared" row (`payRateHistoryWriteFields`). */
  dayRate: number | null
  payBasis?: string | null
  effectiveAt: Date
  createdAt: Date
}

// Rulebook 1.10.0 (L16): the pay arithmetic is the rulebook's (`payForHours`, `roundPennies`, `orgDayHours`).
export { orgDayHours, payForHours, roundPennies } from '@/lib/canonical/payRate'

/** Organisation money (`formatMoney`). Pass the organisation currency; GBP when omitted. */
export function money(amount: number, currencyCode?: string | null) {
  return formatMoney(Number(amount) || 0, currencyCode)
}

/** Rulebook 1.142.0 (P235): how a pay line reads moved into `lib/canonical/timesheetPayLineText.ts`. */
export { isClockSpanLabel, payLineDisplay, payLineQuantityText as quantityText } from '@/lib/canonical/timesheetPayLineText'

/** The rate contract lives in the rulebook (`lib/canonical/payRate.ts`). */
export { exclusiveRates, readStoredRates } from '@/lib/canonical/payRate'

/**
 * iOS saveOperative writes both amounts. loadOperatives does
 * `dayRate: loadedDay ?? loadedHourly`, so a missing dayRate becomes the hourly
 * amount and payroll then treats that person as day-rate. 0 keeps the fields apart.
 * `payBasis` is for web reads; iOS ignores it.
 */
export function operativeRosterRateFields(input: {
  payBasis?: unknown
  dayRate?: unknown
  hourlyRate?: unknown
}): Record<string, unknown> {
  const stored = readStoredRates(input)
  if (stored.payBasis === 'hourly' && stored.hourlyRate != null) {
    return { payBasis: 'hourly', hourlyRate: stored.hourlyRate, dayRate: 0 }
  }
  if (stored.payBasis === 'day' && stored.dayRate != null) {
    return { payBasis: 'day', dayRate: stored.dayRate, hourlyRate: 0 }
  }
  return { hourlyRate: 0, dayRate: 0 }
}

/** Fields for a user-document write. iOS saveUser deletes the unused rate. */
export function exclusiveRateDocumentFields(input: {
  payBasis?: unknown
  dayRate?: unknown
  hourlyRate?: unknown
}): Record<string, unknown> {
  const stored = readStoredRates(input)
  if (stored.payBasis == null || (stored.dayRate == null && stored.hourlyRate == null)) return {}
  if (stored.payBasis === 'hourly') {
    return { payBasis: 'hourly', hourlyRate: stored.hourlyRate ?? 0 }
  }
  return { payBasis: 'day', dayRate: stored.dayRate ?? 0 }
}

export { historyRowBasis } from '@/lib/canonical/payRate'

/**
 * Rows on or before the booking day (`historyPayRowOnDay` in the rulebook).
 * `dayStartOf` maps an instant to the start of its organisation-zone day.
 */
export function resolveHistoryPayRow<T extends HistoryPayRow>(
  rows: T[],
  dayStart: Date,
  livePayBasis: PayBasis | null,
  dayStartOf: (date: Date) => Date
): T | null {
  const dayOf = (date: Date) => String(dayStartOf(date).getTime()).padStart(16, '0')
  return historyPayRowOnDay(rows, dayOf(dayStart), livePayBasis, dayOf)
}

/**
 * Rulebook 1.123.0 §9 "Checking a leave request" (Android P56; owner decision 14 Dec: every app shows the warning).
 *
 * Before a person sends annual leave for days they pick — and again when a phone replays a request it queued offline —
 * every app asks `leaveRequestCheck`:
 * - `refusal`: a picked day is already one of their leave days (`leaveRecordDayKeys`) on a record that is not
 *   rejected (pending or approved). Nothing is sent. Two phones can no longer both request the same day: the replay
 *   asks again against the records read from the server (the queued record itself left out).
 * - `warning`: in a leave year, the picked days (a full day 1, AM / PM 0.5) are more than the days left
 *   (`annualLeaveBalance(...).remaining`, after booked and pending). The request can still be sent; the line manager
 *   can allow it. Word for word as iOS showed it before 1.123.0. Only while the person has an allowance that year.
 *
 * Before 1.123.0 both lived in iOS (`HolidayView.hasExistingHoliday`, `AnnualLeavePolicy.validateProposedDaySlots`);
 * web refused a booked day ("This day is already booked.") and showed no warning.
 */

import { annualLeaveBalance, type AnnualLeaveBalance, type AnnualLeaveBalanceInput, type LeaveDayRecord } from './annualLeaveBalance'
import { leaveRecordDayKeys } from './leaveRequests'
import { calendarDayOfDayKey, ENGLISH_SHORT_MONTH_NAMES } from './englishText'

export const LEAVE_REQUEST_DAY_TAKEN_MESSAGE = 'One or more selected days already have an annual leave booking or request.'

export type LeaveRequestPick = { dayKey: string; timeSlot?: string | null }

export type LeaveRequestCheckInput = {
  picks: ReadonlyArray<LeaveRequestPick>
  /** The person's leave records (`leaveRecordsForAccount` over `parseHolidayDocument` rows). */
  records: ReadonlyArray<LeaveDayRecord>
  /** The person's `annualLeaveBalance` inputs, without `onDayKey` and `bookings` (taken from the picks and records). */
  balance: Omit<AnnualLeaveBalanceInput, 'onDayKey' | 'bookings'>
}

export type LeaveRequestCheck = { refusal: string | null; warning: string | null }

const EPSILON = 0.0001

function pickValue(slot: unknown): number {
  const value = String(slot ?? '').trim().toUpperCase()
  return value === 'AM' || value === 'PM' ? 0.5 : 1
}

/** "3", "2.5": whole days without a decimal, else one decimal (as iOS `formatAllowanceDays`). */
export function leaveAllowanceDaysText(days: number): string {
  if (Math.abs(days - Math.round(days)) < EPSILON) return String(Math.round(days))
  return (Math.round(days * 10) / 10).toFixed(1)
}

/** "Jan 2026 – Dec 2026": a leave year's first and last months (English short months; "Sept"). */
export function leaveYearLabel(startDayKey: string, endDayKey: string): string {
  const start = calendarDayOfDayKey(startDayKey)
  const end = calendarDayOfDayKey(endDayKey)
  if (!start || !end) return '—'
  return `${ENGLISH_SHORT_MONTH_NAMES[start.m - 1]} ${start.y} – ${ENGLISH_SHORT_MONTH_NAMES[end.m - 1]} ${end.y}`
}

/** The warning for a leave year whose days left are fewer than the days picked in it. */
export function leaveAllowanceWarningText(yearLabel: string, remaining: number, requested: number): string {
  return `In ${yearLabel} you have ${leaveAllowanceDaysText(remaining)} days of annual leave left (after booked and pending), but this selection needs ${leaveAllowanceDaysText(requested)} days. You can still send it, and your line manager can allow it.`
}

/** The checks before sending (or replaying) a leave request. Pure; never throws. */
export function leaveRequestCheck(input: LeaveRequestCheckInput): LeaveRequestCheck {
  const picks = (input?.picks || []).filter((pick) => pick && /^\d{4}-\d{2}-\d{2}$/.test(String(pick.dayKey)))
  if (picks.length === 0) return { refusal: null, warning: null }
  const records = (input.records || []).filter(Boolean)
  const balanceInput = input.balance || {}
  const taken = new Set<string>()
  for (const record of records) {
    if (String(record.status ?? '').trim().toLowerCase() === 'rejected') continue
    for (const key of leaveRecordDayKeys(record, balanceInput.timeZone, balanceInput.nonWorkingDayKeys)) taken.add(key)
  }
  if (picks.some((pick) => taken.has(pick.dayKey))) return { refusal: LEAVE_REQUEST_DAY_TAKEN_MESSAGE, warning: null }

  for (const { balance, requested } of pickedLeaveYears(picks, records, balanceInput)) {
    if (!balance.hasAllowance || balance.remaining == null) continue
    if (requested > balance.remaining + EPSILON) {
      return {
        refusal: null,
        warning: leaveAllowanceWarningText(leaveYearLabel(balance.startDayKey, balance.endDayKey), balance.remaining, requested),
      }
    }
  }
  return { refusal: null, warning: null }
}

/** The leave years the picked days fall in, oldest first: that year's balance (on its first picked day) and the days picked in it. */
function pickedLeaveYears(
  picks: ReadonlyArray<LeaveRequestPick>,
  records: ReadonlyArray<LeaveDayRecord>,
  balanceInput: LeaveRequestCheckInput['balance']
): Array<{ balance: AnnualLeaveBalance; requested: number }> {
  const years = new Map<string, { balance: AnnualLeaveBalance; requested: number }>()
  for (const pick of [...picks].sort((a, b) => a.dayKey.localeCompare(b.dayKey))) {
    const balance = annualLeaveBalance({ ...balanceInput, onDayKey: pick.dayKey, bookings: [...records] })
    const entry = years.get(balance.yearKey) || { balance, requested: 0 }
    entry.requested += pickValue(pick.timeSlot)
    years.set(balance.yearKey, entry)
  }
  return [...years.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([, entry]) => entry)
}

export type LeavePicksSummary = {
  /** Days picked: a full day 1, AM / PM 0.5. */
  total: number
  /** "2.5". */
  totalText: string
  /** "day" only for exactly 1, else "days". */
  unit: 'day' | 'days'
  /** Days left after these picks; null without an allowance. */
  remainingAfter: number | null
  remainingAfterText: string | null
  /** The picks are more than the days left (shown red; the request can still be sent). */
  over: boolean
}

/**
 * Rulebook 1.201.0 §9: the figure after "Remaining after" (or, without an allowance, "Taken after") under the picked days,
 * by the leave year the DAYS are in, as `leaveRequestCheck` warns; it was today's year, so days picked for next year were
 * taken from this year's days left. "7.5"; where a picked day is not in the leave year of `todayKey`, each year is named:
 * "7.5 in Jan 2026 – Dec 2026, 21 in Jan 2027 – Dec 2027". `text` null while nothing (valid) is picked.
 */
export function leavePicksAfter(input: LeaveRequestCheckInput & { todayKey: string }): {
  hasAllowance: boolean
  text: string | null
  over: boolean
} {
  const picks = (input?.picks || []).filter((pick) => pick && /^\d{4}-\d{2}-\d{2}$/.test(String(pick.dayKey)))
  const records = (input?.records || []).filter(Boolean)
  const balanceInput = input?.balance || {}
  const years = pickedLeaveYears(picks, records, balanceInput)
  if (years.length === 0) return { hasAllowance: false, text: null, over: false }
  // A year without an allowance beside one that has it (somebody who changed type) has no days left to name.
  const allowed = years.filter(({ balance }) => balance.hasAllowance && balance.remaining != null)
  const shown = allowed.length > 0 ? allowed : years
  const thisYear = annualLeaveBalance({ ...balanceInput, onDayKey: input.todayKey, bookings: [...records] }).yearKey
  const named = shown.some(({ balance }) => balance.yearKey !== thisYear)
  const parts = shown.map(({ balance, requested }) => {
    const raw = allowed.length > 0 ? (balance.remaining as number) - requested : balance.shownTaken + balance.shownPending + requested
    const after = Math.abs(raw) < EPSILON ? 0 : raw
    const figure = leaveAllowanceDaysText(after)
    return { after, text: named ? `${figure} in ${leaveYearLabel(balance.startDayKey, balance.endDayKey)}` : figure }
  })
  return {
    hasAllowance: allowed.length > 0,
    text: parts.map((part) => part.text).join(', '),
    over: allowed.length > 0 && parts.some((part) => part.after < -EPSILON),
  }
}

/**
 * Rulebook 1.125.0 §9 (Android P199): the line under the days a person has picked — "2.5 days selected", "Remaining
 * after 7.5". `remaining` is `annualLeaveBalance(...).remaining`; pass null when the person has no allowance (then
 * there is no remaining figure and `over` is false). 1.201.0: the figure after the picks is `leavePicksAfter`.
 */
export function leavePicksSummary(input: {
  picks?: ReadonlyArray<LeaveRequestPick> | null
  remaining?: number | null
}): LeavePicksSummary {
  const total = ((Array.isArray(input?.picks) ? input.picks : []) as LeaveRequestPick[]).filter(Boolean).reduce((sum, pick) => sum + pickValue(pick.timeSlot), 0)
  const remaining = input?.remaining
  const after = typeof remaining === 'number' && Number.isFinite(remaining) ? remaining - total : null
  return {
    total,
    totalText: leaveAllowanceDaysText(total),
    unit: Math.abs(total - 1) < EPSILON ? 'day' : 'days',
    remainingAfter: after,
    remainingAfterText: after === null ? null : leaveAllowanceDaysText(Math.abs(after) < EPSILON ? 0 : after),
    over: after !== null && after < -EPSILON,
  }
}

/**
 * Rulebook 1.118.0 §6 (P16): a booking row's clock times, shift words and hours label, and the pay rule's hours for one
 * booking (`bookingPayrollHours`). Moved unchanged from web `lib/scheduling/paidHours.ts` so the one Daily Overview
 * builder (`dailyOverviewDay`) can run them on every platform. The web file keeps thin wrappers that pass the open
 * organisation's zone; here a zone is always an argument (never the device's, never a London-only helper).
 */

import { dayKeyInZone, partsInZone } from '../orgTime/zoneTime'
import { zoneOrLondon } from './dayKeys'
import { DEFAULT_PAYROLL_POLICY, type OrgPayrollTimePolicy } from './organizationSettings'
import { payrollHoursResult, type PayrollHoursResult } from './payrollHours'

function minutesFromHourValue(n: number): number | null {
  if (!Number.isFinite(n) || n < 0) return null
  // Whole-day minutes (0–1439). Values like 480 mean 08:00.
  if (n >= 24 && n < 24 * 60) return Math.round(n)
  // Decimal or whole hours (8 or 8.5 → 08:00 / 08:30).
  if (n <= 24) return Math.round(n * 60)
  return null
}

/**
 * Minutes past midnight from a stored clock value ("07:30", "7:30 PM", "0730", 8.5, 480, an ISO time, a Date or a
 * Timestamp). A stored instant is read in `timeZone` (the organisation's; London when none is given). Null when
 * unreadable.
 */
export function bookingClockMinutes(hhmm?: string | number | Date | null, timeZone?: string | null): number | null {
  if (hhmm == null) return null
  if (hhmm instanceof Date && !Number.isNaN(hhmm.getTime())) {
    // Rulebook §1: a stored clock instant is read in the organisation zone, never the browser's.
    const { h, min } = partsInZone(hhmm, zoneOrLondon(timeZone))
    return h * 60 + min
  }
  if (typeof hhmm === 'number' && Number.isFinite(hhmm)) {
    return minutesFromHourValue(hhmm)
  }
  if (typeof hhmm === 'object' && hhmm && 'toDate' in (hhmm as object)) {
    const date = (hhmm as { toDate?: () => Date }).toDate?.()
    if (date) return bookingClockMinutes(date, timeZone)
  }
  const raw = String(hhmm).trim()
  if (!raw) return null
  const iso = raw.match(/T(\d{2}):(\d{2})(?::\d{2})?/)
  if (iso) return Number(iso[1]) * 60 + Number(iso[2])
  const ampm = raw.match(/^(\d{1,2})(?::(\d{2}))?(?::\d{2})?\s*(AM|PM)$/i)
  if (ampm) {
    let hours = Number(ampm[1])
    const minutes = Number(ampm[2] || '0')
    const mer = ampm[3].toUpperCase()
    if (mer === 'AM' && hours === 12) hours = 0
    if (mer === 'PM' && hours !== 12) hours += 12
    return hours * 60 + minutes
  }
  const m = /^(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/.exec(raw)
  if (m) return Number(m[1]) * 60 + Number(m[2])
  const compact = /^(\d{2})(\d{2})$/.exec(raw)
  if (compact) return Number(compact[1]) * 60 + Number(compact[2])
  const numeric = Number(raw)
  if (raw !== '' && Number.isFinite(numeric)) return minutesFromHourValue(numeric)
  return null
}

/** Hours as shown beside a row or a total: at most two decimals, no trailing zeros ("8", "7.5", "7.27"). */
export function formatOverviewHours(hours: number): string {
  const rounded = Math.round(hours * 100) / 100
  if (Math.abs(rounded - Math.trunc(rounded)) < 0.001) return String(Math.trunc(rounded))
  return String(Number(rounded.toFixed(2)))
}

/** A stored slot word read for display: AM, PM, full day, custom hours, evening, or unknown. */
export type BookingShiftKind = 'am' | 'pm' | 'full' | 'custom' | 'evening' | 'unknown'

export function bookingShiftKind(timeSlot?: string | null): BookingShiftKind {
  const slot = String(timeSlot || '')
    .toUpperCase()
    .replace(/_/g, ' ')
    .trim()
  if (slot === 'AM' || slot.includes('MORNING')) return 'am'
  if (slot === 'PM' || slot.includes('AFTERNOON')) return 'pm'
  if (slot.includes('FULL')) return 'full'
  if (slot.includes('CUSTOM')) return 'custom'
  if (slot === 'EVENING' || slot === 'OVERTIME') return 'evening'
  return 'unknown'
}

/** The shift's words ("Morning (AM)", "Full day", "Custom hours" …); an unknown word as stored, without underscores. */
export function bookingShiftLabel(timeSlot?: string | null): string {
  switch (bookingShiftKind(timeSlot)) {
    case 'am':
      return 'Morning (AM)'
    case 'pm':
      return 'Afternoon (PM)'
    case 'full':
      return 'Full day'
    case 'custom':
      return 'Custom hours'
    case 'evening':
      return 'Evening'
    default:
      return String(timeSlot || '').replace(/_/g, ' ').trim() || 'Full day'
  }
}

/** "HH:mm" from minutes past midnight (wrapped into one day). */
export function formatClockFromMinutes(minutes: number): string {
  const wrapped = ((Math.round(minutes) % (24 * 60)) + 24 * 60) % (24 * 60)
  const hours = Math.floor(wrapped / 60)
  const mins = wrapped % 60
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`
}

/** "07:30 - 16:00" from two stored clock values, or null when either is unreadable. */
export function formatClockRange(
  start?: string | number | Date | null,
  end?: string | number | Date | null,
  separator = ' - ',
  timeZone?: string | null
): string | null {
  const startMin = bookingClockMinutes(start, timeZone)
  const endMin = bookingClockMinutes(end, timeZone)
  if (startMin == null || endMin == null) return null
  return `${formatClockFromMinutes(startMin)}${separator}${formatClockFromMinutes(endMin)}`
}

/**
 * `bookingTimesText` in two parts, from the booking's own fields (display only): the shift ("Custom", "Full day",
 * "Custom hours" when no times are stored) and the clock range when custom hours have one, else null.
 */
export function bookingTimesParts(
  input: { timeSlot?: string | null; workStartTime?: string | null; workEndTime?: string | null },
  timeZone?: string | null
): {
  shift: string
  times: string | null
} {
  if (bookingShiftKind(input.timeSlot ?? undefined) === 'custom') {
    const range = formatClockRange(input.workStartTime, input.workEndTime, '–', timeZone)
    return range ? { shift: 'Custom', times: range } : { shift: 'Custom hours', times: null }
  }
  return { shift: bookingShiftLabel(input.timeSlot ?? undefined), times: null }
}

/** Rulebook 1.20.2: a booking row's times — "Custom 07:30–14:00" for custom hours with times, else the slot's name. */
export function bookingTimesText(
  input: { timeSlot?: string | null; workStartTime?: string | null; workEndTime?: string | null },
  timeZone?: string | null
): string {
  const { shift, times } = bookingTimesParts(input, timeZone)
  return times ? `${shift} ${times}` : shift
}

/** A Wednesday: callers that do not know the booking's day get the weekday rule. */
const WEEKDAY_FALLBACK_KEY = '2026-01-07'

export type BookingPayrollHoursInput = {
  timeSlot?: string
  workStartTime?: string
  workEndTime?: string
  isBreakRemoved?: boolean
  otMultiplierOverride?: number | null
  unpaidBreakMinutes?: number
  breakWindowStart?: string
  breakWindowEnd?: string
  standardPaidHours?: number
  standardDayStart?: string
  standardDayEnd?: string
  overtimeMultiplier?: number
  /** Organisation payroll policy; the loose fields above override it when given. */
  policy?: OrgPayrollTimePolicy
  /** The booking's organisation-zone day. Saturday and Sunday use that day's weekend rule. */
  dayKey?: string
  /** A stored booking instant, read as its day in `timeZone` when `dayKey` is not given. */
  date?: Date | string | number
  /** Organisation business zone for `date` and for a clock stored as an instant (rulebook §1). London when none. */
  timeZone?: string | null
}

function clock(value: string | undefined, timeZone?: string | null): string | undefined {
  const minutes = bookingClockMinutes(value, timeZone)
  return minutes == null ? undefined : formatClockFromMinutes(minutes)
}

/** The organisation policy with any loose fields the caller passed laid over it. */
export function bookingPayrollPolicy(input: BookingPayrollHoursInput): OrgPayrollTimePolicy {
  const base: OrgPayrollTimePolicy = {
    ...DEFAULT_PAYROLL_POLICY,
    ...(input.policy ?? {}),
    saturday: input.policy?.saturday ?? DEFAULT_PAYROLL_POLICY.saturday,
    sunday: input.policy?.sunday ?? DEFAULT_PAYROLL_POLICY.sunday,
  }
  return {
    ...base,
    unpaidBreakMinutes: input.unpaidBreakMinutes ?? base.unpaidBreakMinutes,
    breakWindowStart: input.breakWindowStart ?? base.breakWindowStart,
    breakWindowEnd: input.breakWindowEnd ?? base.breakWindowEnd,
    standardPaidHours: input.standardPaidHours ?? base.standardPaidHours,
    standardDayStart: input.standardDayStart ?? base.standardDayStart,
    standardDayEnd: input.standardDayEnd ?? base.standardDayEnd,
    weekdayOutsideStandardMultiplier: input.overtimeMultiplier ?? base.weekdayOutsideStandardMultiplier,
  }
}

function bookingDayKey(input: BookingPayrollHoursInput): string {
  if (input.dayKey != null) return input.dayKey
  if (!input.date) return WEEKDAY_FALLBACK_KEY
  const date = input.date instanceof Date ? input.date : new Date(input.date)
  return dayKeyInZone(date, zoneOrLondon(input.timeZone))
}

/** The rulebook's `payrollHoursResult` for one booking. Every hours figure on a booking row comes from this. */
export function bookingPayrollHours(input: BookingPayrollHoursInput): PayrollHoursResult {
  return payrollHoursResult({
    booking: {
      timeSlot: input.timeSlot,
      workStartTime: clock(input.workStartTime, input.timeZone),
      workEndTime: clock(input.workEndTime, input.timeZone),
      isBreakRemoved: input.isBreakRemoved === true,
      otMultiplierOverride: input.otMultiplierOverride ?? undefined,
    },
    dayKey: bookingDayKey(input),
    policy: bookingPayrollPolicy(input),
  })
}

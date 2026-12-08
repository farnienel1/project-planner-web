/**
 * iOS parity source: Core/TimesheetPayrollPolicy.swift wall-clock + unpaid break
 * Spec: docs/ios-parity/sections/22-daily-overview.md
 *
 * Shared by Daily Overview and job Scheduling so custom hours never fall back
 * to a flat 8h when workStartTime / workEndTime are present.
 *
 * Named slots (AM / PM / full day) always use the slot, never leftover custom
 * clock times — switching the editor to half/full day must not keep showing
 * the previous custom span.
 */

import { payrollLineClockRanges, payrollOutsideClockHours, weekdayPaidHours, type PayrollHoursResult } from '@/lib/canonical'
import {
  bookingClockMinutes,
  bookingPayrollHours as rulebookBookingPayrollHours,
  bookingPayrollPolicy,
  bookingShiftKind,
  bookingShiftLabel,
  bookingTimesParts as rulebookBookingTimesParts,
  formatClockFromMinutes,
  formatClockRange as rulebookFormatClockRange,
  formatOverviewHours,
  type BookingShiftKind,
} from '@/lib/canonical/bookingTimes'
import type { OrgPayrollTimePolicy } from '@/lib/canonical/organizationSettings'
import { dayKey as londonDayKey } from '@/lib/ios-parity/londonTime'
import { organizationZoneOr } from '@/lib/orgTime/activeOrganizationZone'

const FALLBACK_UNPAID_BREAK_MINUTES = 30
const FALLBACK_DAY_START = '07:30'
const FALLBACK_DAY_END = '16:00'
const FALLBACK_OT_MULTIPLIER = 1.5

// Rulebook 1.118.0 (P16): the clock reader, the hours label and the shift words are the rulebook's
// (`lib/canonical/bookingTimes.ts`) so `dailyOverviewDay` runs them on every platform. A stored clock instant is read in
// the open organisation's zone, as before.
export function parseMinutes(hhmm?: string | number | Date | null): number | null {
  return bookingClockMinutes(hhmm, organizationZoneOr())
}

export { formatOverviewHours as formatHoursLabel, bookingShiftKind as namedSlotKind, bookingShiftLabel as namedSlotLabel, formatClockFromMinutes }
export type NamedSlotKind = BookingShiftKind
const namedSlotKind = bookingShiftKind
const namedSlotLabel = bookingShiftLabel
const formatHoursLabel = formatOverviewHours

export type BookingHoursInput = {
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
  /** Booking day. Saturday and Sunday use that day's weekend rule. */
  date?: Date
  dayKey?: string
  /** Organisation business zone for `date` (rulebook §1). Without it the day is read in Europe/London. */
  timeZone?: string
}

/** The organisation policy with any loose fields the caller passed laid over it. */
function policyFrom(input: BookingHoursInput): OrgPayrollTimePolicy {
  return bookingPayrollPolicy(input)
}

/**
 * The rulebook's `payrollHoursResult` for one booking (`bookingPayrollHours`). Every web hours figure comes from this.
 * The booking's day is read in `timeZone` (else the open organisation's), a clock stored as an instant in the open
 * organisation's zone.
 */
export function bookingPayrollHours(input: BookingHoursInput): PayrollHoursResult {
  return rulebookBookingPayrollHours({
    ...input,
    dayKey: input.dayKey ?? (input.date ? londonDayKey(input.date, input.timeZone) : undefined),
    date: undefined,
    timeZone: organizationZoneOr(),
  })
}

/** Paid hours for a booking (`payrollHoursResult.totalPaidHours`): Weekly Report, timesheets and invoices. */
export function estimatedPaidHours(input: BookingHoursInput): number {
  return bookingPayrollHours(input).totalPaidHours
}

/** Hours worked on a booking (`payrollHoursResult.workedHours`, no multiplier): Daily Overview and My Schedule. */
export function estimatedWorkedHours(input: BookingHoursInput): number {
  return bookingPayrollHours(input).workedHours
}

export function formatClockRange(
  start?: string | number | Date | null,
  end?: string | number | Date | null,
  separator = ' - '
): string | null {
  return rulebookFormatClockRange(start, end, separator, organizationZoneOr())
}

export function customHoursRangeLabel(input: {
  timeSlot?: string
  workStartTime?: string
  workEndTime?: string
}): string | null {
  if (namedSlotKind(input.timeSlot) !== 'custom') return null
  return formatClockRange(input.workStartTime, input.workEndTime, '–') || 'Custom hours'
}

function workSpan(start: number, end: number): { start: number; end: number; minutes: number } {
  let minutes = end - start
  if (minutes < 0) minutes += 24 * 60
  return { start, end: start + minutes, minutes }
}

function overlapMinutes(a0: number, a1: number, b0: number, b1: number): number {
  return Math.max(0, Math.min(a1, b1) - Math.max(a0, b0))
}

export function formatOvertimeEquation(rawHours: number, multiplier = FALLBACK_OT_MULTIPLIER): string {
  const equivalent = Math.round(rawHours * multiplier * 100) / 100
  return `${formatHoursLabel(rawHours)} × ${formatHoursLabel(multiplier)} = ${formatHoursLabel(equivalent)}`
}

export type HoursBreakdownLine = {
  kind: 'working' | 'standard' | 'break' | 'overtime-heading' | 'overtime' | 'slot' | 'total'
  label: string
  value: string
}

export type HoursBreakdown = {
  kind: NamedSlotKind
  slotLabel: string
  paidHours: number
  clockPaidHours: number
  totalPaidHours: number
  rangeLabel: string | null
  workingRangeLabel: string | null
  standardRangeLabel: string
  breakHours: number
  overtimeRawHours: number
  overtimeMultiplier: number
  overtimeEquivalentHours: number
  overtimeEquation: string | null
  overtimeSegmentsLabel: string | null
  overtimeLine: string | null
  headline: string
  detail: string
  lines: HoursBreakdownLine[]
}

export function hoursBreakdown(input: BookingHoursInput): HoursBreakdown {
  const policy = policyFrom(input)
  const standard = weekdayPaidHours(policy)
  const paid = bookingPayrollHours(input)
  const multiplier = paid.outsideMultiplier || policy.weekdayOutsideStandardMultiplier || FALLBACK_OT_MULTIPLIER
  const kind = namedSlotKind(input.timeSlot)
  const slotLabel = namedSlotLabel(input.timeSlot)
  // Rulebook 1.20.3: hours at the multiplier as clock hours; a break worked in them comes off after the multiplier
  // (`payrollOutsideClockHours`), so the overtime line is never "6.25h × 2".
  const { outsideClockHours: outsideClock, outsideBreakHours: outsideBreak } = payrollOutsideClockHours(paid)
  const clockPaidHours = Math.round((paid.standardHours + outsideClock - outsideBreak) * 100) / 100
  const rangeLabel = customHoursRangeLabel(input)
  const dayStart = policy.standardDayStart || FALLBACK_DAY_START
  const dayEnd = policy.standardDayEnd || FALLBACK_DAY_END
  const standardWindowLabel = `${dayStart} - ${dayEnd}`
  const rawOt = Math.round(outsideClock * 100) / 100
  const equivalent = Math.round(rawOt * multiplier * 100) / 100
  const overtimeEquation = rawOt > 0 ? formatOvertimeEquation(rawOt, multiplier) : null
  // 1.43.0: the overtime times are the pay rule's own (`payrollLineClockRanges`): a weekend set window and every-hour
  // days included, never a second split of the weekday window here.
  const segmentsLabel = payrollLineClockRanges(paid).overtimeText || null
  const overtimeLine =
    overtimeEquation && segmentsLabel ? `${segmentsLabel} = ${overtimeEquation}` : overtimeEquation

  const named = (nextKind: NamedSlotKind, nextSlot: string, paid: number, detail: string): HoursBreakdown => ({
    kind: nextKind,
    slotLabel: nextSlot,
    paidHours: paid,
    clockPaidHours: paid,
    totalPaidHours: paid,
    rangeLabel: null,
    workingRangeLabel: null,
    standardRangeLabel: standardWindowLabel,
    breakHours: 0,
    overtimeRawHours: 0,
    overtimeMultiplier: multiplier,
    overtimeEquivalentHours: 0,
    overtimeEquation: null,
    overtimeSegmentsLabel: null,
    overtimeLine: null,
    headline: `Total paid hours ${formatHoursLabel(paid)}`,
    detail,
    lines: [
      { kind: 'slot', label: nextSlot, value: `${formatHoursLabel(paid)} paid hours` },
      { kind: 'total', label: 'Total paid hours', value: formatHoursLabel(paid) },
    ],
  })

  if (kind === 'am' || kind === 'pm' || kind === 'evening') {
    return named(kind, slotLabel, clockPaidHours, `${slotLabel} = ${formatHoursLabel(clockPaidHours)} paid hours`)
  }
  if (kind === 'full' || (kind === 'unknown' && !input.workStartTime && !input.workEndTime)) {
    const nextKind = kind === 'unknown' ? 'full' : kind
    const nextSlot = kind === 'unknown' ? 'Full day' : slotLabel
    return named(nextKind, nextSlot, clockPaidHours, `Full day = ${formatHoursLabel(standard)} paid hours`)
  }

  const start = parseMinutes(input.workStartTime)
  const end = parseMinutes(input.workEndTime)
  const workingRangeLabel = formatClockRange(input.workStartTime, input.workEndTime) || rangeLabel
  const windowStart = parseMinutes(dayStart) ?? 7 * 60 + 30
  const windowEnd = parseMinutes(dayEnd) ?? 16 * 60
  let standardRangeLabel = standardWindowLabel
  let breakHours = 0
  let standardPaid = standard
  if (start != null && end != null && end !== start) {
    const span = workSpan(start, end)
    const standardOverlap = overlapMinutes(span.start, span.end, windowStart, windowEnd)
    if (standardOverlap > 0) {
      standardRangeLabel = `${formatClockFromMinutes(Math.max(span.start, windowStart))} - ${formatClockFromMinutes(Math.min(span.end, windowEnd))}`
    }
  }
  // Rulebook 1.19.0: the break shown is the one pay takes off (`payrollHoursResult.unpaidBreakHours`) — on a weekend day
  // only when that day's break is unpaid; never a second break calculation here.
  // 1.20.0: to the minute (a 45-minute break is 0.75h, never 0.8h).
  breakHours = Math.round((paid.unpaidBreakHours || 0) * 100) / 100
  standardPaid = Math.round(paid.standardHours * 100) / 100

  const totalPaidHours = Math.round(paid.totalPaidHours * 100) / 100
  const lines: HoursBreakdownLine[] = []
  if (workingRangeLabel && workingRangeLabel !== 'Custom hours') {
    lines.push({ kind: 'working', label: 'Working hours', value: workingRangeLabel })
  } else {
    lines.push({ kind: 'working', label: 'Working hours', value: slotLabel })
  }
  lines.push({ kind: 'standard', label: 'Normal working hours', value: standardRangeLabel })
  if (input.isBreakRemoved) {
    lines.push({ kind: 'break', label: 'Break', value: 'unpaid break removed' })
  } else if (breakHours > 0) {
    // 1.19.0: the break pay took off that day (a weekend day's own length), never assumed from the weekday setting.
    const breakMins = Math.round((paid.unpaidBreakHours || 0) * 60) || (policy.unpaidBreakMinutes ?? FALLBACK_UNPAID_BREAK_MINUTES)
    lines.push({
      kind: 'break',
      label: `Minus ${breakMins} minute break`,
      value: `-${formatHoursLabel(breakHours)}`,
    })
  }
  if (overtimeLine) {
    lines.push({ kind: 'overtime-heading', label: 'Overtime', value: '' })
    lines.push({ kind: 'overtime', label: 'Overtime', value: overtimeLine })
  }
  lines.push({ kind: 'total', label: 'Total paid hours', value: formatHoursLabel(totalPaidHours) })

  const range = workingRangeLabel || rangeLabel || slotLabel
  return {
    kind,
    slotLabel,
    paidHours: clockPaidHours,
    clockPaidHours,
    totalPaidHours,
    rangeLabel: range,
    workingRangeLabel,
    standardRangeLabel,
    breakHours,
    overtimeRawHours: rawOt,
    overtimeMultiplier: multiplier,
    overtimeEquivalentHours: equivalent,
    overtimeEquation,
    overtimeSegmentsLabel: segmentsLabel,
    overtimeLine,
    headline: `Total paid hours ${formatHoursLabel(totalPaidHours)}`,
    detail: overtimeLine ? overtimeLine : `${range}${breakHours > 0 ? ` · break -${formatHoursLabel(breakHours)}` : ''}`,
    lines,
  }
}

/**
 * `bookingTimesText` in two parts, from the booking's own fields (display only): the shift ("Custom", "Full day",
 * "Custom hours" when no times are stored) and the clock range when custom hours have one, else null.
 */
export function bookingTimesParts(input: { timeSlot?: string | null; workStartTime?: string | null; workEndTime?: string | null }): {
  shift: string
  times: string | null
} {
  return rulebookBookingTimesParts(input, organizationZoneOr())
}

/** Rulebook 1.20.2: a booking row's times — "Custom 07:30–14:00" for custom hours with times, else the slot's name. */
export function bookingTimesText(input: { timeSlot?: string | null; workStartTime?: string | null; workEndTime?: string | null }): string {
  const { shift, times } = bookingTimesParts(input)
  return times ? `${shift} ${times}` : shift
}

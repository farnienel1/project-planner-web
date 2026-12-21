/**
 * iOS parity: Core/TimesheetPayrollCollector.swift
 */
import type { PayrollTimePolicyScheduledChange, PayrollTimePolicyState } from '@/lib/canonical'
import type { Booking, Operative, Project, User } from '@/types'
import type { ManagerSiteBooking } from '@/lib/scheduling/managerSiteBookingUtils'
import { DEFAULT_PAYROLL_POLICY, type MyScheduleOptions, type OrgPayrollTimePolicy } from '@/lib/settings/organizationSettings'
import { formatMoney, timesheetLineClockText } from '@/lib/canonical'
import {
  TIMESHEET_OVERTIME_LINE_MIN_HOURS,
  timesheetPayrollLinesOrThrow,
  type TimesheetPayrollBooking,
  type TimesheetPayrollLine,
  type TimesheetPayrollManagerBooking,
  type TimesheetPayrollOperative,
  type TimesheetPayrollPerson,
  type TimesheetPayrollLinesInput,
} from '@/lib/canonical/timesheetPayrollLines'
import { emptyDayRateHistory, type OperativeDayRateHistoryCollection } from '@/lib/timesheets/dayRateHistoryStorage'
import type { PayrollRateBasis } from '@/lib/timesheets/payrollRateResolver'
import { isClockSpanLabel, orgDayHours, payLineDisplay, quantityText } from '@/lib/timesheets/payBasis'
import { dayKey } from '@/lib/ios-parity/londonTime'
import { organizationZoneOr } from '@/lib/orgTime/activeOrganizationZone'

export type { PayrollRateBasis }

export type TimesheetPayrollLineItem = {
  id: string
  date: Date
  jobNumber: string
  projectName: string
  details: string
  paidHours: number
  payrollBasis: PayrollRateBasis
  dayRate: number
  hourlyRate?: number | null
  /**
   * What a day rate is divided by on this line (rulebook 1.49.0 `payrollDayRateHours`): the weekday paid day in effect
   * that day, or on a set-window Saturday or Sunday's standard line that day's "counts as" hours (a full window = 1 day).
   */
  standardDayHours: number
  otMultiplier?: number | null
  /**
   * Rulebook 1.20.3 (display only, never stored): an overtime line's clock hours at the multiplier and the unpaid
   * break taken off them as plain hours (`payrollMultipliedHours`). `paidHours` / `amount` are unchanged.
   */
  otClockHours?: number
  otBreakHours?: number
  /** Rulebook 1.67.0 (display only, never stored): an overtime line's own day or hourly rate, before the multiplier. */
  otBaseRate?: number
  /**
   * Rulebook 1.22.0 (`timesheetTotals`), on a booking's standard line only: the booking's weighted paid hours
   * (`payrollHoursResult.totalPaidHours`) and its overtime clock hours, so the sheet's Hours and Overtime figures are
   * the rulebook's sum of its lines.
   */
  bookingPaidHours?: number
  bookingOvertimeHours?: number
  amount: number
  isPayeDay: boolean
  isOvertimeLine: boolean
  hasRate: boolean
  /** The booking (operative or manager) this line comes from. */
  bookingId?: string
  /**
   * Rulebook 1.43.0 (display only, never stored): the booking's own clock times and break toggle. `details` now shows
   * only this line's part (`payrollLineClockRanges`), so Edit hours reads the whole booking from these when the live
   * booking is not loaded.
   */
  bookingStartTime?: string
  bookingEndTime?: string
  bookingBreakRemoved?: boolean
  /**
   * Rulebook 1.46.0 (never stored): the booking's own overtime rate (`otMultiplierOverride`), so Edit hours re-prices
   * the booking at it (`revisedPayrollLineAmounts`). Missing = the organisation's rate.
   */
  bookingOtMultiplierOverride?: number | null
  /**
   * Rulebook 1.46.0 (never stored on the line): the booking as it is now (`overtimeBookingFingerprint`), on both lines
   * of a booking. Edit hours stores it on its review (`reviewedBookingFingerprint`); once the booking changes the
   * review is stale (`payrollLineReview`), so a changed booking is never paid twice.
   */
  bookingFingerprint?: string
  /** Rulebook 1.46.0 (never stored): whether this line's booking has its own overtime line on the sheet. */
  bookingHasOvertimeLine?: boolean
  /** Rulebook 1.46.0 (never stored): the booking's collection, so a labour and a manager site booking never group. */
  bookingCollection?: string
  /**
   * Rulebook 1.54.0 (review of #337, never stored): a manager site booking at Office, Working from home, Site survey or
   * a custom place — paid from 1.54.0 whatever Schedule options say, but before 1.54.0 left off when that option was
   * switched off, so it never triggers or enters the repair of an already-signed snapshot (`timesheetSnapshotNeedsRebuild`).
   */
  scheduleOptionPlace?: boolean
  /** Rulebook 1.43.0 (rebuild check only, never stored): when the line's booking was created and last written. */
  bookingCreatedAt?: Date
  bookingUpdatedAt?: Date
  dayKey?: string
  /**
   * `overlappingBookingIds`: this booking overlaps another on the same day. Every booking is
   * still paid; the line is shown amber so the person and their manager can check it.
   */
  isOverlapping?: boolean
}

/** Rulebook: overtime a booking needs before it gets its own overtime line (moved to `lib/canonical`, 1.136.0). */
export { TIMESHEET_OVERTIME_LINE_MIN_HOURS }

export type TimesheetPayrollSummary = {
  totalHours: number
  overtimeHours: number
  shiftCount: number
  baseAmount: number
  overtimeAmount: number
  lineItems: TimesheetPayrollLineItem[]
  workAmount: number
}

export function timesheetRateAnnotation(line: TimesheetPayrollLineItem, currencyCode?: string): string {
  if (line.isPayeDay) return 'PAYE'
  if (!line.hasRate) return 'rate not set'
  if (line.payrollBasis === 'hourly') return `${formatMoney(line.hourlyRate ?? 0, currencyCode)}/hr`
  return `${formatMoney(line.dayRate, currencyCode)}/day`
}

export function timesheetHoursRateLine(line: TimesheetPayrollLineItem, currencyCode?: string): string {
  // 1.44.0: every line carries the paid day in effect on its own day (`weekdayPaidHours`, set by the collector).
  const standard = orgDayHours(line.standardDayHours)
  if (line.isPayeDay) return `${quantityText(line.paidHours, 'hours')} = ${formatMoney(0, currencyCode)}`
  const hourly = line.payrollBasis === 'hourly'
  const rate = !line.hasRate ? null : hourly ? (line.hourlyRate ?? 0) : line.dayRate
  return payLineDisplay({
    payBasis: hourly ? 'hourly' : 'day',
    paidHours: line.paidHours,
    standardDayHours: standard,
    rate,
    pay: line.amount,
    isOvertime: line.isOvertimeLine,
    otMultiplier: line.otMultiplier ?? null,
    currencyCode,
    clockHours: line.otClockHours ?? null,
    breakHours: line.otBreakHours ?? null,
    baseRate: line.otBaseRate ?? null,
  }).equation
}

/** Clock span may sit beside the equation. A slot name such as FULL DAY is not the quantity. */
export function timesheetLabourDetails(line: TimesheetPayrollLineItem, currencyCode?: string): string {
  const equation = timesheetHoursRateLine(line, currencyCode)
  // 1.43.0: only the clock part of the details (`timesheetLineClockText`), so the multiplied text is not shown twice.
  const clock = timesheetLineClockText(line.details)
  if (isClockSpanLabel(clock)) return `${clock} · ${equation}`
  return equation
}

/**
 * Rulebook 1.136.0 (P232): a thin wrapper over the rulebook's `timesheetPayrollLines` — the collector moved into
 * `lib/canonical/timesheetPayrollLines.ts` unchanged. Web keeps its input and output shapes (Dates on the lines).
 */
export type CollectTimesheetPayrollInput = {
  user: User
  bookings: Booking[]
  managerSiteBookings: ManagerSiteBooking[]
  operatives: Operative[]
  projects: Project[]
  smallWorks: Project[]
  periodStart: Date
  periodEnd: Date
  payrollPolicy: OrgPayrollTimePolicy
  payrollPolicyPrior?: OrgPayrollTimePolicy | null
  payrollPolicyEffectiveFrom?: string | null
  /** A pending working-hours change; counts from its effectiveFrom day (`effectivePayrollTimePolicy`). */
  payrollPolicyScheduled?: PayrollTimePolicyScheduledChange | null
  /** Rulebook 1.19.0: the organisation's whole working-hours state; each day priced under the policy in effect on it. */
  payrollPolicyState?: PayrollTimePolicyState | null
  timeZone?: string
  history?: OperativeDayRateHistoryCollection
  /** Rulebook 1.54.0: no longer read (switched-off schedule places are paid). Kept so callers and memo keys need not change. */
  scheduleOptions?: MyScheduleOptions
  aliasUserIds?: string[]
}

/** Web's collector input in the rulebook's plain shape (`timesheetPayrollLines`). The zone: given, else the open organisation's. */
export function rulebookPayrollLinesInput({
  user,
  bookings,
  managerSiteBookings,
  operatives,
  projects,
  smallWorks,
  periodStart,
  periodEnd,
  payrollPolicy,
  payrollPolicyPrior = null,
  payrollPolicyEffectiveFrom = null,
  payrollPolicyScheduled = null,
  payrollPolicyState = null,
  timeZone,
  history = emptyDayRateHistory(),
  aliasUserIds = [],
}: CollectTimesheetPayrollInput): TimesheetPayrollLinesInput {
  const zone = timeZone || organizationZoneOr()
  const policyState: PayrollTimePolicyState = payrollPolicyState ?? {
    current: payrollPolicy || DEFAULT_PAYROLL_POLICY,
    prior: payrollPolicyPrior,
    effectiveFrom: payrollPolicyEffectiveFrom,
    scheduled: payrollPolicyScheduled,
  }
  return {
    person: user as unknown as TimesheetPayrollPerson,
    aliasUserIds,
    bookings: bookings as unknown as TimesheetPayrollBooking[],
    managerSiteBookings: managerSiteBookings as unknown as TimesheetPayrollManagerBooking[],
    operatives: operatives as unknown as TimesheetPayrollOperative[],
    jobs: [...projects, ...smallWorks],
    payRateHistory: [...Object.values(history.byUserId).flat(), ...Object.values(history.byOperativeId).flat()],
    policyState,
    period: { startDayKey: dayKey(periodStart, zone), endDayKey: dayKey(periodEnd, zone) },
    timeZone: zone,
  }
}

/**
 * Rulebook 1.136.0 (P232): a thin wrapper over the rulebook's `timesheetPayrollLines` — the collector moved into
 * `lib/canonical/timesheetPayrollLines.ts` unchanged. Web keeps its input and output shapes (Dates on the lines).
 */
export function collectTimesheetPayroll(input: CollectTimesheetPayrollInput): TimesheetPayrollSummary {
  // Throws `TimesheetPayrollLinesError` with the original error as `cause`, so error reports point at the real failure.
  const result = timesheetPayrollLinesOrThrow(rulebookPayrollLinesInput(input))
  const lineItems: TimesheetPayrollLineItem[] = result.lines.map((line) => timesheetLineItemFromRulebook(line))
  return {
    totalHours: result.totalHours,
    overtimeHours: result.overtimeHours,
    shiftCount: result.shiftCount,
    baseAmount: result.baseAmount,
    overtimeAmount: result.overtimeAmount,
    lineItems,
    workAmount: result.baseAmount + result.overtimeAmount,
  }
}

/** A rulebook line in web's line-item shape (Dates for the stored instants; the place kind left off). */
export function timesheetLineItemFromRulebook(line: TimesheetPayrollLine): TimesheetPayrollLineItem {
  const { dateMs, bookingCreatedAtMs, bookingUpdatedAtMs, locationType: _locationType, ...rest } = line
  void _locationType
  return {
    ...rest,
    date: new Date(dateMs),
    ...(bookingCreatedAtMs != null ? { bookingCreatedAt: new Date(bookingCreatedAtMs) } : {}),
    ...(bookingUpdatedAtMs != null ? { bookingUpdatedAt: new Date(bookingUpdatedAtMs) } : {}),
  }
}

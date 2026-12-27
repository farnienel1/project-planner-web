/**
 * Booking hours for timesheets, the weekly report, and active users. Every
 * figure is the rulebook's `payrollHoursResult` (`lib/canonical/payrollHours.ts`),
 * the same calculation iOS runs: standard-window hours, hours outside it, the
 * multiplier, and the weighted total.
 */
import type { OrgPayrollTimePolicy } from '@/lib/settings/organizationSettings'
import { DEFAULT_PAYROLL_POLICY } from '@/lib/settings/organizationSettings'
import { payrollMultipliedHours, payrollOutsideMultiplier, type PayrollHoursResult } from '@/lib/canonical'
import { londonIsoWeekday } from '@/lib/ios-parity/londonTime'
import { bookingPayrollHours } from '@/lib/scheduling/paidHours'

/** Rulebook 1.136.0 (P232): the line text and hours wording moved into `lib/canonical/timesheetPayrollLines.ts`. */
export { timesheetScheduleLabel as scheduleLabel, formatTimesheetHours } from '@/lib/canonical/timesheetPayrollLines'

/** The full rulebook result for one booking on its day. */
export function bookingHoursOnDay(
  date: Date | undefined,
  timeSlot: string,
  workStartTime: string | undefined,
  workEndTime: string | undefined,
  payrollPolicy: OrgPayrollTimePolicy = DEFAULT_PAYROLL_POLICY,
  isBreakRemoved?: boolean,
  otMultiplierOverride?: number | null,
  timeZone?: string
): PayrollHoursResult {
  return bookingPayrollHours({
    timeSlot,
    workStartTime,
    workEndTime,
    isBreakRemoved,
    otMultiplierOverride,
    policy: payrollPolicy,
    date,
    timeZone,
  })
}

/** Weighted paid hours (`totalPaidHours`). Pass the booking date so weekends use their own rule. */
export function paidBookedHours(
  timeSlot: string,
  workStartTime: string | undefined,
  workEndTime: string | undefined,
  payrollPolicy: OrgPayrollTimePolicy = DEFAULT_PAYROLL_POLICY,
  isBreakRemoved?: boolean,
  date?: Date,
  otMultiplierOverride?: number | null
): number {
  return bookingHoursOnDay(date, timeSlot, workStartTime, workEndTime, payrollPolicy, isBreakRemoved, otMultiplierOverride).totalPaidHours
}

/**
 * Clock hours at the multiplier, before it (display only). 1.20.3: with an unpaid break worked in them, the clock
 * hours (`payrollMultipliedHours`), never the back-calculated base; `overtimeHoursText` gives the full text.
 */
export function overtimeHoursBeyondPaidStandard(
  date: Date,
  timeSlot: string,
  workStartTime: string | undefined,
  workEndTime: string | undefined,
  payrollPolicy: OrgPayrollTimePolicy = DEFAULT_PAYROLL_POLICY,
  isBreakRemoved?: boolean,
  otMultiplierOverride?: number | null
): number {
  const result = bookingHoursOnDay(date, timeSlot, workStartTime, workEndTime, payrollPolicy, isBreakRemoved, otMultiplierOverride)
  return payrollMultipliedHours(result)?.clockHours ?? result.outsideHours
}

/** 1.20.3: "6.5h × 2 − 0.5h break = 12.5h" (`multipliedHoursText`) when an unpaid break comes off overtime; else null. */
export function overtimeHoursText(
  date: Date,
  timeSlot: string,
  workStartTime: string | undefined,
  workEndTime: string | undefined,
  payrollPolicy: OrgPayrollTimePolicy = DEFAULT_PAYROLL_POLICY,
  isBreakRemoved?: boolean,
  otMultiplierOverride?: number | null
): string | null {
  const multiplied = payrollMultipliedHours(
    bookingHoursOnDay(date, timeSlot, workStartTime, workEndTime, payrollPolicy, isBreakRemoved, otMultiplierOverride)
  )
  return multiplied && multiplied.breakHours > 0 ? multiplied.text : null
}

/** Multiplier for outside hours on that day (`payrollOutsideMultiplier`). */
export function weekdayOtMultiplier(date: Date, payrollPolicy: OrgPayrollTimePolicy): number {
  return payrollOutsideMultiplier({}, londonIsoWeekday(date), payrollPolicy)
}

/**
 * The overtime rate the hours on a timesheet's Edit Hours are shown at: the one typed, else the booking's own (which
 * Save keeps), else null for the organisation's. The amount beside them is priced the same way.
 */
export function shownOvertimeRate(line: { bookingOtMultiplierOverride?: number | null }, typed: number | null): number | null {
  return typed ?? line.bookingOtMultiplierOverride ?? null
}

import type { User } from '@/types'
import { canSelfBookAnnualLeave } from '@/lib/canonical'
import { rulebookPerson, rulebookRoster } from '@/lib/staff/rulebookPeople'
import { dayKeyInZone } from '@/lib/orgTime/zoneTime'
import { isOrganizationWeekendCalendarDate } from '@/lib/orgTime/organizationWeek'
import { organizationZoneOr } from '@/lib/orgTime/activeOrganizationZone'

export const DEFAULT_ANNUAL_LEAVE_DAYS = 25

export function annualLeaveAllowance(daysPerYear: number | null | undefined): number {
  if (daysPerYear == null || !Number.isFinite(Number(daysPerYear))) return DEFAULT_ANNUAL_LEAVE_DAYS
  return Number(daysPerYear)
}

/**
 * The status of the person's own leave booking: approved only when they self-book
 * (`canSelfBookAnnualLeave(user, roster)`: the annualLeaveSelfBook permission outside operative mode, or the Super
 * Admin; rulebook 1.28.0). Everyone else sends a pending request
 * (`leaveApproverIds`). Booking someone else's leave is `leaveSaveStatus`.
 */
export function leaveSubmitStatus(user: User, users: ReadonlyArray<User> = []): 'pending' | 'approved' {
  return canSelfBookAnnualLeave(rulebookPerson(user, users), rulebookRoster(users)) ? 'approved' : 'pending'
}

/**
 * `day` is the tapped cell (midnight on the computer), so it is its own calendar date, never that instant read in the
 * company's zone: on a Madrid computer for a London company that made Monday a Sunday and let Saturday through.
 */
export function leaveDayBlockedReason(day: Date, isBankHoliday: boolean, timeZone?: string): string | null {
  if (isOrganizationWeekendCalendarDate(day, timeZone) || isBankHoliday) {
    return 'Saturday, Sunday, and bank holidays are not taken from the allowance.'
  }
  return null
}

/** Each calendar day counts once, capped at 1. */
export function leaveDayCount(days: Date[], timeZone?: string): number {
  const keys = new Set(days.map((day) => dayKeyInZone(day, organizationZoneOr(timeZone))))
  return keys.size
}

export function leaveExceedsBalance(requestedDays: number, remainingDays: number): boolean {
  return requestedDays > remainingDays
}

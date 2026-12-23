/**
 * Rulebook 1.143.0 §5, §7 (P236): the `unbookedLabourRows` input built from the records an app holds, moved unchanged
 * from web `lib/warnings/unbookedLabourWarnings.ts`. Warnings, Book labour and the weekly report build it here, so they
 * give the rule the same people, bookings, leave and settings.
 */

import { holidayRecordLabourInput, labourPersonFromUser, labourRosterOperative, type OverviewHolidayDates } from './dailyOverviewPeople'
import { DEFAULT_PAYROLL_POLICY, weekdayPaidHours, type OrgPayrollTimePolicy, type OrgWarningDetectionSettings } from './organizationSettings'
import type { PayrollTimePolicyState } from './payrollPolicySchedule'
import type { WarningScope } from './staffAccess'
import { bookingOccupiesDay, type UnbookedLabourInput } from './warningRows'
import { dayKeyInZone } from '../orgTime/zoneTime'

type RecordInstant = Date | number | string

export type UnbookedRecordsInput = {
  /** Labour bookings (`parseBookingDocument`); `date` a Date, epoch ms or ISO-8601. */
  bookings: ReadonlyArray<{
    operativeId: string
    date: RecordInstant
    status?: string | null
    timeSlot?: string | null
    workStartTime?: string | null
    workEndTime?: string | null
  }>
  managerSiteBookings?: ReadonlyArray<{
    userId: string
    date: RecordInstant
    timeSlot?: string | null
    workStartTime?: string | null
    workEndTime?: string | null
  }>
  operatives: ReadonlyArray<unknown>
  users: ReadonlyArray<unknown>
  holidays: ReadonlyArray<OverviewHolidayDates & { id: string; userId?: string | null; operativeId?: string | null; timeSlot?: unknown; status?: unknown }>
  warningDetection: Pick<
    OrgWarningDetectionSettings,
    'includeWeekendsForUnbookedLabour' | 'excludedUserIdsFromUnbookedWarnings' | 'weekendCoverage'
  >
  payrollPolicy?: OrgPayrollTimePolicy | null
  payrollPolicyState?: PayrollTimePolicyState | null
  /** Bookings outside these organisation days (inclusive) are left out. */
  startDayKey: string
  endDayKey: string
  timeZone: string
  scope?: WarningScope | null
  userIdAliases?: Readonly<Record<string, string>> | null
  /** 1.120.0 §5: the region's bank holidays (day keys); nobody is unbooked on one. Missing → none. */
  bankHolidayDayKeys?: readonly string[] | null
}

export function unbookedLabourInputFromRecords(input: UnbookedRecordsInput): UnbookedLabourInput {
  const { timeZone, startDayKey, endDayKey, warningDetection } = input
  const payrollPolicy = input.payrollPolicy ?? DEFAULT_PAYROLL_POLICY
  const keyOf = (date: RecordInstant) => dayKeyInZone(date instanceof Date ? date : new Date(date), timeZone)
  const inWindow = (date: RecordInstant) => {
    const key = keyOf(date)
    return key >= startDayKey && key <= endDayKey
  }
  return {
    startDayKey,
    endDayKey,
    scope: input.scope,
    timeZone,
    includeWeekends: warningDetection.includeWeekendsForUnbookedLabour,
    excludedUserIds: warningDetection.excludedUserIdsFromUnbookedWarnings,
    bankHolidayDayKeys: input.bankHolidayDayKeys ?? null,
    standardPaidHours: weekdayPaidHours(payrollPolicy),
    standardDayStart: payrollPolicy.standardDayStart,
    standardDayEnd: payrollPolicy.standardDayEnd,
    breakWindowStart: payrollPolicy.breakWindowStart,
    breakWindowEnd: payrollPolicy.breakWindowEnd,
    // 1.19.0 (`unbookedLabourRows` payrollPolicy): each day read under the policy in effect on it, never today's.
    payrollPolicy: input.payrollPolicyState ?? payrollPolicy,
    // 1.19.0 §5: each weekend day's toggle and "Hours to cover" window.
    weekendCoverage: warningDetection.weekendCoverage ?? null,
    people: input.users.map((user) => labourPersonFromUser(user as never, input.userIdAliases)),
    operatives: input.operatives.map((row) => labourRosterOperative(row as never)),
    bookings: [
      ...input.bookings
        .filter((booking) => bookingOccupiesDay(booking.status) && Boolean(booking.operativeId) && inWindow(booking.date))
        .map((booking) => ({
          personId: booking.operativeId,
          dayKey: keyOf(booking.date),
          kind: 'operative' as const,
          timeSlot: booking.timeSlot as string,
          workStart: booking.workStartTime as string | undefined,
          workEnd: booking.workEndTime as string | undefined,
        })),
      ...(input.managerSiteBookings ?? [])
        .filter((booking) => Boolean(booking.userId) && inWindow(booking.date))
        .map((booking) => ({
          personId: booking.userId,
          dayKey: keyOf(booking.date),
          kind: 'manager' as const,
          timeSlot: booking.timeSlot as string,
          workStart: booking.workStartTime as string | undefined,
          workEnd: booking.workEndTime as string | undefined,
        })),
    ],
    // Parsed day keys from `parseHolidayDocument` (rulebook §9), never recomputed here.
    holidays: input.holidays.map((holiday) => holidayRecordLabourInput(holiday, timeZone)),
  }
}

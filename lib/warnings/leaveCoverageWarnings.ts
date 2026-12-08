/**
 * Annual leave against bookings, for one organisation.
 * The rule lives in lib/canonical/leaveCoverage.ts. This file maps app types in and out.
 */

import type { Booking, HolidayBooking, Operative, Project, User } from '@/types'
import type { ManagerSiteBooking } from '@/lib/scheduling/managerSiteBookingUtils'
import type { OrgPayrollTimePolicy, OrgWarningDetectionSettings } from '@/lib/settings/organizationSettings'
import { DEFAULT_PAYROLL_POLICY } from '@/lib/settings/organizationSettings'
import { leaveCoverageRowsForDays, leavePeopleFrom, type LeaveCoverageRow } from '@/lib/canonical'
import { dateFromDayKey, dayKey } from '@/lib/ios-parity/londonTime'
import { computeWarningCoverageWindow } from '@/lib/warnings/warningLookahead'
import { normalizeDocumentId } from '@/lib/canonical'
import { holidayBookingLabourInput } from '@/lib/annualLeave/holidayDayKeys'

export type LeaveCoverageWarning = LeaveCoverageRow & {
  date: Date
}

// Rulebook 1.118.0 (P16): `leavePeopleFrom` moved into the rulebook (`lib/canonical/dailyOverviewPeople.ts`).
export { leavePeopleFrom }

export type LeaveCoverageStoresInput = {
  bookings: Booking[]
  managerSiteBookings?: ManagerSiteBooking[]
  operatives: Operative[]
  users: User[]
  projects: Project[]
  holidays: HolidayBooking[]
  includeWeekends: boolean
  excludedUserIds?: readonly string[] | null
  payrollPolicy?: OrgPayrollTimePolicy
  /** Rulebook 1.23.0: the whole working-hours state, so each day uses the rules in effect on it. */
  payrollPolicyState?: import('@/lib/canonical').PayrollTimePolicyState | null
  /** First and last organisation-zone day keys to scan, inclusive. */
  startDayKey: string
  endDayKey: string
  timeZone?: string
  /** Folded same-email `users` id → the id the roster kept (rulebook 1.53.0: leave under either id counts). */
  userIdAliases?: Readonly<Record<string, string>> | null
  /** Rulebook 1.120.0 §5: the region's bank holidays (day keys); nobody is unbooked on one. Missing → none. */
  bankHolidayDayKeys?: readonly string[] | null
}

/**
 * `leaveCoverageRows` (rulebook §5 / §9) for a range of organisation days, from the app's stores. Shared by the
 * Warnings scan (its coverage window), Book labour and Daily Overview (one day), so all three list the same rows.
 */
export function leaveCoverageWarningsForDays(input: LeaveCoverageStoresInput): LeaveCoverageWarning[] {
  const { timeZone } = input
  // Rulebook 1.118.0 (P16): the rule is the rulebook's `leaveCoverageRowsForDays`; here each booking only gets its
  // organisation-zone day key and each leave record its parsed day keys (`holidayBookingLabourInput`).
  const rows = leaveCoverageRowsForDays({
    bookings: input.bookings.map((booking) => ({ ...booking, dayKey: storedDayKey(booking.date, timeZone) })),
    managerSiteBookings: (input.managerSiteBookings || []).map((booking) => ({ ...booking, dayKey: storedDayKey(booking.date, timeZone) })),
    operatives: input.operatives,
    users: input.users,
    projects: input.projects,
    leave: input.holidays.map((holiday) => holidayBookingLabourInput(holiday, timeZone)),
    includeWeekends: input.includeWeekends,
    excludedUserIds: input.excludedUserIds,
    payrollPolicy: input.payrollPolicy,
    payrollPolicyState: input.payrollPolicyState,
    startDayKey: input.startDayKey,
    endDayKey: input.endDayKey,
    timeZone,
    userIdAliases: input.userIdAliases ?? null,
    bankHolidayDayKeys: input.bankHolidayDayKeys ?? null,
  })
  return rows.map((row) => ({ ...row, date: dateFromDayKey(row.dayKey, timeZone) }))
}

/** A booking's organisation-zone day key; '' for a date that cannot be read (that booking is on no day). */
function storedDayKey(date: Date, timeZone?: string): string {
  return date instanceof Date && !Number.isNaN(date.getTime()) ? dayKey(date, timeZone) : ''
}

export function computeLeaveCoverageWarnings({
  bookings,
  managerSiteBookings = [],
  operatives,
  users,
  projects,
  holidays,
  warningDetection,
  invoicing,
  payrollPolicy = DEFAULT_PAYROLL_POLICY,
  payrollPolicyState = null,
  referenceDate = new Date(),
  timeZone,
  userIdAliases = null,
  bankHolidayDayKeys = null,
}: {
  bookings: Booking[]
  managerSiteBookings?: ManagerSiteBooking[]
  operatives: Operative[]
  users: User[]
  projects: Project[]
  holidays: HolidayBooking[]
  warningDetection: OrgWarningDetectionSettings
  invoicing?: import('@/lib/settings/organizationSettings').OrgInvoicingSettings
  payrollPolicy?: OrgPayrollTimePolicy
  /** Rulebook 1.23.0: the whole working-hours state, so each day of the window uses the rules in effect on it. */
  payrollPolicyState?: import('@/lib/canonical').PayrollTimePolicyState | null
  referenceDate?: Date
  timeZone?: string
  /** Folded same-email `users` id → the id the roster kept (rulebook 1.53.0: leave under either id counts). */
  userIdAliases?: Readonly<Record<string, string>> | null
  /** Rulebook 1.120.0 §5: the region's bank holidays (day keys); nobody is unbooked on one. Missing → none. */
  bankHolidayDayKeys?: readonly string[] | null
}): LeaveCoverageWarning[] {
  const window = computeWarningCoverageWindow(referenceDate, warningDetection, invoicing, timeZone)
  return leaveCoverageWarningsForDays({
    bookings,
    managerSiteBookings,
    operatives,
    users,
    projects,
    holidays,
    includeWeekends: warningDetection.includeWeekendsForUnbookedLabour,
    excludedUserIds: warningDetection.excludedUserIdsFromUnbookedWarnings,
    payrollPolicy,
    payrollPolicyState,
    startDayKey: window.startDayKey,
    endDayKey: window.endDayKey,
    timeZone,
    userIdAliases,
    bankHolidayDayKeys,
  })
}

/**
 * Where a leave warning's "Annual leave" button goes: the viewer's own leave (My leave) when the row is about them,
 * else that person on the Team tab (`?tab=team&person=`, the page matches every id they go by).
 */
export function leaveWarningAnnualLeaveHref(
  row: Pick<LeaveCoverageRow, 'userId' | 'operativeId' | 'personKey'>,
  viewer: { id: string; formerUserIds?: string[] | null; sameEmailUserIds?: string[] | null } | null | undefined
): string {
  const personId = row.userId || row.operativeId || row.personKey || ''
  if (!personId) return '/dashboard/annual-leave'
  const viewerIds = new Set(
    [viewer?.id, ...(viewer?.formerUserIds ?? []), ...(viewer?.sameEmailUserIds ?? [])]
      .map((id) => normalizeDocumentId(id ?? ''))
      .filter(Boolean)
  )
  if (viewerIds.has(normalizeDocumentId(personId))) return '/dashboard/annual-leave'
  return `/dashboard/annual-leave?tab=team&person=${encodeURIComponent(personId)}`
}

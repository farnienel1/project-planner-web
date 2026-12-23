import type { OrgPayrollTimePolicy, OrgWarningDetectionSettings } from '@/lib/settings/organizationSettings'
import { DEFAULT_PAYROLL_POLICY } from '@/lib/settings/organizationSettings'
import type { UnbookedLabourInput, WarningScope } from '@/lib/canonical'
import { labourPersonFromUser, labourRosterOperative, unbookedLabourInputFromRecords, unbookedLabourRows } from '@/lib/canonical'
import { organizationZoneOr } from '@/lib/orgTime/activeOrganizationZone'
import type { Booking, HolidayBooking, Operative, User } from '@/types'
import { dateFromDayKey, dayKey, londonMidnight } from '@/lib/ios-parity/londonTime'
import { formatWarningHours } from '@/lib/warnings/clashIntervals'
import type { ManagerSiteBooking } from '@/lib/scheduling/managerSiteBookingUtils'
import { computeUnbookedScanWindow } from '@/lib/warnings/warningLookahead'
import type { PayrollTimePolicyState } from '@/lib/canonical'

export interface UnbookedLabourWarning {
  id: string
  operativeId: string
  operativeName: string
  userId?: string
  date: Date
  message: string
  missingHours: number
}


// Rulebook 1.118.0 (P16): `labourPersonFromUser` and `labourRosterOperative` moved into the rulebook
// (`lib/canonical/dailyOverviewPeople.ts`) for `dailyOverviewDay`; Warnings, Book labour and the weekly report keep
// calling them from here.
export { labourPersonFromUser, labourRosterOperative }

/**
 * The `unbookedLabourRows` input (everything but the window's day keys) from the loaded stores
 * (rulebook 1.143.0 `unbookedLabourInputFromRecords`). Warnings, the weekly
 * report and Book labour all build it here, so they pass the rulebook the same people, bookings, leave and settings.
 */
export function unbookedLabourInputFromStores({
  bookings,
  managerSiteBookings = [],
  operatives,
  users,
  holidays,
  warningDetection,
  payrollPolicy = DEFAULT_PAYROLL_POLICY,
  payrollPolicyState = null,
  windowStart,
  windowEnd,
  timeZone,
  scope,
  userIdAliases,
  bankHolidayDayKeys,
}: {
  bookings: Booking[]
  managerSiteBookings?: ManagerSiteBooking[]
  operatives: Operative[]
  users: User[]
  holidays: HolidayBooking[]
  warningDetection: Pick<
    OrgWarningDetectionSettings,
    'includeWeekendsForUnbookedLabour' | 'excludedUserIdsFromUnbookedWarnings' | 'weekendCoverage'
  >
  payrollPolicy?: OrgPayrollTimePolicy
  payrollPolicyState?: PayrollTimePolicyState | null
  /** Bookings outside these days (organisation zone, inclusive) are left out. */
  windowStart: Date
  windowEnd: Date
  timeZone?: string
  scope?: WarningScope | null
  userIdAliases?: Readonly<Record<string, string>> | null
  /** Rulebook 1.120.0 §5: the region's bank holidays (day keys); nobody is unbooked on one. Missing → none. */
  bankHolidayDayKeys?: readonly string[] | null
}): Omit<UnbookedLabourInput, 'startDayKey' | 'endDayKey'> {
  const { startDayKey: _start, endDayKey: _end, ...input } = unbookedLabourInputFromRecords({
    bookings,
    managerSiteBookings,
    operatives,
    users,
    holidays,
    warningDetection,
    payrollPolicy,
    payrollPolicyState,
    startDayKey: dayKey(windowStart, timeZone),
    endDayKey: dayKey(windowEnd, timeZone),
    timeZone: organizationZoneOr(timeZone),
    scope,
    userIdAliases,
    bankHolidayDayKeys,
  })
  return { ...input, timeZone }
}

export function computeUnbookedLabourWarnings({
  bookings,
  managerSiteBookings = [],
  operatives,
  users,
  holidays,
  warningDetection,
  invoicing,
  payrollPolicy = DEFAULT_PAYROLL_POLICY,
  payrollPolicyState = null,
  referenceDate = new Date(),
  timeZone,
  scope,
  userIdAliases,
  bankHolidayDayKeys,
}: {
  bookings: Booking[]
  managerSiteBookings?: ManagerSiteBooking[]
  operatives: Operative[]
  users: User[]
  holidays: HolidayBooking[]
  warningDetection: OrgWarningDetectionSettings
  invoicing?: import('@/lib/settings/organizationSettings').OrgInvoicingSettings
  payrollPolicy?: OrgPayrollTimePolicy
  /** Rulebook 1.19.0 §5: the whole working-hours state; each day of the window uses the rules in effect on it. */
  payrollPolicyState?: PayrollTimePolicyState | null
  referenceDate?: Date
  timeZone?: string
  /** Rulebook §17: the viewer's `warningScopeFor`. Missing → everything. */
  scope?: WarningScope | null
  /** Rulebook 1.31.0 (audit finding 4): the roster fold's same-email ids (duplicate id → the kept id). */
  userIdAliases?: Readonly<Record<string, string>> | null
  /** Rulebook 1.120.0 §5: the region's bank holidays (day keys); nobody is unbooked on one. Missing → none. */
  bankHolidayDayKeys?: readonly string[] | null
}): UnbookedLabourWarning[] {
  // Rulebook §5 (`unbookedScanDays`): Full week with include-weekends on runs to Sunday; other modes keep the window.
  const window = computeUnbookedScanWindow(referenceDate, warningDetection, invoicing, timeZone, bankHolidayDayKeys)
  return computeUnbookedLabourWarningsForDateRange({
    bookings,
    managerSiteBookings,
    operatives,
    users,
    holidays,
    warningDetection,
    payrollPolicy,
    payrollPolicyState,
    periodStart: window.start,
    periodEnd: window.end,
    startDayKey: window.startDayKey,
    endDayKey: window.endDayKey,
    timeZone,
    scope,
    userIdAliases,
    bankHolidayDayKeys,
  })
}

/** Unbooked labour flags for an explicit date range (weekly report / iOS unbookedPeople). */
export function computeUnbookedLabourWarningsForDateRange({
  bookings,
  managerSiteBookings = [],
  operatives,
  users,
  holidays,
  warningDetection,
  payrollPolicy = DEFAULT_PAYROLL_POLICY,
  payrollPolicyState = null,
  periodStart,
  periodEnd,
  startDayKey,
  endDayKey,
  timeZone,
  scope,
  userIdAliases,
  bankHolidayDayKeys,
}: {
  bookings: Booking[]
  managerSiteBookings?: ManagerSiteBooking[]
  operatives: Operative[]
  users: User[]
  holidays: HolidayBooking[]
  warningDetection: OrgWarningDetectionSettings
  payrollPolicy?: OrgPayrollTimePolicy
  /** Rulebook 1.19.0 §5: the whole working-hours state; each day of the range uses the rules in effect on it. */
  payrollPolicyState?: PayrollTimePolicyState | null
  periodStart: Date
  periodEnd: Date
  startDayKey?: string
  endDayKey?: string
  timeZone?: string
  /** Rulebook §17: the viewer's `warningScopeFor`. Missing → everything. */
  scope?: WarningScope | null
  /** Rulebook 1.31.0 (audit finding 4): the roster fold's same-email ids (duplicate id → the kept id). */
  userIdAliases?: Readonly<Record<string, string>> | null
  /** Rulebook 1.120.0 §5: the region's bank holidays (day keys); nobody is unbooked on one. Missing → none. */
  bankHolidayDayKeys?: readonly string[] | null
}): UnbookedLabourWarning[] {
  const windowStart = londonMidnight(periodStart, timeZone)
  const windowEnd = londonMidnight(periodEnd, timeZone)
  const rows = unbookedLabourRows({
    ...unbookedLabourInputFromStores({
      bookings,
      managerSiteBookings,
      operatives,
      users,
      holidays,
      warningDetection,
      payrollPolicy,
      payrollPolicyState,
      windowStart,
      windowEnd,
      timeZone,
      scope,
      userIdAliases,
      bankHolidayDayKeys,
    }),
    startDayKey: startDayKey || dayKey(windowStart, timeZone),
    endDayKey: endDayKey || dayKey(windowEnd, timeZone),
  })
  return rows.map((row) => ({
    id: row.id,
    operativeId: row.operativeId,
    operativeName: row.operativeName,
    userId: row.userId,
    date: dateFromDayKey(row.dayKey, timeZone),
    missingHours: row.missingHours,
    message: row.message,
  }))
}

export type UnbookedLabourDayGroup = {
  id: string
  date: Date
  people: UnbookedLabourWarning[]
}

/** iOS unbooked card lists every person with no booking on that day. */
export function groupUnbookedWarningsByDay(warnings: UnbookedLabourWarning[]): UnbookedLabourDayGroup[] {
  const byDay = new Map<string, UnbookedLabourWarning[]>()
  for (const warning of warnings) {
    const key = dayKey(warning.date)
    const list = byDay.get(key) || []
    list.push(warning)
    byDay.set(key, list)
  }
  return [...byDay.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, people]) => ({
      id,
      date: londonMidnight(people[0].date),
      people: people.sort((a, b) => a.operativeName.localeCompare(b.operativeName)),
    }))
}

export function formatUnbookedMissingLabel(missingHours: number): string {
  return `−${formatWarningHours(missingHours)}h`
}

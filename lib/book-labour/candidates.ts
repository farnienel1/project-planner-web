/**
 * iOS parity: Views/BookLabourFlowView.swift buildCandidates.
 *
 * Rulebook §5 / §6: Book labour lists exactly the people `unbookedLabourRowsOnDay` returns for the day — the same
 * rows as the Warnings unbooked card and Daily Overview. The list is the rulebook's `bookLabourCandidates` (1.146.0);
 * this file only puts each row's `users` account and Operatives row back on it for the booking writes.
 */

import type { Booking, HolidayBooking, Operative, Project, User } from '@/types'
import {
  bookLabourCandidates,
  warningScopeListsUnbookedLabour,
  type BookLabourLeaveCover,
  type PayrollTimePolicyState,
  type WarningScope,
} from '@/lib/canonical'
import { organizationZoneOr } from '@/lib/orgTime/activeOrganizationZone'
import { DEFAULT_PAYROLL_POLICY } from '@/lib/settings/organizationSettings'
import type { OrgPayrollTimePolicy, OrgWarningDetectionSettings } from '@/lib/settings/organizationSettings'
import type { ManagerSiteBooking } from '@/lib/scheduling/managerSiteBookingUtils'

export { bookLabourUserForRow } from '@/lib/canonical'

export type BookLabourCandidate = {
  id: string
  user: User
  linkedOperative?: Operative
  /**
   * The `operativeId` an operative job booking is written under: the rulebook row's `operativeId` — the person's
   * catalogue row, or their users id when they have none (the rulebook counts a booking under either,
   * `bookingIdsForAccount`).
   */
  bookingOperativeId: string
  usesOperativeProjectBookings: boolean
  displayName: string
  roleChips: string[]
  tradeDisplay?: string
  canBookOtherLocations: boolean
  /**
   * Set when this person is listed because of a "Half-day unbooked" row (`leaveCoverageRows`, rulebook
   * §5 / §9) — the same row the Warnings card links from. `hours` is the time to prefill as custom hours
   * (`leaveCoverBookingWindow`: the first uncovered stretch). Absent for an `unbookedLabourRowsOnDay` person (nothing booked).
   */
  leaveCover?: BookLabourLeaveCover
}

export function buildBookLabourCandidates(input: {
  /** The day shown, `YYYY-MM-DD` in the organisation zone. */
  dayKey: string
  /** The organisation business time zone (rulebook §1). */
  timeZone?: string
  users: User[]
  operatives: Operative[]
  bookings: Booking[]
  managerSiteBookings: ManagerSiteBooking[]
  holidays: HolidayBooking[]
  /** `organizations/{orgId}.warningDetection` — include weekends, excluded users, weekend hours to cover. */
  warningDetection: Pick<
    OrgWarningDetectionSettings,
    'includeWeekendsForUnbookedLabour' | 'excludedUserIdsFromUnbookedWarnings' | 'weekendCoverage'
  >
  payrollPolicy?: OrgPayrollTimePolicy
  /** The whole working-hours state, so the day uses the rules in effect on it. */
  payrollPolicyState?: PayrollTimePolicyState | null
  /** The roster fold's same-email ids (duplicate id → the kept id). */
  userIdAliases?: Readonly<Record<string, string>> | null
  /** The viewer's warning scope (`orgWarningScope` / `warningScopeFor`), the same one Warnings passes. Missing → everyone. */
  scope?: WarningScope | null
  /** Jobs, for the booking labels inside leave rows (display only). */
  projects?: Project[]
  /** User ids (or linked operative ids) named on a warning; listed first. */
  focusedUserIds?: string[]
  /** Rulebook 1.120.0 §5: the region's bank holidays (day keys); nobody is unbooked on one, so nobody is listed. */
  bankHolidayDayKeys?: readonly string[] | null
}): BookLabourCandidate[] {
  const { payrollPolicy, timeZone, managerSiteBookings, projects, ...rest } = input
  const rows = bookLabourCandidates({
    ...rest,
    payrollPolicy: payrollPolicy ?? DEFAULT_PAYROLL_POLICY,
    timeZone: organizationZoneOr(timeZone),
    managerSiteBookings,
    projects: projects ?? [],
  })
  return rows.flatMap((row): BookLabourCandidate[] => {
    const user = input.users.find((person) => person.id === row.userId)
    if (!user) return []
    return [
      {
        id: user.id,
        user,
        linkedOperative: row.operativeRowId ? input.operatives.find((operative) => operative.id === row.operativeRowId) : undefined,
        bookingOperativeId: row.bookingOperativeId,
        usesOperativeProjectBookings: row.bookedAs === 'operative',
        displayName: row.displayName,
        roleChips: row.roleChips,
        tradeDisplay: row.tradeDisplay ?? undefined,
        // Any booked person can go to Other (office, WFH, site survey, or a custom item such as training).
        canBookOtherLocations: true,
        ...(row.leaveCover ? { leaveCover: row.leaveCover } : {}),
      },
    ]
  })
}

export type BookLabourListPhase = 'loading' | 'error' | 'noAccess' | 'ready'

/** One source the list is built from: loaded for this organisation, still loading, or failed. */
export type BookLabourSource = { ready: boolean; error?: string | null }

/**
 * Whether Book labour may show its list. Like the Warnings scan (`warningScanLanes`), nothing is listed until the
 * live organisation document (warning settings, working hours), the roster, operatives, bookings, manager bookings
 * and annual leave have loaded for this organisation; a failed source is an error, never "Everyone is booked".
 */
export function bookLabourListPhase(
  sources: Readonly<Record<string, BookLabourSource>>,
  /**
   * The viewer's warning scope. When it cannot list unbooked labour (`unbookedLabour` false: a viewer who cannot
   * read every booking, or an operative), the list is `noAccess` — never "Everyone is booked".
   */
  scope?: WarningScope | null
): BookLabourListPhase {
  const all = Object.values(sources)
  if (all.some((source) => Boolean(source.error))) return 'error'
  if (all.some((source) => !source.ready)) return 'loading'
  if (!warningScopeListsUnbookedLabour(scope)) return 'noAccess'
  return 'ready'
}

/** The day heading, read in the organisation business time zone (rulebook §1). */
export function bookLabourDayLine(day: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    weekday: 'long',
    day: 'numeric',
    month: 'short',
  }).format(day)
}

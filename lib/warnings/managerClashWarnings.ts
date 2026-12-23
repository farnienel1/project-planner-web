import { jobKind } from '@/lib/canonical/staffAccess'
import type { Booking, Operative, Project, User } from '@/types'
import { dayKey } from '@/lib/ios-parity/londonTime'
import { organizationZoneOr } from '@/lib/orgTime/activeOrganizationZone'
import { dateFromDayKeyInZone } from '@/lib/orgTime/zoneTime'
import type { OrgPayrollTimePolicy } from '@/lib/settings/organizationSettings'
import { DEFAULT_PAYROLL_POLICY } from '@/lib/settings/organizationSettings'
import {
  formatWarningHours,
  managerClashInterval,
  paidHoursForOperativeBooking,
} from '@/lib/warnings/clashIntervals'
import type { ManagerSiteBooking } from '@/lib/scheduling/managerSiteBookingUtils'
import type { ClashTimelineEntry } from '@/lib/warnings/clashTimeline'
import { clashEntryFromOperativeBooking } from '@/lib/scheduling/bookingClashUtils'
import {
  ORPHAN_BOOKING_LABEL,
  clashBookingPeople,
  clashTimeText,
  managerClashRows,
  standardDayOn,
  type BookingPersonInput,
  type PayrollTimePolicyState,
  type PermissionLevel,
} from '@/lib/canonical'

export interface ManagerBookingClashWarning {
  id: string
  /** The rulebook's `managerClashGroups` key, shared with iOS for `warningResolutions`. */
  resolutionKey: string
  userId: string
  personName: string
  /** The person's level, so an admin's card says so (`clashWarningTitle`). */
  personLevel?: PermissionLevel
  date: Date
  bookingAId: string
  bookingBId: string
  locationALabel: string
  locationBLabel: string
  message: string
  entries: ClashTimelineEntry[]
}

export function clashEntryFromManagerBooking(
  booking: ManagerSiteBooking,
  project: Project | undefined,
  locationLabel: string,
  payrollPolicy: OrgPayrollTimePolicy
): ClashTimelineEntry {
  const iv = managerClashInterval(booking, payrollPolicy) ?? { start: 8 * 60, end: 17 * 60 }
  const hours = paidHoursForOperativeBooking(booking, payrollPolicy)
  const isProject = booking.locationType === 'project' || booking.locationType === 'small_work'
  return {
    bookingId: booking.id,
    managerBookingId: booking.id,
    jobNumber: isProject ? project?.jobNumber : undefined,
    siteName: isProject ? project?.siteName : undefined,
    isSmallWorks: isProject && project ? jobKind(project, project.collection) === 'smallWorks' : false,
    locationLabel,
    timeLabel: clashTimeText(booking, 'manager'),
    startMinutes: iv.start,
    endMinutes: iv.end,
    hoursLabel: `${formatWarningHours(hours)}h`,
  }
}


function projectLabel(project: Project | undefined): string {
  if (!project) return ORPHAN_BOOKING_LABEL
  return `${project.jobNumber} ${project.siteName}`.trim()
}

/**
 * Who a booking belongs to, for the rulebook: each roster account with its former invite ids and the
 * same-email ids the roster folded into it (`userIdAliases`), plus the operatives catalogue.
 */
export function bookingPeopleForRoster(
  users: readonly User[],
  operatives: readonly Operative[],
  userIdAliases?: Readonly<Record<string, string>> | null
): BookingPersonInput {
  return clashBookingPeople(users, operatives, userIdAliases)
}

/**
 * Manager and admin double bookings: the rulebook's `managerClashRows` (1.143.0) over `managerClashGroups` (its `personDayItems` reads each
 * stored id through `resolveBookingPerson`, so a booking under a folded same-email id, a sign-in uid with
 * no catalogue row, or a former invite id is theirs). Only the card's message and timeline are built here.
 */
export function computeManagerBookingClashWarnings(
  managerSiteBookings: ManagerSiteBooking[],
  users: User[],
  projects: Project[],
  options?: {
    operativeBookings?: Booking[]
    operatives?: Operative[]
    payrollPolicy?: OrgPayrollTimePolicy
    /** Rulebook 1.23.0: the whole working-hours state, read on each booking's own day. */
    payrollPolicyState?: PayrollTimePolicyState | null
    /** Folded same-email `users` id → the id the roster kept. */
    userIdAliases?: Readonly<Record<string, string>> | null
    /** Rulebook 1.53.0: the organisation zone (days and the row's date). */
    timeZone?: string
  }
): ManagerBookingClashWarning[] {
  const zone = organizationZoneOr(options?.timeZone)
  const projectsById = new Map(projects.map((p) => [p.id, p]))
  const payrollPolicy = options?.payrollPolicy ?? DEFAULT_PAYROLL_POLICY
  const operativeBookings = options?.operativeBookings || []
  // 1.23.0: each booking's named slot under the working hours in effect on its own day.
  const dayInput = options?.payrollPolicyState ?? payrollPolicy
  const policyOn = (date: Date): OrgPayrollTimePolicy =>
    (standardDayOn(dayInput, dayKey(date, zone)) as OrgPayrollTimePolicy | null) ?? payrollPolicy

  return managerClashRows({
    managerBookings: managerSiteBookings,
    bookings: operativeBookings,
    operatives: options?.operatives || [],
    users,
    jobs: projects,
    day: dayInput,
    userIdAliases: options?.userIdAliases,
    timeZone: zone,
  }).map(({ group, name, personLevel, dayKey: clashKey, places }) => {
    const rows = places.map((item) => {
      if (item.kind === 'manager') {
        const booking = managerSiteBookings[item.index]
        const project = booking.locationId ? projectsById.get(booking.locationId) : undefined
        return {
          locationLabel: item.label,
          entry: clashEntryFromManagerBooking(booking, project, item.label, policyOn(booking.date)),
        }
      }
      const booking = operativeBookings[item.index]
      const project = projectsById.get(booking.projectId)
      return {
        locationLabel: projectLabel(project),
        entry: clashEntryFromOperativeBooking(booking, project, policyOn(booking.date)),
      }
    })
    const place = rows.length === 2 ? 'two' : String(rows.length)
    // Rulebook 1.53.0: dated on the clash's own organisation day (an overnight booking clashes on the later day).
    const day = dateFromDayKeyInZone(clashKey, zone)
    return {
      id: group.pairKey,
      resolutionKey: group.resolutionKey,
      userId: group.userId,
      personName: name,
      personLevel,
      date: day,
      bookingAId: group.bookingAId,
      bookingBId: group.bookingBId,
      locationALabel: rows[0].locationLabel,
      locationBLabel: rows[1].locationLabel,
      message: `${name} is booked in ${place} places on ${new Intl.DateTimeFormat('en-GB', { timeZone: zone, day: 'numeric', month: 'short', year: 'numeric' }).format(day)}. Approve if it's intentional and it'll be noted on the weekly report.`,
      entries: rows.map((row) => row.entry),
    }
  })
}

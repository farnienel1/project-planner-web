import type { Booking, Operative, Project, User } from '@/types'
import { organizationZoneOr } from '@/lib/orgTime/activeOrganizationZone'
import { dateFromDayKeyInZone } from '@/lib/orgTime/zoneTime'
import type { OrgPayrollTimePolicy } from '@/lib/settings/organizationSettings'
import { DEFAULT_PAYROLL_POLICY } from '@/lib/settings/organizationSettings'
import type { ManagerSiteBooking } from '@/lib/scheduling/managerSiteBookingUtils'
import type { ClashTimelineEntry } from '@/lib/warnings/clashTimeline'
import {
  ORPHAN_BOOKING_LABEL,
  clashBookingPeople,
  jobsByIdAnyCase,
  managerClashCards,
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
 * Manager and admin double bookings: the rulebook's `managerClashCards` over `managerClashGroups` (its `personDayItems` reads each
 * stored id through `resolveBookingPerson`, so a booking under a folded same-email id, a sign-in uid with
 * no catalogue row, or a former invite id is theirs). `entries` are the card's booking rows; only the message is built here.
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
  const projectsById = jobsByIdAnyCase(projects.map((p) => [p.id, p]))
  const payrollPolicy = options?.payrollPolicy ?? DEFAULT_PAYROLL_POLICY
  const operativeBookings = options?.operativeBookings || []
  // 1.23.0: each booking's named slot under the working hours in effect on its own day.
  const dayInput = options?.payrollPolicyState ?? payrollPolicy

  return managerClashCards({
    managerBookings: managerSiteBookings,
    bookings: operativeBookings,
    operatives: options?.operatives || [],
    users,
    jobs: projects,
    day: dayInput,
    userIdAliases: options?.userIdAliases,
    timeZone: zone,
  }).map(({ group, name, personLevel, dayKey: clashKey, places, entries }) => {
    // A labour booking whose job is gone reads `ORPHAN_BOOKING_LABEL` here.
    const labels = places.map((item) =>
      item.kind === 'manager' ? item.label : projectLabel(projectsById.get(operativeBookings[item.index].projectId))
    )
    const place = labels.length === 2 ? 'two' : String(labels.length)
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
      locationALabel: labels[0],
      locationBLabel: labels[1],
      message: `${name} is booked in ${place} places on ${new Intl.DateTimeFormat('en-GB', { timeZone: zone, day: 'numeric', month: 'short', year: 'numeric' }).format(day)}. Approve if it's intentional and it'll be noted on the weekly report.`,
      entries,
    }
  })
}

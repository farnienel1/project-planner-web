/**
 * iOS parity source: Views/ProjectActiveOperativesView.swift, ProjectDetailView.canViewActiveOperatives
 * Spec: docs/ios-parity/sections/16-job-tiles.md
 *
 * Everyone booked onto a project or small works site: operatives, staff, subcontractors. Rulebook 1.144.0 (P32):
 * the rows, days and hours are `jobActiveUsers`, who may open the screen `canViewJobActiveUsers`; this file only
 * passes web's rows in and gives the screen's types back.
 */
import {
  bookingPersonKey,
  canViewJobActiveUsers,
  jobActiveUserHoursText,
  jobActiveUsers,
  jobTileBadges,
  type FoldPersonRow,
} from '@/lib/canonical'
import { paidBookedHours } from '@/lib/timesheets/timesheetHours'
import { DEFAULT_PAYROLL_POLICY, type OrgPayrollTimePolicy } from '@/lib/settings/organizationSettings'
import { organizationZoneOr } from '@/lib/orgTime/activeOrganizationZone'
import type { Manager, Project, User } from '@/types'
import type { ManagerSiteBooking } from '@/lib/scheduling/managerSiteBookingUtils'
import type { SubcontractorBookingRow } from '@/lib/weekly-report/weeklyReportData'

export type ActiveUserKind = 'operative' | 'staff' | 'subcontractor'

export type ActiveUserBooking = {
  id: string
  date: Date
  timeSlot: string
  workStartTime?: string
  workEndTime?: string
  isBreakRemoved?: boolean
  status?: string
}

export type ActiveUserSummary = {
  id: string
  kind: ActiveUserKind
  displayName: string
  subtitle: string
  initials: string
  bookingCount: number
  totalHours: number
  firstDate: Date
  lastDate: Date
}

export type ActiveUserDayRow = {
  id: string
  date: Date
  scheduleLabel: string
  hours: number
}

type OperativeBooking = ActiveUserBooking & {
  operativeId: string
  projectId: string
}

type NamedOperative = { id: string; firstName: string; lastName: string; email?: string | null }
type NamedSubcontractor = { id: string; name: string; subcontractorType?: string }

/** Hours to the nearest half hour, as iOS (`jobActiveUserHoursText`). */
export function formatActiveUserHours(value: number): string {
  return jobActiveUserHoursText(value)
}

/** Admins, or a manager whose roster row is assigned on the job (`canViewJobActiveUsers`). */
export function canViewProjectActiveUsers(
  user: User | null | undefined,
  managers: Pick<Manager, 'id' | 'email'>[],
  project: Pick<Project, 'managerId' | 'managerIds'>
): boolean {
  return canViewJobActiveUsers(user, project, managers)
}

export function buildProjectActiveUsers(input: {
  projectId: string
  operativeBookings: OperativeBooking[]
  operatives: NamedOperative[]
  managerBookings: ManagerSiteBooking[]
  users: User[]
  subcontractorBookings: SubcontractorBookingRow[]
  subcontractors: NamedSubcontractor[]
  payrollPolicy?: OrgPayrollTimePolicy
}): ActiveUserSummary[] {
  return jobPeople(input).people.map((row) => ({
    id: row.id,
    kind: row.kind,
    displayName: row.name,
    subtitle: row.subtitle,
    initials: row.initials,
    bookingCount: row.bookingCount,
    totalHours: row.hours,
    firstDate: new Date(row.firstDateMs),
    lastDate: new Date(row.lastDateMs),
  }))
}

/** The roster as the rulebook's booking-person functions take it. */
function activeUserRoster(input: { users: User[]; operatives: NamedOperative[] }) {
  return {
    accounts: input.users.map((user) => ({ id: user.id, email: user.email, formerIds: user.formerUserIds ?? [] })),
    operatives: input.operatives.map((operative) => ({ id: operative.id, email: operative.email ?? null })),
  }
}

/**
 * Web's rows through `jobActiveUsers`. The screen prices every booking on the weekday rule of today's working hours,
 * as it always has (`paidHours`); pricing each day under its own working hours is an owner question (1.144.0).
 */
function jobPeople(input: Parameters<typeof buildProjectActiveUsers>[0]): ReturnType<typeof jobActiveUsers> {
  const policy = input.payrollPolicy ?? DEFAULT_PAYROLL_POLICY
  const plain = <T extends ActiveUserBooking>(booking: T) => ({
    ...booking,
    dateMs: booking.date.getTime(),
    date: null,
    paidHours: paidBookedHours(booking.timeSlot, booking.workStartTime, booking.workEndTime, policy, booking.isBreakRemoved),
  })
  return jobActiveUsers({
    job: { id: input.projectId },
    bookings: input.operativeBookings.map(plain),
    managerSiteBookings: input.managerBookings.map(plain),
    subcontractorBookings: input.subcontractorBookings.map(plain),
    roster: {
      users: input.users.map(({ id, firstName, surname, email, formerUserIds, permissions }) => ({
        id, firstName, surname, email, formerUserIds, permissions,
      })),
      operatives: input.operatives,
      subcontractors: input.subcontractors,
    },
    policyState: policy,
    timeZone: organizationZoneOr(),
  })
}

/**
 * Tile badge (rulebook 1.23.0 §21 `jobTileBadges`): people booked on the job, each person once under all their ids
 * (`people`: users, operatives and managers rows), plus subcontractor firms with an open booking.
 */
export function countProjectActiveUsers(input: {
  projectId: string
  operativeBookings: Array<{ operativeId: string; projectId: string; status?: string }>
  managerBookings: Array<{ userId: string; locationId?: string; locationType: string }>
  subcontractorBookings: Array<{ subcontractorId: string; projectId: string; status?: string }>
  people?: ReadonlyArray<FoldPersonRow>
}): number {
  return jobTileBadges({
    jobId: input.projectId,
    bookings: input.operativeBookings.map((booking) => ({
      projectId: booking.projectId,
      operativeId: booking.operativeId,
      status: booking.status ?? null,
    })),
    managerSiteBookings: input.managerBookings.map((booking) => ({
      userId: booking.userId,
      locationId: booking.locationId ?? null,
      locationType: booking.locationType,
    })),
    subcontractorBookings: input.subcontractorBookings,
    people: input.people ?? [],
  }).activeUsers
}

export function activeUserDayRows(
  summaryId: string,
  input: Parameters<typeof buildProjectActiveUsers>[0]
): ActiveUserDayRow[] {
  const { people, unlinked } = jobPeople(input)
  const rows = [...people, ...unlinked]
  const [, kind, personId] = /^(op|staff|sub)-(.*)$/.exec(summaryId) ?? []
  // The row's own id, else the same person under another id they go by (rulebook 1.101.0).
  const key = kind && kind !== 'sub' ? bookingPersonKey(personId, activeUserRoster(input)) : null
  const row = rows.find((person) => person.id === summaryId) ?? rows.find((person) => person.id.startsWith(`${kind}-`) && person.key === key)
  return (row?.dayRows ?? []).map((day) => ({
    id: day.bookingId,
    date: new Date(day.dateMs),
    scheduleLabel: day.timeText,
    hours: day.hours,
  }))
}

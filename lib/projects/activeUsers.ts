/**
 * iOS parity source: Views/ProjectActiveOperativesView.swift, ProjectDetailView.canViewActiveOperatives
 * Spec: docs/ios-parity/sections/16-job-tiles.md
 *
 * Everyone booked onto a project or small works site: operatives, staff, subcontractors. Rulebook 1.144.0 (P32):
 * the rows, days and hours are `jobActiveUsers`, who may open the screen `canViewJobActiveUsers`; this file only
 * passes web's rows in and gives the screen's types back.
 */
import {
  canViewJobActiveUsers,
  findJobActiveUser,
  jobActiveUserHoursText,
  jobActiveUsers,
  jobTileBadges,
  rosterAliasIdsFor,
  type JobActiveUsersInput,
  type PayrollTimePolicyState,
} from '@/lib/canonical'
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
  otMultiplierOverride?: number | null
  status?: string
}

export type ActiveUserSummary = {
  id: string
  kind: ActiveUserKind
  displayName: string
  subtitle: string
  initials: string
  bookingCount: number
  /** Different days booked: two bookings on one day are one day (`jobActiveUsers`). */
  days: number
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

/** Admins, or a manager of the job linked by any id they go by (`canViewJobActiveUsers`, 1.160.0). */
export function canViewProjectActiveUsers(
  user: User | null | undefined,
  managers: Pick<Manager, 'id' | 'email'>[],
  project: Pick<Project, 'managerId' | 'managerIds' | 'managerUserIds'>,
  users?: Pick<User, 'id' | 'email' | 'formerUserIds'>[]
): boolean {
  return canViewJobActiveUsers(user, project, managers, users)
}

export type ProjectActiveUsersInput = {
  projectId: string
  operativeBookings: OperativeBooking[]
  operatives: NamedOperative[]
  managers?: Pick<Manager, 'id' | 'firstName' | 'lastName' | 'email'>[]
  managerBookings: ManagerSiteBooking[]
  users: User[]
  /** The people store's alias id → listed id (a same-email document's id is that person). */
  userIdAliases?: Readonly<Record<string, string>> | null
  formerPeople?: JobActiveUsersInput['roster']['formerPeople']
  subcontractorBookings: SubcontractorBookingRow[]
  subcontractors: NamedSubcontractor[]
  /** The organisation's working hours (every day under its own), or one policy. */
  payrollPolicy?: OrgPayrollTimePolicy | PayrollTimePolicyState
}

export function buildProjectActiveUsers(input: ProjectActiveUsersInput): ActiveUserSummary[] {
  return jobPeople(input).people.map((row) => ({
    id: row.id,
    kind: row.kind,
    displayName: row.name,
    subtitle: row.subtitle,
    initials: row.initials,
    bookingCount: row.bookingCount,
    days: row.days,
    totalHours: row.hours,
    firstDate: new Date(row.firstDateMs),
    lastDate: new Date(row.lastDateMs),
  }))
}

/** The people the list and the tile both read, so they count the same. */
function activeUsersRoster(input: Pick<ProjectActiveUsersInput, 'users' | 'userIdAliases' | 'operatives' | 'managers'>) {
  return {
    users: input.users.map(({ id, firstName, surname, email, formerUserIds, permissions }) => ({
      id, firstName, surname, email, formerUserIds, permissions, sameEmailUserIds: rosterAliasIdsFor(id, input.userIdAliases),
    })),
    operatives: input.operatives.map(({ id, firstName, lastName, email }) => ({ id, firstName, lastName, email })),
    managers: (input.managers ?? []).map(({ id, firstName, lastName, email }) => ({ id, name: `${firstName ?? ''} ${lastName ?? ''}`.trim(), email })),
  }
}

/** Web's rows through `jobActiveUsers`: each booking on its own day under the working hours in effect that day (1.160.0). */
function jobPeople(input: ProjectActiveUsersInput): ReturnType<typeof jobActiveUsers> {
  const plain = <T extends ActiveUserBooking>(booking: T) => ({ ...booking, dateMs: booking.date.getTime(), date: null })
  return jobActiveUsers({
    job: { id: input.projectId },
    bookings: input.operativeBookings.map(plain),
    managerSiteBookings: input.managerBookings.map(plain),
    subcontractorBookings: input.subcontractorBookings.map(plain),
    roster: { ...activeUsersRoster(input), subcontractors: input.subcontractors, formerPeople: input.formerPeople },
    policyState: input.payrollPolicy ?? DEFAULT_PAYROLL_POLICY,
    timeZone: organizationZoneOr(),
  })
}

/** Tile badge (`jobTileBadges`): the same people as the list, each once, plus sub contractor firms with an open booking. */
export function countProjectActiveUsers(
  input: Pick<ProjectActiveUsersInput, 'projectId' | 'users' | 'userIdAliases' | 'operatives' | 'managers' | 'formerPeople'> & {
    operativeBookings: Array<{ operativeId: string; projectId: string; status?: string }>
    managerBookings: Array<{ userId: string; locationId?: string; locationType: string }>
    subcontractorBookings: Array<{ subcontractorId: string; projectId: string; status?: string }>
  }
): number {
  const { users, operatives, managers } = activeUsersRoster(input)
  return jobTileBadges({
    jobId: input.projectId,
    bookings: input.operativeBookings.map(({ projectId, operativeId, status }) => ({ projectId, operativeId, status: status ?? null })),
    managerSiteBookings: input.managerBookings.map(({ userId, locationId, locationType }) => ({ userId, locationId: locationId ?? null, locationType })),
    subcontractorBookings: input.subcontractorBookings,
    people: [...users, ...operatives, ...managers],
    formerPeople: input.formerPeople,
  }).activeUsers
}

export function activeUserDayRows(summaryId: string, input: ProjectActiveUsersInput): ActiveUserDayRow[] {
  return (findJobActiveUser(jobPeople(input).people, summaryId)?.dayRows ?? []).map((day) => ({
    id: day.bookingId,
    date: new Date(day.dateMs),
    scheduleLabel: day.timeText,
    hours: day.hours,
  }))
}

/** The list row a link names, an older `op-…` / `staff-…` link included. */
export function activeUserSummaryFor(summaryId: string | null, summaries: ActiveUserSummary[], input: ProjectActiveUsersInput): ActiveUserSummary | null {
  const id = findJobActiveUser(jobPeople(input).people, summaryId)?.id
  return id ? summaries.find((row) => row.id === id) ?? null : null
}

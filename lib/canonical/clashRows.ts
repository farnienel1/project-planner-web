/**
 * Rulebook 1.143.0 §5, §7 (P236): a double booking as its row says it — who, which day, and each booking's place and
 * time — moved unchanged from web `lib/scheduling/bookingClashUtils.ts` and `lib/warnings/managerClashWarnings.ts`.
 * The groups are `operativeClashGroups` (High) and `managerClashGroups` (Medium). The Warnings page builds its cards
 * from these rows; the weekly report prints them (`weeklyReportClashDetail`).
 */

import { resolveBookingPerson, rosterAliasIdsFor, type BookingPersonInput } from './bookingPerson'
import { managerSiteBookingDisplayTitle } from './dailyOverviewPeople'
import { zoneOrLondon } from './dayKeys'
import { formatClockMinutes, namedSlotKind, slotInterval, type MinuteInterval } from './engine'
import type { OrgPayrollTimePolicy } from './organizationSettings'
import { bookingStandardDayOn, type PayrollTimePolicyState } from './payrollPolicySchedule'
import { permissionLevelOf, type PermissionLevel } from './permissionLevels'
import { clashManagerIds } from './rosterLists'
import { managerClashGroups, operativeClashGroups, type ManagerClashGroup, type OperativeClashGroup } from './scheduleSources'
import { jobsByIdAnyCase } from './staffAccess'
import { isAnonymisedDeletedProfile } from './userRosterSegment'
import { dayKeyInZone } from '../orgTime/zoneTime'

export type ClashRowUser = {
  id: string
  email?: string | null
  firstName?: string | null
  surname?: string | null
  isActive?: boolean | null
  role?: unknown
  isSuperAdmin?: boolean | null
  permissions?: unknown
  formerUserIds?: ReadonlyArray<string> | null
}

export type ClashRowOperative = { id: string; email?: string | null; firstName?: string | null; lastName?: string | null }

export type ClashRowJob = { id: string; jobNumber?: string | null; siteName?: string | null }

/**
 * When a booking is: the stored instant in `date` (Date, epoch ms or ISO-8601), else in `dateMs` as the booking readers
 * give it, else its organisation day in `dayKey`.
 */
export type ClashRowBookingDay = { date?: Date | number | string | null; dateMs?: number | null; dayKey?: string | null }

/** A labour booking (`parseBookingDocument`). */
export type ClashRowLabourBooking = ClashRowBookingDay & {
  id: string
  operativeId: string
  projectId?: string | null
  timeSlot?: string | null
  workStartTime?: string | null
  workEndTime?: string | null
  status?: string | null
}

/** A manager site booking (`parseManagerSiteBookingDocument`). */
export type ClashRowPlaceBooking = ClashRowBookingDay & {
  id: string
  userId: string
  timeSlot?: string | null
  workStartTime?: string | null
  workEndTime?: string | null
  locationType?: string | null
  locationId?: string | null
  customLocationName?: string | null
}

/** One booking of the clash: `kind` and `index` name it in the list it came from. */
export type ClashRowPlace = {
  kind: 'operative' | 'manager'
  index: number
  /** Where, as the row prints it: "C123 Station Rd", "Office", "Project" (a labour booking whose job is gone). */
  label: string
  /** "07:30–16:00", or the stored word of a Full day without times (`clashTimeText`). */
  time: string
}

export type OperativeClashRow = { group: OperativeClashGroup; name: string; dayKey: string; places: ClashRowPlace[] }
export type ManagerClashRow = {
  group: ManagerClashGroup
  name: string
  /** The person's level (`permissionLevelOf`), so an admin's card says so (`clashWarningTitle`). */
  personLevel: PermissionLevel
  dayKey: string
  places: ClashRowPlace[]
}

type Aliases = Readonly<Record<string, string>> | null | undefined
type WorkingHours = OrgPayrollTimePolicy | PayrollTimePolicyState | null

/** A stored clock (`7:30`, `07:30:00`) as `HH:mm`, or undefined. */
export function clashClockText(value?: string | null): string | undefined {
  if (!value) return undefined
  const [h, m] = value.split(':').map(Number)
  if (Number.isNaN(h) || Number.isNaN(m)) return undefined
  return formatClockMinutes(h * 60 + m)
}

/** `clashManagerIds` (1.23.0 §5) over users documents: active admins and people with the manager flag. */
export function clashManagerIdsFromUsers(users: ReadonlyArray<ClashRowUser>): string[] {
  return clashManagerIds(
    users.map((user) => ({
      id: user.id,
      isActive: user.isActive as boolean,
      role: (user.role ?? null) as never,
      isSuperAdmin: user.isSuperAdmin ?? null,
      permissions: (user.permissions ?? null) as Record<string, unknown> | null,
    }))
  )
}

/** Who a booking belongs to: each account with its former and same-email ids, plus the `operatives` catalogue. */
export function clashBookingPeople(
  users: ReadonlyArray<ClashRowUser>,
  operatives: ReadonlyArray<ClashRowOperative>,
  userIdAliases?: Aliases
): BookingPersonInput {
  return {
    accounts: users.map((user) => ({
      id: user.id,
      email: user.email,
      formerIds: user.formerUserIds ?? [],
      aliasIds: rosterAliasIdsFor(user.id, userIdAliases),
    })),
    operatives: operatives.map((operative) => ({ id: operative.id, email: operative.email })),
  } as BookingPersonInput
}

/** A booking's own organisation day, or '' when it has none that can be read (it is then in no clash). */
export function clashBookingDayKey(booking: ClashRowBookingDay, timeZone: string): string {
  const stored = booking.date != null && booking.date !== '' ? booking.date : booking.dateMs
  if (stored == null) return booking.dayKey ?? ''
  const instant = stored instanceof Date ? stored : new Date(stored)
  return Number.isNaN(instant.getTime()) ? '' : dayKeyInZone(instant, zoneOrLondon(timeZone))
}

/** A labour booking's place on a clash row: the job, or "Project" when it is gone. */
export function clashJobPlaceLabel(job: ClashRowJob | null | undefined): string {
  return job ? `${job.jobNumber} ${job.siteName}`.trim() : 'Project'
}

/**
 * A booking's time on a clash row: its clock times as stored. Without them (point 144, 1.188.0) the real times of a
 * morning, an afternoon or an evening ("07:30–11:45", never "AM") from `interval`, its `slotInterval` that day; a Full
 * day keeps its word (`_` read as a space for a manager's), which the card shows as "All day".
 */
export function clashTimeText(
  booking: { timeSlot?: unknown; workStartTime?: string | null; workEndTime?: string | null },
  kind: 'operative' | 'manager',
  interval?: MinuteInterval | null
): string {
  if (booking.workStartTime?.trim() && booking.workEndTime?.trim()) return `${booking.workStartTime}–${booking.workEndTime}`
  if (interval && namedSlotKind(String(booking.timeSlot ?? '')) !== 'FULL_DAY') return `${formatClockMinutes(interval.start)}–${formatClockMinutes(interval.end)}`
  return kind === 'manager' ? String(booking.timeSlot).replace('_', ' ') : String(booking.timeSlot)
}

/** The minutes a booking without clock times is on, under the working hours of its own day. */
function slotMinutes(booking: ClashRowBookingDay & { timeSlot?: string | null }, day: WorkingHours, zone: string): MinuteInterval | null {
  return slotInterval({ timeSlot: String(booking.timeSlot ?? '') }, bookingStandardDayOn(day, clashBookingDayKey(booking, zone)) as never)
}

/** 1.159.0 (P598): an erased person's double booking is never a warning; their bookings stay as they are. */
function isErasedPersonRow(row: { name: string }): boolean {
  return isAnonymisedDeletedProfile({ name: row.name })
}

function labourInput(booking: ClashRowLabourBooking, zone: string) {
  return {
    id: booking.id,
    operativeId: booking.operativeId,
    dayKey: clashBookingDayKey(booking, zone),
    timeSlot: String(booking.timeSlot ?? ''),
    workStartTime: clashClockText(booking.workStartTime),
    workEndTime: clashClockText(booking.workEndTime),
    status: String(booking.status ?? ''),
  }
}

/** Operative double bookings, oldest day first: one row per cluster (`operativeClashGroups`); an erased person has none. */
export function operativeClashRows(input: {
  bookings: ReadonlyArray<ClashRowLabourBooking>
  operatives: ReadonlyArray<ClashRowOperative>
  users: ReadonlyArray<ClashRowUser>
  jobs: ReadonlyArray<ClashRowJob>
  /** The working-hours state (each booking's own day), or one policy. */
  day: WorkingHours
  userIdAliases?: Aliases
  timeZone: string
}): OperativeClashRow[] {
  const zone = zoneOrLondon(input.timeZone)
  const jobsById = jobsByIdAnyCase(input.jobs.map((job) => [job.id, job]))
  const operativesById = new Map(input.operatives.map((row) => [row.id, row]))
  const people = clashBookingPeople(input.users, input.operatives, input.userIdAliases)
  const groups = operativeClashGroups({
    operativeBookings: input.bookings.map((booking) => labourInput(booking, zone)),
    people,
    managerIds: clashManagerIdsFromUsers(input.users),
    day: input.day as never,
  })
  return groups
    .map((group): OperativeClashRow => {
      const person = resolveBookingPerson(group.operativeId, people)
      const operative =
        operativesById.get(group.operativeId) || (person.operativeId ? operativesById.get(person.operativeId) : undefined)
      const account = person.accountId ? input.users.find((user) => user.id === person.accountId) : undefined
      const name = operative
        ? `${operative.firstName} ${operative.lastName}`.trim() || String(operative.email)
        : account
          ? `${account.firstName} ${account.surname}`.trim() || String(account.email)
          : 'Operative'
      return {
        group,
        name,
        // 1.53.0: the clash's own day — an overnight booking from the day before is listed on the later day.
        dayKey: group.dayKey,
        places: group.items.map((item) => {
          const booking = input.bookings[item.index]
          return {
            kind: 'operative' as const,
            index: item.index,
            label: clashJobPlaceLabel(jobsById.get(String(booking.projectId))),
            time: clashTimeText(booking, 'operative', slotMinutes(booking, input.day, zone)),
          }
        }),
      }
    })
    .filter((row) => !isErasedPersonRow(row))
    .sort((a, b) => (a.dayKey < b.dayKey ? -1 : a.dayKey > b.dayKey ? 1 : 0))
}

/** Manager and admin double bookings, oldest day first (`managerClashGroups`); an erased person has none. */
export function managerClashRows(input: {
  managerBookings: ReadonlyArray<ClashRowPlaceBooking>
  bookings: ReadonlyArray<ClashRowLabourBooking>
  operatives: ReadonlyArray<ClashRowOperative>
  users: ReadonlyArray<ClashRowUser>
  jobs: ReadonlyArray<ClashRowJob>
  day: WorkingHours
  userIdAliases?: Aliases
  timeZone: string
}): ManagerClashRow[] {
  const zone = zoneOrLondon(input.timeZone)
  const jobsById = jobsByIdAnyCase(input.jobs.map((job) => [job.id, job]))
  const jobTitles = jobsByIdAnyCase(input.jobs.map((job) => [job.id, `${job.jobNumber} ${job.siteName}`.trim()]))
  const usersById = new Map(input.users.map((user) => [user.id, user]))
  const groups = managerClashGroups({
    managerIds: clashManagerIdsFromUsers(input.users),
    people: clashBookingPeople(input.users, input.operatives, input.userIdAliases),
    day: input.day as never,
    managerBookings: input.managerBookings.map((booking) => ({
      id: booking.id,
      userId: booking.userId,
      dayKey: clashBookingDayKey(booking, zone),
      timeSlot: String(booking.timeSlot ?? ''),
      workStartTime: clashClockText(booking.workStartTime),
      workEndTime: clashClockText(booking.workEndTime),
    })),
    operativeBookings: input.bookings.map((booking) => labourInput(booking, zone)),
  })
  return groups
    .map((group): ManagerClashRow => {
      const user = usersById.get(group.userId)
      const name = user ? `${user.firstName || ''} ${user.surname || ''}`.trim() || user.email || 'Manager' : 'Manager'
      return {
        group,
        name,
        personLevel: user ? permissionLevelOf(user) : 'manager',
        dayKey: group.dayKey,
        places: group.items.map((item): ClashRowPlace => {
          if (item.kind === 'manager') {
            const booking = input.managerBookings[item.index]
            return {
              kind: 'manager',
              index: item.index,
              label: managerSiteBookingDisplayTitle(booking as never, jobTitles),
              time: clashTimeText(booking, 'manager', slotMinutes(booking, input.day, zone)),
            }
          }
          const booking = input.bookings[item.index]
          return {
            kind: 'operative',
            index: item.index,
            label: clashJobPlaceLabel(jobsById.get(String(booking.projectId))),
            time: clashTimeText(booking, 'operative', slotMinutes(booking, input.day, zone)),
          }
        }),
      }
    })
    .filter((row) => !isErasedPersonRow(row))
    .sort((a, b) => (a.dayKey < b.dayKey ? -1 : a.dayKey > b.dayKey ? 1 : 0))
}

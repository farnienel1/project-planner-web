/**
 * Rulebook 1.144.0 §21 (P32): a job's Active users — everyone booked on a project or small works with their days and
 * hours — and who may open that screen.
 *
 * Moved from web `lib/projects/activeUsers.ts`, where the iPhone kept its own copy. The number on the job's tile stays
 * `jobTileBadges(...).activeUsers`.
 */
import { dayKeyInZone } from '../orgTime/zoneTime'
import { bookingPersonKeyOf, bookingPersonResolver, type BookingPersonInput } from './bookingPerson'
import { isOpenBookingStatus, normalizeBookingStatus } from './bookings'
import { bookingPayrollHours } from './bookingTimes'
import { idsMatch } from './dailyOverviewPeople'
import { zoneOrLondon } from './dayKeys'
import { isSiteLocationType } from './homeOverview'
import { nameInitials } from './orgSession'
import type { OrgPayrollTimePolicy } from './organizationSettings'
import { standardDayOn, type PayrollTimePolicyState } from './payrollPolicySchedule'
import { permissionLevelOf, userPermissionFlag } from './permissionLevels'
import { timesheetScheduleLabel } from './timesheetPayrollLines'
import { UNKNOWN_BOOKING_PERSON_LABEL, scheduleRowPerson } from './unresolvedBookingPeople'

export type JobActiveUserKind = 'operative' | 'staff' | 'subcontractor'

/** A booking's day (`dateMs`, or `date` as ISO text) and hours fields, as the booking readers give them. */
type ActiveBookingFields = {
  id: string
  dateMs?: number | null
  date?: string | number | null
  timeSlot?: string | null
  workStartTime?: string | null
  workEndTime?: string | null
  isBreakRemoved?: boolean | null
  otMultiplierOverride?: number | null
  /** Hours already worked out for this booking; used as they are. Missing: priced by the pay rule on its own day. */
  paidHours?: number | null
}

export type JobActiveUsersInput = {
  job: { id: string }
  bookings: ReadonlyArray<ActiveBookingFields & { operativeId?: string | null; projectId?: string | null; status?: string | null }>
  managerSiteBookings: ReadonlyArray<ActiveBookingFields & { userId?: string | null; locationId?: string | null; locationType?: string | null }>
  subcontractorBookings?: ReadonlyArray<ActiveBookingFields & { subcontractorId?: string | null; projectId?: string | null; status?: string | null }> | null
  roster: {
    /** Users documents of the organisation (`parseUserDocument`). */
    users: ReadonlyArray<{
      id: string
      firstName?: string | null
      surname?: string | null
      email?: string | null
      formerUserIds?: readonly string[] | null
      sameEmailUserIds?: readonly string[] | null
      permissions?: unknown
      manager?: unknown
    }>
    operatives: ReadonlyArray<{ id: string; firstName?: string | null; lastName?: string | null; email?: string | null }>
    managers?: ReadonlyArray<{ id: string; name?: string | null; email?: string | null }> | null
    subcontractors?: ReadonlyArray<{ id: string; name?: string | null; subcontractorType?: string | null }> | null
    formerPeople?: BookingPersonInput['formerPeople']
  }
  /** One policy, or the organisation's working-hours state (read on each booking's own day, §4.3). */
  policyState?: OrgPayrollTimePolicy | PayrollTimePolicyState | null
  timeZone?: string | null
}

export type JobActiveUserDayRow = { bookingId: string; dayKey: string; dateMs: number; hours: number; hoursText: string; timeText: string }

export type JobActiveUser = {
  /** `op-…`, `staff-…` or `sub-…`: stable for a link to the person's own page. */
  id: string
  /** One key per person (`bookingPersonKey`), or `firm:…`. */
  key: string
  kind: JobActiveUserKind
  /** The person's account, else their Operatives row, else the id stored on the booking; a firm's id. */
  personId: string
  name: string
  subtitle: string
  initials: string
  bookingCount: number
  /** Different days booked (two bookings on one day are one day). */
  days: number
  hours: number
  hoursText: string
  firstDayKey: string
  lastDayKey: string
  firstDateMs: number
  lastDateMs: number
  /** Newest first. */
  dayRows: JobActiveUserDayRow[]
}

/** Hours on the Active users screen: to the nearest half hour ("12.5", "8"). */
export function jobActiveUserHoursText(value: number): string {
  const rounded = Math.round(value * 2) / 2
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)
}

function trimmed(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function instantMs(booking: ActiveBookingFields): number | null {
  const ms = typeof booking.dateMs === 'number' ? booking.dateMs : booking.date == null || booking.date === '' ? NaN : new Date(booking.date).getTime()
  return Number.isFinite(ms) ? ms : null
}

function byName(a: { name: string }, b: { name: string }): number {
  return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
}

/**
 * Everyone booked on the job, by name.
 *
 * - Labour bookings on the job except cancelled ones; manager schedule bookings on it (a project or small works
 *   place); sub contractor firms with an open booking (Confirmed or Tentative). Job ids compare without case.
 * - One person's bookings under any id they go by are one row (guardrail 1). Someone with both labour and manager
 *   schedule bookings has a row of each kind.
 * - `hours` are the pay rule's paid hours (`payrollHoursResult`, multiplier included) for each booking on its own day.
 * - `unlinked`: labour bookings whose person id names nobody in the company, under the week grid's words
 *   (`scheduleRowPerson`: "Unknown person · 6A9632BA", "Former: Jane Smith"). They are apart so a screen can decide.
 */
export function jobActiveUsers(input: JobActiveUsersInput): { people: JobActiveUser[]; unlinked: JobActiveUser[] } {
  const timeZone = zoneOrLondon(input.timeZone)
  const jobId = input.job?.id
  const { users, operatives } = input.roster
  const managers = input.roster.managers ?? []
  const roster: BookingPersonInput = {
    accounts: users.map((user) => ({
      id: user.id,
      email: user.email ?? null,
      formerIds: user.formerUserIds ?? [],
      aliasIds: user.sameEmailUserIds ?? [],
    })),
    operatives: operatives.map((row) => ({ id: row.id, email: row.email ?? null })),
    managers: managers.map((row) => ({ id: row.id, email: row.email ?? null })),
    formerPeople: input.roster.formerPeople ?? [],
  }
  const resolve = bookingPersonResolver(roster)

  const dayRow = (booking: ActiveBookingFields): JobActiveUserDayRow | null => {
    const dateMs = instantMs(booking)
    if (dateMs == null) return null
    const dayKey = dayKeyInZone(new Date(dateMs), timeZone)
    const start = booking.workStartTime || undefined
    const end = booking.workEndTime || undefined
    const hours =
      typeof booking.paidHours === 'number' && Number.isFinite(booking.paidHours)
        ? booking.paidHours
        : bookingPayrollHours({
            timeSlot: booking.timeSlot ?? undefined,
            workStartTime: start,
            workEndTime: end,
            isBreakRemoved: booking.isBreakRemoved === true,
            otMultiplierOverride: booking.otMultiplierOverride ?? null,
            policy: standardDayOn(input.policyState ?? null, dayKey) ?? undefined,
            dayKey,
            timeZone,
          }).totalPaidHours
    return {
      bookingId: booking.id,
      dayKey,
      dateMs,
      hours,
      hoursText: jobActiveUserHoursText(hours),
      timeText: timesheetScheduleLabel(booking.timeSlot ?? '', start, end, booking.isBreakRemoved === true),
    }
  }

  type Group = { storedId: string; rows: JobActiveUserDayRow[] }
  const add = (groups: Map<string, Group>, key: string, storedId: string, booking: ActiveBookingFields) => {
    const row = dayRow(booking)
    if (!row) return
    const group = groups.get(key)
    if (group) group.rows.push(row)
    else groups.set(key, { storedId, rows: [row] })
  }

  const summary = (
    who: Pick<JobActiveUser, 'id' | 'key' | 'kind' | 'personId' | 'name' | 'subtitle'>,
    rows: JobActiveUserDayRow[]
  ): JobActiveUser => {
    const newest = [...rows].sort((a, b) => b.dateMs - a.dateMs)
    const last = newest[0]
    const first = newest[newest.length - 1]
    const hours = rows.reduce((sum, row) => sum + row.hours, 0)
    return {
      ...who,
      initials: nameInitials(who.name),
      bookingCount: rows.length,
      days: new Set(rows.map((row) => row.dayKey)).size,
      hours,
      hoursText: jobActiveUserHoursText(hours),
      firstDayKey: first.dayKey,
      lastDayKey: last.dayKey,
      firstDateMs: first.dateMs,
      lastDateMs: last.dateMs,
      dayRows: newest,
    }
  }

  const userById = (id: string | null) => (id ? users.find((row) => idsMatch(row.id, id)) : undefined)
  const accountName = (user: (typeof users)[number] | undefined): string => {
    const full = `${user?.firstName ?? ''} ${user?.surname ?? ''}`.trim()
    return full || trimmed(user?.email)
  }

  const people: JobActiveUser[] = []
  const unlinked: JobActiveUser[] = []

  const labour = new Map<string, Group>()
  for (const booking of input.bookings) {
    const storedId = trimmed(booking.operativeId)
    if (!storedId || !idsMatch(booking.projectId, jobId) || normalizeBookingStatus(booking.status) === 'Cancelled') continue
    add(labour, bookingPersonKeyOf(storedId, resolve(storedId)), storedId, booking)
  }
  for (const [key, { storedId, rows }] of labour) {
    const person = resolve(storedId)
    const operative = person.operativeId ? operatives.find((row) => idsMatch(row.id, person.operativeId)) : undefined
    const user = userById(person.accountId)
    if (!operative && !user) {
      const manager = person.managerId ? managers.find((row) => idsMatch(row.id, person.managerId)) : undefined
      const name = trimmed(manager?.name) || scheduleRowPerson(storedId, roster).label || UNKNOWN_BOOKING_PERSON_LABEL
      unlinked.push(summary({ id: `op-${storedId}`, key, kind: 'operative', personId: storedId, name, subtitle: 'Operative' }, rows))
      continue
    }
    const name = operative ? `${operative.firstName ?? ''} ${operative.lastName ?? ''}`.trim() : accountName(user) || 'Staff member'
    people.push(
      summary(
        {
          id: `op-${operative ? operative.id : user!.id}`,
          key,
          kind: 'operative',
          personId: user?.id ?? operative!.id,
          name: name || 'Operative',
          subtitle: 'Operative',
        },
        rows
      )
    )
  }

  const staff = new Map<string, Group>()
  for (const booking of input.managerSiteBookings) {
    const storedId = trimmed(booking.userId)
    if (!storedId || !idsMatch(booking.locationId, jobId) || !isSiteLocationType(booking.locationType)) continue
    add(staff, bookingPersonKeyOf(storedId, resolve(storedId)), storedId, booking)
  }
  for (const [key, { storedId, rows }] of staff) {
    const user = userById(resolve(storedId).accountId)
    people.push(
      summary(
        {
          id: `staff-${storedId}`,
          key,
          kind: 'staff',
          personId: user?.id ?? storedId,
          name: accountName(user) || 'Staff member',
          subtitle: userPermissionFlag(user, 'manager') ? 'Manager / staff' : 'Staff',
        },
        rows
      )
    )
  }

  const firms = new Map<string, Group>()
  for (const booking of input.subcontractorBookings ?? []) {
    if (!idsMatch(booking.projectId, jobId) || !isOpenBookingStatus(booking.status)) continue
    const firm = (input.roster.subcontractors ?? []).find((row) => idsMatch(row.id, booking.subcontractorId))
    if (firm) add(firms, firm.id, firm.id, booking)
  }
  for (const [firmId, { rows }] of firms) {
    const firm = (input.roster.subcontractors ?? []).find((row) => row.id === firmId)!
    people.push(
      summary(
        {
          id: `sub-${firm.id}`,
          key: `firm:${firm.id.toLowerCase()}`,
          kind: 'subcontractor',
          personId: firm.id,
          name: trimmed(firm.name) || 'Subcontractor',
          subtitle: trimmed(firm.subcontractorType) || 'Subcontractor',
        },
        rows
      )
    )
  }

  return { people: people.sort(byName), unlinked: unlinked.sort(byName) }
}

/**
 * Who may open a job's Active users: admins and the Super Admin; a manager (the manager flag stored on) whose
 * `managers` row — matched by email — is one of the job's managers (`managerId`, `managerIds`). An operative never,
 * and nobody before the signed-in person has loaded. Both apps' rule before 1.144.0.
 */
export function canViewJobActiveUsers(
  viewer: { email?: string | null } | null | undefined,
  job: { managerId?: string | null; managerIds?: ReadonlyArray<string | null> | null },
  managers: ReadonlyArray<{ id: string; email?: string | null }>
): boolean {
  if (!viewer) return false
  const level = permissionLevelOf(viewer)
  if (level !== 'manager') return level === 'admin'
  const email = trimmed(viewer.email).toLowerCase()
  if (!email || !userPermissionFlag(viewer, 'manager')) return false
  const assigned = [job.managerId, ...(job.managerIds ?? [])]
  return managers.some((row) => trimmed(row.email).toLowerCase() === email && assigned.some((id) => idsMatch(id, row.id)))
}

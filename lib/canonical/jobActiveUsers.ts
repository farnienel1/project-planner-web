/**
 * Rulebook 1.144.0 §21 (P32): a job's Active users — everyone booked on a project or small works with their days and
 * hours — and who may open that screen.
 *
 * Moved from web `lib/projects/activeUsers.ts`, where the iPhone kept its own copy. The number on the job's tile is
 * `jobTileBadges(...).activeUsers`, which folds people with the same `jobBookedPersonFolder` (1.160.0).
 */
import { dayKeyInZone } from '../orgTime/zoneTime'
import { bookingPersonKeyOf, bookingPersonResolver, type BookingPersonInput } from './bookingPerson'
import { isOpenBookingStatus, normalizeBookingStatus } from './bookings'
import { bookingPayrollHours } from './bookingTimes'
import { idsMatch } from './dailyOverviewPeople'
import { zoneOrLondon } from './dayKeys'
import { FORMER_PERSON_CHIP } from './formerPeople'
import { isSiteLocationType } from './homeOverview'
import { jobBookedPersonFolder } from './jobBadges'
import { nameInitials } from './orgSession'
import type { OrgPayrollTimePolicy } from './organizationSettings'
import { standardDayOn, type PayrollTimePolicyState } from './payrollPolicySchedule'
import { permissionLevelOf, userPermissionFlag } from './permissionLevels'
import { personIdSet } from './personIds'
import { isJobManager, type JobManagerFields } from './staffAccess'
import { timesheetScheduleLabel } from './timesheetPayrollLines'
import { UNKNOWN_BOOKING_PERSON_LABEL, UNRESOLVED_BOOKING_PERSON_CHIP, scheduleRowPerson } from './unresolvedBookingPeople'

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
  /** Labour bookings: `operative`; manager schedule bookings: `staff`; both: `staff` for a manager, else `operative`. */
  kind: JobActiveUserKind
  /** Every id their bookings on this job are stored under, their account and their Operatives row (see `findJobActiveUser`). */
  personIds: string[]
  /** True when nobody in the company was found for the bookings: `name` is the week grid's unknown / former label. */
  unresolved: boolean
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
 * - 1.160.0 (owner, 23 Dec): one person is one row, whichever ids and whichever of the two schedules their bookings
 *   are on, folded exactly as the tile counts them (`jobBookedPersonFolder`), so the list and the tile agree.
 * - `hours` are the pay rule's paid hours (`payrollHoursResult`, the booking's own overtime rate and the weekend rule
 *   included) for each booking on its own day, under the working hours in effect that day.
 * - 1.160.0: a person who names nobody in the company is listed under the week grid's words (`scheduleRowPerson`:
 *   "Unknown person · 6A9632BA", "Former: Jane Smith"), with `unresolved` true.
 */
export function jobActiveUsers(input: JobActiveUsersInput): { people: JobActiveUser[] } {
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
    const hours = bookingPayrollHours({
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

  type Group = { storedIds: string[]; /** How many of the rows are labour bookings. */ labour: number; rows: JobActiveUserDayRow[] }
  const add = (groups: Map<string, Group>, key: string, storedId: string, booking: ActiveBookingFields, isLabour = false) => {
    const row = dayRow(booking)
    if (!row) return
    const group = groups.get(key) ?? { storedIds: [], labour: 0, rows: [] }
    group.rows.push(row)
    if (!group.storedIds.some((id) => idsMatch(id, storedId))) group.storedIds.push(storedId)
    if (isLabour) group.labour += 1
    groups.set(key, group)
  }

  const summary = (
    who: Pick<JobActiveUser, 'id' | 'key' | 'kind' | 'personIds' | 'unresolved' | 'personId' | 'name' | 'subtitle'>,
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
  const fold = jobBookedPersonFolder([...users, ...operatives, ...managers], input.roster.formerPeople)
  const booked = new Map<string, Group>()
  for (const booking of input.bookings) {
    const storedId = trimmed(booking.operativeId)
    if (!storedId || !idsMatch(booking.projectId, jobId) || normalizeBookingStatus(booking.status) === 'Cancelled') continue
    add(booked, fold(storedId), storedId, booking, true)
  }
  for (const booking of input.managerSiteBookings) {
    const storedId = trimmed(booking.userId)
    if (!storedId || !idsMatch(booking.locationId, jobId) || !isSiteLocationType(booking.locationType)) continue
    add(booked, fold(storedId), storedId, booking)
  }
  for (const { storedIds, labour, rows } of booked.values()) {
    const found = storedIds.map((id) => ({ id, person: resolve(id) }))
    const accountOf = found.find((row) => row.person.accountId)
    const operativeOf = found.find((row) => row.person.operativeId)
    const managerOf = found.find((row) => row.person.managerId)
    const best = accountOf ?? operativeOf ?? managerOf ?? found[0]
    const user = userById(accountOf?.person.accountId ?? null)
    const operative = operativeOf ? operatives.find((row) => idsMatch(row.id, operativeOf.person.operativeId)) : undefined
    const manager = managerOf ? managers.find((row) => idsMatch(row.id, managerOf.person.managerId)) : undefined
    const unresolved = !user && !operative && !manager
    // Booked as labour only: an operative row; on the manager schedule only: a staff row. On both, a manager's one row
    // is a staff row and anyone else's an operative row.
    const isLabour = labour > 0
    const isManager = userPermissionFlag(user, 'manager') === true || (!user && !operative && Boolean(manager))
    const kind: JobActiveUserKind = !isLabour || (labour < rows.length && isManager) ? 'staff' : 'operative'
    const operativeName = `${operative?.firstName ?? ''} ${operative?.lastName ?? ''}`.trim()
    const name = isLabour ? operativeName || accountName(user) : accountName(user) || operativeName
    const row = scheduleRowPerson(best.id, roster)
    const personIds: string[] = []
    for (const id of [...storedIds, user?.id, operative?.id, manager?.id]) {
      if (id && !personIds.some((known) => idsMatch(known, id))) personIds.push(id)
    }
    const personId = user?.id ?? operative?.id ?? manager?.id ?? best.id
    people.push(
      summary(
        {
          id: `${kind === 'staff' ? 'staff' : 'op'}-${personId}`,
          key: bookingPersonKeyOf(best.id, best.person),
          kind,
          personIds,
          unresolved,
          personId,
          name: name || trimmed(manager?.name) || (unresolved ? row.label ?? UNKNOWN_BOOKING_PERSON_LABEL : isLabour ? 'Operative' : 'Staff member'),
          subtitle: unresolved
            ? row.former ? FORMER_PERSON_CHIP : UNRESOLVED_BOOKING_PERSON_CHIP
            : kind === 'operative' ? 'Operative' : isManager ? 'Manager / staff' : 'Staff',
        },
        rows
      )
    )
  }

  const firms = new Map<string, Group>()
  for (const booking of input.subcontractorBookings ?? []) {
    if (!idsMatch(booking.projectId, jobId) || !isOpenBookingStatus(booking.status)) continue
    const firmId = trimmed(booking.subcontractorId)
    if (firmId) add(firms, firmId.toLowerCase(), firmId, booking)
  }
  for (const [firmKey, { storedIds, rows }] of firms) {
    // A firm that is no longer on the Sub contractors list is still counted by the tile, so it is listed too.
    const firm = (input.roster.subcontractors ?? []).find((row) => idsMatch(row.id, storedIds[0]))
    const personId = firm?.id ?? storedIds[0]
    people.push(
      summary(
        {
          id: `sub-${personId}`,
          key: `firm:${firmKey}`,
          kind: 'subcontractor',
          personIds: [personId],
          unresolved: !firm,
          personId,
          name: trimmed(firm?.name) || 'Subcontractor',
          subtitle: trimmed(firm?.subcontractorType) || 'Subcontractor',
        },
        rows
      )
    )
  }

  return { people: people.sort(byName) }
}

/**
 * The row a link names: its own `id`, else (an older link, `op-…` / `staff-…`) the person who goes by that id. A
 * link to a sub contractor firm never opens a person, nor the reverse.
 */
export function findJobActiveUser(people: readonly JobActiveUser[], rowId: string | null | undefined): JobActiveUser | null {
  const id = trimmed(rowId)
  const exact = people.find((person) => person.id === id)
  if (exact) return exact
  const [, prefix, personId] = /^(op|staff|sub)-(.+)$/.exec(id) ?? []
  if (!prefix) return null
  return (
    people.find((person) => (person.kind === 'subcontractor') === (prefix === 'sub') && person.personIds.some((known) => idsMatch(known, personId))) ?? null
  )
}

/** The signed-in person as `canViewJobActiveUsers` reads them: their users document (or web's user) as it is. */
export type JobActiveUsersViewer = {
  id?: string | null
  email?: string | null
  formerUserIds?: readonly string[] | null
  sameEmailUserIds?: readonly string[] | null
}

/**
 * Who may open a job's Active users: admins and the Super Admin; and (1.160.0, owner 23 Dec) any manager who manages
 * the job, linked by any id they go by — their account, a former or same-email id, or a `managers` row on their email
 * (`isJobManager`, the rule everything else about a job's managers uses). Before 1.160.0 only a `managers` row on the
 * email counted, so a manager linked by account alone was locked out. An operative never, and nobody before the
 * signed-in person has loaded. `roster` (users documents) adds the ids another document of theirs carries.
 */
export function canViewJobActiveUsers(
  viewer: JobActiveUsersViewer | null | undefined,
  job: JobManagerFields | Record<string, unknown> | null | undefined,
  managers: ReadonlyArray<{ id: string; email?: string | null }> | null | undefined,
  roster?: ReadonlyArray<{ id: string; email?: string | null; formerUserIds?: readonly string[] | null; sameEmailUserIds?: readonly string[] | null }> | null
): boolean {
  if (!viewer) return false
  const level = permissionLevelOf(viewer)
  if (level !== 'manager') return level === 'admin'
  const ids = personIdSet(
    { id: trimmed(viewer.id), email: viewer.email, formerUserIds: viewer.formerUserIds, sameEmailUserIds: viewer.sameEmailUserIds },
    roster ?? []
  )
  // The email alone finds a `managers` row; `isJobManager` wants at least one id.
  return isJobManager({ ids: ids.length ? ids : [`email:${trimmed(viewer.email).toLowerCase()}`], email: viewer.email ?? null }, job, managers)
}

/**
 * Rulebook 1.125.0 §11 "The Schedule booking wizard" (Android P193–P197): who can be picked, whether Full day may be
 * booked, the hours figures, and the fields of a custom-hours booking. Before 1.125.0 each app worked these out itself
 * (web `buildSchedulablePeople`, iOS `ScheduleBookablePersonBuilder` and `ScheduleOperativeView`).
 */

import { bookingIdsForAccount } from './bookingPerson'
import { bookingClock } from './bookings'
import { allowedTimeSlotsOnDay } from './bookingSlots'
import { bookingHoursCountText } from './bookingHoursText'
import { formatOverviewHours, bookingPayrollHours } from './bookingTimes'
import { isRoleOnlyPersonName, rosterDisplayName } from './dailyOverviewPeople'
import { parseClockMinutes } from './engine'
import type { OrgPayrollTimePolicy } from './organizationSettings'
import { ghostBadgeLabel, personDedupeKey } from './ghostOperatives'
import { isPlaceholderOperativeRow } from './operativeQualifications'
import { overtimeMultiplierCreateFields } from './payeOvertime'
import { standardDayOn, type PayrollTimePolicyState } from './payrollPolicySchedule'
import { permissionLevelOf, userPermissionFlag } from './permissionLevels'
import { idKey } from './personIds'
import { staffTradeLabel } from './staffTrade'
import { isAnonymisedDeletedProfile, isBookablePerson, personSignUpPending } from './userRosterSegment'
import { bookingOccupiesDay, labourBookingKind } from './warningRows'

type Row = Record<string, unknown>

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

// MARK: - People (P193)

export type SchedulablePerson = {
  /**
   * The id to book: the `operatives` row id, else the users id. File the booking under
   * `bookingPersonIdForWrite({ candidateId: id, … })`.
   */
  id: string
  /** The person's users id, when they have an account. */
  userId: string | null
  /** `operative`: on the Operatives list or at the operative level; `manager`: an admin's or manager's account. */
  kind: 'operative' | 'manager'
  name: string
  email: string
  /** The level shown beside the name. */
  badge: 'Admin' | 'Manager' | 'Operative'
  /** "No app login" for a ghost operative, else null. */
  ghostBadge: string | null
  /** `staffTradeLabel`. */
  trade: string
  /** Every id a booking of theirs may be filed under. */
  bookingIds: string[]
  /** They already have a booking on this job (any day, a status that occupies the day). */
  hasBookingOnJob: boolean
}

/**
 * Whether an account is booked as an operative, as a manager, or not offered (null). The level is `permissionLevelOf`
 * (§11), never a switch read by an app: the operative role or operative mode is an operative whatever the Manager
 * switch says; an admin is a manager here. A person with no level at all (no role the apps write and no switch) is not
 * offered until someone gives them one — Settings → Data health lists them — as both apps already did.
 */
export function schedulablePersonKind(user: unknown): 'operative' | 'manager' | null {
  const level = permissionLevelOf(user)
  const role = text((user as Row | null)?.role).toLowerCase()
  return labourBookingKind({
    isActive: (user as Row | null)?.isActive !== false,
    isOperativeMode: level === 'operative',
    isManager: level === 'manager' && (userPermissionFlag(user, 'manager') || role === 'manager'),
    isAdmin: level === 'admin',
    isSuperAdmin: false,
  })
}

function badgeOf(user: Row | undefined): SchedulablePerson['badge'] {
  if (!user) return 'Operative'
  if (permissionLevelOf(user) === 'admin') return 'Admin'
  return schedulablePersonKind(user) === 'manager' ? 'Manager' : 'Operative'
}

/**
 * The people who may be picked for a new booking on a job (Schedule booking, Select people), one entry per person, by
 * name. `operatives` and `users` are the organisation's documents as stored, or as `parseOperativeDocument` /
 * `parseUserDocument` return them.
 * 1. Active Operatives rows (never a placeholder, an anonymised profile, or a row on the email of someone whose sign-up
 *    is pending); 2. operative-level accounts with no such row (ghosts included); 3. admins' and managers' accounts.
 * Only `isBookablePerson` accounts. People are one entry per `personDedupeKey` (email, else id).
 */
export function schedulablePeople(input: {
  operatives?: ReadonlyArray<Row> | null
  users?: ReadonlyArray<Row> | null
  /** The job being booked and the bookings loaded, for `hasBookingOnJob`. */
  jobId?: string | null
  bookings?: ReadonlyArray<{ operativeId?: string | null; projectId?: string | null; status?: string | null }> | null
}): SchedulablePerson[] {
  const operatives = (input?.operatives || []).filter((row) => row && text(row.id))
  const users = (input?.users || []).filter((user) => user && text(user.id) && !isAnonymisedDeletedProfile(user))
  const accepted = users.filter((user) => !personSignUpPending(user))
  const acceptedEmails = new Set(accepted.map((user) => idKey(user.email)).filter(Boolean))
  const pendingEmails = new Set(
    users.filter((user) => personSignUpPending(user)).map((user) => idKey(user.email)).filter((email) => email && !acceptedEmails.has(email))
  )
  const job = idKey(input?.jobId)
  const bookedOnJob = new Set(
    (input?.bookings || [])
      .filter((booking) => booking && job && idKey(booking.projectId) === job && (!text(booking.status) || bookingOccupiesDay(booking.status)))
      .map((booking) => idKey(booking.operativeId))
      .filter(Boolean)
  )
  const catalogue = operatives.map((row) => ({ id: text(row.id), email: text(row.email) || null }))
  const people: SchedulablePerson[] = []
  const seen = new Set<string>()
  const add = (person: { id: string; email: string; name: string; kind: SchedulablePerson['kind']; user?: Row; trade: string }) => {
    const key = personDedupeKey({ id: person.id, email: person.email })
    if (!person.name || !key || seen.has(key)) return
    seen.add(key)
    const ids = person.user
      ? bookingIdsForAccount(
          {
            id: text(person.user.id),
            email: text(person.user.email),
            formerIds: Array.isArray(person.user.formerUserIds) ? (person.user.formerUserIds as string[]) : [],
            aliasIds: Array.isArray(person.user.sameEmailUserIds) ? (person.user.sameEmailUserIds as string[]) : [],
          } as Parameters<typeof bookingIdsForAccount>[0],
          catalogue as Parameters<typeof bookingIdsForAccount>[1]
        )
      : []
    if (!ids.some((id) => idKey(id) === idKey(person.id))) ids.push(person.id)
    people.push({
      id: person.id,
      userId: person.user ? text(person.user.id) : null,
      kind: person.kind,
      name: person.name,
      email: person.email,
      badge: badgeOf(person.user),
      ghostBadge: ghostBadgeLabel(person.user as never) || null,
      trade: person.trade,
      bookingIds: ids,
      hasBookingOnJob: ids.some((id) => bookedOnJob.has(idKey(id))),
    })
  }

  for (const row of operatives) {
    const email = idKey(row.email)
    if (row.isActive === false || isPlaceholderOperativeRow(row) || (email && pendingEmails.has(email))) continue
    if (isAnonymisedDeletedProfile({ email: text(row.email), firstName: text(row.firstName), surname: text(row.lastName) })) continue
    const user =
      (email ? accepted.find((candidate) => idKey(candidate.email) === email) : undefined) ??
      accepted.find((candidate) => idKey(candidate.id) === idKey(row.id))
    add({
      id: text(row.id),
      email: text(row.email),
      name: rosterDisplayName({ firstName: text(row.firstName), surname: text(row.lastName), email: text(row.email) }),
      kind: 'operative',
      user,
      trade: staffTradeLabel(row.tradeTypePreset, row.tradeTypeCustom),
    })
  }
  for (const kind of ['operative', 'manager'] as const) {
    for (const user of users) {
      if (!isBookablePerson(user) || schedulablePersonKind(user) !== kind) continue
      const name = rosterDisplayName({ firstName: text(user.firstName), surname: text(user.surname), email: text(user.email) })
      if (isRoleOnlyPersonName(name)) continue
      add({ id: text(user.id), email: text(user.email), name, kind, user, trade: staffTradeLabel(user.tradeTypePreset, user.tradeTypeCustom) })
    }
  }
  return people.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || a.id.localeCompare(b.id))
}

// MARK: - Full day (P195)

/**
 * Whether "Full day" may be booked for the chosen days: every day offers it (`allowedTimeSlotsOnDay`: Monday–Friday
 * only) and has a working day whose finish is after its start, under the working hours in effect on it. False with no
 * day chosen.
 */
export function canBookStandardDayWindow(
  policy: OrgPayrollTimePolicy | PayrollTimePolicyState | null | undefined,
  dayKeys: ReadonlyArray<string> | null | undefined,
  timeZone?: string | null
): boolean {
  const days = (dayKeys || []).filter((key) => /^\d{4}-\d{2}-\d{2}$/.test(String(key)))
  if (days.length === 0) return false
  return days.every((key) => {
    if (!allowedTimeSlotsOnDay(key, null, timeZone).includes('FULL DAY')) return false
    // The stored times, not `halfDayWindows`, which replaces an unusable day with the default one.
    const rules = standardDayOn(policy, key) as OrgPayrollTimePolicy | null
    const start = parseClockMinutes(rules?.standardDayStart)
    const end = parseClockMinutes(rules?.standardDayEnd)
    return start !== null && end !== null && end > start
  })
}

// MARK: - Custom hours (P196)

export const CUSTOM_HOURS_MISSING_MESSAGE = 'Choose a start and an end time.'
export const CUSTOM_HOURS_ORDER_MESSAGE = 'Choose an end time after the start time.'

export type CustomHoursBookingFields = {
  timeSlot: 'CUSTOM_HOURS'
  workStartTime: string
  workEndTime: string
  isBreakRemoved: boolean
  otMultiplierOverride?: number
}

/**
 * The fields of a custom-hours booking from what the person chose, ready for `bookingSavePlan`, `bookingCreateDocument`
 * and `managerSiteBookingCreateDocument`: the `CUSTOM_HOURS` slot, "HH:mm" times, the "No unpaid break" choice, and the
 * overtime rate only when it differs from the organisation's that day (`overtimeMultiplierCreateFields`). Refused when a
 * time is missing or the finish is not after the start (both apps refuse it today; a stored overnight booking is still
 * read and paid as §8 says). Start, finish and break to open the editor with are `customHoursPrefillForDays`; the lunch
 * break question before saving is `customHoursBreakWarning`.
 */
export function customHoursBookingFields(input: {
  startTime?: string | null
  endTime?: string | null
  isBreakRemoved?: boolean | null
  /** The overtime rate on screen, and the organisation's for that day (`overtimeRateCreateControl`). */
  chosenMultiplier?: number | null
  organizationMultiplier?: number | null
}): { ok: true; fields: CustomHoursBookingFields } | { ok: false; message: string } {
  const start = bookingClock(input?.startTime)
  const end = bookingClock(input?.endTime)
  const startMinutes = parseClockMinutes(start)
  const endMinutes = parseClockMinutes(end)
  if (!start || !end || startMinutes === null || endMinutes === null) return { ok: false, message: CUSTOM_HOURS_MISSING_MESSAGE }
  if (endMinutes <= startMinutes) return { ok: false, message: CUSTOM_HOURS_ORDER_MESSAGE }
  const rate =
    typeof input.chosenMultiplier === 'number' && typeof input.organizationMultiplier === 'number'
      ? overtimeMultiplierCreateFields({ chosen: input.chosenMultiplier, organizationMultiplier: input.organizationMultiplier })
      : {}
  return {
    ok: true,
    fields: { timeSlot: 'CUSTOM_HOURS', workStartTime: start, workEndTime: end, isBreakRemoved: input.isBreakRemoved === true, ...rate },
  }
}

// MARK: - Hours totals (P194)

export type ScheduleBookingChoice = {
  timeSlot: string
  workStartTime?: string | null
  workEndTime?: string | null
  isBreakRemoved?: boolean | null
  otMultiplierOverride?: number | null
}

export type ScheduleBookingHoursTotals = {
  /** Paid hours over every person and day (the pay rule, `payrollHoursResult`, under each day's working hours). */
  totalPaidHours: number
  /** "48 hours". */
  totalText: string
  /** Person-days. */
  shifts: number
  /** "6 shifts" / "1 shift". */
  shiftsText: string
  /** One figure when every chosen day books the same paid hours and nobody has hours of their own; else null. */
  paidHoursPerDay: number | null
  /** "8", "Mixed / custom", or "–" with no day chosen. */
  paidHoursPerDayText: string
  /** Each person's own total. */
  people: Array<{ personId: string; paidHours: number; hoursText: string; shifts: number }>
}

/**
 * The wizard's figures. `choice` is the hours for everyone; `choiceByDay` a day's own; a person's `choiceByDay` their
 * own. A person's `dayKeys` are the days they are booked on when some were dropped (missing = every chosen day).
 */
export function scheduleBookingHoursTotals(input: {
  dayKeys: ReadonlyArray<string>
  choice?: ScheduleBookingChoice | null
  choiceByDay?: Readonly<Record<string, ScheduleBookingChoice>> | null
  people?: ReadonlyArray<{
    personId: string
    dayKeys?: ReadonlyArray<string> | null
    choiceByDay?: Readonly<Record<string, ScheduleBookingChoice>> | null
  }> | null
  policy?: OrgPayrollTimePolicy | PayrollTimePolicyState | null
  timeZone?: string | null
}): ScheduleBookingHoursTotals {
  const days = [...new Set((input?.dayKeys || []).filter((key) => /^\d{4}-\d{2}-\d{2}$/.test(String(key))))].sort()
  const paid = (choice: ScheduleBookingChoice | null | undefined, dayKey: string): number =>
    choice
      ? bookingPayrollHours({
          timeSlot: choice.timeSlot,
          workStartTime: choice.workStartTime ?? undefined,
          workEndTime: choice.workEndTime ?? undefined,
          isBreakRemoved: choice.isBreakRemoved === true,
          otMultiplierOverride: choice.otMultiplierOverride ?? undefined,
          dayKey,
          policy: standardDayOn(input.policy, dayKey) as OrgPayrollTimePolicy | undefined,
          timeZone: input.timeZone ?? undefined,
        } as Parameters<typeof bookingPayrollHours>[0]).totalPaidHours
      : 0
  const baseOn = (dayKey: string) => input.choiceByDay?.[dayKey] ?? input.choice ?? null
  let hasOwnHours = false
  const people = (input?.people || []).filter((person) => person && text(person.personId)).map((person) => {
    const own = person.dayKeys ? days.filter((key) => person.dayKeys!.includes(key)) : days
    let hours = 0
    for (const key of own) {
      const choice = person.choiceByDay?.[key]
      if (choice) hasOwnHours = true
      hours += paid(choice ?? baseOn(key), key)
    }
    return { personId: person.personId, paidHours: round(hours), hoursText: formatOverviewHours(hours), shifts: own.length, raw: hours }
  })
  const total = people.reduce((sum, person) => sum + person.raw, 0)
  const shifts = people.reduce((sum, person) => sum + person.shifts, 0)
  const perDay = [...new Set(days.map((key) => formatOverviewHours(paid(baseOn(key), key))))]
  const single = !hasOwnHours && perDay.length === 1 ? Number(perDay[0]) : null
  return {
    totalPaidHours: round(total),
    totalText: bookingHoursCountText(total),
    shifts,
    shiftsText: `${shifts} ${shifts === 1 ? 'shift' : 'shifts'}`,
    paidHoursPerDay: single,
    paidHoursPerDayText: days.length === 0 ? '–' : single === null ? 'Mixed / custom' : perDay[0],
    people: people.map(({ raw: _raw, ...person }) => person),
  }
}

function round(value: number): number {
  return Math.round(value * 100) / 100
}

/**
 * Rulebook 1.125.0 §11 "The Schedule booking wizard" (Android P193–P197): who can be picked, whether Full day may be
 * booked, the hours figures, and the fields of a custom-hours booking. Before 1.125.0 each app worked these out itself
 * (web `buildSchedulablePeople`, iOS `ScheduleBookablePersonBuilder` and `ScheduleOperativeView`).
 */

import { bookingClock, normalizeBookingTimeSlot } from './bookings'
import { allowedTimeSlotsOnDay } from './bookingSlots'
import { bookingHoursCountText } from './bookingHoursText'
import { formatOverviewHours, bookingPayrollHours } from './bookingTimes'
import { isRoleOnlyPersonName, rosterDisplayName } from './dailyOverviewPeople'
import { formatClockMinutes, parseClockMinutes } from './engine'
import type { OrgPayrollTimePolicy } from './organizationSettings'
import { ghostBadgeLabel } from './ghostOperatives'
import { isPlaceholderOperativeRow } from './operativeQualifications'
import { compareOperativeRows } from './operativeRowPreference'
import { overtimeMultiplierCreateFields, overtimeMultiplierValid, OVERTIME_MULTIPLIER_MESSAGE } from './payeOvertime'
import { standardDayOn, type PayrollTimePolicyState } from './payrollPolicySchedule'
import { unpaidBreakAppliesOnDay } from './payrollHours'
import { documentInstantMs } from './peopleDocuments'
import { permissionLevelOf, userPermissionFlag } from './permissionLevels'
import { compareNameThenId } from './nameOrder'
import { idKey } from './personIds'
import { rosterPeople } from './scheduleSources'
import { bookingJobId } from './staffAccess'
import { staffTradeLabel } from './staffTrade'
import { taskPersonKeys } from './taskPeople'
import { revisedPayrollLineTimesError } from './timesheetLineEdit'
import { isAnonymisedDeletedProfile, isBookablePerson, isGhostUser, personSignUpPending } from './userRosterSegment'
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

function compareIds(a: Row, b: Row): number {
  return idKey(a.id) < idKey(b.id) ? -1 : 1
}

function list(value: unknown): Row[] {
  return (Array.isArray(value) ? value : []).filter((row) => row && typeof row === 'object') as Row[]
}

/** The account that speaks for a person: `rosterPeople` for one email, one with a level first, a login before a ghost,
 * then the lowest id. */
function speakingAccount(accounts: Row[]): Row | undefined {
  const folded = rosterPeople(
    accounts.map((user) => ({
      id: text(user.id),
      email: text(user.email),
      passwordSet: !personSignUpPending(user),
      isActive: user.isActive !== false,
      firstName: text(user.firstName),
      surname: text(user.surname),
      admin: permissionLevelOf(user) === 'admin',
      listed: schedulablePersonKind(user) !== null,
      updatedAtMs: documentInstantMs(user.updatedAtMs) ?? documentInstantMs(user.updatedAt),
      user,
    }))
  ).people.map((person) => person.user)
  return folded.sort(
    (a, b) =>
      Number(schedulablePersonKind(a) === null) - Number(schedulablePersonKind(b) === null) ||
      Number(isGhostUser(a)) - Number(isGhostUser(b)) ||
      compareIds(a, b)
  )[0]
}

/**
 * The people who may be picked for a new booking on a job (Schedule booking, Select people), by name. `operatives` and
 * `users` are the organisation's documents as stored, or as `parseOperativeDocument` / `parseUserDocument` return them.
 * ONE entry per person: every record of theirs — users documents, former ids, Operatives rows on their email, rows with
 * no email linked to them — is folded with `taskPersonKeys` (§21).
 * - On the Operatives list (an active, real row on their email, or a row with no account they can book under): that row,
 *   `operative`. Of several, the one holding qualifications, then the newest, then the lowest id.
 * - Otherwise their account: an operative (ghosts included), or an admin or manager.
 * Never a person all of whose accounts are pending, and never through a row when their account was deactivated — except
 * a row on that account's own email, as before 1.125.0 (deactivating the person switches such a row off).
 */
export function schedulablePeople(input: {
  operatives?: ReadonlyArray<Row> | null
  users?: ReadonlyArray<Row> | null
  /** The job being booked and the bookings loaded, for `hasBookingOnJob`: labour bookings, and managers' own (below). */
  jobId?: string | null
  bookings?: ReadonlyArray<{ operativeId?: string | null; projectId?: string | null; status?: string | null }> | null
  /** Managers' and admins' own bookings, as stored; one not on a job (office, working from home) never counts. */
  managerSiteBookings?: ReadonlyArray<{ userId?: string | null; locationType?: string | null; locationId?: string | null; status?: string | null }> | null
}): SchedulablePerson[] {
  const deleted = new Set(list(input?.users).filter((user) => isAnonymisedDeletedProfile(user)).map((user) => idKey(user.id)))
  const operatives = list(input?.operatives).filter(
    (row) =>
      text(row.id) &&
      !(!text(row.email) && [row.id, row.linkedUserId, row.userId, row.uid].some((id) => idKey(id) && deleted.has(idKey(id)))) &&
      !isPlaceholderOperativeRow(row) &&
      !isAnonymisedDeletedProfile({ email: text(row.email), firstName: text(row.firstName), surname: text(row.lastName) })
  )
  const users = list(input?.users).filter((user) => text(user.id) && !isAnonymisedDeletedProfile(user))
  const job = idKey(input?.jobId)
  const onJob = [
    ...list(input?.bookings).map((booking) => ({ status: text(booking.status), jobId: booking.projectId, personId: booking.operativeId })),
    ...list(input?.managerSiteBookings).map((booking) => ({
      status: text(booking.status),
      jobId: bookingJobId({ ...booking, collection: 'managerSiteBookings' }),
      personId: booking.userId,
    })),
  ].filter((booking) => job && idKey(booking.jobId) === job && (!booking.status || bookingOccupiesDay(booking.status)))
  const bookedOnJob = new Set(onJob.map((booking) => idKey(booking.personId)).filter(Boolean))

  const ids = (value: unknown) => (Array.isArray(value) ? value : [])
  const { keys } = taskPersonKeys({
    managers: [],
    // A row with an email is that email's person, as every booking reader joins it (`operativeRowAccount`): its stored
    // link counts only when it has no email, so a wrong link never turns two people into one.
    operatives: operatives.map((row) => (text(row.email) ? { id: text(row.id), email: text(row.email) } : row)) as never,
    roster: users.map((user) => ({ ...user, formerUserIds: ids(user.formerUserIds), sameEmailUserIds: ids(user.sameEmailUserIds) })) as never,
  })
  const groups = new Map<string, { rows: Row[]; accounts: Row[] }>()
  const groupOf = (id: unknown) => {
    const key = keys[idKey(id)] ?? `id:${idKey(id)}`
    const group = groups.get(key) ?? { rows: [], accounts: [] }
    groups.set(key, group)
    return group
  }
  for (const row of operatives) groupOf(row.id).rows.push(row)
  for (const user of users) groupOf(user.id).accounts.push(user)

  const people: SchedulablePerson[] = []
  for (const { rows, accounts } of groups.values()) {
    const account = speakingAccount(accounts.filter((user) => isBookablePerson(user)))
    const emails = new Set(accounts.filter((user) => !personSignUpPending(user)).map((user) => idKey(user.email)).filter(Boolean))
    const activeRows = rows
      .filter((row) => row.isActive !== false)
      .sort(compareOperativeRows)
    const listed = activeRows.filter((row) => accounts.length === 0 || emails.has(idKey(row.email)))
    const kind = account ? schedulablePersonKind(account) : null
    const rowName = (row: Row) => rosterDisplayName({ firstName: text(row.firstName), surname: text(row.lastName), email: text(row.email) })
    const accountName = account ? rosterDisplayName({ firstName: text(account.firstName), surname: text(account.surname), email: text(account.email) }) : ''
    const ghostAccount = account && isGhostUser(account)
    // A deactivated ghost's own row is never a way round the deactivation.
    const row = !account && accounts.some((user) => isGhostUser(user)) ? undefined : listed.find(rowName)
    // Someone with no level is offered through their Operatives row only, whichever way it names them.
    const linkedRow = account && !kind && !row ? activeRows.find(rowName) : undefined
    const chosen = ghostAccount ? undefined : row ?? linkedRow
    if (!chosen && (!account || !kind || !accountName || isRoleOnlyPersonName(accountName))) continue
    const user = account ?? accounts.filter((candidate) => !personSignUpPending(candidate)).sort(compareIds)[0]
    const id = text((chosen ?? account)!.id)
    const trade = staffTradeLabel((chosen ?? account)!.tradeTypePreset, (chosen ?? account)!.tradeTypeCustom)
    const ids: string[] = []
    const addId = (value: unknown) => {
      if (text(value) && !ids.some((known) => idKey(known) === idKey(value))) ids.push(text(value))
    }
    addId(id)
    if (user) addId(user.id)
    for (const other of accounts) {
      addId(other.id)
      for (const alias of [other.formerUserIds, other.sameEmailUserIds]) if (Array.isArray(alias)) alias.forEach(addId)
    }
    rows.forEach((other) => addId(other.id))
    people.push({
      id,
      userId: user ? text(user.id) : null,
      kind: chosen ? 'operative' : kind!,
      name: chosen ? rowName(chosen) : accountName,
      email: text(chosen?.email) || text(user?.email),
      badge: badgeOf(user),
      ghostBadge: ghostBadgeLabel(user as never) || null,
      trade,
      bookingIds: ids,
      hasBookingOnJob: ids.some((known) => bookedOnJob.has(idKey(known))),
    })
  }
  return people.sort(compareNameThenId)
}

// MARK: - Full day (P195)

/** Real "YYYY-MM-DD" days only. */
function dayKeyList(value: unknown): string[] {
  return (Array.isArray(value) ? value : []).filter((key) => {
    if (typeof key !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return false
    const at = new Date(`${key}T00:00:00Z`)
    return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === key
  })
}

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
  const days = dayKeyList(dayKeys)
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

/**
 * Rulebook 1.126.0 (P206): why a booking's custom start and finish cannot be used, or null. A time missing or not a clock
 * time, or a finish that is not after the start. `allowOvernight` is for a timesheet line the reviewer edits, where a
 * finish before the start runs past midnight and only missing or equal times are refused (`revisedPayrollLineTimesError`).
 * Every screen with a start and a finish asks this, when a time is picked and again before saving.
 */
export function customHoursTimesError(
  startTime: string | null | undefined,
  endTime: string | null | undefined,
  options?: { allowOvernight?: boolean } | null
): string | null {
  const start = bookingClock(startTime)
  const end = bookingClock(endTime)
  if (options?.allowOvernight === true) return revisedPayrollLineTimesError(start, end)
  const startMinutes = parseClockMinutes(start)
  const endMinutes = parseClockMinutes(end)
  if (startMinutes === null || endMinutes === null) return CUSTOM_HOURS_MISSING_MESSAGE
  return endMinutes <= startMinutes ? CUSTOM_HOURS_ORDER_MESSAGE : null
}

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
 * time is missing, the overtime rate is not one that can be booked, or the finish is not after the start (both apps refuse it today; a stored overnight booking is still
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
  const timesError = customHoursTimesError(start, end)
  if (timesError || !start || !end) return { ok: false, message: timesError ?? CUSTOM_HOURS_MISSING_MESSAGE }
  const chosen = input.chosenMultiplier == null || Number.isNaN(Number(input.chosenMultiplier)) ? null : Number(input.chosenMultiplier)
  // The organisation's rate not known: the chosen rate is stored, never lost. Left at the organisation's rate, which
  // may be off the 0.25 steps (×1.33), nothing is stored and nothing is refused.
  const organization = input.organizationMultiplier ?? Number.NaN
  const unchanged = chosen !== null && Math.abs(chosen - organization) < 1e-9
  if (chosen !== null && !unchanged && !overtimeMultiplierValid(chosen)) return { ok: false, message: OVERTIME_MULTIPLIER_MESSAGE }
  const rate = unchanged ? {} : overtimeMultiplierCreateFields({ chosen, organizationMultiplier: organization })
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
  const days = [...new Set(dayKeyList(input?.dayKeys))].sort()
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
  const people = (Array.isArray(input?.people) ? input.people : []).filter((person) => person && text(person.personId)).map((person) => {
    const own = Array.isArray(person.dayKeys) ? days.filter((key) => person.dayKeys!.includes(key)) : days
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

// MARK: - One person's line, on site, wheels (P210–P212, 1.127.0)

/** Shown when a person's chosen days do not all read the same. */
export const BOOKING_PERSON_HOURS_VARY_TEXT = 'Varies by day · tap to edit'

/**
 * The hours line under a person in the wizard: "FULL DAY · 07:30–16:00", "AM", "PM", or their own times with " · no break"
 * (only on a day that takes an unpaid break off) and " · OT 2×" (a rate of the booking's own). Days that read
 * differently give `BOOKING_PERSON_HOURS_VARY_TEXT`. '' with no day, or custom hours still missing a time.
 */
export function bookingPersonHoursText(input: {
  days: ReadonlyArray<{ dayKey: string; choice: ScheduleBookingChoice }>
  policy?: OrgPayrollTimePolicy | PayrollTimePolicyState | null
  timeZone?: string | null
}): string {
  const lines = (Array.isArray(input?.days) ? input.days : []).map(({ dayKey, choice }) => {
    const slot = normalizeBookingTimeSlot(choice?.timeSlot)
    const rules = standardDayOn(input.policy, dayKey) as OrgPayrollTimePolicy
    if (slot === 'AM' || slot === 'PM') return slot
    const start = bookingClock(choice?.workStartTime)
    const end = bookingClock(choice?.workEndTime)
    if (slot === 'CUSTOM_HOURS' && (!start || !end)) return ''
    if (slot !== 'CUSTOM_HOURS') return `FULL DAY · ${rules.standardDayStart}–${rules.standardDayEnd}`
    const noBreak = choice.isBreakRemoved === true && unpaidBreakAppliesOnDay(rules, dayKey, input.timeZone)
    const rate = overtimeMultiplierValid(choice.otMultiplierOverride) ? ` · OT ${formatOverviewHours(Number(choice.otMultiplierOverride))}×` : ''
    return `${start}–${end}${noBreak ? ' · no break' : ''}${rate}`
  })
  if (lines.length === 0) return ''
  return new Set(lines).size === 1 ? lines[0] : BOOKING_PERSON_HOURS_VARY_TEXT
}

/**
 * Time on site: finish minus start, breaks included ("9h on site"). Null without two times, or when the finish is not
 * after the start; `allowOvernight` (a reviewed timesheet line) reads an earlier finish as the next day.
 */
export function bookingOnSiteHours(
  start: unknown,
  end: unknown,
  options: { allowOvernight?: boolean } = {}
): { hours: number; text: string } | null {
  const from = parseClockMinutes(bookingClock(start))
  const to = parseClockMinutes(bookingClock(end))
  if (from === null || to === null) return null
  const span = to - from + (options.allowOvernight && to < from ? 24 * 60 : 0)
  if (span <= 0) return null
  const hours = round(span / 60)
  return { hours, text: `${formatOverviewHours(hours)}h on site` }
}

/**
 * Android P583: a booking's start and finish are picked in steps of 15 minutes (§4.3 "Booking custom times keep their own
 * 15-minute step"), 00:00 to `BOOKING_WHEEL_LATEST`, on every screen. The only other limit is `customHoursTimesError`.
 */
export const BOOKING_TIME_STEP_MINUTES = 15
export const BOOKING_WHEEL_LATEST = '23:45'

/** What a start and a finish wheel show when there is no time to open on. */
export const BOOKING_WHEEL_FALLBACK = { start: '08:00', end: '16:30' } as const

/**
 * What the quarter-hour wheels open on: the nearest quarter hour to each time (07:20 → 07:15; the later one when it is
 * half way), never past 23:45; `BOOKING_WHEEL_FALLBACK` for a missing or unreadable time. `moved` is true for a time that
 * is not on a quarter hour: the app keeps the stored time when that wheel is not touched. `midnightFinish` (1.166.0,
 * owner 24 Dec): the stored finish is exactly 24:00, so the finish wheel offers 24:00 as one more choice after 23:45 and
 * opens on it. No other booking is offered midnight.
 */
export function bookingWheelTimes(
  start: unknown,
  end: unknown
): { start: string; end: string; startMoved: boolean; endMoved: boolean; midnightFinish: boolean } {
  const open = (value: unknown, fallback: string) => {
    const minutes = parseClockMinutes(bookingClock(value))
    if (minutes === null) return { time: fallback, moved: false }
    const nearest = Math.min(Math.round(minutes / BOOKING_TIME_STEP_MINUTES) * BOOKING_TIME_STEP_MINUTES, 24 * 60 - BOOKING_TIME_STEP_MINUTES)
    return { time: formatClockMinutes(nearest), moved: nearest !== minutes }
  }
  const from = open(start, BOOKING_WHEEL_FALLBACK.start)
  const to = open(end, BOOKING_WHEEL_FALLBACK.end)
  const midnightFinish = parseClockMinutes(bookingClock(end)) === 24 * 60
  return { start: from.time, end: to.time, startMoved: from.moved, endMoved: to.moved, midnightFinish }
}

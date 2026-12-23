/**
 * Rulebook 1.146.0 §5 "Book labour" (P214, P215, P216 from the Android chat): who Book labour lists on a day, the words
 * on each row and the clock page for one person. The list was web `lib/book-labour/candidates.ts` and is moved unchanged:
 * exactly the day's `unbookedLabourRowsOnDay` people, then its "Half-day unbooked" (`leave_cover`) people, in the
 * viewer's warning scope — the same rows as Warnings and Daily Overview. Plain JSON in and out.
 */

import { schedulablePersonKind, type ScheduleBookingChoice } from './bookingWizard'
import { allowedTimeSlotsOnDay, customHoursPrefillForDays } from './bookingSlots'
import {
  holidayRecordLabourInput,
  leaveCoverageRowsForDays,
  rosterDisplayName,
  type LeaveCoverageRowsForDaysInput,
} from './dailyOverviewPeople'
import { formatClockMinutes, nextCalendarDayKey, overnightCarryInterval, parseClockMinutes, slotInterval } from './engine'
import { leaveCoverBookingWindow } from './leaveCoverage'
import { DEFAULT_PAYROLL_POLICY, type OrgPayrollTimePolicy } from './organizationSettings'
import { unpaidBreakAppliesOnDay } from './payrollHours'
import { bookingStandardDayOn, standardDayOn, type PayrollTimePolicyState } from './payrollPolicySchedule'
import { effectivePermissions } from './permissionLevels'
import { idKey } from './personIds'
import { personDayHours, preferBookableAccount, type PersonDayBooking, type PersonDayHours } from './scheduleQuickAdd'
import { isWarningRowInScope, type WarningScope } from './staffAccess'
import { staffTradeLabel } from './staffTrade'
import { unbookedLabourInputFromRecords, type UnbookedRecordsInput } from './unbookedLabourInput'
import { isAnonymisedDeletedProfile, isBookablePerson } from './userRosterSegment'
import { bookingOccupiesDay, unbookedLabourRowsOnDay } from './warningRows'
import { dayKeyInZone } from '../orgTime/zoneTime'

type Row = Record<string, unknown>

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function list<T>(value: ReadonlyArray<T> | null | undefined): T[] {
  return (Array.isArray(value) ? value : []).filter((row) => row && typeof row === 'object') as T[]
}

const emailKey = (value: unknown): string => text(value).toLowerCase()

// MARK: - Role chips (P216)

/**
 * The level chips on a person's row: "Operative" alone for an operative; otherwise "Manager" and / or "Admin" (an admin
 * has both); "User" for someone with neither. Read from the level (`effectivePermissions`, §11), never a stored switch
 * alone. The trade chip after them is the row's `tradeDisplay`.
 */
export function personRoleChips(user: unknown): string[] {
  const permissions = effectivePermissions(user ?? {})
  if (permissions.operativeMode) return ['Operative']
  const chips: string[] = []
  if (permissions.manager) chips.push('Manager')
  if (permissions.adminAccess) chips.push('Admin')
  return chips.length > 0 ? chips : ['User']
}

// MARK: - The list (P214)

/**
 * Whether this viewer's scope (`warningScopeFor`) can list unbooked labour at all. False (an operative, or a viewer who
 * cannot read every booking) shows "no access", never "Everyone is booked". No scope: everyone is listed.
 */
export function warningScopeListsUnbookedLabour(scope: WarningScope | null | undefined): boolean {
  return !scope || scope.kind !== 'jobs' || scope.unbookedLabour === true
}

export type BookLabourLeaveCover = {
  leaveLabel: 'AM' | 'PM' | 'Full day'
  /** The half that should be booked. */
  workingLabel: 'AM' | 'PM'
  missingHours: number
  /** The custom hours to open with: the first uncovered stretch (`leaveCoverBookingWindow`). */
  hours: { start: string; end: string } | null
  /** The Warnings row's message. */
  message: string
  /** The line under the person: "AM annual leave · book the PM 11:45–16:00". */
  line: string
}

export type BookLabourRow = {
  /** The person's account; every row has one. */
  userId: string
  /** The rulebook person key of the row that listed them. */
  personKey: string
  /** The Operatives row the rule names, as stored; null when they have none. */
  operativeRowId: string | null
  /** The id a labour booking starts from (their row, else their account); file it with `bookingPersonIdForWrite` (§11). */
  bookingOperativeId: string
  /** `operative` → a labour booking; anyone else → a manager site booking (`schedulablePersonKind`). */
  bookedAs: 'operative' | 'manager'
  displayName: string
  roleChips: string[]
  tradeDisplay: string | null
  /** Named on the warning that opened the page; listed first. */
  focused: boolean
  /** Set for a "Half-day unbooked" person; null when nothing is booked. */
  leaveCover: BookLabourLeaveCover | null
}

export type BookLabourCandidatesInput = Omit<UnbookedRecordsInput, 'startDayKey' | 'endDayKey' | 'bookings' | 'managerSiteBookings'> & {
  /** The day shown, `YYYY-MM-DD` in the organisation zone. */
  dayKey: string
  /** Labour and manager site bookings, each with its `id`; `projectId` / place fields only name the job in messages. */
  bookings: ReadonlyArray<UnbookedRecordsInput['bookings'][number] & { id: string; projectId?: string | null }>
  managerSiteBookings?: ReadonlyArray<
    NonNullable<UnbookedRecordsInput['managerSiteBookings']>[number] & {
      id: string
      locationType?: string | null
      locationId?: string | null
      customLocationName?: string | null
    }
  > | null
  projects?: LeaveCoverageRowsForDaysInput['projects'] | null
  /** Users ids or Operatives row ids named on the warning; those people come first. */
  focusedUserIds?: ReadonlyArray<string> | null
}

/** The account a rulebook row names: its id, else a same-email or former id; a pending invite gives way to the live one. */
export function bookLabourUserForRow<T>(
  accounts: ReadonlyArray<T>,
  ids: ReadonlyArray<string>,
  aliases: Readonly<Record<string, string>> | null | undefined
): T | undefined {
  const users = accounts as ReadonlyArray<Row>
  for (const raw of ids) {
    const id = idKey(raw)
    if (!id) continue
    const kept = Object.entries(aliases || {}).find(([alias]) => idKey(alias) === id)?.[1]
    const found =
      users.find((user) => idKey(user.id) === id) ??
      (kept ? users.find((user) => idKey(user.id) === idKey(kept)) : undefined) ??
      users.find((user) => Array.isArray(user.formerUserIds) && user.formerUserIds.some((former) => idKey(former) === id))
    if (found) return preferBookableAccount(accounts, found as T)
  }
  return undefined
}

function tradeOf(user: Row, row: Row | undefined): string | null {
  for (const source of [user, row]) {
    if (!source) continue
    const label = staffTradeLabel(source.tradeTypePreset as string, source.tradeTypeCustom as string)
    if (label && label !== '—') return label
  }
  return null
}

/**
 * The people Book labour lists on a day: the `unbookedLabourRowsOnDay` people, then the day's `leave_cover` people, both
 * in `scope`. Each person once, only with an account that may be booked (`isBookablePerson`) and a name; the people named
 * on the warning first, then by name.
 */
export function bookLabourCandidates(input: BookLabourCandidatesInput): BookLabourRow[] {
  const { dayKey, timeZone, scope } = input
  const users = list(input.users as ReadonlyArray<Row>)
  const operatives = list(input.operatives as ReadonlyArray<Row>)
  const managerSiteBookings = list(input.managerSiteBookings ?? [])
  const unbooked = unbookedLabourRowsOnDay({
    ...unbookedLabourInputFromRecords({ ...input, managerSiteBookings, startDayKey: dayKey, endDayKey: dayKey }),
    dayKey,
  })

  const focused = new Set((input.focusedUserIds || []).map((id) => idKey(id)).filter(Boolean))
  const isFocused = (user: Row, ids: unknown[]): boolean => {
    if (focused.size === 0) return false
    if (ids.some((id) => focused.has(idKey(id)))) return true
    const email = emailKey(user.email)
    return Boolean(email) && [...users, ...operatives].some((other) => emailKey(other.email) === email && focused.has(idKey(other.id)))
  }

  const listed: BookLabourRow[] = []
  const seen = new Set<string>()
  const add = (row: { userId?: string | null; personKey: string; operativeId?: string | null }, leaveCover: BookLabourLeaveCover | null) => {
    // A person with no account cannot be booked from here; nor one who has not finished sign-up (1.102.0).
    const user = bookLabourUserForRow(users, [row.userId ?? '', row.personKey], input.userIdAliases)
    const userId = user ? String(user.id) : ''
    if (!user || seen.has(userId) || !isBookablePerson(user as never)) return
    const displayName = rosterDisplayName(user as never)
    if (!displayName) return
    seen.add(userId)
    const operativeId = row.operativeId ?? ''
    // The Operatives row the rule names, by id without case; never by name.
    const linked = idKey(operativeId) ? operatives.find((operative) => idKey(operative.id) === idKey(operativeId)) : undefined
    const operativeRowId = linked ? String(linked.id) : null
    listed.push({
      userId,
      personKey: row.personKey,
      operativeRowId,
      bookingOperativeId: operativeRowId ?? (operativeId || userId),
      bookedAs: schedulablePersonKind(user) === 'operative' ? 'operative' : 'manager',
      displayName,
      roleChips: personRoleChips(user),
      tradeDisplay: tradeOf(user, linked),
      focused: isFocused(user, [userId, operativeRowId, row.userId, row.personKey, operativeId]),
      leaveCover,
    })
  }
  for (const row of unbooked) add(row, null)

  const keyOf = (date: Date | number | string): string => {
    const when = date instanceof Date ? date : new Date(date)
    return Number.isNaN(when.getTime()) ? '' : dayKeyInZone(when, timeZone)
  }
  const half = leaveCoverageRowsForDays({
    bookings: list(input.bookings).map((booking) => ({ ...booking, dayKey: keyOf(booking.date) })),
    managerSiteBookings: managerSiteBookings.map((booking) => ({ ...booking, dayKey: keyOf(booking.date) })),
    operatives: operatives as never,
    users: users as never,
    projects: input.projects ?? [],
    leave: list(input.holidays).map((holiday) => holidayRecordLabourInput(holiday, timeZone)),
    includeWeekends: input.warningDetection.includeWeekendsForUnbookedLabour,
    excludedUserIds: input.warningDetection.excludedUserIdsFromUnbookedWarnings,
    payrollPolicy: input.payrollPolicy ?? undefined,
    payrollPolicyState: input.payrollPolicyState,
    startDayKey: dayKey,
    endDayKey: dayKey,
    timeZone,
    userIdAliases: (input.userIdAliases ?? null) as LeaveCoverageRowsForDaysInput['userIdAliases'],
    bankHolidayDayKeys: input.bankHolidayDayKeys ?? null,
  })
  for (const row of half) {
    if (row.kind !== 'leave_cover' || isAnonymisedDeletedProfile({ name: row.personName })) continue
    if (scope && !isWarningRowInScope(scope, { jobIds: [], personIds: [row.userId, row.operativeId, row.personKey] })) continue
    const window = leaveCoverBookingWindow(row, input.payrollPolicyState ?? input.payrollPolicy ?? DEFAULT_PAYROLL_POLICY)
    const workingLabel = row.leaveSlot === 'PM' ? 'AM' : 'PM'
    add(row, {
      leaveLabel: row.leaveLabel,
      workingLabel,
      missingHours: row.missingHours,
      hours: window ? { start: window.start, end: window.end } : null,
      message: row.message,
      line: `${row.leaveLabel} annual leave · book the ${workingLabel}${window ? ` ${window.start}–${window.end}` : ''}`,
    })
  }

  return listed.sort((a, b) =>
    a.focused !== b.focused ? (a.focused ? -1 : 1) : a.displayName.localeCompare(b.displayName, undefined, { sensitivity: 'base' })
  )
}

// MARK: - The clock page for one person (P215)

const MIN_DRAFT_MINUTES = 30
const DAY_MINUTES = 24 * 60

export type BookLabourOperativeDraft = {
  /** The booking on screen, for `customHoursBookingFields` and the save. */
  choice: ScheduleBookingChoice
  start: string
  end: string
  isBreakRemoved: boolean
  /** Buttons that set both times. Monday–Friday only ("Full day"); a weekend day is custom hours (§4.3). */
  quickSlots: Array<{ key: 'full_day'; label: string; start: string; end: string }>
  /** Show the "No unpaid break" switch: only on a day that takes an unpaid break off. */
  showBreakToggle: boolean
  /** "Existing booked / New booking / Total booked" and how far the day is from full. */
  hours: PersonDayHours
}

/**
 * The page that sets one person's hours on a day. Untouched (`draft` missing) it opens on the uncovered time of a
 * half-day row (`leaveCoverHours`), else on the day's own hours (`customHoursPrefillForDays`) starting no earlier than the
 * end of their last booking that day; when nothing of the day is left, one hour from there, ending by midnight. The break
 * is left as the day takes it. With `draft` (what the person has set) the same page is worked out for those times.
 * `bookings` is every labour and manager booking loaded for the person on the day and the day before (an overnight one
 * runs into the morning), on any job, matched by every id they go by.
 * Web does not call it yet: web opens on the whole day's hours, so calling it would change them (owner question 5).
 */
export function bookLabourOperativeDraft(input: {
  dayKey: string
  personIds: ReadonlyArray<unknown>
  bookings?: ReadonlyArray<PersonDayBooking> | null
  leaveCoverHours?: { start: string; end: string } | null
  draft?: { start: string; end: string; isBreakRemoved?: boolean | null; otMultiplierOverride?: number | null } | null
  policy?: OrgPayrollTimePolicy | PayrollTimePolicyState | null
  timeZone?: string | null
}): BookLabourOperativeDraft {
  const { dayKey, timeZone } = input
  const policy = input.policy ?? DEFAULT_PAYROLL_POLICY
  const prefill = customHoursPrefillForDays(policy, [dayKey], timeZone)
  const full = { start: parseClockMinutes(prefill?.start) ?? 450, end: parseClockMinutes(prefill?.end) ?? 960 }

  const opening = (): { start: string; end: string } => {
    const gapStart = parseClockMinutes(input.leaveCoverHours?.start)
    const gapEnd = parseClockMinutes(input.leaveCoverHours?.end)
    if (gapStart != null && gapEnd != null && gapEnd > gapStart) return { start: formatClockMinutes(gapStart), end: formatClockMinutes(gapEnd) }
    const ids = new Set((input.personIds ?? []).map((id) => idKey(id)).filter(Boolean))
    let latest = full.start
    for (const booking of list(input.bookings)) {
      if (!ids.has(idKey(booking.personId))) continue
      if (text(booking.status) && !bookingOccupiesDay(text(booking.status))) continue
      const own = slotInterval(
        { timeSlot: booking.timeSlot, workStartTime: booking.workStartTime, workEndTime: booking.workEndTime } as Parameters<typeof slotInterval>[0],
        bookingStandardDayOn(policy, booking.dayKey)
      )
      const interval =
        booking.dayKey === dayKey ? own : nextCalendarDayKey(booking.dayKey) === dayKey ? overnightCarryInterval(own) : null
      if (interval) latest = Math.max(latest, interval.end)
    }
    const start = Math.min(latest, DAY_MINUTES - MIN_DRAFT_MINUTES)
    const end = start < full.end ? full.end : start + 60
    return { start: formatClockMinutes(start), end: formatClockMinutes(Math.min(DAY_MINUTES, Math.max(end, start + MIN_DRAFT_MINUTES))) }
  }

  const set = input.draft
  const times = set ? { start: set.start, end: set.end } : opening()
  const isBreakRemoved = set?.isBreakRemoved === true
  const choice: ScheduleBookingChoice = {
    timeSlot: 'CUSTOM_HOURS',
    workStartTime: times.start,
    workEndTime: times.end,
    isBreakRemoved,
    otMultiplierOverride: set?.otMultiplierOverride ?? null,
  }
  const start = parseClockMinutes(times.start)
  const end = parseClockMinutes(times.end)
  return {
    choice,
    ...times,
    isBreakRemoved,
    quickSlots: allowedTimeSlotsOnDay(dayKey, null, timeZone).length > 1
      ? [{ key: 'full_day', label: 'Full day', start: formatClockMinutes(full.start), end: formatClockMinutes(full.end) }]
      : [],
    showBreakToggle: unpaidBreakAppliesOnDay(standardDayOn(policy, dayKey) as OrgPayrollTimePolicy, dayKey, timeZone),
    hours: personDayHours({
      personIds: input.personIds,
      dayKey,
      bookings: input.bookings,
      // A finish that is not after the start books nothing (`customHoursTimesError`), so it adds no hours.
      newBooking: start != null && end != null && end > start ? choice : null,
      policy,
      timeZone,
    }),
  }
}

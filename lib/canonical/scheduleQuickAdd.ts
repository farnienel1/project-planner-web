/**
 * Rulebook 1.127.0 §21 "Quick add on a job's week grid" (P201–P203 from the Android chat): where a tap on an empty day
 * is booked, the person's hours for that day, and what a screen reader says. Before 1.127.0 each app worked these out
 * (web `ProjectScheduleWeekOverview`, iOS `ScheduleWeekGrid.saveTarget` and `ScheduleQuickAddSheet`). Plain JSON in and out.
 */

import { bookingPersonIdForWrite } from './bookingPersonId'
import { bookingShortfall, type BookingShortfall } from './bookingHoursExplanation'
import { bookingPayrollHours, formatOverviewHours } from './bookingTimes'
import { schedulablePeople, type ScheduleBookingChoice, type SchedulablePerson } from './bookingWizard'
import { englishDayKeyText } from './englishText'
import type { OrgPayrollTimePolicy } from './organizationSettings'
import { standardDayOn, type PayrollTimePolicyState } from './payrollPolicySchedule'
import { idKey } from './personIds'
import { isBookablePerson, personSignUpPending } from './userRosterSegment'
import { bookingOccupiesDay } from './warningRows'

type Row = Record<string, unknown>

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function list<T>(value: ReadonlyArray<T> | null | undefined): T[] {
  return (Array.isArray(value) ? value : []).filter((row) => row && typeof row === 'object') as T[]
}

/**
 * The account that speaks for a person (1.102.0, review of #486): a kept pending invite placeholder — never a
 * deactivated account — gives way to their live signed-up account on the same email, or to the one listing it as a
 * former id. Otherwise the same account; the caller skips it when it is not bookable.
 */
export function preferBookableAccount<T>(users: ReadonlyArray<T> | null | undefined, user: T | null | undefined): T | undefined {
  const own = user as Row | null | undefined
  if (!own || isBookablePerson(own as never) || !personSignUpPending(own as never)) return user ?? undefined
  const email = idKey(own.email)
  const others = (list(users as ReadonlyArray<Row>) as Row[]).filter((other) => other.id !== own.id && isBookablePerson(other as never))
  const live =
    (email ? others.find((other) => idKey(other.email) === email) : undefined) ??
    others.find((other) => Array.isArray(other.formerUserIds) && other.formerUserIds.some((id) => idKey(id) === idKey(own.id)))
  return (live as T | undefined) ?? user ?? undefined
}

// MARK: - Where it is booked (P201)

export type ScheduleQuickAddTarget = {
  collection: 'bookings' | 'managerSiteBookings'
  /** The id the booking is filed under: labour `operativeId` (`bookingPersonIdForWrite`), manager `userId`. */
  personId: string
  /** Manager bookings only; a labour booking stores no place kind. */
  locationType: 'project' | 'small_work' | null
  /** Only a labour booking stores notes. */
  showNotes: boolean
  /** The person's account, when they have one (the live one of several). */
  accountId: string | null
}

/**
 * Where Quick add books the person on a grid row, or null when they cannot be booked (nobody known, a subcontractor, a
 * person not signed up, deactivated or deleted, or an account with no user level and no Operatives row). Exactly who the Schedule booking wizard would book, and how
 * (`schedulablePeople`): anyone on the Operatives list and every operative is a labour booking; any other admin or
 * manager is a manager booking. `personIds` is every id the row's bookings are filed under. Pass `people` (one
 * `schedulablePeople` call) when asking for many rows.
 */
export function scheduleQuickAddTarget(input: {
  personIds: ReadonlyArray<unknown>
  jobCollection: 'projects' | 'smallWorks'
  organizationId?: string | null
  users?: ReadonlyArray<Row> | null
  operatives?: ReadonlyArray<Row> | null
  people?: ReadonlyArray<SchedulablePerson> | null
}): ScheduleQuickAddTarget | null {
  const wanted = new Set((Array.isArray(input?.personIds) ? input.personIds : []).map((id) => idKey(id)).filter(Boolean))
  if (wanted.size === 0) return null
  const people = input.people ?? schedulablePeople({ operatives: input.operatives, users: input.users })
  const person = people.find((entry) => entry.bookingIds.some((id) => wanted.has(idKey(id))))
  if (!person) return null
  if (person.kind === 'manager') {
    return {
      collection: 'managerSiteBookings',
      personId: person.id,
      locationType: input.jobCollection === 'smallWorks' ? 'small_work' : 'project',
      showNotes: false,
      accountId: person.userId,
    }
  }
  const documents = (rows: ReadonlyArray<Row> | null | undefined) => list(rows).map((row) => ({ id: text(row.id), data: row }))
  return {
    collection: 'bookings',
    personId: text(input.organizationId)
      ? bookingPersonIdForWrite({
          organizationId: text(input.organizationId),
          candidateId: person.id,
          users: documents(input.users),
          operatives: documents(input.operatives),
        })
      : person.id,
    locationType: null,
    showNotes: true,
    accountId: person.userId,
  }
}

// MARK: - Hours of the day (P202)

export type PersonDayBooking = ScheduleBookingChoice & {
  id?: string | null
  /** The stored person id (labour `operativeId`, manager `userId`). */
  personId: string
  dayKey: string
  /** A booking stored with no status occupies its day. */
  status?: string | null
}

export type PersonDayHours = {
  existingHours: number
  newHours: number
  /** `existingHours` + `newHours`, so the three lines always add up. */
  totalHours: number
  lines: Array<{ key: 'existing' | 'new' | 'total'; label: string; value: string }>
  /** `bookingShortfall` over the same bookings; null when the day is full or has no full day. */
  shortfall: BookingShortfall | null
}

/**
 * The "Existing booked / New booking / Total booked" lines under a booking being made for one person on one day, and
 * how far the day is from full. `bookings` is every labour and manager booking loaded, on any job; the person is matched
 * by every id they go by (`personIds`). Paid hours are the pay rule's, under the working hours in effect that day.
 */
export function personDayHours(input: {
  personIds: ReadonlyArray<unknown>
  dayKey: string
  bookings?: ReadonlyArray<PersonDayBooking> | null
  /** The booking on screen; none while nothing valid is chosen. */
  newBooking?: ScheduleBookingChoice | null
  /** The booking being edited, left out of "Existing booked". */
  ignoreBookingIds?: ReadonlyArray<string> | null
  policy?: OrgPayrollTimePolicy | PayrollTimePolicyState | null
  timeZone?: string | null
}): PersonDayHours {
  const ids = new Set((Array.isArray(input?.personIds) ? input.personIds : []).map((id) => idKey(id)).filter(Boolean))
  const ignored = new Set((input?.ignoreBookingIds ?? []).map((id) => idKey(id)).filter(Boolean))
  const policy = standardDayOn(input.policy, input.dayKey) as OrgPayrollTimePolicy | undefined
  const paid = (booking: ScheduleBookingChoice): number =>
    bookingPayrollHours({
      timeSlot: booking.timeSlot,
      workStartTime: booking.workStartTime ?? undefined,
      workEndTime: booking.workEndTime ?? undefined,
      isBreakRemoved: booking.isBreakRemoved === true,
      otMultiplierOverride: booking.otMultiplierOverride ?? undefined,
      dayKey: input.dayKey,
      policy,
      timeZone: input.timeZone ?? undefined,
    } as Parameters<typeof bookingPayrollHours>[0]).totalPaidHours
  const existing = list(input?.bookings).filter(
    (booking) =>
      booking.dayKey === input.dayKey &&
      ids.has(idKey(booking.personId)) &&
      !ignored.has(idKey(booking.id)) &&
      (!text(booking.status) || bookingOccupiesDay(text(booking.status)))
  )
  const round = (value: number) => Math.round(value * 100) / 100
  const existingHours = round(existing.reduce((sum, booking) => sum + paid(booking), 0))
  const newHours = input.newBooking ? round(paid(input.newBooking)) : 0
  const totalHours = round(existingHours + newHours)
  const value = (hours: number) => `${formatOverviewHours(hours)}h`
  return {
    existingHours,
    newHours,
    totalHours,
    lines: [
      { key: 'existing', label: 'Existing booked', value: value(existingHours) },
      { key: 'new', label: 'New booking', value: value(newHours) },
      { key: 'total', label: 'Total booked', value: value(totalHours) },
    ],
    shortfall: bookingShortfall(
      input.policy,
      input.dayKey,
      input.newBooking ? [...existing, input.newBooking] : existing,
      input.timeZone
    ),
  }
}

// MARK: - The empty tile (P203)

/** What a screen reader says for an empty day: "Pat Lee, Wednesday 16 December, not booked. Quick add a booking." */
export function scheduleEmptyDayLabel(input: { personName?: string | null; dayKey: string; canQuickAdd?: boolean | null }): string {
  const words = [text(input?.personName), englishDayKeyText(input.dayKey, 'weekdayDayMonth'), 'not booked'].filter(Boolean).join(', ')
  return input?.canQuickAdd ? `${words}. Quick add a booking.` : words
}

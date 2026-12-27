/**
 * Rulebook 1.123.0 §5 "The booking save plan" (Android P53): turning a booking request and the booker's choices on
 * its "Check these days" rows (✓ book both, ✕ drop that day, Replace) into the list of writes, so no app keeps this
 * in its own screen code. Before 1.123.0 it lived in iOS `ScheduleOperativeView.proceedWithBooking`, the conflict
 * gates of Book labour / My Schedule / Daily Overview, and web's Schedule wizard.
 *
 * Built only from the existing rules: an exact repeat is `isSameBookingRequest`; a double booking is
 * `bookingRequestClashIds`; annual leave on the day is `bookingLeaveConflicts`; whether Replace is offered is
 * `bookingReplaceOffer`; more than one person with someone already booked is `multiPersonBookingBlocks` (1.60.0).
 * The plan writes nothing: the app creates each `create` request (`bookingCreateDocument` for labour bookings) and
 * saves each `replace` entry with `bookingReplaceWrites`.
 */

import { isSameBookingRequest } from './bookingSlots'
import { bookingRequestClashIds } from './scheduleSources'
import { bookingLeaveConflicts, type BookingLeaveConflict, type BookingLeaveHoliday } from './bookingLeaveConflicts'
import {
  bookingConflictAnswerHolds,
  bookingReplaceOffer,
  type BookingConflictAnswer,
  type BookingConflictDecisionValue,
  type BookingReplaceRef,
} from './bookingReplace'
import { multiPersonBookingBlocks, type MultiPersonBookingBlock } from './multiPersonBooking'
import { bookingOccupiesDay } from './warningRows'
import { idKey, type PersonRosterRow } from './personIds'
import type { StandardDayInput } from './engine'
import type { PayrollTimePolicyState } from './payrollPolicySchedule'

export type BookingSaveRequest = {
  /** The app's id for this (person, day) of the request; returned unchanged. */
  requestId: string
  /** The id the booking is filed under (`bookingPersonIdForWrite`). */
  personId: string
  /** Every id the person goes by (`personIdSet`); `personId` is always included. */
  personIds?: ReadonlyArray<string> | null
  personName?: string | null
  /** Organisation-zone day key. */
  dayKey: string
  timeSlot: string
  workStartTime?: string | null
  workEndTime?: string | null
  isBreakRemoved?: boolean | null
  /** Manager schedule bookings: the place kind; labour bookings leave it out. */
  locationType?: string | null
  /** The job id (labour `projectId`, manager `locationId`). */
  locationId?: string | null
  customLocationName?: string | null
  /** 1.125.0 (P185): the booking's own overtime rate (`overtimeMultiplierCreateFields`), compared; returned in `create`. */
  otMultiplierOverride?: number | null
  /** 1.125.0 (P185): carried to the create; never compared (different notes do not make a different booking). */
  notes?: string | null
}

export type BookingSaveExisting = {
  /** Document id as stored. */
  id: string
  /** `bookings` | `managerSiteBookings`. */
  collection: string
  /** The stored person id (labour `operativeId`, manager `userId`). */
  personId: string
  dayKey: string
  timeSlot?: string | null
  workStartTime?: string | null
  workEndTime?: string | null
  isBreakRemoved?: boolean | null
  /** A booking stored with no status occupies its day. */
  status?: string | null
  locationType?: string | null
  /** Labour: the stored `projectId`; manager: `locationId`. */
  locationId?: string | null
  customLocationName?: string | null
  /** 1.125.0 (P185): the stored `otMultiplierOverride`. */
  otMultiplierOverride?: number | null
  /** `canDeleteBooking` for the booker on this booking and its job. */
  mayDelete?: boolean | null
}

export type BookingSaveBooker = {
  firstName?: string | null
  surname?: string | null
  lastName?: string | null
  email?: string | null
}

export type BookingSavePlanInput = {
  requests: ReadonlyArray<BookingSaveRequest>
  /** The people's bookings around the requested days (the day before and after too, for overnight bookings). */
  existing?: ReadonlyArray<BookingSaveExisting> | null
  /**
   * The booker's choice per row, keyed by `requestId`. 1.200.1: with the bookings it was given for (`bookingIds`, the
   * row's `clashBookingIds` when it was pressed) it counts only while it still holds (`bookingConflictAnswerHolds`), else
   * the row is unresolved again. A choice alone counts for whatever the day overlaps now.
   */
  decisions?: Readonly<Record<string, BookingConflictDecisionValue | BookingConflictAnswer | null | undefined>> | null
  booker?: BookingSaveBooker | null
  /** Annual leave (`parseHolidayDocument` / `labourHolidayInput` rows) and the roster, for the leave rows. */
  holidays?: ReadonlyArray<BookingLeaveHoliday> | null
  roster?: ReadonlyArray<PersonRosterRow> | null
  timeZone?: string | null
  /** The working-hours state (each day read under the rules in effect on it). */
  day?: StandardDayInput | PayrollTimePolicyState | null
  /** Editing a group: its stored `bookingGroupId`, and how many of its bookings are kept. */
  editingGroupId?: string | null
  keptGroupCount?: number | null
  /** A new upper-case UUID the app made, used when the save books more than one person. */
  newGroupId?: string | null
}

export type BookingSavePlanRow = {
  requestId: string
  personId: string
  dayKey: string
  /** Existing bookings the request overlaps (`bookingRequestClashIds`). */
  clashBookingIds: string[]
  /** Annual leave on the day (`bookingLeaveConflicts`). */
  leave: BookingLeaveConflict[]
  /** Replace is offered (`bookingReplaceOffer`) and the bookings it would remove. */
  replaceOffered: boolean
  replaceRefs: BookingReplaceRef[]
  decision: BookingConflictDecisionValue | null
  /** False until the row has a decision it allows. */
  resolved: boolean
}

export type BookingSavePlan = {
  /** True only when every row is resolved, nobody is blocked and something is booked or replaced. */
  canBook: boolean
  /** One row per request that needs a decision (a double booking or annual leave). */
  rows: BookingSavePlanRow[]
  unresolvedRequestIds: string[]
  /** More than one person and someone already booked that day (1.60.0): nothing saves until they are removed. */
  blocks: MultiPersonBookingBlock[]
  /** Requests to create, in input order. */
  create: BookingSaveRequest[]
  /** Exact repeats of an existing booking: not booked again. */
  skipSame: string[]
  /** Days dropped with ✕. */
  droppedDays: Array<{ requestId: string; personId: string; dayKey: string }>
  /**
   * 1.125.0 (P187): every row is decided, nothing is left to book and at least one day was dropped with ✕ — the screen
   * says `BOOKING_ALL_DROPPED_MESSAGE` instead of saving. False when nothing was dropped (only repeats).
   */
  everyClashingDayDropped: boolean
  /** Requests saved with Replace, each with the bookings it removes (`bookingReplaceWrites`). */
  replace: Array<{ requestId: string; replacedIds: string[]; replaced: BookingReplaceRef[] }>
  /** What every new booking stores as `bookedBy` (`bookingBookedByText`). */
  bookedBy: string
  /** The `bookingGroupId` every booking of the save carries, or null. */
  bookingGroupId: string | null
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

/**
 * The `bookingGroupId` every labour booking of one save carries, what "Edit group" opens together: the group being edited
 * while some of its bookings are kept, else `newGroupId` (a new upper-case UUID the app made) when more than one person is
 * booked, else none. `personIds`: the people this save writes a labour booking for; a manager schedule booking has none.
 */
export function bookingGroupIdForSave(input: {
  personIds: ReadonlyArray<string | null | undefined>
  newGroupId?: string | null
  editingGroupId?: string | null
  keptGroupCount?: number | null
}): string | null {
  const editing = text(input?.editingGroupId)
  if (editing && (Number(input?.keptGroupCount) || 0) > 0) return editing
  const people = new Set((input?.personIds ?? []).map(idKey).filter(Boolean))
  return people.size > 1 ? text(input?.newGroupId) || null : null
}

/**
 * Rulebook 1.123.0 §2 (owner decision 14 Dec): what a new booking stores as `bookedBy` on every app — the booker's
 * "First Surname", else their email, else "Unknown User" (iOS). Old bookings keep what they store.
 */
export function bookingBookedByText(booker: BookingSaveBooker | null | undefined): string {
  const name = [text(booker?.firstName), text(booker?.surname) || text(booker?.lastName)].filter(Boolean).join(' ')
  if (name) return name
  return text(booker?.email) || 'Unknown User'
}

function personKeys(request: BookingSaveRequest): Set<string> {
  const keys = new Set<string>()
  for (const id of [request.personId, ...(request.personIds || [])]) {
    const key = idKey(id)
    if (key) keys.add(key)
  }
  return keys
}

/** The plan for one save (see the file comment). Pure; never throws. */
export function bookingSavePlan(input: BookingSavePlanInput): BookingSavePlan {
  const requests = (input?.requests || []).filter((request) => request && text(request.requestId) && text(request.personId))
  const existing = (input?.existing || []).filter(
    (row) => row && text(row.id) && (!text(row.status) || bookingOccupiesDay(row.status))
  )
  const decisions = input?.decisions || {}
  const rows: BookingSavePlanRow[] = []
  const create: BookingSaveRequest[] = []
  const skipSame: string[] = []
  const droppedDays: BookingSavePlan['droppedDays'] = []
  const replace: BookingSavePlan['replace'] = []

  for (const request of requests) {
    const keys = personKeys(request)
    const theirs = existing.filter((row) => keys.has(idKey(row.personId)))
    const same = theirs.some(
      (row) =>
        row.dayKey === request.dayKey &&
        isSameBookingRequest(
          { ...request, personId: request.personId },
          {
            personId: request.personId,
            dayKey: row.dayKey,
            timeSlot: row.timeSlot,
            locationType: row.locationType,
            locationId: row.locationId,
            customLocationName: row.customLocationName,
            workStartTime: row.workStartTime,
            workEndTime: row.workEndTime,
            isBreakRemoved: row.isBreakRemoved,
            otMultiplierOverride: row.otMultiplierOverride,
          }
        )
    )
    if (same) {
      skipSame.push(request.requestId)
      continue
    }
    const clashBookingIds = bookingRequestClashIds({
      request: {
        dayKey: request.dayKey,
        timeSlot: request.timeSlot,
        workStartTime: request.workStartTime,
        workEndTime: request.workEndTime,
      },
      existing: theirs,
      day: input?.day,
    })
    const leave = bookingLeaveConflicts({
      people: [{ id: request.personId, operativeIds: [...keys] }],
      dayKeys: [request.dayKey],
      holidays: input?.holidays || [],
      timeZone: input?.timeZone,
      timeSlot: request.timeSlot,
      workStartTime: request.workStartTime,
      workEndTime: request.workEndTime,
      day: input?.day,
      roster: input?.roster,
    })
    // Every existing booking with a clashing id (any collection, any case), so Replace is withheld when any of them
    // may not be deleted.
    const clashKeys = new Set(clashBookingIds.map(idKey))
    const clashRows = theirs.filter((row) => clashKeys.has(idKey(row.id)))
    const offer =
      clashBookingIds.length > 0
        ? bookingReplaceOffer({
            clashing: clashRows.map((row) => ({ bookingId: row?.id, collection: row?.collection, mayDelete: row?.mayDelete })),
          })
        : { offered: false, bookings: [] }
    const needsDecision = clashBookingIds.length > 0 || leave.length > 0
    if (!needsDecision) {
      create.push(request)
      continue
    }
    const answer = decisions[request.requestId]
    const given = answer && typeof answer === 'object' ? answer : null
    const raw = given ? given.value : (answer as BookingConflictDecisionValue | null | undefined)
    const holds = !given || bookingConflictAnswerHolds({ value: raw, answeredFor: given.bookingIds, clashBookingIds })
    const decision: BookingConflictDecisionValue | null =
      holds && (raw === 'confirm' || raw === 'drop' || (raw === 'replace' && offer.offered)) ? raw : null
    rows.push({
      requestId: request.requestId,
      personId: request.personId,
      dayKey: request.dayKey,
      clashBookingIds,
      leave,
      replaceOffered: offer.offered,
      replaceRefs: offer.bookings,
      decision,
      resolved: decision !== null,
    })
    if (decision === 'confirm') create.push(request)
    else if (decision === 'drop') droppedDays.push({ requestId: request.requestId, personId: request.personId, dayKey: request.dayKey })
    else if (decision === 'replace') {
      replace.push({ requestId: request.requestId, replacedIds: offer.bookings.map((ref) => ref.bookingId), replaced: offer.bookings })
    }
  }

  const peopleByKey = new Map<string, { personKey: string; name: string; ids: string[] }>()
  for (const request of requests) {
    const key = idKey(request.personId)
    const person = peopleByKey.get(key) || { personKey: request.personId, name: text(request.personName), ids: [] }
    person.ids.push(...personKeys(request))
    peopleByKey.set(key, person)
  }
  const blocks = multiPersonBookingBlocks({
    people: [...peopleByKey.values()],
    dayKeys: [...new Set(requests.map((request) => request.dayKey))],
    bookings: existing.map((row) => ({ personId: row.personId, dayKey: row.dayKey, status: row.status, id: row.id })),
  })

  const unresolvedRequestIds = rows.filter((row) => !row.resolved).map((row) => row.requestId)
  const bookedPeople = new Set(
    [...create.map((request) => request.personId), ...replace.map((entry) => requests.find((r) => r.requestId === entry.requestId)?.personId)]
      .map(idKey)
      .filter(Boolean)
  )
  const bookingGroupId = bookingGroupIdForSave({ ...input, personIds: [...bookedPeople] })

  return {
    canBook: unresolvedRequestIds.length === 0 && blocks.length === 0 && create.length + replace.length > 0,
    rows,
    unresolvedRequestIds,
    blocks,
    create,
    skipSame,
    droppedDays,
    everyClashingDayDropped:
      droppedDays.length > 0 && create.length + replace.length === 0 && unresolvedRequestIds.length === 0 && blocks.length === 0,
    replace,
    bookedBy: bookingBookedByText(input?.booker),
    bookingGroupId,
  }
}

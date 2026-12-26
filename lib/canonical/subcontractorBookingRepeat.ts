/**
 * The same sub contractor booking twice (rulebook §2, §37; owner's list, point 65).
 *
 * With a weak signal a booking can be saved while its answer never arrives. The person books it again, and the firm stood
 * on that day twice. A sub contractor booking is a new document, so it follows `lostAnswer.ts`: the app makes one id per
 * day for that press and keeps it until the answer is known, and before anything is written it reads the firm's bookings
 * of those days from the SERVER and asks `subcontractorBookingSavePlan` what is left to write.
 *
 * As for the people (`bookingSavePlan`), a day that is an exact repeat is left out and the other days are booked. When
 * every day is a repeat nothing is written, and the person is told `SUBCONTRACTOR_BOOKING_REPEAT_MESSAGE`. Repeats that
 * are stored already stay, and are shown, as they are.
 */

import { isSameBookingRequest } from './bookingSlots'
import { idsMatch, normalizeRecordId } from './dailyOverviewPeople'
import type { SubcontractorBookingStoredPeople } from './subcontractorBookingPeople'
import { bookingOccupiesDay } from './warningRows'

/** One firm on one job on one organisation day. `parseSubcontractorBookingDocument` gives a stored one in this shape. */
export type SubcontractorBookingIdentityInput = SubcontractorBookingStoredPeople & {
  subcontractorId: string | null | undefined
  projectId: string | null | undefined
  dayKey: string
  timeSlot: string | null | undefined
  workStartTime?: string | null
  workEndTime?: string | null
}

const filled = (values: SubcontractorBookingStoredPeople['bookedContactIds'], key: (value: string) => string): string[] =>
  (values ?? []).filter((value): value is string => typeof value === 'string' && value.trim() !== '').map(key).sort()

/** Each contact once, whatever its letter case; every name as often as it is stored: two people called Dave are two. */
const peopleOn = (row: SubcontractorBookingStoredPeople) => ({
  ids: [...new Set(filled(row.bookedContactIds, normalizeRecordId))],
  names: filled(row.bookedOperativeNames, (name) => name.trim().toLowerCase()),
})

const sameList = (a: string[], b: string[]): boolean => a.length === b.length && a.every((value, at) => value === b[at])

/** The same people of the firm, by their contact ids; by name when one of the two bookings stores no ids. Nobody named = the firm. */
function samePeople(a: SubcontractorBookingStoredPeople, b: SubcontractorBookingStoredPeople): boolean {
  const [one, other] = [peopleOn(a), peopleOn(b)]
  if (one.ids.length > 0 && other.ids.length > 0) return sameList(one.ids, other.ids)
  // Somebody is picked on one of them whose name is not known: never taken for the others, or for the firm in general.
  if (one.names.length < one.ids.length || other.names.length < other.ids.length) return false
  return sameList(one.names, other.names)
}

/**
 * True when two sub contractor bookings are the same one: the same firm, job, day and slot (custom hours: the same start
 * and finish) with the same people (`isSameBookingRequest`, so ids without case and clock times as minutes). The break is
 * not compared: a sub contractor booking has none (§4.3). Its trade is the firm's, and it stores no note.
 */
export function isSameSubcontractorBooking(a: SubcontractorBookingIdentityInput, b: SubcontractorBookingIdentityInput): boolean {
  const request = (row: SubcontractorBookingIdentityInput) => ({
    personId: row.subcontractorId,
    locationId: row.projectId,
    dayKey: row.dayKey,
    timeSlot: row.timeSlot,
    workStartTime: row.workStartTime,
    workEndTime: row.workEndTime,
  })
  return Boolean(a && b) && isSameBookingRequest(request(a), request(b)) && samePeople(a, b)
}

/** Said, and nothing is written, when every day asked for is booked already. */
export const SUBCONTRACTOR_BOOKING_REPEAT_MESSAGE = 'This sub contractor is already booked on this job at these times.'

/** The server gave no answer. Never worded as a failure: the same press again keeps its ids, so it is the same booking. */
export const SUBCONTRACTOR_BOOKING_UNKNOWN_MESSAGE =
  'It is not known yet whether this booking was saved. Check your connection, then confirm it again: the same booking is never made twice.'

export type SubcontractorBookingSavePlan = {
  /** The ids of the days to write, in the order asked for. */
  create: string[]
  /** This press's own bookings that are stored already: an earlier try was saved. They count as saved, and are not written again. */
  alreadySaved: string[]
  /** Days that are an exact repeat of another booking: left out. */
  skipSame: string[]
  /** `SUBCONTRACTOR_BOOKING_REPEAT_MESSAGE` when nothing is left to write and nothing of this press is saved, else null. */
  message: string | null
}

/**
 * What one press writes. `requests`: one per day, with the id the app made for it. `existing`: the stored bookings of those
 * days, read from the server (more of them does no harm). A cancelled one never counts as a repeat, as for the people.
 */
export function subcontractorBookingSavePlan(input: {
  requests?: ReadonlyArray<SubcontractorBookingIdentityInput & { id: string }> | null
  existing?: ReadonlyArray<SubcontractorBookingIdentityInput & { id: string; status?: string | null }> | null
}): SubcontractorBookingSavePlan {
  const existing = (input?.existing ?? []).filter(Boolean)
  const plan: SubcontractorBookingSavePlan = { create: [], alreadySaved: [], skipSame: [], message: null }
  for (const request of (input?.requests ?? []).filter(Boolean)) {
    const isRepeat = (row: (typeof existing)[number]) =>
      (!String(row.status ?? '').trim() || bookingOccupiesDay(row.status)) && isSameSubcontractorBooking(request, row)
    if (existing.some((row) => idsMatch(row.id, request.id))) plan.alreadySaved.push(request.id)
    else if (existing.some(isRepeat)) plan.skipSame.push(request.id)
    else plan.create.push(request.id)
  }
  const nothingNew = plan.create.length === 0 && plan.alreadySaved.length === 0 && plan.skipSame.length > 0
  return nothingNew ? { ...plan, message: SUBCONTRACTOR_BOOKING_REPEAT_MESSAGE } : plan
}

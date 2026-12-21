/**
 * Rulebook 1.135.0 §10 (Android P370): My Schedule's "Another booking this day" question. When a manager or admin
 * books themself (a manager schedule booking) on a day that already holds one of theirs, and the save plan finds no
 * orange row (no exact repeat, no overlap: `bookingSavePlan`), the app asks first, in the iPhone's words
 * (`MyScheduleView.runBookingFlow` / `secondBookingMessage`). Words only: what is written is `bookingSavePlan` /
 * `managerSiteBookingCreateDocument`. Web's My Schedule self-booking does not ask (it saves a second, non-overlapping
 * booking straight away).
 */

import { bookingSavePlan, type BookingSaveExisting, type BookingSaveRequest } from './bookingSavePlan'
import { namedSlotKind, type StandardDayInput } from './engine'
import { idKey } from './personIds'
import { bookingOccupiesDay } from './warningRows'
import type { PayrollTimePolicyState } from './payrollPolicySchedule'

export const SECOND_BOOKING_TITLE = 'Another booking this day'
export const SECOND_BOOKING_ADD_LABEL = 'Add booking'
export const SECOND_BOOKING_CANCEL_LABEL = 'Cancel'

/** A job a manager booking may be at, for its place words ("C123 Station Rd"). */
export type SecondBookingPlace = { id: string; jobNumber?: string | null; siteName?: string | null }

type LabelBooking = {
  timeSlot?: string | null
  workStartTime?: string | null
  workEndTime?: string | null
  isBreakRemoved?: boolean | null
  locationType?: string | null
  locationId?: string | null
  customLocationName?: string | null
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

/**
 * A manager booking's time words, the iPhone's `ManagerSiteBooking.scheduleLabel`: both clocks → "07:30–16:00"
 * (the stored clock text as it is, " · no break" when its break was removed); else the slot's name — "AM", "PM",
 * "FULL DAY", and "Custom" for custom hours or any other word.
 */
export function secondBookingTimeLabel(booking: LabelBooking | null | undefined): string {
  const start = typeof booking?.workStartTime === 'string' && booking.workStartTime.trim() ? booking.workStartTime : ''
  const end = typeof booking?.workEndTime === 'string' && booking.workEndTime.trim() ? booking.workEndTime : ''
  if (start && end) return `${start}–${end}${booking?.isBreakRemoved === true ? ' · no break' : ''}`
  switch (namedSlotKind(booking?.timeSlot)) {
    case 'AM':
      return 'AM'
    case 'PM':
      return 'PM'
    case 'FULL_DAY':
      return 'FULL DAY'
  }
  return 'Custom'
}

/**
 * Where a manager booking is, the iPhone's `locationNameString`: "Office", "Working From Home", "Site Survey"; a
 * custom place's name, else "Custom"; the job "C123 Station Rd" (number and site name as stored; its id compared without
 * case); else "Site".
 */
export function secondBookingPlaceLabel(booking: LabelBooking | null | undefined, places?: ReadonlyArray<SecondBookingPlace> | null): string {
  switch (text(booking?.locationType)) {
    case 'office':
      return 'Office'
    case 'working_from_home':
      return 'Working From Home'
    case 'site_survey':
      return 'Site Survey'
    case 'custom':
      return text(booking?.customLocationName) || 'Custom'
  }
  const key = idKey(booking?.locationId)
  const job = key ? (Array.isArray(places) ? places : []).find((place) => place && idKey(place.id) === key) : null
  // Printed as stored, as the iPhone: "\(p.jobNumber) \(p.siteName)".
  return job ? `${job.jobNumber ?? ''} ${job.siteName ?? ''}` : 'Site'
}

export type SecondBookingPrompt = { ask: boolean; title: string; message: string }

/**
 * P370: whether to ask "Another booking this day" before saving `request` (one person, one day), and the message:
 * "You already have:\n• 07:30–12:00 — Office\n\nAdd: PM?" (each existing booking in the order given, bullet "• ", an em
 * dash before the place). `existing` are the person's own manager schedule bookings of the day before, the day and the
 * day after (as `bookingSavePlan` takes them, so an overnight booking either side is seen; the one being edited left
 * out by the caller, or named in `editingBookingId`). Only manager schedule bookings count, as the iPhone
 * (`MyScheduleView.mySiteBookings`): a labour booking (`collection: 'bookings'`) is dropped before anything is checked,
 * so it neither lists, asks nor stops the question. `ask` is false when nothing else is booked that day, or when
 * `bookingSavePlan` over those manager bookings gives the day an orange row (an overlap) or skips it as an exact repeat. Null for a
 * request with no person or day. A request over several days never asks (the caller asks only for one day).
 */
export function secondBookingPrompt(input: {
  existing?: ReadonlyArray<BookingSaveExisting> | null
  request: BookingSaveRequest
  day?: StandardDayInput | PayrollTimePolicyState | null
  places?: ReadonlyArray<SecondBookingPlace> | null
  editingBookingId?: string | null
}): SecondBookingPrompt | null {
  const request = input?.request
  if (!request || !text(request.personId) || !text(request.dayKey)) return null
  const requestId = text(request.requestId) || 'second-booking'
  const editing = idKey(input?.editingBookingId)
  const existing = (Array.isArray(input?.existing) ? input.existing : []).filter(
    (row) => row && text(row.id) && idKey(row.id) !== editing && text(row.collection) !== 'bookings'
  )
  const keys = new Set([request.personId, ...(request.personIds || [])].map(idKey).filter(Boolean))
  const sameDay = existing.filter(
    (row) =>
      keys.has(idKey(row.personId)) &&
      text(row.dayKey) === text(request.dayKey) &&
      (!text(row.status) || bookingOccupiesDay(row.status))
  )
  const none: SecondBookingPrompt = { ask: false, title: SECOND_BOOKING_TITLE, message: '' }
  if (sameDay.length === 0) return none
  const plan = bookingSavePlan({ requests: [{ ...request, requestId }], existing, day: input?.day })
  if (plan.skipSame.length > 0 || plan.rows.some((row) => row.clashBookingIds.length > 0)) return none
  const lines = sameDay.map((row) => `• ${secondBookingTimeLabel(row)} — ${secondBookingPlaceLabel(row, input?.places)}`)
  return {
    ask: true,
    title: SECOND_BOOKING_TITLE,
    message: `You already have:\n${lines.join('\n')}\n\nAdd: ${secondBookingTimeLabel(request)}?`,
  }
}

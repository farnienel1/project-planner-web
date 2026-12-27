/**
 * Rulebook 1.125.0 §5 (Android P186, P187, P189 b): the words around saving a booking — the orange double-booking row,
 * what the screen says once a save has finished, and why a save was refused — so every app says the same. Before
 * 1.125.0 they lived in iOS (`ScheduleBookingConflictSupport`, `ScheduleBookingSaveOutcome`, `BookingReplaceMessages`,
 * `BookingStore`) and web (`bookingReplaceWrite.ts`). Words only: what is written is `bookingSavePlan`.
 */

import { formatClockMinutes, namedSlotKind, slotInterval, type StandardDayInput } from './engine'
import { bookingClock } from './bookings'
import { bookingStandardDayOn, type PayrollTimePolicyState } from './payrollPolicySchedule'
import { SUBCONTRACTOR_BOOKING_UNKNOWN_MESSAGE } from './subcontractorBookingRepeat'
import { PENDING_SYNC_MESSAGE } from './writeRules'

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

// MARK: - The double-booking row (P186)

/** The orange row's first words, and its legend. */
export const BOOKING_ALREADY_BOOKED_LABEL = 'Already booked'
/** The place of an existing booking whose job the app has not loaded. */
export const BOOKING_CLASH_OTHER_JOB_LABEL = 'Another job'
/** Used in place of the lines when the existing bookings are not known in detail. */
export const BOOKING_CLASH_OVERLAP_TEXT = 'overlaps another booking that day'
/** At most this many existing bookings are named on one row. */
export const BOOKING_CLASH_LINES_MAX = 3

export type BookingClashRowBooking = {
  /** The booking's organisation day (the day before, for an overnight booking). */
  dayKey: string
  timeSlot?: string | null
  workStartTime?: string | null
  workEndTime?: string | null
  isBreakRemoved?: boolean | null
  /** Manager schedule bookings: `project` | `small_work` | `office` | `working_from_home` | `site_survey` | `custom`. */
  locationType?: string | null
  customLocationName?: string | null
  /** The job the booking is on, when loaded. */
  job?: { jobNumber?: string | null; siteName?: string | null } | null
}

/** Where an existing booking is: "C123 Station Rd", "Office", the custom place, else "Another job". */
export function bookingClashPlaceText(booking: BookingClashRowBooking | null | undefined): string {
  switch (text(booking?.locationType)) {
    case 'office':
      return 'Office'
    case 'working_from_home':
      return 'Working from home'
    case 'site_survey':
      return 'Site survey'
    case 'custom':
      return text(booking?.customLocationName) || 'Custom location'
  }
  return [text(booking?.job?.jobNumber), text(booking?.job?.siteName)].filter(Boolean).join(' ') || BOOKING_CLASH_OTHER_JOB_LABEL
}

/**
 * When an existing booking is: its clock times ("07:30–16:00", with " · no break" when its break was removed), an AM
 * or PM as that day's clock range under the working hours in effect on it, else the slot's name.
 */
export function bookingClashTimeText(
  booking: BookingClashRowBooking | null | undefined,
  day?: StandardDayInput | PayrollTimePolicyState | null
): string {
  const start = bookingClock(booking?.workStartTime)
  const end = bookingClock(booking?.workEndTime)
  if (start && end) return `${start}–${end}${booking?.isBreakRemoved === true ? ' · no break' : ''}`
  const kind = namedSlotKind(booking?.timeSlot)
  if (kind === 'AM' || kind === 'PM') {
    const interval = day
      ? slotInterval({ timeSlot: booking?.timeSlot }, bookingStandardDayOn(day, booking?.dayKey ?? ''))
      : null
    return interval ? `${formatClockMinutes(interval.start)}–${formatClockMinutes(interval.end)}` : kind
  }
  if (kind === 'FULL_DAY') return 'Full day'
  if (kind === 'CUSTOM') return 'Custom'
  const word = text(booking?.timeSlot).replace(/_/g, ' ').toLowerCase()
  return word ? word[0].toUpperCase() + word.slice(1) : 'Booking'
}

export type BookingClashRowText = {
  /** "07:30–16:00 · C123 Station Rd" per existing booking, at most `BOOKING_CLASH_LINES_MAX`. */
  lines: string[]
  /** "Already booked · 07:30–16:00 · C123 Station Rd", or "Already booked · overlaps another booking that day". */
  detail: string
}

/** The orange row's text for the existing bookings a request overlaps (`bookingSavePlan` row `clashBookingIds`). */
export function bookingClashRowText(input: {
  bookings?: ReadonlyArray<BookingClashRowBooking> | null
  day?: StandardDayInput | PayrollTimePolicyState | null
}): BookingClashRowText {
  const lines = ((Array.isArray(input?.bookings) ? input.bookings : []) as BookingClashRowBooking[])
    .filter(Boolean)
    .slice(0, BOOKING_CLASH_LINES_MAX)
    .map((booking) => `${bookingClashTimeText(booking, input.day)} · ${bookingClashPlaceText(booking)}`)
  return { lines, detail: [BOOKING_ALREADY_BOOKED_LABEL, ...(lines.length ? lines : [BOOKING_CLASH_OVERLAP_TEXT])].join(' · ') }
}

// MARK: - What the screen says once a save has finished (P187)

export const BOOKING_CONFIRMED_TITLE = 'Booking Confirmed'
export const BOOKING_CONFIRMED_MESSAGE = 'Operatives have been successfully booked.'
export const BOOKING_NOTHING_TO_SAVE_MESSAGE = 'Nothing new to save. These people are already booked at these times.'
export const BOOKING_ALL_DROPPED_MESSAGE = 'Nothing booked. Every clashing day was dropped.'
export const BOOKING_NOT_SAVED_MESSAGE = 'This booking could not be saved.'
export const BOOKING_EDIT_SAVED_MESSAGE = 'Booking saved.'

/**
 * One booking's own result. `alreadySaving`: a second tap while a save runs; the running save reports it. `label` (1.200.0):
 * whose booking it is as the screen names it ("Ann Admin", with several days "Ann Admin — Mon 17 Nov"); leave it out when
 * the request is one person on one day.
 */
export type BookingSaveResultInput = {
  status: 'saved' | 'queued' | 'refused' | 'alreadySaving'
  message?: string | null
  label?: string | null
}

export type BookingSaveOutcome = {
  kind: 'confirmed' | 'pendingSync' | 'savedWithProblem' | 'notSaved' | 'nothingToSave'
  title: string
  message: string
  /** The screen's choices are kept when a booking was refused, so the person can try again (1.200.0: also when others saved). */
  clearsSelection: boolean
  /** OK on the message closes the screen. */
  closesScreen: boolean
}

const OUTCOME_TITLES: Record<BookingSaveOutcome['kind'], string> = {
  confirmed: BOOKING_CONFIRMED_TITLE,
  pendingSync: 'Booking saved — Pending sync',
  savedWithProblem: 'Some bookings not saved',
  notSaved: 'Booking not saved',
  nothingToSave: 'Nothing to save',
}

/**
 * A save that stopped part way (a refused booking or Replace, a cancelled signed-timesheet confirm): the message names
 * what is saved already instead of saying that nothing was. `saved` are the labels as the screen names them. The same
 * words on every app (1.200.0; the website's and the iPhone's own copies before). While nobody knows whether the stopped
 * one went through (no answer), it is not said that the rest were not saved.
 */
export function partialSaveMessage(message: string, saved: ReadonlyArray<string>): string {
  const names = (Array.isArray(saved) ? saved : []).map((label) => text(label)).filter(Boolean)
  if (names.length === 0) return message
  const stopped = whyNotSaved(message)
  const unknown = [BOOKING_REPLACE_NOT_CONFIRMED_MESSAGE, SUBCONTRACTOR_BOOKING_UNKNOWN_MESSAGE].some((words) => stopped.includes(words))
  return `${stopped}${/[.!?]$/.test(stopped) ? '' : '.'} Already saved: ${names.join('; ')}.${unknown ? '' : ' The rest were not saved.'}`
}

/** A refusal beside bookings that were saved: without its "nothing was saved", which is not true of them. */
function whyNotSaved(message: string): string {
  return text(message)
    .replace(/\s*—\s*nothing was saved\.?/gi, '.')
    .replace(/\s*Nothing was saved\.?/gi, '')
    .trim()
    .replace(/(^|:)$/, (end) => `${end ? ': ' : ''}${BOOKING_NOT_SAVED_MESSAGE}`)
}

/**
 * Every refused booking with its reason, by name where the screen gives one; those refused for the same reason together.
 * `partly`: other bookings of this save were saved.
 */
function refusedText(refused: ReadonlyArray<BookingSaveResultInput>, partly: boolean): string {
  const reasons = new Map<string, string[]>()
  for (const result of refused) {
    const stored = text(result.message) || BOOKING_NOT_SAVED_MESSAGE
    const reason = partly ? whyNotSaved(stored) : stored
    const who = text(result.label)
    reasons.set(reason, [...(reasons.get(reason) ?? []), ...(who ? [who] : [])])
  }
  return [...reasons].map(([reason, names]) => `${names.length > 0 ? `${names.join('; ')}: ` : ''}${reason}`).join(' ')
}

/**
 * The outcome of one save, from each booking's own result (never a count made before the save ran). A queued booking
 * counts as saved. `edit`: changing one booking rather than confirming a new one (its own titles). `everyClashingDayDropped`
 * is the plan's field: nothing was sent because every clashing day was dropped. Null when the only results are
 * `alreadySaving` (the save already running reports itself).
 */
export function bookingSaveOutcome(input: {
  results?: ReadonlyArray<BookingSaveResultInput> | null
  everyClashingDayDropped?: boolean | null
  edit?: boolean | null
}): BookingSaveOutcome | null {
  const all = (Array.isArray(input?.results) ? input.results : []).filter(Boolean) as BookingSaveResultInput[]
  const results = all.filter((result) => result.status !== 'alreadySaving')
  if (all.length > 0 && results.length === 0) return null
  const edit = input?.edit === true
  const kept = results.filter((result) => result.status === 'saved' || result.status === 'queued').length
  const refused = results.filter((result) => result.status === 'refused')
  const queued = results.find((result) => result.status === 'queued')
  let kind: BookingSaveOutcome['kind']
  let message: string
  if (results.length === 0) {
    kind = 'nothingToSave'
    message = input?.everyClashingDayDropped === true ? BOOKING_ALL_DROPPED_MESSAGE : BOOKING_NOTHING_TO_SAVE_MESSAGE
  } else if (kept === 0) {
    kind = 'notSaved'
    message = refused.length > 1 ? refusedText(refused, false) : text(refused[0]?.message) || BOOKING_NOT_SAVED_MESSAGE
  } else if (refused.length > 0) {
    kind = 'savedWithProblem'
    // An edit is one booking: only why it was not saved.
    message = edit
      ? text(refused[0].message) || BOOKING_NOT_SAVED_MESSAGE
      : partialSaveMessage(
          refusedText(refused, true),
          results.filter((result) => result.status === 'saved' || result.status === 'queued').map((result) => text(result.label))
        )
  } else if (queued) {
    kind = 'pendingSync'
    message = text(queued.message) || PENDING_SYNC_MESSAGE
  } else {
    kind = 'confirmed'
    message = BOOKING_CONFIRMED_MESSAGE
  }
  // An edit with nothing new to write reads as saved, as iOS `ScheduleBookingSaveAlert.forEdit`.
  if (edit && (kind === 'confirmed' || (kind === 'nothingToSave' && input?.everyClashingDayDropped !== true))) {
    return { kind: 'confirmed', title: 'Booking saved', message: BOOKING_EDIT_SAVED_MESSAGE, clearsSelection: true, closesScreen: true }
  }
  // 1.200.0 (§37): a new booking that was refused keeps its page open with what was chosen, also when others were saved.
  const closes = kind !== 'notSaved' && (kind !== 'savedWithProblem' || edit)
  return {
    kind,
    title: edit && kind === 'savedWithProblem' ? OUTCOME_TITLES.notSaved : OUTCOME_TITLES[kind],
    message,
    clearsSelection: closes,
    closesScreen: closes,
  }
}

// MARK: - Why a save was refused (P189 b)

/** Online Replace (§5). The offline one keeps its own words (`OFFLINE_REPLACE_CHANGED_MESSAGE`, `…_REFUSED_MESSAGE`). */
export const BOOKING_REPLACE_REFUSED_MESSAGE = 'Not replaced — you can no longer remove the existing booking.'
export const BOOKING_REPLACE_CHANGED_MESSAGE = 'Changed on another device — not replaced.'
export const BOOKING_REPLACE_ALREADY_GONE_MESSAGE = 'The existing booking was already removed on another device — not replaced.'
export const BOOKING_REPLACE_NOT_SAVED_MESSAGE = 'This booking could not replace the existing one. Nothing was saved.'
export const BOOKING_REPLACE_NOT_CONFIRMED_MESSAGE =
  'Not saved — check connection. If the connection comes back, the schedule shows whether the change went through.'
export const BOOKING_REPLACE_NOT_SHOWN_MESSAGE = 'The existing booking is no longer on this phone — refresh and try again. Nothing was saved.'
/** The person may not change a booking on this job (`canWriteBooking`), said to an admin or a manager. */
export const BOOKING_JOB_NOT_MANAGED_MESSAGE = 'You can only change bookings on jobs you manage.'
/** The same, said to anybody else. */
export const BOOKING_ADMINS_AND_MANAGERS_ONLY_MESSAGE = "Only admins and the job's managers can change bookings."

/**
 * What an online Replace that saved nothing says when the server refused it or no answer came (the owner's list, 152; the
 * iPhone's words). `code`: the Firestore code, with or without "firestore/". `mayWrite`: `canWriteBooking` for the booking
 * being saved, asked again after the refusal, because the person can lose a job while its booking is open; missing is read
 * as allowed. `changesBookings`: an admin or a manager who is not in operative mode. Every other code (the signal dropped,
 * the server is busy) is `BOOKING_REPLACE_NOT_CONFIRMED_MESSAGE`: nobody knows yet whether it was saved.
 */
export function onlineReplaceFailureMessage(input: {
  code?: string | null
  mayWrite?: boolean | null
  changesBookings?: boolean | null
}): string {
  const code = text(input?.code).toLowerCase().replace(/^firestore\//, '')
  if (code === 'permission-denied') {
    if (input?.mayWrite !== false) return BOOKING_REPLACE_REFUSED_MESSAGE
    return input?.changesBookings === false ? BOOKING_ADMINS_AND_MANAGERS_ONLY_MESSAGE : BOOKING_JOB_NOT_MANAGED_MESSAGE
  }
  if (code === 'not-found') return BOOKING_REPLACE_ALREADY_GONE_MESSAGE
  return BOOKING_REPLACE_NOT_CONFIRMED_MESSAGE
}

/** The open organisation changed between pressing Save and the write: nothing is written. */
export const BOOKING_ORGANIZATION_CHANGED_MESSAGE = 'You switched company while saving. Nothing was saved — open the booking again.'
/** The app cannot tell which person the booking is for: nothing is written. */
export const BOOKING_PERSON_UNRESOLVED_MESSAGE =
  'This booking could not be saved: the app could not tell who it is for. Close the screen, let the people list load, and try again.'

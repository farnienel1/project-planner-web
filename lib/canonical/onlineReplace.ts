/**
 * Rulebook §5 (P712): may a Replace chosen ONLINE go on? A Replace removes the existing overlapping booking(s) and saves
 * this one in their place, in one Firestore transaction (`bookingReplaceWrites` gives the paths and tombstones). Until
 * now web (`bookingReplaceWrite.ts`) and iOS (`runReplaceTransaction`) each decided this in their own code, the same way;
 * Android had nothing to call and used the offline rule, which goes on when a replaced booking is already gone.
 *
 * In the transaction, before any write, the app reads the booking being saved and its tombstone, and every replaced
 * booking and its tombstone, and asks `onlineReplaceDecision`. It writes only on `apply`, all of it or nothing.
 *
 * The lost answer: the server saved the Replace, the answer never arrived, and the transaction runs again. The booking is
 * there and the replaced ones are gone, so without the first read it looked as if somebody else had removed them. The
 * answer is `alreadySaved`: nothing is written, and the app finishes as after a save.
 *
 * Offline Replace (iOS, Android) stays `offlineReplaceReplayDecision`: there the person is not at the screen to decide
 * again, so a replaced booking already gone lets the new one be created.
 */

import { bookingDeleteFingerprint, BOOKING_REPLAY_REFUSED_MESSAGE, type BookingFingerprintInput } from './bookingTombstones'
import { BOOKING_REPLACE_COLLECTIONS, type BookingReplaceCollection, type BookingReplaceRef } from './bookingReplace'
import {
  BOOKING_REPLACE_ALREADY_GONE_MESSAGE,
  BOOKING_REPLACE_CHANGED_MESSAGE,
  BOOKING_REPLACE_NOT_SAVED_MESSAGE,
  BOOKING_REPLACE_NOT_SHOWN_MESSAGE,
  BOOKING_REPLACE_REFUSED_MESSAGE,
} from './bookingSaveText'

export const ONLINE_REPLACE_DECISIONS = [
  'apply',
  'alreadySaved',
  'refuseUnusable',
  'refuseNotShown',
  'refuseBookingGone',
  'refuseAlreadyGone',
  'refuseChanged',
  'refusePermission',
] as const
export type OnlineReplaceDecision = (typeof ONLINE_REPLACE_DECISIONS)[number]

/** The booking being saved, as the transaction read it. */
export type OnlineReplaceBooking = {
  collection: string
  bookingId: string
  /** Whether the document is there. Missing (not read) refuses the Replace. */
  exists?: boolean | null
  tombstoned?: boolean | null
  /**
   * Only for an edit saved with Replace (web): the booking was there before the save, so "it exists" does not say the save
   * went through. Missing for a new booking, whose id is fresh for every save.
   */
  edit?: {
    /** The app already sent this same save once (the transaction is running again). */
    sentBefore?: boolean | null
    /** The signed-in user (`deletedBy` of the tombstones this save writes). */
    savedBy?: string | null
    /** The booking's stored `updatedAt`, as text (`<seconds>.<nanoseconds>`): the server time of its last save. */
    savedAt?: string | null
    /** The edit changes no field of the booking, so its save writes nothing on it and leaves `savedAt` as it was. */
    changesNothing?: boolean | null
  } | null
}

/** One replaced booking, as the transaction read it. */
export type OnlineReplaceTarget = {
  collection: string
  bookingId: string
  /** `bookingDeleteFingerprint` of the booking as the person was shown it on the orange row. Blank: it was not shown. */
  fingerprint?: string | null
  /** The live document, or `null` when the read found it missing. `undefined` (not read) refuses the Replace. */
  live: BookingFingerprintInput | null | undefined
  tombstoned?: boolean | null
  /** `canDeleteBooking` on the live booking; missing is read as allowed (the security rules still check). */
  mayDelete?: boolean | null
  /** Only for an edit: the tombstone's `deletedBy`, and its `deletedAt` as text like `savedAt`. */
  deletedBy?: string | null
  deletedAt?: string | null
}

export type OnlineReplaceResult = {
  decision: OnlineReplaceDecision
  /** Every replaced booking, only for `apply` (stored spelling, input order, no repeats): each is deleted with its tombstone. */
  deletes: BookingReplaceRef[]
  /** The words for a refusal, else null. */
  message: string | null
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function usableId(value: unknown): string {
  const id = text(value)
  return id && !id.includes('/') ? id : ''
}

function isReplaceCollection(value: unknown): value is BookingReplaceCollection {
  return (BOOKING_REPLACE_COLLECTIONS as readonly string[]).includes(text(value))
}

const MESSAGES: Record<OnlineReplaceDecision, string | null> = {
  apply: null,
  alreadySaved: null,
  refuseUnusable: BOOKING_REPLACE_NOT_SAVED_MESSAGE,
  refuseNotShown: BOOKING_REPLACE_NOT_SHOWN_MESSAGE,
  refuseBookingGone: BOOKING_REPLAY_REFUSED_MESSAGE,
  refuseAlreadyGone: BOOKING_REPLACE_ALREADY_GONE_MESSAGE,
  refuseChanged: BOOKING_REPLACE_CHANGED_MESSAGE,
  refusePermission: BOOKING_REPLACE_REFUSED_MESSAGE,
}

function isGone(row: OnlineReplaceTarget): boolean {
  return row.tombstoned === true || row.live === null
}

/**
 * An edit whose answer was lost: this same save was sent before, and every replaced booking's tombstone was written by
 * this person at exactly the server time the booking was last saved — one commit, so this one. An edit that changes no
 * field left no such time; there the tombstones alone say it, and nothing of the edit can be lost.
 */
function editWentThrough(edit: NonNullable<OnlineReplaceBooking['edit']>, rows: ReadonlyArray<OnlineReplaceTarget>): boolean {
  const savedBy = text(edit.savedBy)
  const savedAt = text(edit.savedAt)
  if (edit.sentBefore !== true || !savedBy) return false
  if (!rows.every((row) => row.tombstoned === true && text(row.deletedBy) === savedBy)) return false
  return edit.changesNothing === true || (savedAt !== '' && rows.every((row) => text(row.deletedAt) === savedAt))
}

/**
 * What an online Replace does with what its transaction read. In order:
 *   - `refuseUnusable` — an unusable id or collection, nothing to replace, a booking replacing itself, a new booking
 *     nobody read (`exists` missing), or one that is there while a replaced booking still is: no run of this save left that
 *     (it writes all or nothing), so it is not a new booking;
 *   - `alreadySaved` — a new booking that already exists or is tombstoned with every replaced booking gone, or an edit that
 *     `editWentThrough`: an earlier run of this save went through and its answer was lost. Nothing is written, never a
 *     second booking; finish as saved;
 *   - `refuseBookingGone` — the booking being edited is gone: never re-created;
 *   - `refuseNotShown` — a replaced booking the person was not shown (blank fingerprint);
 *   - `refuseAlreadyGone` / `refuseChanged` — the first replaced booking, in order, that is missing or tombstoned, or that
 *     was not read or differs from the copy shown (`bookingDeleteFingerprint`). One is enough: the whole Replace is
 *     refused, and the person decides again;
 *   - `refusePermission` — `mayCreate` or any `mayDelete` is false. Last, as the security rules' own refusal is;
 *   - `apply` — save the booking and delete every replaced booking with its tombstone.
 * `createRefusedMessage`: the app's own words when `mayCreate` is false (iOS says who may change bookings); missing gives
 * `BOOKING_REPLACE_REFUSED_MESSAGE`, as web shows.
 *
 * The server refused the write `apply` let through (`offlineReplaceRefusalDecision(code)`, as offline): not-found or
 * permission-denied → read everything again and ask once more, because the rules also refuse when somebody else has just
 * removed a replaced booking. Only a second refusal is final.
 */
export function onlineReplaceDecision(input: {
  booking: OnlineReplaceBooking | null | undefined
  replaced: ReadonlyArray<OnlineReplaceTarget | null | undefined> | null | undefined
  /** `canWriteBooking` for the booking being saved; missing is read as allowed (the security rules still check). */
  mayCreate?: boolean | null
  createRefusedMessage?: string | null
  timeZone?: string | null
}): OnlineReplaceResult {
  const answer = (decision: OnlineReplaceDecision, message = MESSAGES[decision]): OnlineReplaceResult => ({ decision, deletes: [], message })
  const booking = input?.booking
  const bookingId = usableId(booking?.bookingId)
  if (!booking || !bookingId || !isReplaceCollection(booking.collection)) return answer('refuseUnusable')
  const rows: Array<OnlineReplaceTarget & { collection: BookingReplaceCollection }> = []
  const seen = new Set<string>()
  for (const row of input.replaced || []) {
    const id = usableId(row?.bookingId)
    const collection = text(row?.collection)
    if (!row || !id || !isReplaceCollection(collection) || id.toLowerCase() === bookingId.toLowerCase()) return answer('refuseUnusable')
    const key = `${collection}/${id.toLowerCase()}`
    if (seen.has(key)) continue
    seen.add(key)
    rows.push({ ...row, collection, bookingId: id })
  }
  if (rows.length === 0) return answer('refuseUnusable')

  if (booking.edit) {
    if (booking.exists !== true || booking.tombstoned === true) return answer('refuseBookingGone')
    if (editWentThrough(booking.edit, rows)) return answer('alreadySaved')
  } else if (booking.exists === true || booking.tombstoned === true) {
    return answer(rows.every(isGone) ? 'alreadySaved' : 'refuseUnusable')
  } else if (booking.exists !== false) {
    return answer('refuseUnusable')
  }

  if (rows.some((row) => !text(row.fingerprint))) return answer('refuseNotShown')
  for (const row of rows) {
    if (isGone(row)) return answer('refuseAlreadyGone')
    if (!row.live || bookingDeleteFingerprint({ ...row.live, collection: row.collection }, input.timeZone) !== text(row.fingerprint)) {
      return answer('refuseChanged')
    }
  }
  if (input.mayCreate === false) return answer('refusePermission', text(input.createRefusedMessage) || BOOKING_REPLACE_REFUSED_MESSAGE)
  if (rows.some((row) => row.mayDelete === false)) return answer('refusePermission')
  return { decision: 'apply', deletes: rows.map(({ collection, bookingId: id }) => ({ collection, bookingId: id })), message: null }
}

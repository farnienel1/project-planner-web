/**
 * Rulebook 1.86.0 §2 / §5 (owner decision 24 Nov, "offline Replace on iPhone"): Replace on an orange double-booking
 * row works offline on iOS and Android (`offlineAvailability('booking.replace')` = `allowedOffline`). Web stays online
 * only.
 *
 * Offline, Replace queues ONE item: the new booking (a create) and, for each replaced booking, its delete with its
 * tombstone. The item keeps each replaced booking's `bookingDeleteFingerprint` as last synced from the server (the
 * baseline of a queued edit of it, never the unsynced edit). It shows "Pending sync" and the sync list offers undo
 * until it is sent. On replay the app reads, in one Firestore transaction, the new booking's document and its
 * tombstone and every replaced booking and its tombstone, asks `offlineReplaceReplayDecision`, and writes only what it
 * answers: the create (a plain create, never a merge) and the deletes it lists (`bookingReplaceWrites` for the paths
 * and tombstones). A server refusal of that write is read with `offlineReplaceRefusalDecision`.
 *
 * Why a changed replaced booking refuses the whole Replace (owner recommendation, adopted): the person chose Replace
 * against the booking they were shown. If another device changed it since, deleting it would remove work nobody here
 * saw, and creating the new booking alone would silently leave a double booking. So nothing is written, both bookings
 * stay as the server has them (the new one leaves this device), and the person reads
 * `OFFLINE_REPLACE_CHANGED_MESSAGE` and decides again.
 */

import { bookingDeleteFingerprint, offlineDeleteRefusalDecision, type BookingFingerprintInput, type OfflineDeleteReplayDecision } from './bookingTombstones'
import { BOOKING_REPLACE_COLLECTIONS, type BookingReplaceCollection } from './bookingReplace'

export const OFFLINE_REPLACE_REPLAY_DECISIONS = [
  'apply',
  'createOnly',
  'alreadyApplied',
  'dropLocal',
  'refuseChanged',
  'refusePermission',
] as const
export type OfflineReplaceReplayDecision = (typeof OFFLINE_REPLACE_REPLAY_DECISIONS)[number]

/** Per replaced booking: what the replay does with it. */
export const OFFLINE_REPLACE_TARGET_OUTCOMES = ['delete', 'dropLocal', 'alreadyGone', 'refuseChanged', 'refusePermission'] as const
export type OfflineReplaceTargetOutcome = (typeof OFFLINE_REPLACE_TARGET_OUTCOMES)[number]

/** Shown when a queued Replace is refused because a replaced booking changed on another device after it was queued. */
export const OFFLINE_REPLACE_CHANGED_MESSAGE = 'Changed on another device — not replaced'
/** Shown when a queued Replace is refused because the person may no longer remove a replaced booking (or book this). */
export const OFFLINE_REPLACE_REFUSED_MESSAGE =
  'Not replaced — you can no longer remove the existing booking, so both bookings are as they were'

/**
 * 1.175.0 (P60): Replace refused on the device before anything is queued. The booking to replace is the new booking of an
 * earlier Replace that has not been sent yet; or its own save is being sent at this moment. The iPhone's words.
 */
export const OFFLINE_REPLACE_OF_UNSENT_REPLACE_MESSAGE =
  'That booking is still waiting to sync from an earlier Replace. Connect to the internet, or undo the earlier Replace, then try again.'
export const OFFLINE_REPLACE_WHILE_SENDING_MESSAGE = 'That booking is being sent right now. Try Replace again in a moment.'

/** One replaced booking as the device queued it. */
export type QueuedOfflineReplaceTarget = {
  bookingId: string
  collection: string
  /** `bookingDeleteFingerprint` of the booking as last synced, or as last given to Firestore when that is newer. */
  fingerprint: string
  /** True only when this replaced booking was created offline and its create was never given to Firestore (as `QueuedOfflineDelete`). */
  createdOffline?: boolean | null
}

/** A queued offline Replace, as the device stored it. */
export type QueuedOfflineReplace = {
  booking: { bookingId: string; collection: string }
  replaced: ReadonlyArray<QueuedOfflineReplaceTarget>
  /** True when the person deleted the new booking on this device before the item was sent. */
  newBookingDeleted?: boolean | null
}

/** What the replay read for one replaced booking. */
export type OfflineReplaceLiveTarget = {
  bookingId: string
  collection?: string | null
  /**
   * The live document, or `null` when the read found it missing. Only an explicit `null` (or `tombstoned: true`) counts
   * as gone; `undefined` (not read) refuses the Replace.
   */
  live: BookingFingerprintInput | null | undefined
  tombstoned?: boolean | null
  /** `canDeleteBooking` for the signed-in user on the live booking; missing is read as allowed (the rules still check). */
  mayDelete?: boolean | null
}

export type OfflineReplaceReplayResult = {
  decision: OfflineReplaceReplayDecision
  /** The replaced bookings to delete with their tombstones, only for `apply` (stored spelling, queue order). */
  deletes: Array<{ collection: BookingReplaceCollection; bookingId: string }>
  /** Each queued replaced booking with its own outcome (for the message and the device's local copy). */
  targets: Array<{ collection: string; bookingId: string; outcome: OfflineReplaceTargetOutcome }>
  /** The message to show for a refusal, else null. */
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

function refKey(collection: string, bookingId: string): string {
  return `${collection}/${bookingId.toLowerCase()}`
}

/**
 * What replaying a queued offline Replace does. In order:
 *   - `dropLocal` — the person deleted the new booking on this device before the item was sent (or the item is
 *     unusable): the whole item is removed, nothing is sent, the replaced bookings come back on this device;
 *   - `alreadyApplied` — the new booking already exists or is tombstoned on the server (an earlier attempt committed
 *     and the device did not hear back; the batch is atomic, so the deletes went with it): removed quietly, nothing
 *     is sent, never re-created;
 *   - `refusePermission` — `mayCreate` is false, or a live replaced booking the person may no longer delete
 *     (`mayDelete` false), or a collection Replace may not delete: nothing is sent, the item is removed, the new booking
 *     leaves this device and the replaced ones come back, with `OFFLINE_REPLACE_REFUSED_MESSAGE`;
 *   - `refuseChanged` — a live replaced booking's `bookingDeleteFingerprint` differs from the queued one (or the queued
 *     one is blank): the same, with `OFFLINE_REPLACE_CHANGED_MESSAGE`;
 *   - `createOnly` — every replaced booking is already gone (missing or tombstoned) or was created offline and never
 *     sent: only the new booking is created;
 *   - `apply` — the new booking is created and each live, unchanged, deletable replaced booking is deleted with its
 *     tombstone (`deletes`); replaced bookings already gone are skipped.
 * Per target: created offline → `dropLocal`; read as missing (`live: null`) or tombstoned → `alreadyGone`; not read
 * (no row, or `live` undefined) → `refuseChanged`; not deletable → `refusePermission`; fingerprint differs →
 * `refuseChanged`; else `delete`. A read row without a `collection` is the target's with the same id.
 * In the same transaction, before it writes anything, the app asks `offlineLookIsFinal` (one target of several may be on its
 * way while the answer is `apply`).
 */
export function offlineReplaceReplayDecision(input: {
  queued: QueuedOfflineReplace | null | undefined
  /** The new booking's document as the replay read it. */
  newBooking?: { exists?: boolean | null; tombstoned?: boolean | null } | null
  replaced: ReadonlyArray<OfflineReplaceLiveTarget | null | undefined> | null | undefined
  /** `canWriteBooking` for the new booking; missing is read as allowed (the rules still check). */
  mayCreate?: boolean | null
  timeZone?: string | null
}): OfflineReplaceReplayResult {
  const nothing = (decision: OfflineReplaceReplayDecision, targets: OfflineReplaceReplayResult['targets'] = []): OfflineReplaceReplayResult => ({
    decision,
    deletes: [],
    targets,
    message:
      decision === 'refuseChanged'
        ? OFFLINE_REPLACE_CHANGED_MESSAGE
        : decision === 'refusePermission'
          ? OFFLINE_REPLACE_REFUSED_MESSAGE
          : null,
  })
  const queued = input?.queued
  const bookingId = usableId(queued?.booking?.bookingId)
  if (!queued || !bookingId || !isReplaceCollection(queued.booking?.collection)) return nothing('dropLocal')
  if (queued.newBookingDeleted === true) return nothing('dropLocal')
  if (input.newBooking?.exists === true || input.newBooking?.tombstoned === true) return nothing('alreadyApplied')

  // Each read row by collection and id (without case); a row read without a collection belongs to the target with its
  // id (review of #446: it was read as a different collection, so the target looked gone).
  const readRows = (input.replaced || []).filter((row): row is OfflineReplaceLiveTarget => !!row && !!usableId(row.bookingId))
  const readFor = (collection: string, id: string): OfflineReplaceLiveTarget | undefined =>
    readRows.find((row) => refKey(text(row.collection), usableId(row.bookingId)) === refKey(collection, id)) ||
    readRows.find((row) => !text(row.collection) && usableId(row.bookingId).toLowerCase() === id.toLowerCase())

  const targets: OfflineReplaceReplayResult['targets'] = []
  const deletes: OfflineReplaceReplayResult['deletes'] = []
  const seen = new Set<string>()
  for (const target of queued.replaced || []) {
    const id = usableId(target?.bookingId)
    const collection = text(target?.collection)
    if (!target || !id) continue
    const key = refKey(collection, id)
    if (seen.has(key)) continue
    seen.add(key)
    if (id.toLowerCase() === bookingId.toLowerCase()) {
      targets.push({ collection, bookingId: id, outcome: 'refusePermission' })
      continue
    }
    if (target.createdOffline === true) {
      targets.push({ collection, bookingId: id, outcome: 'dropLocal' })
      continue
    }
    if (!isReplaceCollection(collection)) {
      targets.push({ collection, bookingId: id, outcome: 'refusePermission' })
      continue
    }
    const read = readFor(collection, id)
    // Review of #446: a target nobody read, or read without an answer (`live` undefined), is never "gone" — it may
    // still be there and changed, so the Replace is refused. Only an explicit missing read or a tombstone is gone.
    if (!read) {
      targets.push({ collection, bookingId: id, outcome: 'refuseChanged' })
      continue
    }
    if (read.tombstoned === true || read.live === null) {
      targets.push({ collection, bookingId: id, outcome: 'alreadyGone' })
      continue
    }
    if (!read.live) {
      targets.push({ collection, bookingId: id, outcome: 'refuseChanged' })
      continue
    }
    if (read.mayDelete === false) {
      targets.push({ collection, bookingId: id, outcome: 'refusePermission' })
      continue
    }
    const queuedFingerprint = text(target.fingerprint)
    const liveFingerprint = bookingDeleteFingerprint({ ...read.live, collection }, input.timeZone)
    if (!queuedFingerprint || !liveFingerprint || queuedFingerprint !== liveFingerprint) {
      targets.push({ collection, bookingId: id, outcome: 'refuseChanged' })
      continue
    }
    targets.push({ collection, bookingId: id, outcome: 'delete' })
    deletes.push({ collection, bookingId: id })
  }

  if (input.mayCreate === false || targets.some((t) => t.outcome === 'refusePermission')) return nothing('refusePermission', targets)
  if (targets.some((t) => t.outcome === 'refuseChanged')) return nothing('refuseChanged', targets)
  if (deletes.length === 0) return { decision: 'createOnly', deletes: [], targets, message: null }
  return { decision: 'apply', deletes, targets, message: null }
}

/**
 * Rulebook 1.203.3 §2 (Android P971): may the app act on what a replay read, or can one of the phone's own writes still be
 * on its way? Firestore keeps writes made without a signal and sends them by itself, so a booking the server does not have
 * yet may arrive a moment later: read as "gone", it came back after it was deleted, or beside the one that replaced it.
 *   - `ownWritesLanded` — Firestore had answered every write of this phone BEFORE the read began (wait first, then read; a
 *     refused write is answered too): always final. An error or a time-out of that wait is false, and so is only the app's own
 *     list in memory, which is empty after a restart;
 *   - `dropLocal`, `alreadyApplied`, `refusePermission` — final at once;
 *   - `alreadyGone`, `createOnly`, `apply` — final at once unless a booking the item takes out was read as missing without a
 *     tombstone (`missingWithoutTombstone`; not said counts as missing);
 *   - `refuseChanged` — never final before the phone's own writes have landed: the change may be its own.
 * Asked inside the transaction, on each run of it, before anything is written. Not final: nothing is written or said, the item
 * stays queued without a try counted (§36), and the app reads again once its own writes have landed, or on the next pass.
 */
export function offlineLookIsFinal(input: {
  decision: OfflineDeleteReplayDecision | OfflineReplaceReplayDecision
  missingWithoutTombstone?: boolean | null
  ownWritesLanded?: boolean | null
}): boolean {
  if (input?.ownWritesLanded === true) return true
  switch (input?.decision) {
    case 'dropLocal':
    case 'alreadyApplied':
    case 'refusePermission':
      return true
    case 'alreadyGone':
    case 'createOnly':
    case 'apply':
      return input.missingWithoutTombstone === false
    default:
      return false
  }
}

/**
 * The server refused the write `offlineReplaceReplayDecision` let through (the transaction raced another device). The
 * same mapping as `offlineDeleteRefusalDecision`: not-found → `alreadyGone`, permission-denied → `refusePermission`,
 * anything else (offline, unavailable, aborted) → `retry` (the item stays queued). For a Replace, `alreadyGone` and
 * `refusePermission` both mean "read again and ask `offlineReplaceReplayDecision` once more": a replaced booking may
 * have been deleted (its tombstone then refuses the second tombstone). Only a second permission-denied on a fresh
 * decision is final (`OFFLINE_REPLACE_REFUSED_MESSAGE`); a second not-found retries later.
 */
export function offlineReplaceRefusalDecision(code: unknown): 'alreadyGone' | 'refusePermission' | 'retry' {
  return offlineDeleteRefusalDecision(code)
}

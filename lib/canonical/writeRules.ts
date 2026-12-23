/**
 * Rulebook 1.124.0 §1 "Write rules for every app" (Android P37, P38, P40): which write builders' documents carry the
 * write metadata, how long each kind of write waits, and the words shown around writes. Before 1.124.0 each lived in
 * iOS Swift (`FirestoreWriteAck`, `BookingWriteSession`, `OfflineSyncCoordinator`, `SignOutConfirmation`) or in the
 * rulebook's prose only.
 */

/**
 * Rulebook 1.124.0 §1 (P40): whether a write built by a rulebook builder carries `writeMetadataFields` plus the
 * server `updatedAt`. `false` where the security rules refuse the metadata keys or the document has its own shape:
 * booking tombstones (`BOOKING_TOMBSTONE_FIELDS` only), inbox rows (created by `notificationCreateFields`, then only
 * `isRead` / `readAt`), `worksListPicks/{uid}` (`projects`, `smallWorks`, `updatedAt` only) and
 * `users/{uid}/private/taxIds` (its fields and a server `updatedAt` only). Every other builder: `true`. A builder not
 * listed carries it (§1 "Writes carry metadata").
 */
export const WRITE_METADATA_BY_BUILDER = {
  bookingTombstoneWriteFields: false,
  notificationReadWriteFields: false,
  notificationCreateFields: false,
  notificationCreateDocument: false,
  myWorksPicksWriteFields: false,
  sensitiveProfileWriteFields: false,
  taxIdsDocumentFields: false,
  bookingCreateDocument: true,
  subcontractorBookingCreateDocument: true,
  holidayRequestCreateDocument: true,
  managerSiteBookingCreateDocument: true,
  bookingUpdateWriteFields: true,
  managerSiteBookingUpdateWriteFields: true,
  subcontractorBookingWriteFields: true,
  holidayCancellationRequestWriteFields: true,
  holidaySlotChangeWriteFields: true,
  profilePhotoWriteFields: true,
  userProfileWriteFields: true,
  jobWriteFields: true,
} as const

/** True when the document a builder named `builder` returns carries the write metadata (`WRITE_METADATA_BY_BUILDER`). */
export function builderWritesMetadata(builder: unknown): boolean {
  const name = typeof builder === 'string' ? builder.trim() : ''
  const table = WRITE_METADATA_BY_BUILDER as Record<string, boolean>
  return Object.prototype.hasOwnProperty.call(table, name) ? table[name] : true
}

/**
 * Rulebook 1.124.0 §2 (Android P37): how long each kind of write waits, in seconds, as iOS does today. A save that is
 * not confirmed in time stays queued (`WRITE_TIMED_OUT_MESSAGE`), never lost. A booking save shares one budget across
 * its steps: each wait is `bookingWriteWaitSeconds`.
 */
export const WRITE_TIMINGS = {
  /** A single write waiting for the server to confirm it (iOS `FirestoreWriteAck.defaultTimeoutSeconds`). */
  ackSeconds: 15,
  /** The read before an edit (`readBeforeEdit`); after it, the cached copy is used and the edit sent unchecked. */
  editReadSeconds: 15,
  /** A booking save: the first wait, the whole budget, and every wait once one has timed out (iOS `BookingWriteSession`). */
  bookingFirstWaitSeconds: 2,
  bookingBudgetSeconds: 4,
  bookingAfterTimeoutWaitSeconds: 1,
  /** A queued offline item is tried this many times before it is shown as not synced. */
  offlineMaxAttempts: 5,
  /** Sign-out waits this long for this device's push token to be removed. */
  signOutCleanupSeconds: 5,
  /** "Sync now" on the sign-out question waits this long before asking again. */
  signOutFinishSyncSeconds: 12,
  /** A booking save's read of the organisation document (iOS `BookingWriteSession.organizationReadSeconds`). */
  bookingOrganizationReadSeconds: 2,
  /** Reading a membership while opening a company. */
  membershipReadSeconds: 4,
} as const

/**
 * Android P390 (§36 "Last active"): `users/{uid}.lastSeenAt` is refreshed every `intervalSeconds` while the app is open
 * and showing, and when it becomes visible, never twice within `minGapSeconds` on one device (owner decision 24 Nov).
 */
export const LAST_SEEN_TIMINGS = { intervalSeconds: 900, minGapSeconds: 120 } as const

/**
 * One wait of a booking save (iOS `BookingWriteSession.wait`): `full` seconds, but never past the 4-second budget
 * (`elapsedSeconds` already spent; at least 1 s), and at most 1 s once a wait has timed out.
 */
export function bookingWriteWaitSeconds(input: { full: number; elapsedSeconds: number; timedOut: boolean }): number {
  const full = Math.max(0, Number(input?.full) || 0)
  if (input?.timedOut) return Math.min(full, WRITE_TIMINGS.bookingAfterTimeoutWaitSeconds)
  const left = WRITE_TIMINGS.bookingBudgetSeconds - (Number(input?.elapsedSeconds) || 0)
  return Math.min(full, Math.max(1, left))
}

/** Rulebook 1.124.0 §2 (Android P38): the words shown around writes, the same on every phone. */
export const WRITE_TIMED_OUT_MESSAGE = 'Saved on this phone. Pending sync — the server has not confirmed it yet.'

/**
 * 1.125.0 (Android P188): the one sentence for a booking or record kept on the phone, whether it was saved with no
 * connection or the server has not answered in time — the same words as `WRITE_TIMED_OUT_MESSAGE`. The short label on a
 * row stays `OFFLINE_PENDING_SYNC_LABEL`.
 */
export const PENDING_SYNC_MESSAGE = WRITE_TIMED_OUT_MESSAGE
export const READ_TIMED_OUT_MESSAGE = 'The server did not answer in time.'
export const LATE_REFUSAL_TITLE = 'Change not saved'
export const LATE_REFUSAL_MESSAGE = "This change couldn't be saved. Please check the booking and try again."
export const SIGN_OUT_FINISHING_SYNC_TEXT = 'Finishing sync…'

/**
 * 1.147.0 (P150): how long a phone waits before each timer pass over its queued changes, in seconds: 1, 2 and 5
 * minutes, then every 10. A newly queued change starts again at the first. A pass is not itself a try: an item is
 * tried at most `WRITE_TIMINGS.offlineMaxAttempts` times. Web has no queue (§2: online only).
 */
export const OFFLINE_RETRY_DELAYS_SECONDS = [60, 120, 300, 600] as const

/** The wait before timer pass `pass` (0 = the first); the last wait repeats. */
export function offlineRetryDelaySeconds(pass: number): number {
  const index = Math.max(0, Math.floor(Number(pass) || 0))
  return OFFLINE_RETRY_DELAYS_SECONDS[Math.min(index, OFFLINE_RETRY_DELAYS_SECONDS.length - 1)]
}

/**
 * The sign-out question (iOS `SignOutConfirmation`): `pendingCount` queued changes and `siteAuditDraftCount` unsent
 * site audits on this phone. With nothing pending: "Sign Out" / "Are you sure you want to sign out?" with Cancel and
 * Sign Out. Otherwise "Changes waiting to sync" with Sync now, Sign out anyway and Cancel.
 */
export function signOutConfirmationText(input: { pendingCount: number; siteAuditDraftCount?: number }): {
  title: string
  message: string
  pending: boolean
  buttons: string[]
} {
  const changes = Math.max(0, Math.floor(Number(input?.pendingCount) || 0))
  const drafts = Math.max(0, Math.floor(Number(input?.siteAuditDraftCount) || 0))
  // The title and buttons follow queued changes only (iOS); unsent site audit drafts add a line to the message.
  const parts: string[] = [
    changes === 0
      ? 'Are you sure you want to sign out?'
      : changes === 1
        ? 'You have 1 change waiting to sync. Signing out will discard it.'
        : `You have ${changes} changes waiting to sync. Signing out will discard them.`,
  ]
  if (drafts > 0) {
    parts.push(
      drafts === 1
        ? 'Your 1 site audit draft on this phone will be deleted.'
        : `Your ${drafts} site audit drafts on this phone will be deleted.`
    )
  }
  const message = parts.join('\n\n')
  if (changes === 0) return { title: 'Sign Out', message, pending: false, buttons: ['Cancel', 'Sign Out'] }
  return { title: 'Changes waiting to sync', message, pending: true, buttons: ['Sync now', 'Sign out anyway', 'Cancel'] }
}

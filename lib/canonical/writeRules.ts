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

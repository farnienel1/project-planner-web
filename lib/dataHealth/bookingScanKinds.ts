import type { BookingHealthKind, BookingHealthRow } from '@/lib/canonical'

/**
 * Data health → Bookings full scan: which `bookingHealthRows` kinds are information, not problems.
 *
 * `ios_cannot_read` (a person or job id that is not a UUID) is no longer a problem: since rulebook 1.6.0 / 1.7.0 §1
 * iOS keeps a non-UUID id exactly as stored, and since 1.101.0 every new labour booking is filed under the person's
 * login account id (a Firebase Auth uid, never a UUID), so the count grows with every booking. It is still shown as a
 * count for information. A booking whose person or job is really missing keeps its own problem row
 * (`missing_operative`, `missing_job`), so nothing real drops out of view.
 */
export const BOOKING_SCAN_INFO_KINDS: ReadonlySet<BookingHealthKind> = new Set<BookingHealthKind>(['ios_cannot_read'])

export const BOOKING_SCAN_INFO_COPY = 'Filed under a login account or another non-UUID id (normal; both apps read it)'

/** The scan rows that are problems (every kind but the information kinds). */
export function bookingScanProblemRows<T extends Pick<BookingHealthRow, 'kind'>>(rows: readonly T[]): T[] {
  return rows.filter((row) => !BOOKING_SCAN_INFO_KINDS.has(row.kind))
}

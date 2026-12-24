/**
 * Rulebook 1.170.0 §2 (Android P152, P689): the bookings a phone goes by when it decides who is free, with the changes
 * still waiting on that phone laid over the server's. iOS and Android; web is online only and has no queue.
 *
 * Without it somebody booked with no signal still reads as free on the same phone, and can be booked a second time.
 * Two phones that are both offline cannot see each other's changes: that stays allowed, and warnings pick it up.
 */

export const OFFLINE_PENDING_BOOKING_OPERATIONS = ['save', 'delete', 'replace'] as const
export type OfflinePendingBookingOperation = (typeof OFFLINE_PENDING_BOOKING_OPERATIONS)[number]

/** One queued booking change, oldest first in the queue. Any other operation is ignored. */
export type OfflinePendingBookingItem<T extends { id: string } = { id: string } & Record<string, unknown>> = {
  operation: OfflinePendingBookingOperation | (string & {})
  /** The company and the account it was queued in. An item with no account stored (an older one) counts for everybody. */
  organizationId: string
  userId?: string | null
  /** `bookings` or `managerSiteBookings`: where `bookingId` is, or for a Replace where its new booking goes. */
  collection: string
  /** The booking saved, deleted, or put in by a Replace. */
  bookingId: string
  /** The whole booking as it will be once this item is sent, in the shape of the `stored` rows. Save and Replace. */
  booking?: Omit<T, 'id'> | null
  /** What a Replace takes out. */
  replaced?: ReadonlyArray<{ collection: string; bookingId: string }> | null
}

function key(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : ''
}

/**
 * `stored` (the server's rows of one `collection`) with this phone's queue laid over them: a queued create is added, a
 * queued edit takes the place of the row with its id (the newest copy, whole), a queued delete and whatever a queued
 * Replace takes out are gone, and its new booking is in. A booking the server already holds counts once. A booking that
 * is queued both to be saved and to be removed is gone. Items of another company or account never count; with no
 * `userId` the account is not looked at. Rows keep the id as the server spells it.
 */
export function offlinePendingBookingOverlay<T extends { id: string }>(input: {
  stored: ReadonlyArray<T> | null | undefined
  queue: ReadonlyArray<OfflinePendingBookingItem<T>> | null | undefined
  collection: string
  organizationId: string
  userId?: string | null
}): T[] {
  const stored = Array.isArray(input?.stored) ? (input.stored as ReadonlyArray<T>).filter(Boolean) : []
  const organization = key(input?.organizationId)
  const account = key(input?.userId)
  const collection = key(input?.collection)
  const saves = new Map<string, T>()
  const removed = new Set<string>()
  for (const item of Array.isArray(input?.queue) ? (input.queue as ReadonlyArray<OfflinePendingBookingItem<T>>) : []) {
    if (!item || !organization || key(item.organizationId) !== organization) continue
    if (account && key(item.userId) && key(item.userId) !== account) continue
    const id = key(item.bookingId)
    const here = Boolean(id) && key(item.collection) === collection
    if (item.operation === 'delete' && here) removed.add(id)
    if (item.operation === 'replace')
      for (const row of Array.isArray(item.replaced) ? item.replaced : [])
        if (key(row?.collection) === collection && key(row?.bookingId)) removed.add(key(row.bookingId))
    if ((item.operation === 'save' || item.operation === 'replace') && here && item.booking) {
      saves.delete(id)
      saves.set(id, { ...item.booking, id: item.bookingId.trim() } as T)
    }
  }
  if (saves.size === 0 && removed.size === 0) return [...stored]
  const spelling = new Map(stored.map((row) => [key(row.id), row.id]))
  return [
    ...stored.filter((row) => !saves.has(key(row.id)) && !removed.has(key(row.id))),
    ...[...saves].filter(([id]) => !removed.has(id)).map(([id, row]) => ({ ...row, id: spelling.get(id) ?? row.id })),
  ]
}

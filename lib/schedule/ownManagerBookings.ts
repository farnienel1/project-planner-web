/**
 * The manager site bookings that are the signed-in person's own on My Schedule, both screens: booked under their
 * account, an id they had before (`formerUserIds`) or a second people record on their email. The ids `bookingIdsForAccount`
 * gives their labour bookings and timesheet, and iOS `WorkAccess.signedInAccountIds`; ids compare without case.
 */
import { normalizeDocumentId } from '@/lib/canonical'
import type { ManagerSiteBooking } from '@/lib/scheduling/managerSiteBookingUtils'
import { samePersonIds } from '@/lib/staff/userRosterUtils'
import type { User } from '@/types'

export function ownManagerSiteBookings(
  rows: ReadonlyArray<ManagerSiteBooking>,
  person: Pick<User, 'id' | 'formerUserIds'>,
  users: ReadonlyArray<User>,
  userIdAliases?: Record<string, string>
): ManagerSiteBooking[] {
  const ids = new Set([...samePersonIds(person.id, users, userIdAliases), ...(person.formerUserIds ?? [])].map((id) => normalizeDocumentId(id)).filter(Boolean))
  return rows.filter((row) => ids.has(normalizeDocumentId(row.userId)))
}

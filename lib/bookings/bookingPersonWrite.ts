/**
 * Rulebook 1.101.0 (owner decision 2 Dec): the web side of `bookingPersonIdForWrite` / `bookingPersonIdForEdit` and
 * `operativeRowDuplicateOf`. Reads the organisation's `operatives` rows and users documents the stores already hold;
 * nothing here decides anything itself. With nothing loaded the chosen id is written unchanged (as before 1.101.0).
 */
import {
  bookingPersonIdForEdit,
  bookingPersonIdForWrite,
  type BookingPersonContext,
} from '@/lib/canonical'
import type { Operative, User } from '@/types'

export function bookingPersonContextFrom(input: {
  organizationId: string
  operatives: ReadonlyArray<Operative>
  users: ReadonlyArray<User>
}): BookingPersonContext {
  return {
    organizationId: input.organizationId,
    operatives: input.operatives
      .filter((row) => !row.organizationId || row.organizationId === input.organizationId)
      .map((row) => ({ id: row.id, data: row as unknown as Record<string, unknown> })),
    users: input.users.map((row) => ({ id: row.id, data: row as unknown as Record<string, unknown> })),
    matchUsersByEmail: true,
  }
}

/** The organisation's rows and users documents from the stores (empty when another organisation's are loaded). */
export async function storeBookingPersonContext(organizationId: string): Promise<BookingPersonContext> {
  const [{ useOperativeStore }, { useOrgUserStore }] = await Promise.all([
    import('@/lib/stores/operativeStore'),
    import('@/lib/stores/siteAuditStore'),
  ])
  const ops = useOperativeStore.getState()
  const people = useOrgUserStore.getState()
  const operatives = ops.operativesLoadedOrgId === organizationId ? ops.operatives : []
  const users =
    people.rosterDocumentsOrgId === organizationId && people.rosterDocuments.length > 0
      ? people.rosterDocuments
      : people.rosterLoadedOrgId === organizationId
        ? people.users
        : []
  return bookingPersonContextFrom({ organizationId, operatives, users })
}

export async function bookingOperativeIdForWrite(organizationId: string, candidateId: string): Promise<string> {
  try {
    return bookingPersonIdForWrite({ ...(await storeBookingPersonContext(organizationId)), candidateId })
  } catch {
    return candidateId
  }
}

export async function bookingOperativeIdForEdit(organizationId: string, storedId: string, requestedId: string): Promise<string> {
  try {
    return bookingPersonIdForEdit({ ...(await storeBookingPersonContext(organizationId)), storedId, requestedId })
  } catch {
    return requestedId.trim() ? requestedId : storedId
  }
}

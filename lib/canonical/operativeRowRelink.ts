/**
 * Rulebook 1.98.0 (owner decision 1 Dec, item 8): the one-off owner script `scripts/relink-operative-row-bookings.mjs`
 * moves a labour booking filed under an `operatives` row id onto the users account that row belongs to. This decides,
 * for one booking, whether to move it and where — nothing here writes.
 *
 * Moved only when:
 * - the booking's `operativeId` is an `operatives` row id of the organisation and NOT a users id of it (a converted
 *   ghost's row keeps its users id, so a ghost's own id is never moved);
 * - the row belongs to exactly one account: its stored link (`linkedUserId`, else `userId`, else `uid`) and/or the
 *   organisation's email claim on its email (`userEmails/{email}.userId`) — when both are present they must agree;
 * - that account is a users document of this organisation (`documentOrganizationId`), not a ghost, and not an
 *   anonymised deleted profile (`isAnonymisedDeletedProfile`; a deleted person's bookings stay as they are).
 *
 * A signed or exported timesheet never reads the move as a change: the booking's fingerprint has no person, and the
 * person's ids (`bookingIdsForAccount`: the account plus its `operatives` rows) hold both the old and the new id
 * (`signedTimesheetBookingChanges`, locked by a test) — no reopen, no "Revision due".
 */
import { documentOrganizationId } from './peopleDocuments'
import { normalizeDocumentId } from './scheduleSources'
import { isAnonymisedDeletedProfile, isGhostUser } from './userRosterSegment'

export type OperativeRowRelinkInput = {
  organizationId: string
  booking: { operativeId?: unknown }
  /** The organisation's `operatives` rows, by document id. */
  operatives: ReadonlyArray<{ id: string; data: Record<string, unknown> }>
  /** Users documents (of this organisation, and any account a row links to), by document id. */
  users: ReadonlyArray<{ id: string; data: Record<string, unknown> }>
  /** The organisation's email claims (`userEmails/{email}` → its `userId`), emails lower case. */
  emailClaims?: ReadonlyMap<string, string> | null
}

export type OperativeRowRelinkDecision =
  | { move: true; fromId: string; toUserId: string }
  | {
      move: false
      reason: 'no-person' | 'already-account' | 'not-a-row' | 'no-account' | 'conflict' | 'other-organization' | 'ghost' | 'deleted'
    }

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

export function operativeRowBookingRelink(input: OperativeRowRelinkInput): OperativeRowRelinkDecision {
  const fromId = text(input.booking.operativeId)
  if (!fromId) return { move: false, reason: 'no-person' }
  const key = normalizeDocumentId(fromId)
  const usersById = new Map(input.users.map((row) => [normalizeDocumentId(row.id), row]))
  const own = usersById.get(key)
  if (own && documentOrganizationId(own.data.organizationId) === input.organizationId) return { move: false, reason: 'already-account' }
  const row = input.operatives.find((entry) => normalizeDocumentId(entry.id) === key)
  if (!row) return { move: false, reason: 'not-a-row' }
  const linked = text(row.data.linkedUserId) || text(row.data.userId) || text(row.data.uid)
  const email = text(row.data.email).toLowerCase()
  const claimed = email ? text(input.emailClaims?.get(email)) : ''
  if (linked && claimed && normalizeDocumentId(linked) !== normalizeDocumentId(claimed)) return { move: false, reason: 'conflict' }
  const target = linked || claimed
  if (!target) return { move: false, reason: 'no-account' }
  const account = usersById.get(normalizeDocumentId(target))
  if (!account) return { move: false, reason: 'no-account' }
  if (documentOrganizationId(account.data.organizationId) !== input.organizationId) return { move: false, reason: 'other-organization' }
  if (isGhostUser(account.data)) return { move: false, reason: 'ghost' }
  if (isAnonymisedDeletedProfile(account.data as never)) return { move: false, reason: 'deleted' }
  if (normalizeDocumentId(account.id) === key) return { move: false, reason: 'already-account' }
  return { move: true, fromId, toUserId: account.id }
}

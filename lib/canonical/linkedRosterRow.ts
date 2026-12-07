/**
 * Rulebook 1.110.0 (owner decision 7 Dec: "well yes? its on their card as well as in their profile?"): what a profile
 * save copies onto the person's own `operatives` / `managers` row, and which phone a screen shows.
 *
 * - `linkedRosterRowFor` — the person's own row: for a login account, a row whose account is the person by
 *   `operativeRowAccount` (its stored link and/or the email claim, never the previous email alone); for a ghost (no
 *   email), the row whose id or stored link is the ghost's id. With `actor: 'self'` only a row on the person's own email
 *   (the security rules let a person write only that row, §16). Prefers an active row.
 * - `linkedRosterRowProfileFields` — the partial write (`operativeRowWriteFields` / `managerRowWriteFields`) of that row
 *   from the profile: names, phone (`phone` on an `operatives` row, `mobileNumber` on a `managers` row; an empty profile
 *   phone removes it) and trade for everyone — exactly the §16 own-row allowlist; a staff save (admin, Operatives
 *   manager) also writes `email` and `isActive` (never on a ghost) and the pay, through `sharedDocumentPayWrite` (no
 *   pay on the row while `privatePay` is on).
 * - `personPhone` — the phone a screen shows or searches for a person: the profile's mobile number first (it is the
 *   one people edit), else the row's phone.
 */
import { operativeRowAccount, type BookingPersonDocument } from './bookingPersonId'
import {
  documentWriteFields,
  managerRowWriteFields,
  operativeRowWriteFields,
  ROSTER_DOCUMENT_KEYS,
  USER_DOCUMENT_KEYS,
  type DocumentWriteFields,
} from './peopleDocuments'
import { sharedDocumentPayWrite } from './payProfile'
import { readStoredRates } from './payRate'
import { normalizeDocumentId } from './scheduleSources'
import { isGhostUser } from './userRosterSegment'

export type LinkedRosterRowActor = 'self' | 'staff'
export type LinkedRosterRowKind = 'operatives' | 'managers'

/** The fields a person's own profile save may copy onto their `operatives` row (§16 own-row allowlist). */
export const LINKED_ROW_SELF_FIELDS = ['firstName', 'lastName', 'name', 'phone', 'tradeTypePreset', 'tradeTypeCustom'] as const

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function firstText(row: Record<string, unknown>, keys: readonly string[]): string {
  for (const key of keys) {
    const value = text(row[key])
    if (value) return value
  }
  return ''
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
}

/** The profile's phone (`mobileNumber`, else the legacy keys), trimmed; '' when none. */
function profilePhone(user: Record<string, unknown>): string {
  return firstText(user, USER_DOCUMENT_KEYS.mobileNumber)
}

/** Profile mobile number first, else the row's phone; '' when neither has one. */
export function personPhone(input: { user?: unknown; row?: unknown } | null | undefined): string {
  return profilePhone(record(input?.user)) || firstText(record(input?.row), ROSTER_DOCUMENT_KEYS.phone)
}

/**
 * The person's own roster row among `rows` (see the file header), or null. `users` are the organisation's users
 * documents (the person included); `emailClaims` the organisation's `userEmails` claims when read.
 */
export function linkedRosterRowFor<T extends BookingPersonDocument>(input: {
  organizationId: string
  user: BookingPersonDocument
  rows: ReadonlyArray<T>
  users?: ReadonlyArray<BookingPersonDocument> | null
  emailClaims?: ReadonlyMap<string, string> | null
  actor?: LinkedRosterRowActor
}): T | null {
  const userId = normalizeDocumentId(text(input.user?.id))
  if (!userId) return null
  const userData = record(input.user.data)
  const userEmail = text(userData.email).toLowerCase()
  const users = input.users && input.users.length > 0 ? [...input.users] : [input.user]
  if (!users.some((row) => normalizeDocumentId(row.id) === userId)) users.push(input.user)
  const context = {
    organizationId: input.organizationId,
    operatives: input.rows,
    users,
    emailClaims: input.emailClaims ?? null,
    matchUsersByEmail: true,
  }
  const matches = input.rows.filter((row) => {
    const data = record(row.data)
    if (input.actor === 'self' && (!userEmail || text(data.email).toLowerCase() !== userEmail)) return false
    if (isGhostUser(userData)) {
      const link = text(data.linkedUserId) || text(data.userId) || text(data.uid)
      return normalizeDocumentId(row.id) === userId || (link !== '' && normalizeDocumentId(link) === userId)
    }
    const account = operativeRowAccount(row, context)
    return account.ok && normalizeDocumentId(account.userId) === userId
  })
  return matches.find((row) => record(row.data).isActive !== false) ?? matches[0] ?? null
}

/** The row fields a profile save writes before the partial-write diff (null = remove when stored). */
function rowFieldsFromProfile(
  user: Record<string, unknown>,
  kind: LinkedRosterRowKind,
  actor: LinkedRosterRowActor,
  privatePay: boolean
): Record<string, unknown> {
  const firstName = firstText(user, USER_DOCUMENT_KEYS.firstName)
  const lastName = firstText(user, USER_DOCUMENT_KEYS.surname)
  const phone = profilePhone(user)
  const next: Record<string, unknown> = {
    [kind === 'managers' ? 'mobileNumber' : 'phone']: phone || null,
  }
  // A profile with no name never blanks the row's name.
  if (firstName || lastName) Object.assign(next, { firstName, lastName, name: `${firstName} ${lastName}`.trim() })
  // A trade is copied when the profile has one; an empty profile trade never clears the row's (as before 1.110.0).
  const preset = text(user.tradeTypePreset)
  const custom = text(user.tradeTypeCustom)
  if (preset) next.tradeTypePreset = preset
  if (custom) next.tradeTypeCustom = custom
  if (actor !== 'staff') return next
  if (!isGhostUser(user)) {
    const email = text(user.email)
    if (email) next.email = email
    if (typeof user.isActive === 'boolean') next.isActive = user.isActive
  }
  // One basis and its amount; the other amount removed; no rate removes all three (§8 `readStoredRates`).
  const stored = readStoredRates(user as never)
  if (stored.payBasis == null || (stored.dayRate == null && stored.hourlyRate == null)) {
    next.payBasis = null
    next.dayRate = null
    next.hourlyRate = null
  } else if (stored.payBasis === 'hourly') {
    next.payBasis = 'hourly'
    next.hourlyRate = stored.hourlyRate ?? 0
    next.dayRate = null
  } else {
    next.payBasis = 'day'
    next.dayRate = stored.dayRate ?? 0
    next.hourlyRate = null
  }
  return sharedDocumentPayWrite(next, { privatePay })
}

/**
 * The partial write of the person's own roster row after a profile save. `user` is the profile as saved (this
 * organisation's name for the person), `row` the row as stored, `actor` who saves: the person (`self`) or staff.
 */
export function linkedRosterRowProfileFields(input: {
  user: unknown
  row: unknown
  actor: LinkedRosterRowActor
  privatePay: boolean
  kind?: LinkedRosterRowKind
}): DocumentWriteFields {
  const user = record(input?.user)
  const kind: LinkedRosterRowKind = input?.kind === 'managers' ? 'managers' : 'operatives'
  const actor: LinkedRosterRowActor = input?.actor === 'staff' ? 'staff' : 'self'
  const next = rowFieldsFromProfile(user, kind, actor, input?.privatePay === true)
  const stored = input?.row && typeof input.row === 'object' ? record(input.row) : null
  if (!stored) return documentWriteFields({}, {})
  const write = (kind === 'managers' ? managerRowWriteFields : operativeRowWriteFields)(stored, next)
  if (actor === 'self' && kind === 'operatives') {
    // Never more than the §16 own-row allowlist (the name group is written together, all inside the list).
    const allowed = new Set<string>(LINKED_ROW_SELF_FIELDS)
    for (const key of Object.keys(write.set)) if (!allowed.has(key)) delete write.set[key]
    write.remove = write.remove.filter((key) => allowed.has(key))
  }
  return write
}

/**
 * Rulebook 1.101.0 (owner decision 2 Dec): which person id a labour booking is filed under, and one Operatives list
 * row per person.
 *
 * - `operativeRowAccount` — the one "which login account does this `operatives` row belong to" rule, shared by the
 *   relink script's decision (`operativeRowBookingRelink`, 1.98.0) and the write rule below: the row's stored link
 *   (`linkedUserId`, else `userId`, else `uid`) and/or the organisation's email claim on its email — when both are
 *   present they must agree — and that account a users document of this organisation, not a ghost, not an anonymised
 *   deleted profile. With no claims map (an app that has not read the organisation's `userEmails`), the claim is read
 *   from the organisation's users documents on the row's email (`matchUsersByEmail`): the one such account, else the
 *   one that has finished sign-up (`passwordSet`), else none. With `requireEmailJoin` (filing a booking, the relink
 *   script) the account must also be what the users-document email join gives — the join every booking reader uses —
 *   so a link-only row whose email no account has keeps its row id.
 * - `bookingPersonIdForWrite` — a new labour booking is filed under the person's login account when the chosen id is
 *   an `operatives` row that belongs to one; otherwise (a ghost, a list-only person, an account id already, anything
 *   unresolved) the chosen id unchanged.
 * - `bookingPersonIdForEdit` — an edit writes a person id only when the person was changed: the requested id is the
 *   stored id, or the same person (both resolve to the same account), → the stored id is kept, never rewritten.
 * - `operativeRowDuplicateOf` — a new `operatives` row (or an edit that changes a row's email) is refused when another
 *   active row of the organisation has that email, or the email's login account already has a row. 1.184.0: a new row is
 *   also refused when the person it is for already has one under an old login, a stored link or another email of theirs
 *   (`operativeRowOfPerson`, the rule `qualificationRowPlan` opens with). 1.199.0: or on an email this company gave them.
 * - `duplicateOperativeRows` — Settings → Data health: people with more than one active `operatives` row, folded with
 *   the rulebook person fold (`taskPersonKeys`).
 *
 * A booking filed under the account id or the row id prices, counts, clashes and signs exactly the same: every reader
 * matches a person under every id they go by (`personIdSet`, `bookingIdsForAccount`), and a booking's fingerprint has
 * no person (locked by tests).
 */
import type { CompanyEmailClaims } from './operativeRowGiven'
import { operativeRowOfPerson, type OperativeRowOwner } from './operativeRowOfPerson'
import { documentOrganizationId } from './peopleDocuments'
import { normalizeDocumentId } from './scheduleSources'
import { taskPersonKeys, type TaskPersonRosterRow } from './taskPeople'
import { isAnonymisedDeletedProfile, isGhostUser } from './userRosterSegment'

export type BookingPersonDocument = { id: string; data: Record<string, unknown> }

export type BookingPersonContext = {
  organizationId: string
  /** The organisation's `operatives` rows, by document id. */
  operatives: ReadonlyArray<BookingPersonDocument>
  /** Users documents (of this organisation, and any account a row links to), by document id. */
  users: ReadonlyArray<BookingPersonDocument>
  /** The organisation's email claims (`userEmails/{email}` → its `userId`), emails lower case. */
  emailClaims?: ReadonlyMap<string, string> | null
  /** Without `emailClaims`, read the claim from the organisation's users documents on the row's email. */
  matchUsersByEmail?: boolean
}

export type OperativeRowAccountResult =
  | { ok: true; userId: string }
  | { ok: false; reason: 'no-account' | 'conflict' | 'other-organization' | 'ghost' | 'deleted' }

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function emailOf(data: Record<string, unknown>): string {
  return text(data.email).toLowerCase()
}

function usableAccount(row: BookingPersonDocument, organizationId: string): boolean {
  return (
    documentOrganizationId(row.data.organizationId) === organizationId &&
    !isGhostUser(row.data) &&
    !isAnonymisedDeletedProfile(row.data as never)
  )
}

/** The users id an email names in this organisation, read from the users documents (no claims map). */
function accountByEmail(email: string, input: BookingPersonContext): string {
  if (!email) return ''
  const matches = input.users.filter((row) => emailOf(row.data) === email && usableAccount(row, input.organizationId))
  if (matches.length === 1) return matches[0].id
  const signedUp = matches.filter((row) => row.data.passwordSet === true)
  return signedUp.length === 1 ? signedUp[0].id : ''
}

function claimFor(email: string, input: BookingPersonContext): string {
  if (!email) return ''
  if (input.emailClaims) return text(input.emailClaims.get(email))
  return input.matchUsersByEmail ? accountByEmail(email, input) : ''
}

export function operativeRowAccount(
  row: BookingPersonDocument,
  input: BookingPersonContext,
  options: { requireEmailJoin?: boolean } = {}
): OperativeRowAccountResult {
  const rowEmail = emailOf(row.data)
  const linked = text(row.data.linkedUserId) || text(row.data.userId) || text(row.data.uid)
  const claimed = claimFor(rowEmail, input)
  if (linked && claimed && normalizeDocumentId(linked) !== normalizeDocumentId(claimed)) return { ok: false, reason: 'conflict' }
  const target = linked || claimed
  if (!target) return { ok: false, reason: 'no-account' }
  const account = input.users.find((entry) => normalizeDocumentId(entry.id) === normalizeDocumentId(target))
  if (!account) return { ok: false, reason: 'no-account' }
  if (documentOrganizationId(account.data.organizationId) !== input.organizationId) return { ok: false, reason: 'other-organization' }
  if (isGhostUser(account.data)) return { ok: false, reason: 'ghost' }
  if (isAnonymisedDeletedProfile(account.data as never)) return { ok: false, reason: 'deleted' }
  // Review of #485: every booking reader joins a row to an account by email only (`resolveBookingPerson`,
  // `bookingIdsForAccount`), so a booking is moved or filed under the account only when that email join gives the
  // same account (the account's email is the row's email, and it is the one account — else the one signed-up account —
  // on it). A link or a claim the email join does not agree with keeps the row id (`conflict`).
  if (options.requireEmailJoin) {
    const joined = accountByEmail(rowEmail, input)
    if (!joined || normalizeDocumentId(joined) !== normalizeDocumentId(account.id)) return { ok: false, reason: 'conflict' }
  }
  return { ok: true, userId: account.id }
}

function ownAccount(id: string, input: BookingPersonContext): BookingPersonDocument | undefined {
  const key = normalizeDocumentId(id)
  const own = input.users.find((row) => normalizeDocumentId(row.id) === key)
  return own && documentOrganizationId(own.data.organizationId) === input.organizationId ? own : undefined
}

/** The id a new labour booking (`operativeId`) is written under for the chosen person id. */
export function bookingPersonIdForWrite(input: BookingPersonContext & { candidateId: unknown }): string {
  const candidate = text(input.candidateId)
  if (!candidate || ownAccount(candidate, input)) return candidate
  const key = normalizeDocumentId(candidate)
  const row = input.operatives.find((entry) => normalizeDocumentId(entry.id) === key)
  if (!row) return candidate
  const account = operativeRowAccount(row, { ...input, matchUsersByEmail: input.matchUsersByEmail ?? true }, { requireEmailJoin: true })
  return account.ok ? account.userId : candidate
}

/**
 * The person id an edit of an existing booking writes: the stored id when the person did not change (the same id, or
 * both ids resolve to the same account); otherwise the new person through `bookingPersonIdForWrite`.
 */
export function bookingPersonIdForEdit(input: BookingPersonContext & { storedId: unknown; requestedId: unknown }): string {
  const stored = text(input.storedId)
  const requested = text(input.requestedId)
  if (!requested || normalizeDocumentId(requested) === normalizeDocumentId(stored)) return stored
  const next = bookingPersonIdForWrite({ ...input, candidateId: requested })
  if (stored && normalizeDocumentId(next) === normalizeDocumentId(bookingPersonIdForWrite({ ...input, candidateId: stored }))) return stored
  return next
}

export type OperativeRowDuplicate = { existingRowId: string; reason: 'row' | 'account'; accountId: string | null }

export const OPERATIVE_ROW_DUPLICATE_MESSAGE =
  'This person is already on the Operatives list. Open their existing record instead of adding them again.'

/**
 * A new `operatives` row (no `id`, or an id not stored yet) or an edit that changes a row's email: the active row of
 * this organisation that is already that person, else null. A row with no email (a ghost's) is never refused; an
 * edit that keeps its email (reactivating, renaming, pay) is never refused.
 *
 * 1.199.0: `companyEmailClaims` is what `qualificationRowPlan` takes as `emailClaims`. It only finds more: the row on an
 * email this company gave the person, and whose a typed email is when their own company is another one (their account's
 * email, else one given here that no account has). `emailClaims` of the context is something else: it is read in place
 * of the accounts' own emails, and a company's list can lack those.
 */
export function operativeRowDuplicateOf(
  input: BookingPersonContext & {
    draft: { id?: string | null; email?: string | null }
    storedEmail?: string | null
    companyEmailClaims?: CompanyEmailClaims | null
  }
): OperativeRowDuplicate | null {
  const email = text(input.draft.email).toLowerCase()
  if (!email) return null
  const draftKey = normalizeDocumentId(text(input.draft.id))
  const stored = draftKey ? input.operatives.find((row) => normalizeDocumentId(row.id) === draftKey) : undefined
  if (stored && emailOf(stored.data) === email) return null
  if (stored && input.storedEmail != null && text(input.storedEmail).toLowerCase() === email) return null
  const others = input.operatives.filter((row) => normalizeDocumentId(row.id) !== draftKey && row.data.isActive !== false)
  const sameEmail = others.find((row) => emailOf(row.data) === email)
  if (sameEmail) return { existingRowId: sameEmail.id, reason: 'row', accountId: null }
  const accountId = claimFor(email, { ...input, matchUsersByEmail: input.matchUsersByEmail ?? true })
  const account = accountId ? ownAccount(accountId, input) : undefined
  if (account && usableAccount(account, input.organizationId)) {
    for (const row of others) {
      const owner = operativeRowAccount(row, { ...input, matchUsersByEmail: input.matchUsersByEmail ?? true })
      if (owner.ok && normalizeDocumentId(owner.userId) === normalizeDocumentId(account.id)) return { existingRowId: row.id, reason: 'account', accountId: account.id }
    }
  }
  // 1.184.0: a row not stored yet, for the person whose users id it takes, else for the email's account.
  if (stored) return null
  const known =
    input.users.find((row) => draftKey !== '' && normalizeDocumentId(row.id) === draftKey) ??
    input.users.find((row) => accountId !== '' && normalizeDocumentId(row.id) === normalizeDocumentId(accountId))
  // 1.199.0: with the claims also somebody whose own company is another one (`accountId` leaves them out).
  const claims = known ? null : input.companyEmailClaims
  const onEmail = claims ? input.users.filter((row) => emailOf(row.data) === email) : []
  const given = onEmail.length === 0 ? normalizeDocumentId(text(claims?.[email])) : ''
  const person = known ?? (onEmail.length === 1 ? onEmail[0] : input.users.find((row) => given !== '' && normalizeDocumentId(row.id) === given))
  if (!person || isGhostUser(person.data) || isAnonymisedDeletedProfile(person.data as never)) return null
  const read = (row: BookingPersonDocument) => ({ ...row.data, id: row.id })
  const own = operativeRowOfPerson({
    person: { ...(read(person) as OperativeRowOwner), ...(known ? { email } : {}) },
    operatives: others.map(read),
    users: input.users.map((row) => read(row) as OperativeRowOwner),
    emailClaims: input.companyEmailClaims,
  })
  return own.row ? { existingRowId: own.row.id, reason: 'account', accountId: person.id } : null
}

export type DuplicateOperativeRowsGroup = { personKey: string; userId: string | null; name: string; rowIds: string[] }

/** People with more than one active `operatives` row, by the person fold; rows and groups in a stable order. */
export function duplicateOperativeRows(input: BookingPersonContext): DuplicateOperativeRowsGroup[] {
  const active = input.operatives.filter((row) => row.data.isActive !== false)
  const catalogue = active.map((row) => ({
    id: row.id,
    email: text(row.data.email) || null,
    linkedUserId: text(row.data.linkedUserId) || null,
    userId: text(row.data.userId) || null,
    uid: text(row.data.uid) || null,
  }))
  const roster = input.users
    .filter((row) => documentOrganizationId(row.data.organizationId) === input.organizationId)
    .map((row) => ({ ...(row.data as object), id: row.id }) as TaskPersonRosterRow)
  const { keys } = taskPersonKeys({ managers: [], operatives: catalogue, roster })
  const groups = new Map<string, BookingPersonDocument[]>()
  for (const row of active) {
    const personKey = keys[normalizeDocumentId(row.id)] || `id:${normalizeDocumentId(row.id)}`
    groups.set(personKey, [...(groups.get(personKey) || []), row])
  }
  const nameOf = (data: Record<string, unknown>) =>
    [text(data.firstName), text(data.surname) || text(data.lastName)].filter(Boolean).join(' ') || text(data.name) || text(data.email)
  const out: DuplicateOperativeRowsGroup[] = []
  for (const [personKey, rows] of groups) {
    if (rows.length < 2) continue
    const userId = personKey.startsWith('account:')
      ? (input.users.find((row) => normalizeDocumentId(row.id) === personKey.slice(8))?.id ?? personKey.slice(8))
      : null
    const account = userId ? input.users.find((row) => row.id === userId) : undefined
    out.push({
      personKey,
      userId,
      name: (account && nameOf(account.data)) || nameOf(rows[0].data) || rows[0].id,
      rowIds: rows.map((row) => row.id).sort(),
    })
  }
  return out.sort((a, b) => a.name.localeCompare(b.name) || a.personKey.localeCompare(b.personKey))
}

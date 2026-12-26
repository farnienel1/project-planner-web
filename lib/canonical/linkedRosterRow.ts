/**
 * Rulebook 1.113.0 (owner decision 7 Dec: "well yes? its on their card as well as in their profile?"): what a profile
 * save copies onto the person's own `operatives` / `managers` row, and which phone a screen shows.
 *
 * - `linkedRosterRowFor` — the person's own row: for a login account, a row whose account is the person by
 *   `operativeRowAccount` (its stored link and/or the email claim, never the previous email alone); for a ghost (no
 *   email), the row whose id or stored link is the ghost's id. With `actor: 'self'` only a row on the person's own email
 *   (the security rules let a person write only that row, §16; the signed-in email when given). A staff save whose
 *   `operativeRowAccount` gives no row (review of #522: the person's home is another company, two accounts share the
 *   email, or the row's id is the person's id with another email) falls back to this organisation's row whose id is the
 *   person's id (the row's email empty, or the person's current or previous email), or whose email is the person's
 *   current email when no other live account has it — never a row whose stored link or email claim names another account
 *   (1.113.2: whether or not that account is in `users`, in this company, or still exists). A self
 *   save reads the person's own account under the signed-in email. A deleted (anonymised) profile has no row.
 *   Prefers an active row.
 * - `linkedRosterRowProfileFields` — the partial write (`operativeRowWriteFields` / `managerRowWriteFields`) of that row
 *   from the profile: names, phone (`phone` on an `operatives` row, `mobileNumber` on a `managers` row; an empty profile
 *   phone removes it) and trade for everyone — exactly the §16 own-row allowlist; a staff save (admin, Operatives
 *   manager) also writes `email` and `isActive` (never on a ghost) and the pay, through `sharedDocumentPayWrite` (no
 *   pay on the row while `privatePay` is on). 1.179.0: of a person whose own company is another one, never the pay on
 *   their account, nor its `isActive`: only `activeHere`, when this save turned them on or off here.
 * - `ownStaffRows`, `staffRowsActiveWrites` (1.191.0): every entry that is the person's, and what Deactivate or Reactivate
 *   in a company that is not their own writes on them, and notes on their membership there.
 * - `personPhone` — the phone a screen shows or searches for a person: the profile's mobile number first (it is the
 *   one people edit), else the row's phone.
 */
import { operativeRowAccount, type BookingPersonDocument } from './bookingPersonId'
import { ownCompanyIsAnother } from './orgLineManagers'
import {
  documentOrganizationId,
  documentWriteFields,
  managerRowWriteFields,
  operativeRowWriteFields,
  ROSTER_DOCUMENT_KEYS,
  USER_DOCUMENT_KEYS,
  type DocumentWriteFields,
} from './peopleDocuments'
import { compareOperativeRows, operativeRowIsActive } from './operativeRowPreference'
import { sharedDocumentPayWrite } from './payProfile'
import { readStoredRates } from './payRate'
import { normalizeDocumentId } from './scheduleSources'
import { isAnonymisedDeletedProfile, isGhostUser } from './userRosterSegment'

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
  /** This organisation's rows only (`organizations/{organizationId}/operatives` or `managers`). */
  rows: ReadonlyArray<T>
  users?: ReadonlyArray<BookingPersonDocument> | null
  emailClaims?: ReadonlyMap<string, string> | null
  actor?: LinkedRosterRowActor
  /** `self`: the signed-in (Auth) email, as the security rules compare it. Without it, the profile email. */
  signedInEmail?: string | null
  /** `staff`: the person's email before this save (an id-matched row may still hold it). */
  previousEmail?: string | null
}): T | null {
  const userId = normalizeDocumentId(text(input.user?.id))
  if (!userId) return null
  const profileData = record(input.user.data)
  // A deleted (anonymised) profile has no row to copy onto (as the finder before 1.113.0).
  if (isAnonymisedDeletedProfile(profileData as never)) return null
  const selfEmail = typeof input.signedInEmail === 'string' ? text(input.signedInEmail).toLowerCase() : ''
  // Review of #530: a self save reads the person's own account under the signed-in email, the one the rules compare,
  // so a profile email that differs (a change not confirmed yet) still finds their row by the email claim / join.
  const userData = input.actor === 'self' && selfEmail ? { ...profileData, email: selfEmail } : profileData
  const userEmail = text(userData.email).toLowerCase()
  const ownEmail = input.actor === 'self' ? selfEmail || userEmail : userEmail
  const previousEmail = text(input.previousEmail).toLowerCase()
  const self: BookingPersonDocument = { id: input.user.id, data: userData }
  const users = (input.users && input.users.length > 0 ? input.users : [self]).map((row) =>
    normalizeDocumentId(row.id) === userId ? self : row
  )
  if (!users.some((row) => normalizeDocumentId(row.id) === userId)) users.push(self)
  const context = {
    organizationId: input.organizationId,
    operatives: input.rows,
    users,
    emailClaims: input.emailClaims ?? null,
    matchUsersByEmail: true,
  }
  const linkOf = (data: Record<string, unknown>) => text(data.linkedUserId) || text(data.userId) || text(data.uid)
  // The preferred row (`compareOperativeRows`: active, then most qualifications, then newest, then the lowest id), so
  // reactivating a person whose rows are all off turns their kept row on again, never one switched off by Keep one row.
  const read = (row: T) => ({ ...record(row.data), id: row.id })
  const pick = (rows: T[]) => [...rows].sort((a, b) => compareOperativeRows(read(a), read(b)))[0] ?? null
  const matches = input.rows.filter((row) => {
    const data = record(row.data)
    if (input.actor === 'self' && (!ownEmail || text(data.email).toLowerCase() !== ownEmail)) return false
    if (isGhostUser(userData)) {
      const link = linkOf(data)
      return normalizeDocumentId(row.id) === userId || (link !== '' && normalizeDocumentId(link) === userId)
    }
    const account = operativeRowAccount(row, context)
    return account.ok && normalizeDocumentId(account.userId) === userId
  })
  if (matches.length > 0 || input.actor !== 'staff' || isGhostUser(userData)) return pick(matches)
  // Staff fallback (review of #522): the row as found before 1.113.0. `rows` are this organisation's rows only.
  // Review of #530: an email another live account of this organisation also has is ambiguous — the row belongs to
  // either of them as much as to this person — so it is matched by the row id only (never by that email), and so no
  // active flag or pay is ever written onto a row just because it carries a shared email.
  const emailShared =
    userEmail !== '' &&
    users.some((row) => {
      if (normalizeDocumentId(row.id) === userId) return false
      const data = record(row.data)
      return (
        text(data.email).toLowerCase() === userEmail &&
        documentOrganizationId(data.organizationId) === input.organizationId &&
        data.isActive !== false &&
        !isGhostUser(data) &&
        !isAnonymisedDeletedProfile(data as never)
      )
    })
  const fallback = input.rows.filter((row) => {
    const data = record(row.data)
    const link = linkOf(data)
    if (link && normalizeDocumentId(link) !== userId) return false
    const account = operativeRowAccount(row, context)
    if (account.ok && normalizeDocumentId(account.userId) !== userId) return false
    const rowEmail = text(data.email).toLowerCase()
    // 1.113.2 (re-check of #530): the raw email claim, as the raw link above — a claim naming anyone else refuses the
    // row even when that account is not in `users`, is homed in another company, or was deleted.
    const claimed = rowEmail ? text(input.emailClaims?.get(rowEmail)) : ''
    if (claimed && normalizeDocumentId(claimed) !== userId) return false
    if (normalizeDocumentId(row.id) === userId) {
      // An id match holds only a row with no email, or the person's current or previous email.
      return rowEmail === '' || rowEmail === userEmail || (previousEmail !== '' && rowEmail === previousEmail)
    }
    return !emailShared && userEmail !== '' && rowEmail === userEmail
  })
  return pick(fallback)
}

/** On the membership here (`users/{uid}/orgMemberships/{orgId}`): the entries Deactivate here turned off, until Reactivate. */
const ENTRIES_TURNED_OFF_FIELD = 'entriesTurnedOff'

export type StaffRowsActiveWrites = {
  entries: Array<{ collection: LinkedRosterRowKind; id: string; isActive: boolean }>
  /** The partial write of the membership here, in the same batch as the entries. */
  membership: DocumentWriteFields
}

/** An `operatives` or `managers` row of the open company; `T` keeps what the caller gave. */
type OwnStaffRowsInput<T extends BookingPersonDocument> = {
  organizationId: string
  user: BookingPersonDocument
  /** This company's `operatives` and `managers` rows together. */
  rows: ReadonlyArray<T>
  /** This company's own users documents, when read: two accounts on one email make a row on it nobody's for certain. */
  users?: ReadonlyArray<BookingPersonDocument> | null
  /** This company's email claims (`userEmails`) as email → users id, when read. */
  emailClaims?: Readonly<Record<string, string>> | null
}

/**
 * 1.191.0 (§11, `isActiveHere`): every Operatives and Managers entry of the open company that is this person's. Each is
 * asked about by itself with `linkedRosterRowFor` (staff), so an entry linked or claimed by another account is never
 * theirs, whatever its email. In the order of `compareOperativeRows`, the ones that are on first.
 * 1.192.0: they are asked about as somebody of the open company, whichever company `user` still names: an app may hold
 * their account as stored, and then an entry linked to them, or on an email given to them, was missed.
 */
export function ownStaffRows<T extends BookingPersonDocument>(input: OwnStaffRowsInput<T>): T[] {
  const email = text(record(input?.user?.data).email).toLowerCase()
  const users = (input?.users ?? []).filter((row) => email !== '' && text(record(row.data).email).toLowerCase() === email)
  const emailClaims = input?.emailClaims ? new Map(Object.entries(input.emailClaims)) : null
  const read = (row: T) => ({ ...record(row.data), id: row.id })
  const user = { id: input?.user?.id, data: { ...record(input?.user?.data), organizationId: input?.organizationId } }
  return (input?.rows ?? [])
    .filter((row) => linkedRosterRowFor({ organizationId: input.organizationId, user, rows: [row], users, emailClaims, actor: 'staff' }) != null)
    .sort((a, b) => compareOperativeRows(read(a), read(b)))
}

/**
 * 1.191.0 (§11): what Deactivate or Reactivate here writes on this company's own entries for somebody whose own company is
 * another one, so that a manager, who may not read their membership, sees it. For everybody else nothing: their account
 * says it.
 *
 * - **Off**: every entry of theirs that is on, and which ones those were on their membership here (`entriesTurnedOff`:
 *   "managers/{id}", "operatives/{id}"). Nothing else stored says it: an entry switched off by "Keep one row", or an old
 *   one beside a live one, looks the same. What was noted before and is still theirs stays noted: a phone turns on only
 *   one of them and leaves the note.
 * - **On**: the noted entries that are still theirs, and the note goes; every other entry stays off.
 * - **Nothing noted** (off before this version, or by a phone), or none of those noted is theirs any more: with none on,
 *   one entry in each list, the first by `compareOperativeRows`, which is never one that "Keep one row" retired: the kept
 *   one holds all of it and was turned off later. With one on, only the Operatives entry of an operative (here, or by
 *   their account): that is the one entry an earlier Deactivate, or a phone, turned off.
 *
 * `membership` is their membership here as stored; null (none, or it may not be read): the entries only, no note.
 */
export function staffRowsActiveWrites(
  input: OwnStaffRowsInput<BookingPersonDocument & { collection: LinkedRosterRowKind }> & {
    homeOrganizationId: unknown
    membership?: Record<string, unknown> | null
    isActive: boolean
    level: string
  }
): StaffRowsActiveWrites {
  const plan: StaffRowsActiveWrites = { entries: [], membership: { set: {}, remove: [] } }
  if (!ownCompanyIsAnother({ organizationId: input?.organizationId, homeOrganizationId: input?.homeOrganizationId })) return plan
  type Row = BookingPersonDocument & { collection: LinkedRosterRowKind }
  const own = ownStaffRows(input)
  const isOn = (row: Row) => operativeRowIsActive(record(row.data))
  const keyOf = (row: Row) => `${row.collection}/${row.id}`
  const write = (rows: Row[]) => rows.map((row) => ({ collection: row.collection, id: row.id, isActive: input.isActive }))
  const on = own.filter(isOn)
  const note = record(input.membership)[ENTRIES_TURNED_OFF_FIELD]
  const noted = own.filter((row) => Array.isArray(note) && note.includes(keyOf(row)))
  if (!input.isActive) {
    plan.entries = write(on)
    if (input.membership && on.length > 0) {
      plan.membership.set[ENTRIES_TURNED_OFF_FIELD] = own.filter((row) => isOn(row) || noted.includes(row)).map(keyOf)
    }
    return plan
  }
  if (note !== undefined) plan.membership.remove.push(ENTRIES_TURNED_OFF_FIELD)
  if (noted.length > 0) {
    plan.entries = write(noted.filter((row) => !isOn(row)))
    return plan
  }
  const user = record(input.user.data)
  const operative = input.level === 'operative' || user.operativeMode === true || record(user.permissions).operativeMode === true
  const lists: LinkedRosterRowKind[] = on.length === 0 ? ['managers', 'operatives'] : operative ? ['operatives'] : []
  // `own` is in the order of `compareOperativeRows`, the ones that are on first.
  plan.entries = write(lists.flatMap((list) => own.filter((row) => row.collection === list).slice(0, 1)).filter((row) => !isOn(row)))
  return plan
}

/** The row fields a profile save writes before the partial-write diff (null = remove when stored). */
function rowFieldsFromProfile(
  user: Record<string, unknown>,
  kind: LinkedRosterRowKind,
  actor: LinkedRosterRowActor,
  privatePay: boolean,
  /**
   * The person's own company is another one: `activeHere` is their status in this company, when it was just set;
   * `keepsPhone`: with no mobile number here, the row's own phone stays; `keepsEmail`: so does an email the row has.
   */
  elsewhere: { activeHere: unknown; keepsPhone: boolean; keepsEmail: boolean } | null
): Record<string, unknown> {
  const firstName = firstText(user, USER_DOCUMENT_KEYS.firstName)
  const lastName = firstText(user, USER_DOCUMENT_KEYS.surname)
  const phone = profilePhone(user)
  const next: Record<string, unknown> = {}
  if (phone || !elsewhere?.keepsPhone) next[kind === 'managers' ? 'mobileNumber' : 'phone'] = phone || null
  // A profile with no name never blanks the row's name.
  if (firstName || lastName) Object.assign(next, { firstName, lastName, name: `${firstName} ${lastName}`.trim() })
  // A trade is copied when the profile has one; an empty profile trade never clears the row's (as before 1.113.0).
  const preset = text(user.tradeTypePreset)
  const custom = text(user.tradeTypeCustom)
  if (preset) next.tradeTypePreset = preset
  if (custom) next.tradeTypeCustom = custom
  if (actor !== 'staff') return next
  if (!isGhostUser(user)) {
    const email = elsewhere?.keepsEmail ? '' : text(user.email)
    if (email) next.email = email
    const active = elsewhere ? elsewhere.activeHere : user.isActive
    if (typeof active === 'boolean') next.isActive = active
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
  return sharedDocumentPayWrite(next, { privatePay: privatePay || elsewhere != null })
}

/**
 * The partial write of the person's own roster row after a profile save. `user` is the profile as saved (this
 * organisation's name for the person), `row` the row as stored, `actor` who saves: the person (`self`) or staff.
 * 1.179.0: `organizationId` is the open company and `homeOrganizationId` the one the person's account names. When they
 * are not the same, a staff save leaves the row's pay and active flag as stored, but for `activeHere`: the status this
 * save gave the person in the open company. Without the two companies the answer is as before. Owner decision 26 Dec: their
 * mobile number there is this company's (`memberDetails`); while none is set the row keeps its phone, unless that is the
 * number this save took off (`previousMobile`). An email the row has stays too: this company may have given them that one.
 */
export function linkedRosterRowProfileFields(input: {
  user: unknown
  row: unknown
  actor: LinkedRosterRowActor
  privatePay: boolean
  kind?: LinkedRosterRowKind
  organizationId?: unknown
  homeOrganizationId?: unknown
  activeHere?: boolean | null
  previousMobile?: unknown
}): DocumentWriteFields {
  const user = record(input?.user)
  const kind: LinkedRosterRowKind = input?.kind === 'managers' ? 'managers' : 'operatives'
  const actor: LinkedRosterRowActor = input?.actor === 'staff' ? 'staff' : 'self'
  const elsewhere = ownCompanyIsAnother({ organizationId: input?.organizationId, homeOrganizationId: input?.homeOrganizationId })
  const stored = input?.row && typeof input.row === 'object' ? record(input.row) : null
  const takenOff = text(input?.previousMobile) !== '' && text(stored?.[kind === 'managers' ? 'mobileNumber' : 'phone']) === text(input?.previousMobile)
  const next = rowFieldsFromProfile(user, kind, actor, input?.privatePay === true, elsewhere ? { activeHere: input.activeHere, keepsPhone: !takenOff, keepsEmail: text(stored?.email) !== '' } : null)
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

const PROFILE_SAVE_STEP_TEXT = {
  operativesRecord: 'updating their Operatives record',
  active: 'changing whether they are active',
  jobs: 'removing them from their jobs',
} as const
export type ProfileSaveStep = keyof typeof PROFILE_SAVE_STEP_TEXT

/**
 * What the screen says when a profile was saved but a step after it failed (Android P585): the copy onto the person's
 * own Operatives row, their active flag, or taking them off their jobs. The profile stays saved. `staff` (Edit user)
 * names the person; `self` (My Profile) has only the Operatives copy. `reason` is the error's own message.
 */
export function profileSaveStepFailedText(input: {
  step: ProfileSaveStep
  actor: LinkedRosterRowActor
  name?: string | null
  reason?: string | null
}): string {
  const { step, actor, name, reason } = input
  if (actor === 'self') return `Saved. Updating your Operatives record failed: ${reason || 'unknown error'}`
  return `${name ?? ''}'s profile was saved, but ${PROFILE_SAVE_STEP_TEXT[step]} failed: ${reason || 'the server refused it.'} Open their profile and check it.`
}

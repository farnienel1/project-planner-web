/**
 * Deleting a person from an organisation (rulebook §11, 1.10.0).
 *
 * Before 1.10.0 each app decided for itself. Web removed the person's future bookings and tax ids and only then
 * deleted `users/{uid}`, so deleting an admin (which the rules refuse) still wiped their bookings; web left the
 * operatives/managers row and pending invitations behind, iOS left `private/taxIds` and `orgMemberships`.
 *
 * `canDeleteUser` is the gate both apps check before any write; `userDeleteWrites` is the one ordered plan. Its first
 * batch deletes `users/{uid}` together with the documents only it guards (tax ids, the email claim, the membership
 * and the members-map entry), so a refusal by the security rules leaves everything as it was. Pure.
 */

import { bookingsToRemoveOnOperativeDelete } from './bookings'
import { BOOKING_TOMBSTONE_BATCH_DELETE_LIMIT, bookingTombstonePath, bookingTombstoneWriteFields } from './bookingTombstones'
import { companyActivityRecipients, type NotificationPerson } from './notificationRecipients'
import { ownCompanyIsAnother } from './orgLineManagers'
import { personIdSet, type PersonRosterRow } from './personIds'
import { notificationRelatedId } from './recordsDocuments'
import { accountIdKeys, accountNameKeys, fullNameKey, otherPeopleOnEmail, type CompanyAccount, type StoredPersonName } from './sameEmailAccounts'
import { FIRESTORE_IN_QUERY_LIMIT, type StaffAccountRole } from './staffAccess'
import { personSignatureName } from './timesheetNotices'
import type { WritePlatform } from './writeMetadata'

export type UserDeletePerson = {
  id: string
  email?: string | null
  role: StaffAccountRole
  formerUserIds?: ReadonlyArray<string> | null
  sameEmailUserIds?: ReadonlyArray<string> | null
  /** 1.34.0: informational only — `userDeleteWrites` never skips a document because of it (review fix B1). */
  ghost?: boolean | null
  /** 1.179.0: the company the person's account names (id, path or reference), for `other_company`. */
  homeOrganizationId?: unknown
  /** 1.186.0: false while their invitation is not accepted; for whose a pending invitation on a shared email is. */
  passwordSet?: boolean | null
}

export type UserDeleteRefusal = 'not_admin' | 'self' | 'super_admin' | 'creator' | 'other_company' | 'admin_needs_super_admin' | 'operatives_only'

export const USER_DELETE_REFUSAL_MESSAGES: Readonly<Record<UserDeleteRefusal, string>> = {
  not_admin: 'Only an admin can delete people.',
  self: 'You cannot delete your own account here.',
  super_admin: 'The super admin cannot be deleted.',
  creator: 'The company owner cannot be deleted.',
  other_company: "This person's account belongs to another company, so it can only be deleted there.",
  admin_needs_super_admin: 'Only the super admin can delete an admin.',
  operatives_only: 'With the Operatives permission you can delete operatives only.',
}

function key(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : ''
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

/**
 * Why `actor` may not delete `target`, or null when they may (the same test as the `users/{uid}` delete rule):
 * an admin or super admin outside operative mode deletes; never themselves (any of their ids); never the
 * super admin or the organisation creator (`creatorUserId`); an admin who is not super admin deletes only people who
 * are not admins. 1.31.0 (owner decision 7): a manager with the Operatives toggle (`actorManagesOperatives`) deletes
 * operatives only (`operatives_only` otherwise), never themselves. 1.179.0: a person whose own company
 * (`target.homeOrganizationId`) is another one than `organizationId` is never deleted here (`other_company`): a delete
 * takes their whole account. While either is not known the answer is as before.
 */
export type UserDeleteOptions = {
  roster?: ReadonlyArray<PersonRosterRow> | null
  creatorUserId?: string | null
  /** 1.179.0: the open company, for `other_company`. */
  organizationId?: unknown
  /**
   * 1.31.0 (owner decision 7): the actor is a manager with the Operatives toggle in this organisation
   * (`canManageOperatives`). They may delete operatives (with or without a login) — never a manager, an admin or
   * themselves.
   */
  actorManagesOperatives?: boolean | null
}

export function userDeleteRefusal(
  actor: UserDeletePerson | null | undefined,
  target: UserDeletePerson | null | undefined,
  options?: UserDeleteOptions | null
): UserDeleteRefusal | null {
  if (!actor || !target || !text(target.id)) return 'not_admin'
  const actorRole = actor.role
  if (!actorRole || actorRole.isOperativeMode) return 'not_admin'
  const actorIsAdmin = actorRole.isAdmin || actorRole.isSuperAdmin
  const elsewhere = ownCompanyIsAnother({ organizationId: options?.organizationId, homeOrganizationId: target.homeOrganizationId })
  if (!actorIsAdmin) {
    if (!(actorRole.isManager && options?.actorManagesOperatives === true)) return 'not_admin'
    const operativesRoster = options?.roster ?? null
    const ownIds = new Set(personIdSet(actor, operativesRoster).map(key))
    if (personIdSet(target, operativesRoster).some((id) => ownIds.has(key(id)))) return 'self'
    const targetRole = target.role
    const operativeOnly = !!targetRole && targetRole.isOperativeMode && !targetRole.isAdmin && !targetRole.isSuperAdmin && !targetRole.isManager
    if (!operativeOnly) return 'operatives_only'
    return elsewhere ? 'other_company' : null
  }
  const roster = options?.roster ?? null
  const actorIds = new Set(personIdSet(actor, roster).map(key))
  const targetIds = personIdSet(target, roster).map(key)
  if (targetIds.some((id) => actorIds.has(id))) return 'self'
  if (target.role?.isSuperAdmin) return 'super_admin'
  const creator = key(options?.creatorUserId)
  if (creator && targetIds.includes(creator)) return 'creator'
  if (elsewhere) return 'other_company'
  if (actorRole.isSuperAdmin) return null
  if (target.role?.isAdmin || target.role?.isSuperAdmin) return 'admin_needs_super_admin'
  return null
}

/** 1.182.0: said when the company's claim on the person's email cannot be read; nothing is deleted then. */
export const USER_DELETE_EMAIL_UNREAD_MESSAGE = 'Nothing was deleted: the email of this person could not be checked. Check your connection and try again.'

/** Said when the person's Operatives or Managers rows cannot be read from the server; nothing is deleted then. */
export const USER_DELETE_ROWS_UNREAD_MESSAGE = 'Nothing was deleted: the staff records of this person could not be read. Check your connection and try again.'

/** 1.179.0: what the screen says for a refusal: `USER_DELETE_REFUSAL_MESSAGES`, with the person's first name in `other_company`. */
export function userDeleteRefusalText(refusal: UserDeleteRefusal, firstName?: unknown): string {
  const name = text(firstName)
  const message = USER_DELETE_REFUSAL_MESSAGES[refusal]
  return refusal === 'other_company' && name ? message.replace("This person's", () => `${name}'s`) : message
}

/** True when `userDeleteRefusal` is null. Both apps check it before any write and hide Delete otherwise. */
export function canDeleteUser(
  actor: UserDeletePerson | null | undefined,
  target: UserDeletePerson | null | undefined,
  options?: UserDeleteOptions | null
): boolean {
  return userDeleteRefusal(actor, target, options) === null
}

/** 1.201.0: said in `deleteUserQuestion`: a delete takes the whole account. */
export const DELETE_USER_OTHER_COMPANIES_SENTENCE =
  'If they also work for another company on Project Planner, they lose their access there too.'

/**
 * P483: the question before a person is deleted on Edit user, with what happens to their bookings, as `userDeleteWrites`
 * does it on days in the company's time zone: an admin's delete removes them from today on; one by a manager with the
 * Operatives permission (`actorManagesOperatives`, as passed to `userDeleteWrites`) from tomorrow on, so today's stay
 * too. Past ones always stay. A person with no name is asked about by email.
 *
 * 1.201.0: a delete takes the whole account, so somebody who also works for another company loses that too, and the
 * question says so. Nobody here can see who that is, so it is always said, except for somebody whose own company is another
 * one (`ownCompanyIsAnother`): they only leave this company.
 */
export function deleteUserQuestion(
  person: { firstName?: string | null; surname?: string | null; email?: string | null } | null | undefined,
  options?: { actorManagesOperatives?: boolean | null; ownCompanyIsAnother?: boolean | null } | null
): {
  title: string
  message: string
  cancel: string
  confirm: string
} {
  const spaced = (value: string) => value.replace(/\s+/g, ' ').trim()
  const name = spaced(`${person?.firstName ?? ''} ${person?.surname ?? ''}`) || spaced(person?.email ?? '') || 'this person'
  const bookings =
    options?.actorManagesOperatives === true
      ? "Their bookings from tomorrow on are removed; today's and past ones stay."
      : 'Their bookings from today on are removed; past ones stay.'
  const elsewhere = options?.ownCompanyIsAnother === true ? '' : ` ${DELETE_USER_OTHER_COMPANIES_SENTENCE}`
  return { title: 'Delete user?', message: `Delete ${name}? ${bookings}${elsewhere} This cannot be undone.`, cancel: 'Cancel', confirm: 'Delete' }
}

// MARK: - P480: the person's Operatives and Managers rows

/** An `operatives` / `managers` document as stored. */
export type PersonRosterRowCandidate = { id: string; data: Record<string, unknown> }

/** What tells the rows of two people on one email apart. */
export type PersonRosterRowOwner = {
  /** Their users id first, then the stored `formerUserIds`. */
  ids: ReadonlyArray<string>
  email: string
  /**
   * 1.186.0: every account of the company (`CompanyAccount`), read now, with their names, this person's too. Left out:
   * nobody else has the email, as before.
   */
  accounts?: ReadonlyArray<CompanyAccount> | null
  /** 1.186.0: whose the company's claim on the email is (`parseUserEmailClaim`). */
  emailClaimUserId?: string | null
  /** 1.186.0: true when somebody deletes their own account: nothing of theirs may be left. */
  ownAccountDelete?: boolean
}

/**
 * Whether an `operatives` / `managers` row goes with the person being deleted: its email is the person's (without case),
 * or its id or one of its account links (`linkedUserId`, `userId`, `uid`) is one of the person's ids and its email is blank
 * or theirs. A linked row on someone else's email stays: the link may be old.
 *
 * 1.186.0 (P812): when `accounts` holds somebody else on that email (`otherPeopleOnEmail`), an id on the row decides, then
 * its full name, then the company's claim. A row with an id of theirs stays and one with an id of this person goes; an id
 * that is both this person's and an old id of the other is the other's: they took it over. A row with no such id, as web's
 * own Operatives rows are, stays with the full name it has, on the account or as the company's own name (`accountNameKeys`).
 * Only when that says nothing (no name, a name of nobody, or both have it) it goes with the person the claim names; when it
 * names neither, it stays.
 *
 * `ownAccountDelete`: then a row stays only when an id or a name on it is the other's, or it has no name and the claim is
 * the other's. Everything else on the email goes: a row in another spelling, and every row of a delete that is tried again,
 * when the name is already off the account.
 */
export function personRosterRowBelongs(row: PersonRosterRowCandidate, person: PersonRosterRowOwner): boolean {
  const email = key(person.email)
  const rowEmail = key(row.data.email)
  if (rowEmail && rowEmail !== email) return false
  const [id = '', ...formerUserIds] = person.ids
  const others = otherPeopleOnEmail({ person: { id, formerUserIds }, email, accounts: person.accounts, emailClaimUserId: person.emailClaimUserId })
  const theirs = accountIdKeys(others)
  const own = new Set(person.ids.map(key).filter((value) => value && !theirs.has(value)))
  const named = [row.id, row.data.linkedUserId, row.data.userId, row.data.uid].map(key)
  if (named.some((value) => theirs.has(value))) return false
  if (named.some((value) => own.has(value))) return true
  if (!email || rowEmail !== email) return false
  if (others.length === 0) return true
  const name = fullNameKey(row.data)
  const hasName = (account: CompanyAccount) => accountNameKeys(account).includes(name)
  const theirName = others.some(hasName)
  const ownName = (person.accounts ?? []).some((account) => own.has(key(account?.id)) && hasName(account))
  if (ownName !== theirName) return ownName
  if (person.ownAccountDelete && !theirName) return name !== '' || !theirs.has(key(person.emailClaimUserId))
  return own.has(key(person.emailClaimUserId))
}

/** The account link a row carries (`UserDeleteRow.userId`), '' without one. */
export function personRosterRowLink(row: PersonRosterRowCandidate): string {
  return text(row.data.linkedUserId) || text(row.data.userId) || text(row.data.uid)
}

/** Every spelling of an email to ask Firestore for, which compares exactly: as stored and in lower case. */
export function personEmailQueryValues(...emails: Array<string | null | undefined>): string[] {
  const values = emails.map(text).filter(Boolean)
  return [...new Set(values.flatMap((value) => [value, value.toLowerCase()]))]
}

export type PersonRosterRowsReadPlan = {
  /** Asked in this order, once of `organizations/{orgId}/operatives` and once of `organizations/{orgId}/managers`. */
  queries: Array<{ field: 'email' | 'linkedUserId' | 'userId' | 'uid'; op: 'in'; values: string[] }>
  /** Then, in both, the document filed under each of these ids, when there is one. */
  documentIds: string[]
}

/**
 * P480: how a person's rows are read before they are deleted. `ids`: their users id and the stored `formerUserIds`;
 * `emails`: their email as the app has it and as their users document stores it. A row may be found by more than one read
 * (keep the first), and only the ones that `personRosterRowBelongs` are theirs. Read from the server, never a cached copy.
 */
export function personRosterRowsReadPlan(person: {
  ids: ReadonlyArray<string>
  emails: ReadonlyArray<string | null | undefined>
}): PersonRosterRowsReadPlan {
  const ids = [...new Set(person.ids.filter(Boolean))]
  const emails = personEmailQueryValues(...person.emails).slice(0, FIRESTORE_IN_QUERY_LIMIT)
  const links = [...new Set(ids.flatMap((id) => [id, id.toUpperCase(), id.toLowerCase()]))].slice(0, FIRESTORE_IN_QUERY_LIMIT)
  return {
    queries: [
      { field: 'email' as const, op: 'in' as const, values: emails },
      ...(['linkedUserId', 'userId', 'uid'] as const).map((field) => ({ field, op: 'in' as const, values: [...links] })),
    ].filter((query) => query.values.length > 0),
    documentIds: ids.filter((id) => !id.includes('/')),
  }
}

// MARK: - P812: the company's claim on the person's email

/**
 * Whether `organizations/{orgId}/userEmails/{email}` goes with the person being deleted. Two people can share an address,
 * and the claim belongs to the one it names: it goes when it names this person (their id or an old id of theirs) or
 * nobody: no id, or the id of no account in `accountIds`. A list without this person is not the company's whole list, so it
 * says nothing, and a claim that names another id stays, as without a list.
 * `person.sameEmailUserIds` is not read: on a shared address those are the other people.
 */
export function emailClaimGoesWithPerson(input: {
  person: { id: string; formerUserIds?: ReadonlyArray<string> | null }
  /** The claim's `userId` as stored (`parseUserEmailClaim`). */
  claimUserId: string | null | undefined
  /** Every account of the company, this person too, when the app has them. */
  accountIds?: ReadonlyArray<string> | null
}): boolean {
  const claimed = key(input.claimUserId)
  if (!claimed || [input.person.id, ...(input.person.formerUserIds ?? [])].map(key).includes(claimed)) return true
  const accounts = (input.accountIds ?? []).map(key)
  return accounts.includes(key(input.person.id)) && !accounts.includes(claimed)
}

// MARK: - P481: telling the admins

export const OPERATIVE_DELETED_NOTICE_TYPE = 'operative_deleted'

export type OperativeDeletedNotice = {
  type: typeof OPERATIVE_DELETED_NOTICE_TYPE
  title: string
  message: string
  /** §13: the deleted person's id. The row opens Manage users (`notificationDestination`). */
  relatedId: string | null
  /** One inbox row each. `id` is always null: the app gives the row a new id of its own. */
  rows: Array<{ userId: string; id: null }>
}

/**
 * P481: "Operative deleted", to the admins (`companyActivityRecipients`, never the person who deleted them), once the
 * person's account is deleted: never while the delete stopped before that. `person` is as they were before. Null unless
 * they were an operative. Every deletion is a new notice, also when somebody came back under the same login and is
 * deleted again (owner, 26 Dec), so the app calls this once for each deletion.
 */
export function operativeDeletedNotice(input: {
  person: { id: string; firstName?: string | null; surname?: string | null; email?: string | null; role: StaffAccountRole }
  actor: NotificationPerson
  roster: Parameters<typeof companyActivityRecipients>[1]
}): OperativeDeletedNotice | null {
  const person = input?.person
  const id = text(person?.id)
  const role = person?.role
  if (!id || !role?.isOperativeMode || role.isAdmin || role.isSuperAdmin) return null
  return {
    type: OPERATIVE_DELETED_NOTICE_TYPE,
    title: 'Operative deleted',
    message: `${personSignatureName(person) || 'An operative'} was deleted.`,
    relatedId: notificationRelatedId(OPERATIVE_DELETED_NOTICE_TYPE, { userId: id }),
    rows: companyActivityRecipients(input.actor, input.roster).map((userId) => ({
      userId,
      id: null,
    })),
  }
}

/** One write in the plan. `update` is a partial update; `deleteFields` are removed (dotted keys). */
export type UserDeleteWrite =
  /**
   * `optional` (1.82.0): the person's `memberNames` entry (and, 1.88.0, their `memberLineManagers` record, which only
   * this organisation's admins may delete). Security rules older than 1.82.0 refuse an Operatives
   * manager's delete of it; the app then runs the same batch again without it (the delete never fails for it).
   */
  | { op: 'delete'; path: string; optional?: boolean }
  | { op: 'update'; path: string; deleteFields: string[] }
  | {
      op: 'set'
      path: string
      fields: Record<string, unknown>
      serverTimestampFields: string[]
      /**
       * 1.59.0: the former-person record. When the batch that carries it is refused, the app runs the same batch again
       * without it (security rules older than 1.59.0 do not know the collection); the delete never fails for it.
       */
      optional?: boolean
    }

/** One Firestore batch. Run the steps in order; stop at the first refused step. */
export type UserDeleteStep = {
  step: 'account' | 'bookings' | 'rosterRows' | 'invitations'
  writes: UserDeleteWrite[]
}

/** `userId`: `personRosterRowLink`. 1.186.0: with the name, for `personRosterRowBelongs`. */
export type UserDeleteRow = StoredPersonName & { id: string; email?: string | null; userId?: string | null }

export type UserDeleteInput = {
  orgId: string
  user: UserDeletePerson
  /** The signed-in admin (deletedBy on tombstones). */
  actorUserId: string
  platform: WritePlatform
  roster?: ReadonlyArray<PersonRosterRow> | null
  /** `organizations/{orgId}/bookings` rows (id, operativeId, dateMs). */
  bookings?: ReadonlyArray<{ id: string; operativeId: string; dateMs: number }> | null
  /** `organizations/{orgId}/managerSiteBookings` rows (id, userId, dateMs). */
  managerSiteBookings?: ReadonlyArray<{ id: string; userId: string; dateMs: number }> | null
  operativeRows?: ReadonlyArray<UserDeleteRow> | null
  managerRows?: ReadonlyArray<UserDeleteRow> | null
  /** `invitations` in this organisation (id, email). */
  invitations?: ReadonlyArray<UserDeleteRow> | null
  /**
   * 1.182.0 (P812): whose the company's claim on the person's email is, read before the delete (`parseUserEmailClaim`;
   * null when there is none or it names nobody). Somebody else's claim is not deleted (`emailClaimGoesWithPerson`). Left
   * out: the claim is deleted without asking whose it is, as before.
   */
  emailClaimUserId?: string | null
  /** With `emailClaimUserId`: the id of every account of the company, the person's too. Not needed with `accounts`. */
  accountIds?: ReadonlyArray<string> | null
  /**
   * 1.186.0 (P812): every account of the company, the person's too, read before the delete and never from a list that is
   * still loading. With it, what belongs to somebody else on the person's email stays: their Operatives and Managers rows
   * (`personRosterRowBelongs`) with the bookings under them, the bookings under their ids and their pending invitation.
   * Left out: everything on the email goes with the person, as before.
   */
  accounts?: ReadonlyArray<CompanyAccount> | null
  /** True when the person's `organizations/{orgId}.members` map has an entry for them. Default true. */
  listedInMembers?: boolean | null
  /** 1.31.0: the actor is a manager with the Operatives permission (the account step runs one write at a time). */
  actorManagesOperatives?: boolean | null
  nowIso: string
  tz?: string | null
  /**
   * 1.59.0 §11: the `deletedPeople` record (`formerPersonRecordFields`, only when `formerPersonRecordNeeded`). It is
   * written in the batch that deletes `users/{uid}` — the security rules accept it only there — as an `optional` set.
   */
  formerPerson?: { fields: Record<string, unknown>; serverTimestampFields: string[] } | null
  /**
   * 1.59.0 (review of #370, M1): a `deletedPeople` record per deleted `operatives` / `managers` row, keyed
   * `"<collection>/<rowId>"` (`formerPersonRecordFields` of the row). Each goes, as an `optional` set, in its own batch
   * with that row's delete (the rules accept it only there). A row whose id is the person's users id has none (the
   * person's own record covers it).
   */
  formerRows?: Readonly<Record<string, { fields: Record<string, unknown>; serverTimestampFields: string[] }>> | null
}

/**
 * The ordered plan for deleting `user` from `orgId` (1.10.0). Nothing is written unless `canDeleteUser` passed.
 *  0. `account` (admins only, a step of its own): delete the company's record of their details, `memberDetails/{uid}`.
 *  1. `account` (one batch): delete `users/{uid}`, `users/{uid}/private/taxIds`,
 *     `users/{uid}/orgMemberships/{orgId}`, `organizations/{orgId}/userEmails/{email}` (1.182.0: not when it is
 *     somebody else's, `emailClaimUserId`), (1.82.0) the person's `organizations/{orgId}/memberNames/{uid}` entry,
 *     (1.88.0) its `memberLineManagers/{uid}` record, and remove `members.{uid}` from the organisation. A refusal here stops the delete with nothing changed.
 *  2. `bookings` (batches of `BOOKING_TOMBSTONE_BATCH_DELETE_LIMIT`): their labour bookings (every id,
 *     `bookingsToRemoveOnOperativeDelete`) and manager site bookings from today on, each with its tombstone
 *     (`bookingTombstoneWriteFields`; the app adds `deletedAt` as the server time). Past bookings stay.
 *  3. `rosterRows`: their `operatives` and `managers` rows (by id or email, without case).
 *  4. `invitations`: their pending invitations in this organisation (by email, without case).
 * 1.186.0: with `accounts`, nothing of somebody else on the same email is in the plan (`otherPeopleOnEmail`).
 */
export function userDeleteWrites(input: UserDeleteInput): UserDeleteStep[] {
  const org = text(input?.orgId)
  const uid = text(input?.user?.id)
  if (!org || !uid || org.includes('/') || uid.includes('/')) return []
  const email = key(input.user.email)
  const onEmail = { accounts: input.accounts, emailClaimUserId: input.emailClaimUserId }
  const others = otherPeopleOnEmail({ person: input.user, email, ...onEmail })
  const theirs = accountIdKeys(others)
  // `personIdSet` folds a roster by email, so the ids of somebody else on this email are taken out again.
  const ids = personIdSet(input.user, input.roster ?? null).filter((id) => !theirs.has(key(id)))
  const idKeys = new Set(ids.map(key))

  // 1.34.0 review fix (B1): the plan never trusts `ghost` to skip a document. Anyone can be marked a ghost by a stale
  // or hostile write, so the tax ids and the membership are always deleted (a delete of a missing document is a no-op
  // in the rules), and the `members` entry whenever the organisation lists the person (`listedInMembers`) — a ghost
  // never has one, so the entry is left alone only because it is not there.
  const account: UserDeleteWrite[] = [
    { op: 'delete', path: `users/${uid}` },
    { op: 'delete', path: `users/${uid}/private/taxIds` },
    { op: 'delete', path: `users/${uid}/orgMemberships/${org}` },
  ]
  const accountIds = input.accounts?.map((account) => account.id) ?? input.accountIds
  const claimGoes =
    input.emailClaimUserId === undefined
      ? others.length === 0
      : // As the rows do: an old id of theirs that a colleague took over is the colleague's.
        !theirs.has(key(input.emailClaimUserId)) &&
        emailClaimGoesWithPerson({ person: input.user, claimUserId: input.emailClaimUserId, accountIds })
  if (email && !email.includes('/') && claimGoes) account.push({ op: 'delete', path: `organizations/${org}/userEmails/${email}` })
  // 1.82.0 §11 (review of #442): the person's own name in this organisation goes with them (a delete of a missing
  // entry is a no-op). Their past bookings keep a name through the former-person record (1.59.0), not this entry.
  account.push({ op: 'delete', path: `organizations/${org}/memberNames/${uid}`, optional: true })
  // 1.88.0 §8: this organisation's line-manager record for them goes too (only this organisation's; a delete of a
  // missing record is a no-op). Only this organisation's admins may delete it, so it is left out of an Operatives
  // manager's plan (an admin can remove it later); optional, so older rules never stop the delete.
  if (input.actorManagesOperatives !== true) {
    account.push({ op: 'delete', path: `organizations/${org}/memberLineManagers/${uid}`, optional: true })
  }
  if (input.listedInMembers !== false) account.push({ op: 'update', path: `organizations/${org}`, deleteFields: [`members.${uid}`] })
  // 1.59.0 §11: the former-person record goes with the users document's delete (the rules accept it only there).
  const formerWrite: UserDeleteWrite | null = input.formerPerson
    ? {
        op: 'set',
        path: `organizations/${org}/deletedPeople/${uid}`,
        fields: { ...input.formerPerson.fields },
        serverTimestampFields: [...input.formerPerson.serverTimestampFields],
        optional: true,
      }
    : null
  // 1.31.0 (owner decision 7): a manager with the Operatives permission runs the account step one write at a time,
  // in this order — tax ids, membership, email claim (each checked against the users document still there), then the
  // users document, then the members entry (checked against it being gone). The security rules' document-lookup and
  // expression budget is per request, and their tests are dearer than an admin's. An admin's stays one batch.
  const steps: UserDeleteStep[] =
    input.actorManagesOperatives === true
      ? [
          ...account.filter((write) => write.path !== `users/${uid}` && write.op === 'delete'),
          ...account.filter((write) => write.path === `users/${uid}`),
          ...account.filter((write) => write.op === 'update'),
        ].map((write) => ({
          step: 'account' as const,
          writes: write.path === `users/${uid}` && formerWrite ? [write, formerWrite] : [write],
        }))
      : [{ step: 'account', writes: formerWrite ? [...account, formerWrite] : account }]
  // §11: what this company keeps of them on `memberDetails` (admins only) goes first and by itself. An app whose step is
  // refused sends it again without EVERY optional write, so in the account's batch a server that does not know the record
  // yet would cost the former-person record and leave the company's name for them. Nobody who may be deleted here is read
  // from it, so nothing is lost when the account step is refused after it.
  if (input.actorManagesOperatives !== true) {
    steps.unshift({ step: 'account', writes: [{ op: 'delete', path: `organizations/${org}/memberDetails/${uid}`, optional: true }] })
  }

  const owner: PersonRosterRowOwner = { ids: [uid, ...(input.user.formerUserIds ?? [])], email, ...onEmail }
  const rowMatches = (row: UserDeleteRow) =>
    others.length > 0
      ? personRosterRowBelongs({ id: text(row?.id), data: { ...row } }, owner)
      : idKeys.has(key(row?.id)) || idKeys.has(key(row?.userId)) || (email !== '' && key(row?.email) === email)
  const rosterRows = [
    ...(input.operativeRows || []).filter(rowMatches).map((row) => ({ collection: 'operatives', id: text(row.id) })),
    ...(input.managerRows || []).filter(rowMatches).map((row) => ({ collection: 'managers', id: text(row.id) })),
  ].filter((row) => row.id && !row.id.includes('/'))

  // 1.31.0 (owner decision): an operatives manager deletes only the bookings dated after today
  // (`operativesManagerMayDeleteBooking`); today's and past bookings are left as they are (history), and manager site
  // bookings are never theirs to delete.
  const managerActor = input.actorManagesOperatives === true
  const labour = bookingsToRemoveOnOperativeDelete({
    bookings: input.bookings || [],
    operativeIds: [...ids, ...rosterRows.filter((row) => row.collection === 'operatives').map((row) => row.id)],
    nowIso: input.nowIso,
    timeZone: input.tz,
    futureOnly: managerActor,
  }).map((id) => ({ collection: 'bookings' as const, id }))
  const today = bookingsToRemoveOnOperativeDelete({
    bookings: managerActor ? [] : (input.managerSiteBookings || []).map((row) => ({ id: row.id, operativeId: row.userId, dateMs: row.dateMs })),
    operativeIds: ids,
    nowIso: input.nowIso,
    timeZone: input.tz,
  }).map((id) => ({ collection: 'managerSiteBookings' as const, id }))
  const bookingWrites: UserDeleteWrite[][] = []
  let current: UserDeleteWrite[] = []
  for (const row of [...labour, ...today]) {
    const tombstone = bookingTombstoneWriteFields({
      bookingId: row.id,
      collection: row.collection,
      deletedBy: input.actorUserId,
      deletedFrom: input.platform,
    })
    const path = bookingTombstonePath(org, row.id)
    if (!tombstone || !path) continue
    current.push({ op: 'delete', path: `organizations/${org}/${row.collection}/${row.id}` })
    current.push({ op: 'set', path, fields: { ...tombstone }, serverTimestampFields: ['deletedAt'] })
    if (current.length >= BOOKING_TOMBSTONE_BATCH_DELETE_LIMIT * 2) {
      bookingWrites.push(current)
      current = []
    }
  }
  if (current.length > 0) bookingWrites.push(current)
  for (const writes of bookingWrites) steps.push({ step: 'bookings', writes })

  if (rosterRows.length > 0) {
    const rowRecord = (row: { collection: string; id: string }): UserDeleteWrite | null => {
      const record = input.formerRows?.[`${row.collection}/${row.id}`]
      if (!record || key(row.id) === key(uid)) return null
      return {
        op: 'set',
        path: `organizations/${org}/deletedPeople/${row.id}`,
        fields: { ...record.fields },
        serverTimestampFields: [...record.serverTimestampFields],
        optional: true,
      }
    }
    const plain = rosterRows.filter((row) => !rowRecord(row))
    if (plain.length > 0) {
      steps.push({
        step: 'rosterRows',
        writes: plain.map((row) => ({ op: 'delete' as const, path: `organizations/${org}/${row.collection}/${row.id}` })),
      })
    }
    // A row with a record: its delete and its record in one batch of their own (the rules check the record against
    // that row being deleted in the same batch).
    for (const row of rosterRows) {
      const record = rowRecord(row)
      if (!record) continue
      steps.push({
        step: 'rosterRows',
        writes: [{ op: 'delete' as const, path: `organizations/${org}/${row.collection}/${row.id}` }, record],
      })
    }
  }
  // An invitation holds only the email. While somebody else on it has not accepted theirs it stays, unless this person has
  // not either and the claim is theirs.
  const invitationIsTheirs =
    others.some((account) => account.passwordSet !== true) &&
    !(input.user.passwordSet === false && idKeys.has(key(input.emailClaimUserId)))
  const invitations = (invitationIsTheirs ? [] : input.invitations || [])
    .filter((row) => email !== '' && key(row?.email) === email && text(row.id) && !text(row.id).includes('/'))
    .map((row) => ({ op: 'delete' as const, path: `invitations/${text(row.id)}` }))
  if (invitations.length > 0) steps.push({ step: 'invitations', writes: invitations })
  return steps
}

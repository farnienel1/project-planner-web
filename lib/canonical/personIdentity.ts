/**
 * Changing somebody's name, email or mobile number on Edit user (rulebook §11, Android P776): every document that changes
 * with it, and what refuses it. The person's own row in Operatives stays with `linkedRosterRowProfileFields`, and their
 * own new sign-in address with `selfEmailChangeAction`. Pure.
 */
import { EMAIL_SHAPE, SELF_EMAIL_INVALID_MESSAGE, normalizeEmailText } from './emailChange'
import { userEmailClaimPath } from './inviteEmailClaim'
import {
  MEMBER_NAME_REFUSED_MESSAGE,
  canWriteMemberName,
  memberNameEditPlan,
  memberNamePath,
  memberNameValidationError,
  memberNameWriteFields,
} from './memberNames'
import { homeCompanyEditRefusal } from './orgSession'
import { userProfileWriteFields, type DocumentWriteFields } from './peopleDocuments'
import { idKey } from './personIds'
import { accountIdKeys, accountNameKeys, type CompanyAccount, type StoredPersonName } from './sameEmailAccounts'
import { personRosterRowBelongs } from './userDelete'
import type { WritePlatform } from './writeMetadata'

/**
 * Question P776: where the website and the iPhone differ; each line is one answer, today the website's.
 * `oldEmailClaim`: whether the company's claim on the person's old address goes when they get a new one.
 * `managersRow`, `sameEmailAccounts`: what a Managers row, and another account, on the person's address take from them.
 * `emailChecks`: whether a new address is refused when it is empty, not an address, or somebody else's. On for every app
 * since 1.186.0 (owner 26 Dec: within one company an email belongs to one user).
 */
export const PERSON_IDENTITY_RULE: PersonIdentityRule = {
  oldEmailClaim: 'kept',
  managersRow: 'name',
  sameEmailAccounts: 'name',
  emailChecks: true,
}

export type PersonIdentityRule = {
  oldEmailClaim: 'kept' | 'deleted'
  managersRow: 'name' | 'nameEmailMobile'
  sameEmailAccounts: 'name' | 'nameEmailMobile'
  emailChecks: boolean
}

/**
 * 1.194.2 (§11, owner 26 Dec): the one sentence for an email somebody in the company already has: Add user, a ghost's app
 * access, Edit user and a person's own new sign-in email. The same email in another company is fine.
 */
export const EMAIL_ALREADY_USED_MESSAGE = 'This email has already been used within this organisation.'

export const PERSON_IDENTITY_MESSAGES = {
  noCompany: 'Open the company first, then change the name there.',
  /** With `emailChecks`. The first and the third are the iPhone's words. */
  emailEmpty: 'Email cannot be empty.',
  emailInvalid: SELF_EMAIL_INVALID_MESSAGE,
  ghost: 'A ghost has no email. Use “Give app access” to invite them.',
  /** As Add user says it. */
  emailTaken: EMAIL_ALREADY_USED_MESSAGE,
  /** 1.186.0: who has the new address could not be read (`emailUnread`). */
  emailUnread: 'Nothing was saved: the new email could not be checked. Check your connection and try again.',
} as const

export type PersonIdentity = { firstName: string; surname: string; email: string; mobileNumber?: string | null }

export type PersonIdentityWrite =
  | {
      op: 'update' | 'set'
      path: string
      fields: Record<string, unknown>
      /** Fields holding `nowMs`, written as the app's SDK Timestamp. */
      timestampFields: string[]
      serverTimestampFields: string[]
    }
  | { op: 'delete'; path: string }

export type PersonIdentityPlan = {
  /** The words to show; nothing is written then. */
  refusal: string | null
  /**
   * What changes on `users/{id}`: a partial update, with the write metadata as for any change of a profile. Empty: that
   * document is left as it is.
   */
  account: DocumentWriteFields
  /** Every other document, in the same batch. */
  writes: PersonIdentityWrite[]
}

export type PersonIdentityInput = {
  /** The open company. */
  organizationId: string
  /** `accountName`: 1.186.0, the name on `users/{id}` when the company has its own name for them (`opened`). */
  person: { id: string; formerUserIds?: ReadonlyArray<string> | null; ghost?: boolean | null; accountName?: StoredPersonName | null }
  /** The company `users/{id}` names, read now; null when that could not be read. */
  homeOrganizationId: unknown
  /** The company on the copy the form opened, for the mobile number's refusal when `homeOrganizationId` is null. */
  openedHomeOrganizationId?: unknown
  /** The person as the form opened them; without it a name is not taken as changed. */
  opened: PersonIdentity | null
  /** What to save against when the form gave no `opened`: the person as stored. */
  stored?: PersonIdentity | null
  next: PersonIdentity
  writer: { userId: string; isAdmin: boolean; managesOperative?: boolean; platform: WritePlatform }
  /**
   * The company's other accounts on the new address (the one the person has after this save), never those left on the old
   * one. For a new address every account of the company counts (`CompanyAccount`), also the one the claim on it names when
   * that one has it. 1.186.0: with their names and `passwordSet`, for `newEmailRefusal` and `somebodyElse`.
   */
  sameEmailAccounts: ReadonlyArray<CompanyAccount>
  /**
   * The company's Operatives and Managers rows; those on the new address take the change. One on the old address can be a
   * colleague's. 1.186.0: with their names and links, one of somebody else on the same address is left alone.
   */
  staffRows: ReadonlyArray<
    StoredPersonName & {
      collection: 'operatives' | 'managers'
      id: string
      email?: string | null
      linkedUserId?: string | null
      userId?: string | null
      uid?: string | null
    }
  >
  /**
   * 1.186.0 (P812): whose the claim on the address after this save is, read now (`parseUserEmailClaim`; null when there is
   * none or it names nobody). While it names somebody else on that address it is not written. Left out: it is written
   * without asking whose it is, as before.
   */
  emailClaimUserId?: string | null
  /**
   * 1.186.0: true when `sameEmailAccounts` or that claim could not be read. A new address is refused then; with the address
   * as it was the save goes on and leaves the claim as it is. 1.188.0: then only the Operatives and Managers rows with an id
   * or the full name of this person take the change: one of somebody else on the address could not be told apart.
   */
  emailUnread?: boolean | null
  /** Whose the claim on the old address is (`parseUserEmailClaim`), for `oldEmailClaim` 'deleted'. */
  oldEmailClaimUserId?: string | null
  nowMs: number
}

export function personIdentityWrites(input: PersonIdentityInput, rule: PersonIdentityRule = PERSON_IDENTITY_RULE): PersonIdentityPlan {
  const { person, writer } = input
  const organizationId = input.organizationId.trim()
  const next = trimmed(input.next)
  const opened = input.opened && trimmed(input.opened)
  const before = opened ?? (input.stored ? trimmed(input.stored) : null)
  const plan = memberNameEditPlan({ organizationId, homeOrganizationId: input.homeOrganizationId })
  const nameChanged = opened != null && (opened.firstName !== next.firstName || opened.surname !== next.surname)

  const account = userProfileWriteFields(before && accountFields(before), accountFields(next))
  if (!plan.writeAccount) for (const field of Object.keys(nameFields(next))) delete account.set[field]

  const refusal =
    (nameChanged ? nameRefusal(input, plan.writeEntry) : null) ??
    (rule.emailChecks ? newEmailRefusal({ ...input, before }) : null) ??
    homeCompanyEditRefusal({
      organizationId,
      homeOrganizationId: input.homeOrganizationId ?? input.openedHomeOrganizationId,
      changedFields: [...Object.keys(account.set), ...account.remove],
      firstName: next.firstName,
      isSelf: writer.userId === person.id,
    })
  if (refusal) return { refusal, account: { set: {}, remove: [] }, writes: [] }
  if (!organizationId) return { refusal: null, account, writes: [] }

  const writes: PersonIdentityWrite[] = []
  const update = (path: string, fields: Record<string, unknown>) =>
    writes.push({ op: 'update', path, fields: { ...fields, updatedAt: input.nowMs }, timestampFields: ['updatedAt'], serverTimestampFields: [] })
  const set = (path: string, fields: Record<string, unknown>, serverTimestampFields: string[]) =>
    writes.push({ op: 'set', path, fields, timestampFields: [], serverTimestampFields })
  const taken = (what: 'name' | 'nameEmailMobile') =>
    what === 'name' ? nameFields(next) : { ...nameFields(next), email: next.email, mobileNumber: next.mobileNumber ?? '' }

  const names = [next, before, person.accountName ?? null]
  const others = input.sameEmailAccounts.filter((row) => accountNameKeys(row).length > 0 && somebodyElse(person, names, row))
  const claim = userEmailClaimPath(organizationId, next.email)
  const claimed = idKey(input.emailClaimUserId)
  const claimIsAnothers = input.sameEmailAccounts.some((row) => accountIdKeys([row]).has(claimed) && somebodyElse(person, names, row))
  if (claim && input.emailUnread !== true && !claimIsAnothers) set(claim, { userId: person.id }, [])
  const oldClaim = before && before.email !== next.email ? userEmailClaimPath(organizationId, before.email) : null
  if (oldClaim && rule.oldEmailClaim === 'deleted' && isPerson(person, input.oldEmailClaimUserId)) writes.push({ op: 'delete', path: oldClaim })

  for (const row of input.sameEmailAccounts) {
    // An invitation nobody has accepted yet takes an admin's change only: the rules refuse anybody else's.
    if (row.id === person.id || (!writer.isAdmin && row.passwordSet !== true)) continue
    // Without an address nobody shares one: people with no email are not each other's copies.
    if (!next.email || (row.email != null && normalizeEmailText(row.email) !== next.email) || others.includes(row)) continue
    update(`users/${row.id}`, taken(rule.sameEmailAccounts))
  }
  const owner = {
    ids: [person.id, ...(person.formerUserIds ?? [])],
    email: next.email,
    // This person under each of their names: until this save their rows have the one before it.
    accounts: [...names.flatMap((own) => (own ? [{ ...own, id: person.id }] : [])), ...others.map((row) => ({ ...row, email: next.email }))],
    emailClaimUserId: input.emailClaimUserId,
  }
  const ownIds = new Set(owner.ids.map(idKey))
  const ownNames = new Set(names.flatMap((own) => (own ? accountNameKeys(own) : [])))
  const rowNamesPerson = (row: PersonIdentityInput['staffRows'][number]) =>
    [row.id, row.linkedUserId, row.userId, row.uid].some((id) => idKey(id) !== '' && ownIds.has(idKey(id))) ||
    accountNameKeys(row).some((name) => ownNames.has(name))
  for (const row of input.staffRows) {
    if (!next.email || normalizeEmailText(row.email) !== next.email) continue
    if (others.length > 0 && !personRosterRowBelongs({ id: row.id, data: row }, owner)) continue
    // 1.188.0: who else has the address is not known, so only a row with an id or the full name of this person.
    if (input.emailUnread === true && !rowNamesPerson(row)) continue
    update(`organizations/${organizationId}/${row.collection}/${row.id}`, taken(row.collection === 'managers' ? rule.managersRow : 'name'))
  }
  if (nameChanged) {
    const entry = memberNameWriteFields({ ...next, writerUserId: writer.userId, platform: writer.platform })!
    set(memberNamePath(organizationId, person.id), entry, ['updatedAt'])
  }
  return { refusal: null, account, writes }
}

function nameRefusal(input: PersonIdentityInput, hasCompany: boolean): string | null {
  if (!hasCompany) return PERSON_IDENTITY_MESSAGES.noCompany
  const error = memberNameValidationError(input.next)
  if (error) return error
  const allowed = canWriteMemberName({
    writerUserId: input.writer.userId,
    subjectUserId: input.person.id,
    writerIsAdmin: input.writer.isAdmin,
    writerManagesOperative: input.writer.managesOperative,
  })
  return allowed ? null : MEMBER_NAME_REFUSED_MESSAGE
}

/**
 * Why the address in `next` may not become this person's, null when it may or when it is the one they have (`before`):
 * whoever already shares one stays editable. In one company an email belongs to one user; the same email may be used in
 * other companies. So any other account that has signed in refuses it, one with the same full name too; an account given
 * without `passwordSet` counts as signed in. What does not refuse it: an account linked as the same person by an old id, an
 * invitation not accepted yet with the person's full name, and one that was taken back (with no claim on the address it is
 * on no list, and Add user gives the address out too, `resolveInviteEmailClaim`). An anonymised deleted profile has no
 * email. 1.186.0: also asked before a person's own new sign-in address is sent its confirmation.
 */
export function newEmailRefusal(
  input: Pick<PersonIdentityInput, 'person' | 'next' | 'sameEmailAccounts' | 'emailClaimUserId' | 'emailUnread'> & { before: PersonIdentity | null }
): string | null {
  const email = normalizeEmailText(input.next.email)
  if (email === normalizeEmailText(input.before?.email)) return null
  if (input.person.ghost) return PERSON_IDENTITY_MESSAGES.ghost
  if (!email) return PERSON_IDENTITY_MESSAGES.emailEmpty
  if (!EMAIL_SHAPE.test(email)) return PERSON_IDENTITY_MESSAGES.emailInvalid
  const names = [input.next, input.before, input.person.accountName ?? null]
  const noClaim = input.emailClaimUserId === null && input.emailUnread !== true
  const invitationGivesWay = (row: CompanyAccount) => row.passwordSet === false && (noClaim || !somebodyElse(input.person, names, row))
  const taken = input.sameEmailAccounts.some(
    (row) => normalizeEmailText(row.email) === email && !sameByOldId(input.person, row) && !invitationGivesWay(row)
  )
  if (taken) return PERSON_IDENTITY_MESSAGES.emailTaken
  return input.emailUnread === true ? PERSON_IDENTITY_MESSAGES.emailUnread : null
}

/** Two accounts of one person: either names the other as an old id. */
function sameByOldId(person: PersonIdentityInput['person'], row: CompanyAccount): boolean {
  return accountIdKeys([person]).has(idKey(row.id)) || accountIdKeys([row]).has(idKey(person.id))
}

/**
 * Whether an account that already is on the person's address is somebody else's, so a new name leaves it as it is: not the
 * same person by an old id (`sameByOldId`), and with another full name. An account given without a name counts as somebody
 * else's.
 */
function somebodyElse(person: PersonIdentityInput['person'], names: Array<StoredPersonName | null>, row: CompanyAccount): boolean {
  const own = names.flatMap((name) => (name ? accountNameKeys(name) : []))
  return !sameByOldId(person, row) && !accountNameKeys(row).some((name) => own.includes(name))
}

function trimmed(person: PersonIdentity): PersonIdentity {
  return {
    firstName: person.firstName.trim(),
    surname: person.surname.trim(),
    email: normalizeEmailText(person.email),
    mobileNumber: person.mobileNumber?.trim() || null,
  }
}

function nameFields({ firstName, surname }: PersonIdentity) {
  const name = `${firstName} ${surname}`.trim()
  return { firstName, surname, lastName: surname, name, displayName: name }
}

const accountFields = (person: PersonIdentity) => ({ ...nameFields(person), email: person.email, mobileNumber: person.mobileNumber })

const isPerson = (person: PersonIdentityInput['person'], id: unknown) => accountIdKeys([person]).has(idKey(id))

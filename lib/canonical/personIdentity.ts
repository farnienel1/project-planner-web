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
import { normalizeDocumentId } from './scheduleSources'
import type { WritePlatform } from './writeMetadata'

/**
 * Question P776: where the website and the iPhone differ; each line is one answer, today the website's.
 * `oldEmailClaim`: whether the company's claim on the person's old address goes when they get a new one.
 * `managersRow`, `sameEmailAccounts`: what a Managers row, and another account, on the person's address take from them.
 * `emailChecks`: whether a new address is refused when it is empty, not an address, or somebody else's.
 */
export const PERSON_IDENTITY_RULE: PersonIdentityRule = {
  oldEmailClaim: 'kept',
  managersRow: 'name',
  sameEmailAccounts: 'name',
  emailChecks: false,
}

export type PersonIdentityRule = {
  oldEmailClaim: 'kept' | 'deleted'
  managersRow: 'name' | 'nameEmailMobile'
  sameEmailAccounts: 'name' | 'nameEmailMobile'
  emailChecks: boolean
}

export const PERSON_IDENTITY_MESSAGES = {
  noCompany: 'Open the company first, then change the name there.',
  /** With `emailChecks`. The first and the third are the iPhone's words. */
  emailEmpty: 'Email cannot be empty.',
  emailInvalid: SELF_EMAIL_INVALID_MESSAGE,
  ghost: 'A ghost has no email. Use “Give app access” to invite them.',
  /** As Add user says it. */
  emailTaken: (email: string) => `A user with email ${email} already exists in this organisation.`,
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
  person: { id: string; formerUserIds?: ReadonlyArray<string> | null; ghost?: boolean | null }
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
  /** The company's other accounts on the new address (the one the person has after this save), never those left on the old one. */
  sameEmailAccounts: ReadonlyArray<{ id: string; email?: string | null; passwordSet?: boolean | null }>
  /** The company's Operatives and Managers rows; those on the new address take the change. One on the old address can be a colleague's. */
  staffRows: ReadonlyArray<{ collection: 'operatives' | 'managers'; id: string; email?: string | null }>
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
    (rule.emailChecks ? emailRefusal(input, before?.email ?? '') : null) ??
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

  const claim = userEmailClaimPath(organizationId, next.email)
  if (claim) set(claim, { userId: person.id }, [])
  const oldClaim = before && before.email !== next.email ? userEmailClaimPath(organizationId, before.email) : null
  if (oldClaim && rule.oldEmailClaim === 'deleted' && isPerson(person, input.oldEmailClaimUserId)) writes.push({ op: 'delete', path: oldClaim })

  for (const row of input.sameEmailAccounts) {
    // An invitation nobody has accepted yet takes an admin's change only: the rules refuse anybody else's.
    if (row.id === person.id || (!writer.isAdmin && row.passwordSet !== true)) continue
    // Without an address nobody shares one: people with no email are not each other's copies.
    if (!next.email || (row.email != null && normalizeEmailText(row.email) !== next.email)) continue
    update(`users/${row.id}`, taken(rule.sameEmailAccounts))
  }
  for (const row of input.staffRows) {
    if (!next.email || normalizeEmailText(row.email) !== next.email) continue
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

function emailRefusal(input: PersonIdentityInput, before: string): string | null {
  const email = normalizeEmailText(input.next.email)
  if (email === before) return null
  if (input.person.ghost) return PERSON_IDENTITY_MESSAGES.ghost
  if (!email) return PERSON_IDENTITY_MESSAGES.emailEmpty
  if (!EMAIL_SHAPE.test(email)) return PERSON_IDENTITY_MESSAGES.emailInvalid
  const taken = input.sameEmailAccounts.some((row) => normalizeEmailText(row.email) === email && !isPerson(input.person, row.id))
  return taken ? PERSON_IDENTITY_MESSAGES.emailTaken(email) : null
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

const isPerson = (person: PersonIdentityInput['person'], id: unknown) =>
  [person.id, ...(person.formerUserIds ?? [])].some((own) => normalizeDocumentId(own) === normalizeDocumentId(id))

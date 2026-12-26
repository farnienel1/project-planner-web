/**
 * 1.186.0 (§11, owner 26 Dec): within one company an email belongs to one user; the same email may be used in other
 * companies. Who else in the company has an address: asked by Edit user before a new email (`newEmailRefusal`) and by a
 * delete, which leaves that person's entries, bookings and invitation alone (`personRosterRowBelongs`,
 * `userDeleteWrites`). `usersOnOneEmail` lists the addresses that already have more than one. Pure.
 */
import { normalizePersonNamePart } from './duplicateUserNames'
import { normalizeEmailText } from './emailChange'
import { idKey } from './personIds'
import { rosterPersonName, type RosterSegmentProfile } from './userRosterSegment'

/** A name as stored on a users document or an Operatives or Managers row. */
export type StoredPersonName = Pick<RosterSegmentProfile, 'firstName' | 'surname' | 'lastName' | 'name' | 'displayName'>

/**
 * A users document of the company, every one of them and not one per email: a pending invitation, an inactive person, and
 * somebody in the company whose own company is another one too.
 */
export type CompanyAccount = RosterSegmentProfile & {
  id: string
  formerUserIds?: ReadonlyArray<string> | null
  /** The company's own name for them (`memberNameFor`) when it has one: a save writes that one on their rows. */
  companyName?: StoredPersonName | null
}

type AccountHolder = { id: string; formerUserIds?: ReadonlyArray<string> | null }

/** A full name as people on one email are told apart by it: without case and extra spaces, '' without one. */
export function fullNameKey(person: StoredPersonName): string {
  return normalizePersonNamePart(rosterPersonName(person))
}

/** The full names an account is known by, as `fullNameKey`: its own and the company's own name for them. */
export function accountNameKeys(account: Pick<CompanyAccount, keyof StoredPersonName | 'companyName'>): string[] {
  return [account, account.companyName ?? {}].map(fullNameKey).filter(Boolean)
}

/**
 * The other accounts of the company on `email` (without case): never the person's own account or an account under an old
 * id of theirs, and never an anonymised deleted profile, which has no email. Nobody is on a blank email.
 */
export function otherAccountsOnEmail<T extends CompanyAccount>(input: {
  person: AccountHolder
  email: unknown
  accounts: ReadonlyArray<T> | null | undefined
}): T[] {
  const email = normalizeEmailText(input.email)
  if (!email) return []
  const own = accountIdKeys([input.person])
  return (input.accounts ?? []).filter((account) => normalizeEmailText(account?.email) === email && idKey(account.id) && !own.has(idKey(account.id)))
}

/**
 * The accounts of somebody else on `email`, for a delete of `person`: `otherAccountsOnEmail` without an old invitation of
 * the person themselves. Both apps keep that one when an invitation is accepted on an account that was there already
 * (`placeholderKeptUnlinked`): it never signed in, it has the person's full name, and the company's claim on the email
 * does not name it. The person's names are those of their own account in `accounts` (`accountNameKeys`); without them, or
 * without the claim (`emailClaimUserId` left out), every other account is somebody else's.
 */
export function otherPeopleOnEmail<T extends CompanyAccount>(input: {
  person: AccountHolder
  email: unknown
  accounts: ReadonlyArray<T> | null | undefined
  emailClaimUserId?: string | null
}): T[] {
  const { person, accounts, emailClaimUserId } = input
  const own = accountIdKeys([person])
  const names = new Set((accounts ?? []).filter((account) => own.has(idKey(account?.id))).flatMap(accountNameKeys))
  const oldInvitation = (account: T) =>
    account.passwordSet === false &&
    accountNameKeys(account).some((name) => names.has(name)) &&
    emailClaimUserId !== undefined &&
    !accountIdKeys([account]).has(idKey(emailClaimUserId))
  return otherAccountsOnEmail(input).filter((account) => !oldInvitation(account))
}

/** The ids of these accounts, their old ids too, without case. */
export function accountIdKeys(accounts: ReadonlyArray<AccountHolder>): Set<string> {
  return new Set(accounts.flatMap((account) => [account.id, ...(account.formerUserIds ?? [])]).map(idKey).filter(Boolean))
}

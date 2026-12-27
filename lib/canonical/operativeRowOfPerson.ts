/**
 * 1.184.0 (§11): which `operatives` row is a person's own, one rule for `qualificationRowPlan` (what an app opens) and
 * `operativeRowDuplicateOf` (what a new row is checked against), so a row that is found is never made a second time.
 *
 * In this order: the row on their email (`timesheetLinkedOperative`, as before); the row whose id is their users id; the
 * row stored under an old login of theirs or linked (`linkedUserId`, else `userId`, else `uid`) to any login of theirs;
 * the row on the email of an old login of theirs; 1.199.0: with `emailClaims`, the row on an email this company gave them
 * (`operativeRowGiver`). Never one with only the same name, never a placeholder row.
 *
 * A person's logins are their own id, the `formerUserIds` on their own account, and an account with both their email and
 * their full name. `sameEmailUserIds` is not read: on a shared address those are the other people (as
 * `emailClaimGoesWithPerson`). A row that names the account of one of those is theirs, not this person's, whatever its
 * email. A link to nobody in `users`, to a deleted profile, or to an account on the same email that is nameless, inactive
 * or never joined (an old invitation, maybe in another spelling) names no colleague. A row on the email of an old login is
 * theirs only when it does not carry somebody else's full name. Without `users` nobody can be told apart, so the row on the
 * email answers as before.
 */
import { compareOperativeRows } from './operativeRowPreference'
import { isPlaceholderOperativeRow } from './operativeQualifications'
import { operativeRowGiver, type CompanyEmailClaims } from './operativeRowGiven'
import { idKey, idText } from './personIds'
import { timesheetLinkedOperative, type TimesheetPayrollOperative } from './timesheetPayrollLines'
import { isAnonymisedDeletedProfile, personSignUpPending } from './userRosterSegment'

export type OperativeRowOwner = {
  id: string
  email?: string | null
  firstName?: string | null
  surname?: string | null
  /** Used while `users` does not hold their own account; the account's own list wins. */
  formerUserIds?: ReadonlyArray<string> | null
}

/** A users document of the company as stored: every one, not folded by email. */
export type OperativeRowOwnerAccount = OperativeRowOwner & {
  lastName?: string | null
  name?: string | null
  isActive?: boolean | null
  passwordSet?: boolean | null
}

export type OperativeRowOfPerson<T> = {
  row: T | null
  /** Set when no row is theirs but one on their email names a colleague's account. */
  colleaguesRow: T | null
}

function fullName(person: { firstName?: unknown; surname?: unknown; lastName?: unknown; name?: unknown } | undefined): string {
  const parts = [idText(person?.firstName), idText(person?.surname) || idText(person?.lastName)].filter(Boolean).join(' ')
  return (parts || idText(person?.name)).toLowerCase().replace(/\s+/g, ' ')
}

export function operativeRowOfPerson<T extends TimesheetPayrollOperative>(input: {
  person: OperativeRowOwner
  operatives: ReadonlyArray<T>
  users?: ReadonlyArray<OperativeRowOwnerAccount> | null
  /** Only finds a row where there was none; without them every answer is the one before 1.199.0. */
  emailClaims?: CompanyEmailClaims | null
}): OperativeRowOfPerson<T> {
  const { person, operatives } = input
  const users = (input.users ?? []).filter((account) => account && idKey(account.id))
  const accounts = new Map(users.map((account) => [idKey(account.id), account] as const))
  const email = idKey(person.email)
  const self = accounts.get(idKey(person.id))
  const name = fullName(self) || fullName(person)

  const logins = new Set([person.id, ...(self?.formerUserIds ?? person.formerUserIds ?? [])].map(idKey).filter(Boolean))
  if (email && name) for (const account of users) if (idKey(account.email) === email && fullName(account) === name) logins.add(idKey(account.id))

  /** The account a row names: its link, else its own id when that is an account's. */
  const named = (row: T) => idKey(row.linkedUserId) || idKey(row.userId) || idKey(row.uid) || idKey(row.id)
  const colleagues = (row: T) => {
    if (logins.has(named(row)) || idKey(row.id) === idKey(person.id)) return false
    const account = accounts.get(named(row))
    if (!account || idKey(account.email) === '' || isAnonymisedDeletedProfile(account)) return false
    return idKey(account.email) !== email || (fullName(account) !== '' && account.isActive !== false && !personSignUpPending(account))
  }
  const preferred = (rows: T[]) => rows.filter((row) => !isPlaceholderOperativeRow(row)).sort(compareOperativeRows)[0]

  const others = operatives.filter(colleagues)
  const rows = others.length > 0 ? operatives.filter((row) => !others.includes(row)) : operatives
  const oldEmails = new Set(
    users.filter((account) => logins.has(idKey(account.id)) && idKey(account.email) !== email).map((account) => idKey(account.email))
  )
  for (const account of users) if (!logins.has(idKey(account.id))) oldEmails.delete(idKey(account.email))
  oldEmails.delete('')

  const ownNames = new Set(['', name, ...users.filter((account) => logins.has(idKey(account.id))).map(fullName)])

  const givenTo = operativeRowGiver(input.emailClaims, users.filter((account) => !logins.has(idKey(account.id))))
  const row =
    timesheetLinkedOperative(person, rows) ??
    rows.find((entry) => idKey(entry.id) === idKey(person.id)) ??
    preferred(rows.filter((entry) => logins.has(idKey(entry.id)) || logins.has(named(entry)))) ??
    preferred(rows.filter((entry) => oldEmails.has(idKey(entry.email)) && ownNames.has(fullName(entry)))) ??
    preferred(rows.filter((entry) => logins.has(givenTo(entry)))) ??
    null
  return { row, colleaguesRow: row || !email ? null : others.find((entry) => idKey(entry.email) === email) ?? null }
}

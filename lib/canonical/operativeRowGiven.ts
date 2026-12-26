/**
 * 1.199.0 (§11): whose an `operatives` row is by the company's own email claims (`userEmails`), as `linkedRosterRowFor`
 * and `ownStaffRows` read them: the company can have given somebody of another company an email that is not the one on
 * their account. One lookup for `operativeRowOfPerson` and `operativeRowsForPerson`.
 */
import { idKey } from './personIds'
import { personSignUpPending } from './userRosterSegment'

/** The company's email claims as email (trimmed, lower case) → users id. Null or left out: not read. */
export type CompanyEmailClaims = Readonly<Record<string, string>>

/** An account of the company as stored; `passwordSet` false or `status` pending is an invitation nobody accepted. */
export type OperativeRowGivenAccount = { id?: unknown; email?: unknown; passwordSet?: unknown; status?: unknown }

/**
 * Whose a row is by the claims: the users id (lower case) that has the row's email here, else ''. Not where the row itself
 * names somebody else (its link, or its own id when that is another account's), and not on an email that is another
 * account's own: the row on it is theirs. `accounts` are the people to tell apart; an invitation nobody accepted is none.
 */
export function operativeRowGiver(
  emailClaims: CompanyEmailClaims | null | undefined,
  accounts?: ReadonlyArray<OperativeRowGivenAccount | null | undefined> | null
): (row: { id?: unknown; email?: unknown; linkedUserId?: unknown; userId?: unknown; uid?: unknown }) => string {
  if (!emailClaims) return () => ''
  const ids = new Set<string>()
  const owners = new Map<string, Set<string>>()
  for (const account of accounts ?? []) {
    const id = idKey(account?.id)
    if (!account || !id || personSignUpPending(account)) continue
    ids.add(id)
    const email = idKey(account.email)
    if (email) owners.set(email, (owners.get(email) ?? new Set()).add(id))
  }
  return (row) => {
    const email = idKey(row.email)
    const claimed = email ? idKey(emailClaims[email]) : ''
    if (!claimed) return ''
    const link = idKey(row.linkedUserId) || idKey(row.userId) || idKey(row.uid) || (ids.has(idKey(row.id)) ? idKey(row.id) : '')
    if (link !== '' && link !== claimed) return ''
    const own = owners.get(email)
    return own && !own.has(claimed) ? '' : claimed
  }
}

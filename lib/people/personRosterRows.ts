/**
 * Which `operatives` / `managers` rows a person delete removes with the person (rulebook §11 "Deleting a person":
 * "their operatives / managers rows (by id or email)"). Web only: it decides which rows the delete reads, the rulebook's
 * `userDeleteWrites` then plans the writes.
 *
 * Data health (2 Dec): rows were left behind because the web delete read rows only by `email == <lower-case email>`.
 * A row whose email is stored in another letter case (Firestore equality is exact), a row filed under the person's
 * own id (iOS rows keyed by the users id), and a row linked to the account (`linkedUserId` / `userId` / `uid`) were
 * missed. A row is the person's when:
 *  - its email is the person's email (without case), or
 *  - its id, or one of its account links, is one of the person's ids AND its email is blank or the person's email —
 *    a linked row on someone else's email is never removed (the link may be stale; `operativeRowAccount`'s email join).
 */
export type PersonRosterRowCandidate = { id: string; data: Record<string, unknown> }

const key = (value: unknown) => (typeof value === 'string' ? value.trim().toLowerCase() : '')

export function personRosterRowBelongs(
  row: PersonRosterRowCandidate,
  person: { ids: readonly string[]; email: string }
): boolean {
  const email = key(person.email)
  const rowEmail = key(row.data.email)
  if (email && rowEmail === email) return true
  if (rowEmail && rowEmail !== email) return false
  const ids = new Set(person.ids.map(key).filter(Boolean))
  return [row.id, row.data.linkedUserId, row.data.userId, row.data.uid].some((value) => ids.has(key(value)))
}

/** The account link a row carries (for `userDeleteWrites` `UserDeleteRow.userId`). */
export function personRosterRowLink(row: PersonRosterRowCandidate): string {
  for (const value of [row.data.linkedUserId, row.data.userId, row.data.uid]) {
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  return ''
}

/** Every spelling of the email to ask Firestore for (exact equality): as stored and lower case. */
export function personEmailQueryValues(...emails: Array<string | null | undefined>): string[] {
  const out = new Set<string>()
  for (const raw of emails) {
    const value = (raw || '').trim()
    if (!value) continue
    out.add(value)
    out.add(value.toLowerCase())
  }
  return [...out]
}

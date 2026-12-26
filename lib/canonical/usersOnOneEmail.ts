/**
 * 1.186.0 (§11, owner 26 Dec): Data health "More than one user on one email": the addresses more than one account of the
 * company has, and how many bookings each of them has, those to come too: a delete takes them with it. Pure.
 */
import { addCalendarDayKeys } from './dueDates'
import { normalizeEmailText } from './emailChange'
import { idKey } from './personIds'
import type { CompanyAccount } from './sameEmailAccounts'
import { personRosterRowBelongs, type PersonRosterRowCandidate } from './userDelete'
import { rosterPersonName } from './userRosterSegment'

export const USERS_ON_ONE_EMAIL_TITLE = 'More than one user on one email'
export const USERS_ON_ONE_EMAIL_TEXT =
  'In one company an email belongs to one user. Open a person to give them their own email. Deleting a person also deletes their bookings to come, so only delete one who is not used and has none.'

export type UsersOnOneEmailPerson = {
  id: string
  name: string
  signedIn: boolean
  /** What their bookings can be filed under: their id, their old ids and the ids of their Operatives and Managers rows. */
  bookingIds: string[]
  /** On the days of `usersOnOneEmailDays`; null when the bookings are not known. */
  recentBookings: number | null
  /** After today; null when the bookings are not known. */
  comingBookings: number | null
}

export type UsersOnOneEmailGroup = {
  /** Lower case. */
  email: string
  people: UsersOnOneEmailPerson[]
}

/** What stands after a person's name: "has signed in · 3 bookings in the last 60 days · 2 to come". */
export function usersOnOneEmailPersonText(person: Pick<UsersOnOneEmailPerson, 'signedIn' | 'recentBookings' | 'comingBookings'>): string {
  const { signedIn, recentBookings, comingBookings } = person
  return [
    signedIn ? 'has signed in' : 'has not signed in',
    recentBookings === null ? null : `${recentBookings} ${recentBookings === 1 ? 'booking' : 'bookings'} in the last 60 days`,
    comingBookings === null ? null : `${comingBookings} to come`,
  ]
    .filter(Boolean)
    .join(' · ')
}

/** The 60 days up to and with today whose bookings are "recent". Day keys in the company's time zone. */
export function usersOnOneEmailDays(todayKey: string): { from: string; to: string } {
  return { from: addCalendarDayKeys(todayKey, -59), to: todayKey }
}

/**
 * Every address more than one account of the company has, by address; who has signed in comes first. Pass the accounts the
 * people lists show (`listedRosterUsers`), one per document and not one per email. First without `bookings`, for the ids to
 * read them by (`bookingIds`, from `usersOnOneEmailDays().from` on), then with them.
 */
export function usersOnOneEmail(input: {
  accounts: ReadonlyArray<CompanyAccount>
  /** The company's Operatives and Managers rows; whose each is, is `personRosterRowBelongs`, as on a delete. */
  rows?: ReadonlyArray<PersonRosterRowCandidate> | null
  /** Whose the company's claim on each address is (`parseUserEmailClaim`), by address in lower case. */
  emailClaims?: Readonly<Record<string, string | null>> | null
  /** Labour bookings by `operativeId` and manager site bookings by `userId`. Left out: not counted. */
  bookings?: ReadonlyArray<{ personId: string; dayKey: string }> | null
  todayKey: string
}): UsersOnOneEmailGroup[] {
  const groups = new Map<string, Map<string, CompanyAccount>>()
  for (const account of input.accounts) {
    const email = normalizeEmailText(account.email)
    if (!email || !idKey(account.id)) continue
    groups.set(email, (groups.get(email) ?? new Map()).set(idKey(account.id), account))
  }
  const days = usersOnOneEmailDays(input.todayKey)
  const personOf = (account: CompanyAccount, email: string, accounts: CompanyAccount[]): UsersOnOneEmailPerson => {
    const ids = [account.id, ...(account.formerUserIds ?? [])]
    const owner = { ids, email, accounts, emailClaimUserId: input.emailClaims?.[email] ?? null }
    // An id by itself is asked as a row with no fields: an old id a colleague took over is the colleague's.
    const candidates = [...ids.map((id) => ({ id, data: {} })), ...(input.rows ?? [])]
    const bookingIds = [...new Set(candidates.filter((row) => personRosterRowBelongs(row, owner)).map((row) => row.id))]
    const keys = new Set(bookingIds.map(idKey))
    const theirs = input.bookings?.filter((booking) => keys.has(idKey(booking.personId)))
    return {
      id: account.id,
      name: rosterPersonName(account.companyName ?? {}) || rosterPersonName(account),
      signedIn: account.passwordSet === true,
      bookingIds,
      recentBookings: theirs?.filter((booking) => booking.dayKey >= days.from && booking.dayKey <= days.to).length ?? null,
      comingBookings: theirs?.filter((booking) => booking.dayKey > days.to).length ?? null,
    }
  }
  return [...groups]
    .filter(([, accounts]) => accounts.size > 1)
    .map(([email, accounts]) => ({
      email,
      people: [...accounts.values()]
        .map((account) => personOf(account, email, [...accounts.values()]))
        .sort((a, b) => Number(b.signedIn) - Number(a.signedIn) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id)),
    }))
    .sort((a, b) => a.email.localeCompare(b.email))
}

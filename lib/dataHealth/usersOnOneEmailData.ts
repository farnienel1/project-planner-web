import { collection, doc, getDoc, getDocs, query, where } from 'firebase/firestore'
import {
  parseBookingDocument,
  parseManagerSiteBookingDocument,
  parseUserEmailClaim,
  userEmailClaimPath,
  usersOnOneEmail,
  usersOnOneEmailDays,
  type UsersOnOneEmailGroup,
} from '@/lib/canonical'
import { db } from '@/lib/firebase/config'
import { dateFromDayKeyInZone, dayKeyInZone } from '@/lib/orgTime/zoneTime'

type Input = Parameters<typeof usersOnOneEmail>[0]

/** Labour bookings and manager site bookings under these ids, from `fromKey` on, those to come too. */
async function bookingsUnder(organizationId: string, ids: string[], fromKey: string, timeZone: string): Promise<NonNullable<Input['bookings']>> {
  const from = dateFromDayKeyInZone(fromKey, timeZone)
  const spelled = [...new Set(ids.flatMap((id) => [id, id.toUpperCase(), id.toLowerCase()]))]
  const read = async (name: string, field: string) => {
    const chunks = Array.from({ length: Math.ceil(spelled.length / 30) }, (_, index) => spelled.slice(index * 30, index * 30 + 30))
    const rows = collection(db, 'organizations', organizationId, name)
    const snaps = await Promise.all(chunks.map((chunk) => getDocs(query(rows, where(field, 'in', chunk), where('date', '>=', from)))))
    return snaps.flatMap((snap) => snap.docs)
  }
  const [labour, site] = await Promise.all([read('bookings', 'operativeId'), read('managerSiteBookings', 'userId')])
  return [
    ...labour.flatMap((row) => {
      const parsed = parseBookingDocument(row.id, row.data(), { timeZone })
      return parsed.ok ? [{ personId: parsed.booking.operativeId, dayKey: dayKeyInZone(new Date(parsed.booking.dateMs), timeZone) }] : []
    }),
    ...site.flatMap((row) => {
      const parsed = parseManagerSiteBookingDocument(row.id, row.data(), { timeZone })
      return parsed.ok ? [{ personId: parsed.booking.userId, dayKey: dayKeyInZone(new Date(parsed.booking.dateMs), timeZone) }] : []
    }),
  ]
}

/** `usersOnOneEmail` with the bookings: the company's rows and the claims on these addresses first, for whose each row is. */
export async function usersOnOneEmailWithBookings(input: {
  organizationId: string
  accounts: Input['accounts']
  todayKey: string
  timeZone: string
}): Promise<UsersOnOneEmailGroup[]> {
  const { organizationId, accounts, todayKey, timeZone } = input
  const emails = usersOnOneEmail({ accounts, todayKey }).map((group) => group.email)
  if (emails.length === 0) return []
  const readClaim = async (email: string) => {
    const path = userEmailClaimPath(organizationId, email)
    return [email, path ? parseUserEmailClaim((await getDoc(doc(db, path))).data()) : null] as const
  }
  const [claims, ...lists] = await Promise.all([
    Promise.all(emails.map(readClaim)),
    getDocs(collection(db, 'organizations', organizationId, 'operatives')),
    getDocs(collection(db, 'organizations', organizationId, 'managers')),
  ])
  const rows = lists.flatMap((list) => list.docs.map((row) => ({ id: row.id, data: row.data() })))
  const known = { accounts, rows, emailClaims: Object.fromEntries(claims), todayKey }
  const ids = usersOnOneEmail(known).flatMap((group) => group.people.flatMap((person) => person.bookingIds))
  return usersOnOneEmail({ ...known, bookings: await bookingsUnder(organizationId, ids, usersOnOneEmailDays(todayKey).from, timeZone) })
}

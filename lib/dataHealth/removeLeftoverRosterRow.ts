'use client'

import { collection, doc, getDoc, getDocs, query, serverTimestamp, where, writeBatch, type Firestore } from 'firebase/firestore'
import {
  bookingsToRemoveOnOperativeDelete,
  isAnonymisedDeletedProfile,
  organizationTimeZone,
  parseBookingDocument,
  parseManagerSiteBookingDocument,
  personEmailQueryValues,
} from '@/lib/canonical'
import { DELETED_PEOPLE_COLLECTION, formerPersonRecordFields } from '@/lib/canonical/formerPeople'
import { formerPersonNeededFor, isPermissionDenied } from '@/lib/people/formerPeople'
import { leftoverRowRemovalPlan, type LeftoverRowRemovalPlan } from './leftoverRowRemoval'

const str = (value: unknown) => (typeof value === 'string' ? value : '')
const spellings = (ids: readonly string[]) =>
  Array.from(new Set(ids.filter(Boolean).flatMap((id) => [id, id.toUpperCase(), id.toLowerCase()]))).slice(0, 30)

/** On the company's own list of members, or the person who set it up. */
async function worksHere(db: Firestore, organizationId: string, userId: string): Promise<boolean> {
  const company = (await getDoc(doc(db, 'organizations', organizationId))).data() ?? {}
  const members = company.members && typeof company.members === 'object' ? Object.keys(company.members) : []
  return [...members, str(company.creatorUserId)].some((member) => member.toLowerCase() === userId.toLowerCase())
}

/**
 * Removes one leftover `operatives` / `managers` row (admin, Data health). Reads the row and what is filed under its
 * id fresh, asks `leftoverRowRemovalPlan`, and writes only what it says: the row's delete alone, or its delete with
 * its `deletedPeople` record in one batch. A refused batch removes nothing. Returns the plan that ran.
 */
export async function removeLeftoverRosterRow(
  db: Firestore,
  input: { organizationId: string; kind: 'manager' | 'operative'; rowId: string; deletedBy: string; countryCode?: string | null }
): Promise<LeftoverRowRemovalPlan> {
  const org = input.organizationId.trim()
  const id = input.rowId.trim()
  const collectionName = input.kind === 'manager' ? 'managers' : 'operatives'
  const rowRef = doc(db, 'organizations', org, collectionName, id)
  const rowSnap = await getDoc(rowRef)
  const data = (rowSnap.exists() ? rowSnap.data() : {}) as Record<string, unknown>
  const links = [str(data.linkedUserId), str(data.userId), str(data.uid)].filter(Boolean)
  const email = str(data.email).trim()

  // A current person who now goes by this row (its id, an account link, or its email in this organisation).
  const accounts: Array<Record<string, unknown>> = []
  let usersDocumentWithRowId = false
  let hiddenColleague = false
  for (const candidate of Array.from(new Set([id, ...links]))) {
    const snap = await getDoc(doc(db, 'users', candidate)).catch(async (error: unknown) => {
      // Refused says nothing about the account; whoever is still a member of the company is not gone.
      if (!isPermissionDenied(error)) throw error
      hiddenColleague ||= await worksHere(db, org, candidate)
      return null
    })
    if (snap?.exists()) {
      accounts.push(snap.data() as Record<string, unknown>)
      if (candidate === id) usersDocumentWithRowId = true
    }
  }
  const emailValues = personEmailQueryValues(email)
  if (emailValues.length > 0) {
    const snap = await getDocs(query(collection(db, 'users'), where('organizationId', '==', org), where('email', 'in', emailValues)))
    for (const row of snap.docs) accounts.push(row.data() as Record<string, unknown>)
  }
  const personFound = hiddenColleague || accounts.some((account) => !isAnonymisedDeletedProfile(account as never))

  // Bookings under the row id: every date (for the record) and today on (in use).
  let futureBookings: number | null = 0
  let anyBookings = 0
  try {
    const ids = spellings([id])
    const [labour, site] = await Promise.all([
      getDocs(query(collection(db, 'organizations', org, 'bookings'), where('operativeId', 'in', ids))),
      getDocs(query(collection(db, 'organizations', org, 'managerSiteBookings'), where('userId', 'in', ids))),
    ])
    const rows: Array<{ id: string; operativeId: string; dateMs: number }> = []
    for (const row of labour.docs) {
      const parsed = parseBookingDocument(row.id, row.data() as Record<string, unknown>)
      if (parsed.ok) rows.push({ id: row.id, operativeId: parsed.booking.operativeId, dateMs: parsed.booking.dateMs })
    }
    for (const row of site.docs) {
      const parsed = parseManagerSiteBookingDocument(row.id, row.data() as Record<string, unknown>)
      if (parsed.ok) rows.push({ id: row.id, operativeId: parsed.booking.userId, dateMs: parsed.booking.dateMs })
    }
    anyBookings = labour.size + site.size
    futureBookings = bookingsToRemoveOnOperativeDelete({
      bookings: rows,
      operativeIds: [id],
      nowIso: new Date().toISOString(),
      timeZone: organizationTimeZone(input.countryCode ?? null),
    }).length
  } catch {
    futureBookings = null
  }

  const recordSnap = await getDoc(doc(db, 'organizations', org, DELETED_PEOPLE_COLLECTION, id)).catch(() => null)
  const recordExists = Boolean(recordSnap?.exists())
  const recordNeeded =
    anyBookings > 0 ||
    (await formerPersonNeededFor(db, org, [id], { bookings: 0, managerSiteBookings: 0 }, email ? [email] : []))
  const record = formerPersonRecordFields({
    person: {
      id,
      firstName: str(data.firstName),
      lastName: str(data.lastName),
      surname: str(data.surname),
      displayName: str(data.displayName) || null,
      name: str(data.name) || null,
      email,
      linkedIds: [data.linkedUserId, data.userId, data.uid],
    },
    deletedBy: input.deletedBy,
  })

  const plan = leftoverRowRemovalPlan({
    rowExists: rowSnap.exists(),
    personFound,
    futureBookings,
    recordExists,
    recordNeeded,
    usersDocumentWithRowId,
    recordBuilt: record != null,
  })
  if (plan.action === 'refuse') return plan
  const batch = writeBatch(db)
  batch.delete(rowRef)
  if (plan.action === 'deleteWithRecord' && record) {
    batch.set(doc(db, 'organizations', org, DELETED_PEOPLE_COLLECTION, id), { ...record.fields, deletedAt: serverTimestamp() })
  }
  // A refusal throws and nothing is removed (the row is never deleted without its record).
  await batch.commit()
  return plan
}

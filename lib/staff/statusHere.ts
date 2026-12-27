/**
 * Rulebook 1.191.0 §11 (`isActiveHere`): whether somebody whose own company is another one is active in the open company.
 * It is on their membership here, which only admins may read; without it this company's own Operatives and Managers
 * entries say it (`ownStaffRows`). This module keeps what was read of both, so the people list, its live changes, the profile and Edit user all
 * show the same. Everybody else is never changed here.
 */
import { doc, getDoc, onSnapshot, type Unsubscribe } from 'firebase/firestore'
import { getFirebaseDb } from '@/lib/firebase/ensureFirebase'
import { ownStaffRows } from '@/lib/canonical/linkedRosterRow'
import { isActiveHere, organizationSelfManageFlags } from '@/lib/canonical/orgRoster'
import { homeOf, isOfAnotherCompany } from '@/lib/pay/organizationPayUser'
import { withCompanyLevel, withMembershipLevel, type CompanyMemberList } from '@/lib/staff/rosterLevel'
import type { User } from '@/types'

type Data = Record<string, unknown>
const keyOf = (organizationId: string, userId: string) => `${organizationId}|${userId}`.toLowerCase()
const membershipRef = (organizationId: string, userId: string) => doc(getFirebaseDb(), 'users', userId, 'orgMemberships', organizationId)

/** By company and person: their membership here; null when they have none. Not held: never read, or not theirs to read. */
const memberships = new Map<string, Data | null>()
type Row = { id: string; data: Data }
/** This company's own Operatives and Managers entries, users documents and email claims, as the people list last read them. */
type StaffHere = { organizationId: string; rows: ReadonlyArray<Row>; users: ReadonlyArray<Row>; emailClaims: Readonly<Record<string, string>> | null }
let staff: StaffHere = { organizationId: '', rows: [], users: [], emailClaims: null }

/** Reads the membership here. Refused or failed, what was held stays. Never throws. */
export async function readMembershipHere(organizationId: string, userId: string): Promise<Data | null> {
  if (!organizationId || !userId) return null
  try {
    const snap = await getDoc(membershipRef(organizationId, userId))
    memberships.set(keyOf(organizationId, userId), snap.exists() ? (snap.data() as Data) : null)
  } catch {
    /* A manager may not read it. */
  }
  return memberships.get(keyOf(organizationId, userId)) ?? null
}

/** Hears the membership here, so another admin's Deactivate shows without a reload. Refused: nothing more is heard. */
export function watchMembershipHere(organizationId: string, userId: string, changed: () => void): Unsubscribe {
  return onSnapshot(
    membershipRef(organizationId, userId),
    (snap) => {
      memberships.set(keyOf(organizationId, userId), snap.exists() ? (snap.data() as Data) : null)
      changed()
    },
    () => undefined
  )
}

export function holdStaffHere(next: StaffHere): void {
  staff = next
}

/** The claims as heard since, so a changed one counts without a reload of the list. */
export function holdEmailClaimsHere(organizationId: string, emailClaims: Readonly<Record<string, string>>): void {
  if (staff.organizationId === organizationId) staff = { ...staff, emailClaims }
}

/** This company's own claims (`userEmails`: email → users id), as the people list last read them; null when not read. */
export function emailClaimsHere(organizationId: string | null | undefined): Readonly<Record<string, string>> | null {
  return staff.organizationId === organizationId ? staff.emailClaims : null
}

/** The emails that are the person's by this company's own claims. */
export function emailsGivenHere(organizationId: string, userId: string): string[] {
  return Object.entries(emailClaimsHere(organizationId) ?? {}).filter(([, id]) => id.toLowerCase() === userId.toLowerCase()).map(([email]) => email)
}

/** A Deactivate or Reactivate here that went through. */
export function holdStatusHere(organizationId: string, userId: string, isActive: boolean): void {
  const key = keyOf(organizationId, userId)
  memberships.set(key, { ...memberships.get(key), accountActive: isActive })
}

export function withStatusHere(user: User, organizationId: string): User {
  if (!isOfAnotherCompany(organizationId, user)) return user
  const membership = memberships.get(keyOf(organizationId, user.id)) ?? null
  const staffRows =
    membership || staff.organizationId !== organizationId ? [] : ownStaffRows({ ...staff, user: { id: user.id, data: { ...user } } }).map((row) => row.data)
  const isActive = isActiveHere({ organizationId, person: { ...user }, membership, staffRows })
  return user.isActive === isActive ? user : { ...user, isActive }
}

/**
 * The level and the switches of somebody whose own company is another one, as every list of the open company shows them:
 * by their membership here as last read (`withMembershipLevel`, as Edit user and their own session), and without it by the
 * company's own list with the standard switches of that level. Annual Leave Management and Timesheet self-sign are off
 * where neither says them (`organizationSelfManageFlags`), never the ones of the other company. `stored` names the company
 * of the account.
 */
export function withLevelHere(user: User, stored: Record<string, unknown>, organizationId: string, list: CompanyMemberList | null): User {
  if (!isOfAnotherCompany(organizationId, user)) return withCompanyLevel(user, stored, list)
  const membership = memberships.get(keyOf(organizationId, user.id)) ?? null
  const here = withMembershipLevel(user, stored, organizationId, list, membership)
  const { annualLeaveSelfBook, timesheetSelfSign } = organizationSelfManageFlags({
    organizationId, userId: user.id, user: { organizationId: homeOf(user) }, membership, creatorUserId: list?.creatorUserId,
  })
  return { ...here, permissions: { ...here.permissions, annualLeaveSelfBook, timesheetSelfSign } }
}

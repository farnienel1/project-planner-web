/**
 * Rulebook §11 (`memberDetailsFromInvitation`): what an admin typed on Add user about somebody who already had an account
 * in another company. The person may not write it on this company's record when they accept, so it stays on the invitation,
 * which their membership here names; Edit user opens with it filled in and the admin's Save puts it on the record.
 */
import { doc, getDoc } from 'firebase/firestore'
import { MEMBER_DETAILS_NOT_LOADED_MESSAGE, detailsKeptHere, memberDetailsFromInvitation } from '@/lib/canonical/memberDetails'
import { getFirebaseDb } from '@/lib/firebase/ensureFirebase'
import { untouchedFromInvitation, type EditUserCopies } from '@/lib/staff/editUserCopies'
import { readDetailsHere, withDetailsHere } from '@/lib/staff/memberDetailsHere'
import { readMembershipHere } from '@/lib/staff/statusHere'
import type { User } from '@/types'

const same = (a: unknown, b: unknown) => a === b || (a instanceof Date && b instanceof Date && a.getTime() === b.getTime())

/** The details to fill in for `user`, those that are not there already; null when there are none. Nobody of the open company is looked up. Never throws. */
export async function invitationDetailsHere(organizationId: string, user: User): Promise<Partial<User> | null> {
  if (!detailsKeptHere({ organizationId, homeOrganizationId: user.homeOrganizationId || user.organizationId })) return null
  try {
    const [here, membership] = await Promise.all([readDetailsHere(organizationId, user.id), readMembershipHere(organizationId, user.id)])
    const invitationId = membership?.invitationId
    if (here.read !== 'loaded' || typeof invitationId !== 'string' || !invitationId || invitationId.includes('/')) return null
    const snap = await getDoc(doc(getFirebaseDb(), 'invitations', invitationId))
    const details = memberDetailsFromInvitation({ organizationId, invitation: snap.exists() ? snap.data() : null, record: here.record })
    const missing = Object.entries(details).filter(([field, value]) => !same((user as unknown as Record<string, unknown>)[field], value))
    return missing.length > 0 ? (Object.fromEntries(missing) as Partial<User>) : null
  } catch {
    return null
  }
}

/**
 * Asked at Save when `filledIn` was put on the form: the record is read again and the rulebook decides again. `stored` is what
 * it holds by now of those details, for the save to be compared with. `form` is what stays of it: a detail nobody touched on
 * the form that somebody else has set since the page was opened. A record that cannot be read refuses the save.
 */
export async function setHereSinceOpened(organizationId: string, filledIn: Partial<User> | null, copies: EditUserCopies): Promise<{ form: Partial<User>; stored: Partial<User> }> {
  if (!filledIn) return { form: {}, stored: {} }
  const now = await readDetailsHere(organizationId, copies.stored.id)
  if (now.read !== 'loaded') throw new Error(MEMBER_DETAILS_NOT_LOADED_MESSAGE)
  const counts: Record<string, unknown> = memberDetailsFromInvitation({ organizationId, invitation: { ...filledIn, organizationId }, record: now.record })
  const of = (user: User, fields: string[]) => {
    const here = withDetailsHere(user, organizationId, now) as unknown as Record<string, unknown>
    return Object.fromEntries(fields.map((field) => [field, here[field]])) as Partial<User>
  }
  const untouched = Object.entries(untouchedFromInvitation(filledIn, copies.form))
  return { form: of(copies.form, untouched.filter(([field, value]) => !same(counts[field], value)).map(([field]) => field)), stored: of(copies.stored, Object.keys(filledIn)) }
}

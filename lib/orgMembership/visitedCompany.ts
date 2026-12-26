/**
 * Rulebook §14: the signed-in person in an open company that is not their own. It opens only once this company itself says
 * what they are here (`organizationOpenDecision`: their membership, or its list of members), and their membership is
 * listened to while it is open, so a change of level, switch or active made here shows by itself. The rights in their own
 * company are never used here. Nobody whose own company is open has any of this.
 */
import { doc, getDocFromServer, onSnapshot } from 'firebase/firestore'
import { keepListening } from '@/lib/firebase/keepListening'
import { getFirebaseDb } from '@/lib/firebase/ensureFirebase'
import { organizationOpenDecision, ownCompanyIsAnother, type OrganizationMembershipRead } from '@/lib/canonical'
import { memberRoleHere, sessionUserForOrganizationProbe } from '@/lib/orgMembership/webActiveOrg'
import type { User } from '@/types'

type Data = Record<string, unknown>

export type CompanyOpening = { decision: 'open' | 'wait' | 'refuse'; message: string | null }
export const COMPANY_OPEN: CompanyOpening = { decision: 'open', message: null }

export type VisitedCompany = {
  /** The person as on their account. */
  account: User
  organizationId: string
  read: OrganizationMembershipRead
  membership: Data | null
  membersRole: string | null
}

export function visitOf(account: User, organizationId: string): VisitedCompany | null {
  if (!ownCompanyIsAnother({ organizationId, homeOrganizationId: account.organizationId })) return null
  return { account, organizationId, read: 'pending', membership: null, membersRole: null }
}

export function visitOpening(visit: VisitedCompany): CompanyOpening {
  const { decision, message } = organizationOpenDecision({
    organizationId: visit.organizationId,
    userId: visit.account.id,
    user: { organizationId: visit.account.organizationId },
    membershipRead: visit.read,
    membership: visit.membership,
    membersRole: visit.membersRole,
  })
  return { decision, message }
}

const rightsOf = ({ role, isSuperAdmin, isActive, permissions, homeOrganizationId }: User) => ({ role, isSuperAdmin, isActive, permissions, homeOrganizationId })

/** The signed-in person with the level, switches and active of this company; the same object when they have them already. */
export function withRightsHere(current: User, visit: VisitedCompany): User {
  const rights = rightsOf(
    sessionUserForOrganizationProbe(visit.account, visit.account.organizationId, {
      organizationId: visit.organizationId, membership: visit.membership, listedRole: visit.membersRole, probe: 'allowed',
    })
  )
  return JSON.stringify(rights) === JSON.stringify(rightsOf(current)) ? current : { ...current, ...rights }
}

/**
 * Hears the person's own membership of this company for as long as it is open, and again by itself when the connection is
 * back. Without one (removed here, or never written) the company's list of members is read; when that cannot be read
 * because of the connection, nothing is said.
 */
export function listenToOwnMembership(
  userId: string,
  organizationId: string,
  heard: (answer: Partial<Pick<VisitedCompany, 'read' | 'membership' | 'membersRole'>>) => void
): () => void {
  let stopped = false
  let answers = 0
  const withoutMembership = async (answer: number) => {
    let membersRole: string | null = null
    try {
      membersRole = memberRoleHere((await getDocFromServer(doc(getFirebaseDb(), 'organizations', organizationId))).data(), userId)
    } catch (error) {
      if (!String((error as { code?: unknown } | null)?.code).endsWith('permission-denied')) return
    }
    if (!stopped && answer === answers) heard({ read: 'loaded', membership: null, membersRole })
  }
  const stop = keepListening((answered, failed) =>
    onSnapshot(
      doc(getFirebaseDb(), 'users', userId, 'orgMemberships', organizationId),
      // An empty copy of this browser is no answer; the server's that follows it is.
      { includeMetadataChanges: true },
      (snap) => {
        answered()
        answers += 1
        const membership = snap.exists() ? (snap.data() as Data) : null
        if (membership && membership.status !== 'pending') heard({ read: snap.metadata.fromCache ? 'cached' : 'loaded', membership })
        else if (!snap.metadata.fromCache) void withoutMembership(answers)
      },
      (error) => {
        console.warn('Own membership listener starts again:', error)
        failed()
      }
    )
  )
  return () => {
    stopped = true
    stop()
  }
}

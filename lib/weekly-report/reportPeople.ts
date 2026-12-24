/**
 * The people the Weekly report is made from. Their pay is this company's only (rulebook §7, §8,
 * `organizationPayPerson`): somebody in two companies has one users document, and its pay is the other company's while it
 * names that one. Anybody of the company who is not on the roster (`rosterMembersForOrganization` `unreadIds`) is read
 * again when Generate Report is pressed; who still could not be read, and whether the server refused them, goes to
 * `weeklyReportUnreadNames` (stop) and `weeklyReportUnreadNotice` (a line in the report).
 */
import { doc, getDocFromServer } from 'firebase/firestore'
import type { User } from '@/types'
import { organizationPayPerson, parseUserDocument, rosterMembersForOrganization, type PayProfileDocument } from '@/lib/canonical'
import { db } from '@/lib/firebase/config'
import { parseOrgUser } from '@/lib/firebase/parseUser'
import { cachedPayProfileFor, readsPersonPayProfile, whenPayProfilesSettled } from '@/lib/pay/payProfileOverlay'
import { useOrgUserStore } from '@/lib/stores/siteAuditStore'
import { readOrNull, readOrRefused } from '@/lib/weekly-report/reportReads'

/** This company's pay profile of a person, only while pay is read from the pay profiles (`privatePay`). */
function payProfileHere(organizationId: string, user: User): PayProfileDocument | null {
  return readsPersonPayProfile(organizationId) ? cachedPayProfileFor(organizationId, user) : null
}

/** The roster with this company's pay on everyone. The same list back when nobody's document names another company. */
export function reportUsersWithOwnPay(
  organizationId: string | null | undefined,
  users: User[],
  payProfileOf: (organizationId: string, user: User) => PayProfileDocument | null = payProfileHere
): User[] {
  if (!organizationId) return users
  let changed = false
  const rows = users.map((user) => {
    const person = organizationPayPerson({ organizationId, person: user as unknown as Record<string, unknown>, payProfile: payProfileOf(organizationId, user) })
    if (person === (user as unknown)) return user
    changed = true
    const pay = parseUserDocument(user.id, person)
    return {
      ...user,
      payBasis: pay?.payBasis ?? undefined,
      dayRate: pay?.dayRate ?? undefined,
      hourlyRate: pay?.hourlyRate ?? undefined,
      employmentType: pay?.employmentType,
      employmentTypeTransitionFrom: pay?.employmentTypeTransitionFrom ?? undefined,
      employmentTypeEffectiveAt: pay?.employmentTypeEffectiveAtMs != null ? new Date(pay.employmentTypeEffectiveAtMs) : undefined,
    } as User
  })
  return changed ? rows : users
}

export type ReportPeople = { users: User[]; unread: Array<{ id: string; refused: boolean }> }

export type ReportPeopleReads = {
  /** The roster as it now stands: the people shown, and every users document behind them (not folded by email). */
  roster: () => { users: User[]; documents: User[] }
  /** One stored users document from the server; null when it is not there. Rejects when it could not be read. */
  userDocument: (userId: string) => Promise<Record<string, unknown> | null>
  /** The company's own document from the server. Rejects when it could not be read. */
  organization: () => Promise<Record<string, unknown> | null>
  reloadRoster: () => Promise<void>
}

const LIVE_READS = (organizationId: string): ReportPeopleReads => ({
  roster: () => {
    const state = useOrgUserStore.getState()
    return { users: state.users, documents: state.rosterDocumentsOrgId === organizationId ? state.rosterDocuments : [] }
  },
  userDocument: async (userId) => {
    const snap = await getDocFromServer(doc(db, 'users', userId))
    return snap.exists() ? (snap.data() as Record<string, unknown>) : null
  },
  organization: async () => {
    const snap = await getDocFromServer(doc(db, 'organizations', organizationId))
    return snap.exists() ? (snap.data() as Record<string, unknown>) : null
  },
  reloadRoster: async () => {
    await useOrgUserStore.getState().loadUsers(organizationId, { force: true })
    await whenPayProfilesSettled(organizationId)
  },
})

/**
 * The roster for the report, and the company's people who could not be read. Reads nothing when all are there. Without the
 * company's document nobody can be told missing, so it is read now; rejects when that fails too: no report.
 */
export async function readReportPeople(
  input: { organizationId: string; organization: Record<string, unknown> | null | undefined; signedInUserId?: string | null },
  reads: ReportPeopleReads = LIVE_READS(input.organizationId)
): Promise<ReportPeople> {
  const organization = input.organization ?? (await reads.organization())
  if (!organization) throw new Error('The company could not be read.')
  const gone: string[] = []
  const missing = () => {
    const { users, documents } = reads.roster()
    return rosterMembersForOrganization({
      organizationId: input.organizationId,
      users: [...users, ...documents].map(({ id, email, organizationId, formerUserIds }) => ({ id, email, organizationId, formerUserIds })),
      members: (organization.members ?? null) as Record<string, unknown> | null,
      creatorUserId: typeof organization.creatorUserId === 'string' ? organization.creatorUserId : null,
      signedInUserId: input.signedInUserId ?? null,
      missingIds: gone,
    }).unreadIds
  }
  const failed = new Map<string, boolean>()
  let readable = 0
  await Promise.all(
    missing().map(async (id) => {
      const { value: answer, refused } = await readOrRefused(async () => ({ data: await reads.userDocument(id) }))
      if (!answer) failed.set(id, refused)
      // A document no list can show (no email, an old placeholder) is read and is nobody.
      else if (!answer.data || !parseOrgUser(id, { ...answer.data, organizationId: answer.data.organizationId || input.organizationId })) gone.push(id)
      else readable += 1
    })
  )
  // Somebody the roster missed can be read now: take them in, with their pay. One still not in it counts as not read.
  if (readable > 0) await readOrNull(reads.reloadRoster)
  const unreadIds = readable > 0 || failed.size > 0 ? missing() : []
  return { users: reads.roster().users, unread: unreadIds.map((id) => ({ id, refused: failed.get(id) === true })) }
}

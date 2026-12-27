import {
  PLATFORM_CONFIG_APP_PATH,
  displayNameInOrganization,
  isActiveHere,
  memberDetailsPath,
  memberNamePath,
  organizationDeletionState,
  organizationDetailsPerson,
  parseMemberNameDocument,
  parseUserEmailClaim,
  resolveOrganizationCurrency,
  securitySwitchOn,
  staffEntriesNeeded,
  staffEntryCreateDocument,
  type StaffEntryNeeded,
} from '@/lib/canonical'
import { parseOrgUser } from '@/lib/firebase/parseUser'
import { restFieldsToPlain } from '@/lib/owner/firestoreRest'
import { membershipFromDocuments, timestampMs } from '@/lib/security/requireOrgAccess'
import { companyMemberList, withMembershipLevel } from '@/lib/staff/rosterLevel'
import { rosterParseRecord } from '@/lib/staff/rosterRetain'
import { hasAccess, parseOrgBilling } from '@/lib/stripe/billing'
import { adminFirestoreAccess, adminFirestoreCreateNamed, adminFirestoreGet, adminFirestoreList, firestoreValue } from '@/lib/stripe/writeOrgBilling'

type Row = Record<string, unknown>
const textOf = (value: unknown) => (typeof value === 'string' ? value.trim() : '')
/** Entries made at the same time. */
const TOGETHER = 5

/**
 * Rulebook 1.202.0 §11 (`staffEntriesNeeded`, `staffEntryCreateDocument`): the missing entries on Operatives and Managers
 * of these people, made by the server, because an invited operative may not make their own. Everything comes from what is
 * stored, and every account goes through the pages' own readers (`rosterParseRecord`, `parseOrgUser`,
 * `withMembershipLevel`), so both find the same people at the same level. The stored account is never read beside it: what
 * it says at the top (`adminAccess`) is the level in the person's own company. Only somebody who may use this company now
 * gets an entry, nothing that exists is written over, and nothing is made in a company that is closed (`hasAccess`,
 * `organizationDeletionState`), as the security rules have it.
 */
export async function makeStaffEntries(input: { organizationId: string; userIds: readonly string[]; nowMs: number }): Promise<StaffEntryNeeded[]> {
  const { organizationId, nowMs } = input
  const access = await adminFirestoreAccess()
  const plainOf = async (path: string): Promise<Row | null> => {
    const found = await adminFirestoreGet(path, access)
    return found ? restFieldsToPlain(found.fields) : null
  }
  const listOf = async (name: string) =>
    (await adminFirestoreList(`organizations/${organizationId}/${name}`, access)).map((row) => ({ ...restFieldsToPlain(row.fields), id: row.id }) as Row & { id: string })

  const organization = await plainOf(`organizations/${organizationId}`)
  if (!organization || organizationDeletionState(organization, nowMs).state !== 'active' || !hasAccess(parseOrgBilling(organization), nowMs)) return []
  const members = companyMemberList(organizationId, organization)
  const people = (
    await Promise.all(
      [...new Set(input.userIds)].map(async (id) => {
        const stored = await plainOf(`users/${encodeURIComponent(id)}`)
        const prepared = stored && rosterParseRecord(stored, organizationId, { allowNamedOrg: true })
        const read = prepared && parseOrgUser(id, prepared)
        if (!stored || !read) return null
        const membership = await plainOf(`users/${encodeURIComponent(id)}/orgMemberships/${organizationId}`)
        const here = membershipFromDocuments({ uid: id, organizationId, organization, user: stored, membership })
        if (here.role === 'none' && !here.isCreator) return null
        const homeOrganizationId = stored.organizationId
        const atHome = textOf(homeOrganizationId).toLowerCase() === organizationId.toLowerCase()
        const seen = withMembershipLevel(read, stored, organizationId, members, membership)
        const isActive = isActiveHere({ organizationId, person: { ...read, homeOrganizationId }, membership })
        const joinedMs = timestampMs(atHome ? stored.createdAt : membership?.acceptedAt ?? membership?.invitedAt) ?? nowMs
        return { id, stored, homeOrganizationId, joinedMs, seen: { ...seen, isActive } }
      })
    )
  ).filter((row) => row !== null)
  if (people.length === 0) return []
  const [operatives, managers, claims, config] = await Promise.all([listOf('operatives'), listOf('managers'), listOf('userEmails'), plainOf(PLATFORM_CONFIG_APP_PATH)])
  const emailClaims = Object.fromEntries(claims.map((claim) => [claim.id.trim().toLowerCase(), parseUserEmailClaim(claim) ?? '']))
  const needed = staffEntriesNeeded({ roster: people.map((row) => row.seen) as never, operatives: operatives as never, managers: managers as never, emailClaims })

  const make = async ({ list, userId }: StaffEntryNeeded): Promise<boolean> => {
    const account = people.find((row) => row.id === userId)
    if (!account) return false
    const { stored, homeOrganizationId } = account
    const [details, nameRow] = await Promise.all([plainOf(memberDetailsPath(organizationId, userId) ?? ''), plainOf(memberNamePath(organizationId, userId))])
    const person = organizationDetailsPerson<Row>({ organizationId, person: { ...stored, id: userId }, homeOrganizationId, record: details, read: 'loaded' })
    const name = displayNameInOrganization({ person: { ...stored, id: userId }, memberName: parseMemberNameDocument(userId, nameRow) })
    const entry = staffEntryCreateDocument({
      list,
      person: { ...person, id: userId, email: textOf(stored.email), firstName: name.firstName, surname: name.surname, isActive: true, createdAtMs: account.joinedMs, homeOrganizationId },
      organizationId,
      currencyCode: resolveOrganizationCurrency(organization),
      privatePay: securitySwitchOn(config, organizationId, 'privatePay'),
      nowMs,
    })
    if (!entry.ok) return false
    const fields = Object.entries(entry.set).map(([key, value]) => [key, firestoreValue(entry.timestampFields.includes(key) ? new Date(timestampMs(value) ?? nowMs) : value)])
    return (await adminFirestoreCreateNamed(`organizations/${organizationId}/${list}`, entry.documentId, Object.fromEntries(fields), access)) === 'created'
  }
  const made: StaffEntryNeeded[] = []
  for (let from = 0; from < needed.length; from += TOGETHER) {
    const some = needed.slice(from, from + TOGETHER)
    const done = await Promise.all(some.map(make))
    made.push(...some.filter((_, index) => done[index]))
  }
  return made
}

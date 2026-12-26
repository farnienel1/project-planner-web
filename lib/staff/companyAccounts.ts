import { collection, doc, getDocFromServer, getDocsFromServer, limit, query, where } from 'firebase/firestore'
import {
  memberNameFor,
  memberNamePath,
  parseFormerUserIds,
  parseMemberNameDocuments,
  parseUserEmailClaim,
  userEmailClaimPath,
  type CompanyAccount,
  type StoredPersonName,
} from '@/lib/canonical'
import { normalizeEmailText } from '@/lib/canonical/emailChange'
import { idKey } from '@/lib/canonical/personIds'
import { db } from '@/lib/firebase/config'
import { isPermissionDenied } from '@/lib/people/formerPeople'

/** `hidden`: the rules do not let this person read it. */
type ReadAccount = CompanyAccount & { hidden?: true }

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')

/** The name fields of a users document or an Operatives or Managers row, for `personRosterRowBelongs`. */
export function storedPersonName(data: Record<string, unknown>): StoredPersonName {
  return {
    firstName: text(data.firstName),
    surname: text(data.surname),
    lastName: text(data.lastName),
    name: text(data.name),
    displayName: text(data.displayName),
  }
}

function companyAccount(id: string, data: Record<string, unknown>): ReadAccount {
  return {
    id,
    email: text(data.email),
    ...storedPersonName(data),
    formerUserIds: parseFormerUserIds(data),
    passwordSet: typeof data.passwordSet === 'boolean' ? data.passwordSet : null,
  }
}

async function readAccount(id: string): Promise<ReadAccount | null> {
  try {
    const snap = await getDocFromServer(doc(db, 'users', id))
    return snap.exists() ? companyAccount(id, snap.data() as Record<string, unknown>) : null
  } catch (error) {
    if (isPermissionDenied(error)) return { id, hidden: true }
    throw error
  }
}

/** The ids of the members and the creator: some have another company as their own, so no query finds them. */
async function memberIds(organizationId: string): Promise<string[]> {
  const data = (await getDocFromServer(doc(db, 'organizations', organizationId))).data() ?? {}
  const members = data.members && typeof data.members === 'object' ? Object.keys(data.members) : []
  return [...new Set([...members, text(data.creatorUserId)])].filter((id) => id && !id.includes('/'))
}

async function readUsers(...filters: Array<[field: string, value: string]>): Promise<ReadAccount[]> {
  const snapshot = await getDocsFromServer(
    query(collection(db, 'users'), ...filters.map(([field, value]) => where(field, '==', value)), ...(filters.length > 1 ? [limit(10)] : []))
  )
  return snapshot.docs.map((entry) => companyAccount(entry.id, entry.data() as Record<string, unknown>))
}

async function readEverybody(organizationId: string): Promise<ReadAccount[]> {
  const [home, members] = await Promise.all([readUsers(['organizationId', organizationId]), memberIds(organizationId)])
  const known = new Set(home.map((account) => account.id))
  const elsewhere = await Promise.all(members.filter((id) => !known.has(id)).map(readAccount))
  return [...home, ...elsewhere.filter((account): account is ReadAccount => account !== null)]
}

/** The company's own names for these accounts (`memberNames`, `memberNameFor`). One the rules hide is none. */
async function addCompanyNames(organizationId: string, accounts: ReadAccount[]): Promise<void> {
  const ids = [...new Set(accounts.flatMap((account) => [account.id, ...(account.formerUserIds ?? [])]))].filter((id) => !id.includes('/'))
  const read = async (id: string) => {
    const data = await getDocFromServer(doc(db, memberNamePath(organizationId, id))).then((snap) => snap.data(), (error: unknown) => {
      if (isPermissionDenied(error)) return null
      throw error
    })
    return { id, data }
  }
  const names = parseMemberNameDocuments(await Promise.all(ids.map(read)))
  for (const account of accounts) account.companyName = memberNameFor(account, names)
}

/**
 * Rulebook 1.186.0 §11: the company's accounts and whose its claim on `email` is, read from the server now, never from a
 * list on the screen that can still be loading. `everybody` false reads only the accounts on `email`. When somebody besides
 * `personId` is on it, everyone on it also gets the company's own name for them. Fails when any of it cannot be read. An
 * account the rules hide counts as on `email` when the claim names it.
 */
export async function readCompanyAccounts(
  organizationId: string,
  email: string,
  options: { everybody: boolean; personId: string }
): Promise<{ accounts: CompanyAccount[]; emailClaimUserId: string | null }> {
  const address = normalizeEmailText(email)
  const claimPath = userEmailClaimPath(organizationId, address)
  const [claim, accounts] = await Promise.all([
    claimPath ? getDocFromServer(doc(db, claimPath)) : null,
    options.everybody ? readEverybody(organizationId) : address ? readUsers(['organizationId', organizationId], ['email', address]) : ([] as ReadAccount[]),
  ])
  const emailClaimUserId = claim ? parseUserEmailClaim(claim.data()) : null
  if (emailClaimUserId && !emailClaimUserId.includes('/')) {
    const listed = accounts.find((account) => idKey(account.id) === idKey(emailClaimUserId))
    const named = listed ?? (await readAccount(emailClaimUserId))
    if (named?.hidden && (listed || (await memberIds(organizationId)).includes(named.id))) named.email = address
    if (named && !listed && normalizeEmailText(named.email) === address) accounts.push(named)
  }
  const onEmail = accounts.filter((account) => address && normalizeEmailText(account.email) === address)
  if (onEmail.some((account) => account.id !== options.personId)) await addCompanyNames(organizationId, onEmail)
  return { accounts, emailClaimUserId }
}

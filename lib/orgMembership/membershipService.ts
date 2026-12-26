/**
 * iOS parity source: Core/FirebaseBackend+OrganizationMembership.swift
 * Spec: docs/ios-parity/sections/26-switch-organisation.md
 */
import {
  collection,
  deleteField,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore'
import { getFirebaseDb } from '@/lib/firebase/ensureFirebase'
import { readOrganizationDocument } from '@/lib/firebase/orgDocumentCache'
import { queryWithin } from '@/lib/orgMembership/queryBudget'
import { permissionsToFirestoreMap } from '@/lib/firebase/userPayload'
import {
  accessProbeFromReadError,
  orgAccessProbeFromReads,
  sessionMembershipIds,
  uniqueOrganizationIds,
  type MembershipDocumentRead,
  type OrgAccessProbe,
  type OrgDocumentRead,
  orgMembershipWriteFields,
} from '@/lib/canonical'
import {
  chooseWebSessionOrganization,
  clearRememberedOrgDenied,
  noteRememberedOrgDenied,
  organizationIdsMatch,
  probeSessionOrganizations,
  readWebActiveOrg,
  writeWebActiveOrg,
} from '@/lib/orgMembership/webActiveOrg'

export { accessProbeFromReadError, orgAccessProbeFromReads }
export type { MembershipDocumentRead, OrgAccessProbe, OrgDocumentRead }
import type { UserPermissions } from '@/types'
import type { OrgMembership, UserOrgMembershipRecord } from '@/lib/orgMembership/types'
import {
  isSetupIncomplete,
  subscriptionStatusFromOrgData,
} from '@/lib/orgSetup/pendingOrganizationReuse'
import {
  FOUNDER_PERMISSIONS,
  membershipSnapshotFromUserDoc,
} from '@/lib/orgMembership/orgRoleFlags'
import {
  isAccessBlocked,
  isTrialOrganization,
  loginBlockMessage,
  membershipSummary,
  sortMemberships,
} from '@/lib/orgMembership/organizationTrialPolicy'
function parseMembershipRecord(
  organizationId: string,
  data: Record<string, unknown>
): UserOrgMembershipRecord {
  return {
    organizationId,
    role: String(data.role || 'member'),
    status: data.status === 'pending' ? 'pending' : 'active',
    permissions: (data.permissions as Record<string, boolean> | undefined) ?? undefined,
    invitedAt: (data.invitedAt as { toDate?: () => Date })?.toDate?.() ?? new Date(),
    acceptedAt: (data.acceptedAt as { toDate?: () => Date } | undefined)?.toDate?.(),
  }
}

/** Find an existing authenticated user (any org) by email. */
export async function findExistingAuthUserByEmail(email: string): Promise<{
  userId: string
  organizationId: string
  firstName: string
  surname: string
} | null> {
  const db = getFirebaseDb()
  const emailLower = email.toLowerCase().trim()
  const snap = await getDocs(
    query(collection(db, 'users'), where('email', '==', emailLower), where('passwordSet', '==', true))
  )
  if (!snap.empty) {
    const docSnap = snap.docs[0]
    const data = docSnap.data()
    return {
      userId: docSnap.id,
      organizationId: String(data.organizationId || ''),
      firstName: String(data.firstName || ''),
      surname: String(data.surname || ''),
    }
  }

  const mixed = await getDocs(
    query(collection(db, 'users'), where('email', '==', email.trim()), where('passwordSet', '==', true))
  )
  if (mixed.empty) return null
  const docSnap = mixed.docs[0]
  const data = docSnap.data()
  return {
    userId: docSnap.id,
    organizationId: String(data.organizationId || ''),
    firstName: String(data.firstName || ''),
    surname: String(data.surname || ''),
  }
}

function firestoreDate(value: unknown): Date | undefined {
  if (value instanceof Date) return value
  if (value && typeof value === 'object' && 'toDate' in value && typeof (value as Timestamp).toDate === 'function') {
    return (value as Timestamp).toDate()
  }
  return undefined
}

function membershipFromOrgDoc(
  organizationId: string,
  orgData: Record<string, unknown>,
  role: string,
  extras?: Partial<OrgMembership>
): OrgMembership {
  const createdAt = firestoreDate(orgData.createdAt)
  const summary = membershipSummary(organizationId, { ...orgData, createdAt: createdAt ?? null }, role)
  const subscriptionStatus = subscriptionStatusFromOrgData(orgData)
  return {
    organizationId,
    organizationName: summary.name,
    role: summary.roleInOrg,
    status: extras?.status || 'active',
    invitedAt: extras?.invitedAt || createdAt || new Date(),
    acceptedAt: extras?.acceptedAt,
    isTrial: summary.isTrial,
    trialAccessBlocked: summary.trialAccessBlocked,
    createdAt,
    setupIncomplete: isSetupIncomplete(orgData),
    subscriptionStatus,
  }
}

function listedRoleFromMembers(orgData: Record<string, unknown>, userId: string): string | null {
  const members = (orgData.members as Record<string, unknown> | undefined) ?? {}
  const memberKey = Object.keys(members).find((key) => key.trim() === userId)
  if (memberKey == null || members[memberKey] == null) return null
  return String(members[memberKey])
}

export async function loadUserOrgMemberships(
  userId: string,
  activeOrgId?: string,
  knownOrganizationIds?: readonly (string | null | undefined)[],
  options?: { onKnown?: (rows: OrgMembership[]) => void }
): Promise<OrgMembership[]> {
  const db = getFirebaseDb()
  const byId = new Map<string, OrgMembership>()
  const membershipRecords = new Map<string, UserOrgMembershipRecord>()
  const knownIds = uniqueOrganizationIds(knownOrganizationIds)
  const knownBudgetMs = 4_000
  const discoveryBudgetMs = 12_000

  const put = (
    organizationId: string,
    orgData: Record<string, unknown>,
    role: string,
    extras?: Partial<OrgMembership>
  ) => {
    const existing = byId.get(organizationId)
    const record = membershipRecords.get(organizationId)
    byId.set(
      organizationId,
      membershipFromOrgDoc(organizationId, orgData, role, {
        status: extras?.status || existing?.status || record?.status || 'active',
        invitedAt: extras?.invitedAt || existing?.invitedAt || record?.invitedAt,
        acceptedAt: extras?.acceptedAt || existing?.acceptedAt || record?.acceptedAt,
      })
    )
  }

  const finish = (incomplete: boolean): OrgMembership[] => {
    const keepIds = sessionMembershipIds({
      discoveredIds: Array.from(byId.keys()),
      previousIds: knownIds,
      documentOrganizationId: activeOrgId,
      discoveryIncomplete: incomplete,
    })
    for (const organizationId of keepIds) {
      if (byId.has(organizationId)) continue
      const record = membershipRecords.get(organizationId)
      put(organizationId, {}, record?.role || 'member', {
        status: record?.status || 'active',
        invitedAt: record?.invitedAt,
        acceptedAt: record?.acceptedAt,
      })
    }
    const rows = Array.from(byId.values()).map((row) => ({
      ...row,
      id: row.organizationId,
      name: row.organizationName,
    }))
    const sorted = sortMemberships(rows, activeOrgId).map(({ id: _id, name: _name, ...row }) => row)
    return incomplete ? Object.assign(sorted, { discoveryIncomplete: true as const }) : sorted
  }

  // Known companies first. Paint them before the members/creator collection scan.
  const [membershipSnap, ...knownSnaps] = await Promise.all([
    queryWithin(getDocs(collection(db, 'users', userId, 'orgMemberships')), knownBudgetMs),
    ...knownIds.map((organizationId) => queryWithin(readOrganizationDocument(db, organizationId), knownBudgetMs)),
  ])

  if (membershipSnap) {
    for (const entry of membershipSnap.docs) {
      membershipRecords.set(entry.id, parseMembershipRecord(entry.id, entry.data() as Record<string, unknown>))
    }
  }

  for (let index = 0; index < knownIds.length; index += 1) {
    const organizationId = knownIds[index]
    const snap = knownSnaps[index]
    const record = membershipRecords.get(organizationId)
    if (snap?.exists()) {
      const orgData = snap.data() as Record<string, unknown>
      const role = listedRoleFromMembers(orgData, userId) || record?.role || 'member'
      put(organizationId, orgData, role)
      continue
    }
    if (record) {
      put(organizationId, {}, record.role, {
        status: record.status,
        invitedAt: record.invitedAt,
        acceptedAt: record.acceptedAt,
      })
    }
  }
  options?.onKnown?.(finish(true))

  const missingMembershipIds = Array.from(membershipRecords.keys()).filter(
    (organizationId) => !knownIds.some((known) => organizationIdsMatch(known, organizationId))
  )
  const [memberSnap, creatorSnap, ...extraSnaps] = await Promise.all([
    queryWithin(getDocs(query(collection(db, 'organizations'), where(`members.${userId}`, '!=', ''))), discoveryBudgetMs),
    queryWithin(getDocs(query(collection(db, 'organizations'), where('creatorUserId', '==', userId))), discoveryBudgetMs),
    ...missingMembershipIds.map((organizationId) =>
      queryWithin(readOrganizationDocument(db, organizationId), knownBudgetMs)
    ),
  ])

  for (const snap of extraSnaps) {
    if (!snap?.exists()) continue
    const orgData = snap.data() as Record<string, unknown>
    const record = membershipRecords.get(snap.id)
    const role = listedRoleFromMembers(orgData, userId) || record?.role || 'member'
    put(snap.id, orgData, role)
  }

  if (memberSnap) {
    for (const orgDoc of memberSnap.docs) {
      const orgData = orgDoc.data() as Record<string, unknown>
      const record = membershipRecords.get(orgDoc.id)
      const role = listedRoleFromMembers(orgData, userId) || record?.role || 'member'
      put(orgDoc.id, orgData, role)
    }
  }

  if (creatorSnap) {
    for (const orgDoc of creatorSnap.docs) {
      if (byId.has(orgDoc.id)) continue
      const orgData = orgDoc.data() as Record<string, unknown>
      put(orgDoc.id, orgData, 'admin')
    }
  }

  return finish(!membershipSnap || !memberSnap || !creatorSnap)
}

/** True when the members or creator query did not finish, so the list may be missing companies. */
export function membershipListDiscoveryFailed(rows: readonly OrgMembership[]): boolean {
  return (rows as { discoveryIncomplete?: boolean }).discoveryIncomplete === true
}

export async function addExistingUserToOrganization(params: {
  authUserId: string
  organizationId: string
  organizationName: string
  role: string
  permissions: UserPermissions
  invitedBy: string
}): Promise<{ invitationId: string }> {
  const db = getFirebaseDb()
  const membershipRef = doc(db, 'users', params.authUserId, 'orgMemberships', params.organizationId)
  const existingMembership = await getDoc(membershipRef)
  if (existingMembership.exists()) {
    throw new Error('This user is already linked to this organisation.')
  }

  const invitationId = crypto.randomUUID()
  const now = Timestamp.now()

  // Rulebook 1.10.0: the one membership shape (`orgMembershipWriteFields`, nested permissions), written by an admin.
  const create = orgMembershipWriteFields({
    organizationId: params.organizationId,
    stored: null,
    next: {
      role: params.role,
      status: 'pending',
      permissions: permissionsToFirestoreMap(params.permissions),
      invitedBy: params.invitedBy,
    },
    writer: 'admin',
    now,
  })
  if (create) await setDoc(doc(db, 'users', params.authUserId, 'orgMemberships', params.organizationId), create.fields)

  const orgRef = doc(db, 'organizations', params.organizationId)
  const orgSnap = await getDoc(orgRef)
  if (orgSnap.exists()) {
    const members = (orgSnap.data().members as Record<string, string> | undefined) ?? {}
    await updateDoc(orgRef, {
      members: { ...members, [params.authUserId]: params.role },
      updatedAt: now,
    })
  }

  const userSnap = await getDoc(doc(db, 'users', params.authUserId))
  const email = userSnap.exists() ? String(userSnap.data().email || '') : ''
  if (email) {
    await setDoc(doc(db, 'organizations', params.organizationId, 'userEmails', email.toLowerCase()), {
      userId: params.authUserId,
    })
  }

  await setDoc(doc(db, 'invitations', invitationId), {
    email: email.toLowerCase(),
    organizationId: params.organizationId,
    organizationName: params.organizationName,
    invitedBy: params.invitedBy,
    inviteType: 'existing_user_org_add',
    isUsed: false,
    createdAt: now,
  })

  return { invitationId }
}

export async function acceptOrgMembership(userId: string, organizationId: string): Promise<void> {
  const db = getFirebaseDb()
  const membershipRef = doc(db, 'users', userId, 'orgMemberships', organizationId)
  const snap = await getDoc(membershipRef)
  if (!snap.exists()) {
    throw new Error('Membership not found for this organisation.')
  }
  await updateDoc(membershipRef, {
    status: 'active',
    acceptedAt: Timestamp.now(),
  })
}

/** Persist the active org's role flags onto its membership doc before switching away. */
export async function snapshotCurrentMembership(userId: string): Promise<string | null> {
  const db = getFirebaseDb()
  const userSnap = await getDoc(doc(db, 'users', userId))
  if (!userSnap.exists()) return null
  const data = userSnap.data() as Record<string, unknown>
  const organizationId = String(data.organizationId || '')
  if (!organizationId) return null

  const membershipRef = doc(db, 'users', userId, 'orgMemberships', organizationId)
  const existing = await getDoc(membershipRef)
  const snapshot = membershipSnapshotFromUserDoc(data)
  // Rulebook 1.10.0 (`orgMembershipWriteFields`): changed fields only, nested permissions. Only an admin of the
  // organisation may write role or permissions (the security rules refuse anyone else); founders are.
  const write = orgMembershipWriteFields({
    organizationId,
    stored: existing.exists() ? (existing.data() as Record<string, unknown>) : null,
    next: {
      role: snapshot.role,
      status: 'active',
      isSuperAdmin: snapshot.isSuperAdmin,
      accountActive: snapshot.accountActive,
      permissions: snapshot.permissions,
    },
    writer: 'admin',
    now: Timestamp.now(),
  })
  if (write?.mode === 'create') await setDoc(membershipRef, write.fields)
  else if (write) {
    await updateDoc(membershipRef, { ...write.fields, ...Object.fromEntries(write.remove.map((key) => [key, deleteField()])) })
  }
  return organizationId
}

/** Trial and locked companies still need the full membership list. A normal company does not. */
export function destinationNeedsTrialScan(orgData: Record<string, unknown> | null | undefined): boolean {
  if (!orgData) return false
  return isTrialOrganization(orgData) || isAccessBlocked(orgData)
}

export async function switchActiveOrganization(userId: string, organizationId: string): Promise<void> {
  const db = getFirebaseDb()
  const membershipRef = doc(db, 'users', userId, 'orgMemberships', organizationId)
  const [membershipResult, orgResult] = await Promise.allSettled([
    getDoc(membershipRef),
    getDoc(doc(db, 'organizations', organizationId)),
  ])
  const membershipSnap = membershipResult.status === 'fulfilled' ? membershipResult.value : null
  const orgSnap = orgResult.status === 'fulfilled' ? orgResult.value : null
  const orgRead = Boolean(orgSnap?.exists())
  const orgData = orgRead ? (orgSnap!.data() as Record<string, unknown>) : {}
  const members = (orgData.members as Record<string, string> | undefined) ?? {}
  const isCreator = orgRead && String(orgData.creatorUserId || '') === userId
  const listedRole = orgRead ? members[userId] : undefined
  const membershipActive =
    Boolean(membershipSnap?.exists()) && membershipSnap?.data()?.status !== 'pending'

  if (membershipSnap?.exists() && membershipSnap.data().status === 'pending') {
    throw new Error('Accept the invitation before switching to this organisation.')
  }
  // A failed read is not proof they are outside the company. Deny only when a
  // document loaded and it does not list them.
  if ((membershipSnap || orgSnap?.exists()) && !membershipActive && !isCreator && listedRole == null) {
    throw new Error('You are not a member of that organisation.')
  }

  // A company this login already belongs to can be remembered immediately.
  // The 12s member/creator scan is only for the trial block.
  if (destinationNeedsTrialScan(orgRead ? orgData : null)) {
    const memberships = await loadUserOrgMemberships(userId, organizationId)
    const blockMessage = loginBlockMessage({
      organizationId,
      orgData,
      memberships: memberships.map((row) => ({
        id: row.organizationId,
        name: row.organizationName,
        roleInOrg: row.role,
        isTrial: row.isTrial === true,
        trialAccessBlocked: row.trialAccessBlocked === true,
        createdAt: row.createdAt,
      })),
      membershipsComplete: !membershipListDiscoveryFailed(memberships),
    })
    if (blockMessage) throw new Error(blockMessage)
  }

  const destinationRole =
    listedRole ||
    (membershipSnap?.exists() ? String(membershipSnap.data().role || '') : '') ||
    (isCreator ? 'admin' : 'member')
  try {
    await ensurePrimaryOrgMembership(userId, organizationId, destinationRole)
  } catch {
    // The browser still remembers the company. The members map can list it next time.
  }

  // This browser remembers the company. Do not write users/{uid}.organizationId —
  // that field is the last company opened on iOS, not this device.
  writeWebActiveOrg(userId, organizationId)
}

async function membershipForDeviceOrg(
  userId: string,
  organizationId: string
): Promise<{ probe: OrgAccessProbe; membership: Record<string, unknown> | null; listedRole: string | null }> {
  const db = getFirebaseDb()
  const [membershipResult, orgResult] = await Promise.allSettled([
    getDoc(doc(db, 'users', userId, 'orgMemberships', organizationId)),
    readOrganizationDocument(db, organizationId),
  ])
  let membership: Record<string, unknown> | null = null
  let membershipExists = false
  let membershipProbe: OrgAccessProbe = 'allowed'
  if (membershipResult.status === 'fulfilled') {
    const snap = membershipResult.value
    membershipExists = snap.exists()
    if (snap.exists()) membership = snap.data() as Record<string, unknown>
  } else {
    membership = null
    membershipProbe = accessProbeFromReadError(membershipResult.reason)
  }

  let orgExists = false
  let listed = false
  let listedRole: string | null = null
  let isCreator = false
  let orgProbe: OrgAccessProbe = 'allowed'
  try {
    if (orgResult.status === 'rejected') throw orgResult.reason
    const orgSnap = orgResult.value
    orgExists = orgSnap.exists()
    if (orgSnap.exists()) {
      const data = orgSnap.data() as Record<string, unknown>
      const members = (data.members as Record<string, unknown> | undefined) ?? {}
      const memberKey = Object.keys(members).find((key) => key.trim() === userId)
      if (memberKey != null && members[memberKey] != null) {
        listed = true
        listedRole = String(members[memberKey])
      }
      isCreator = String(data.creatorUserId || '').trim() === userId
    }
  } catch (error) {
    orgExists = false
    orgProbe = accessProbeFromReadError(error)
  }

  const pending = membership?.status === 'pending'
  const membershipFromCache =
    membershipResult.status === 'fulfilled' && membershipResult.value.metadata.fromCache
  const orgFromCache = orgResult.status === 'fulfilled' && orgResult.value.metadata.fromCache
  const probe = orgAccessProbeFromReads({
    orgRead: orgProbe === 'unknown' ? 'failed' : orgExists ? 'loaded' : 'missing',
    membershipRead:
      membershipProbe === 'unknown' ? 'failed' : pending ? 'pending' : membershipExists ? 'active' : 'missing',
    listed,
    isCreator,
    unconfirmed: Boolean(membershipFromCache || orgFromCache),
  })
  if (probe === 'denied') return { probe, membership: null, listedRole: null }
  // Its creator is an admin here also when nothing else says so (`organizationSessionProfile`).
  return { probe, membership: pending ? null : membership, listedRole: listedRole ?? (isCreator ? 'admin' : null) }
}

/** Company last chosen on this browser. Does not write users/{uid}.organizationId. */
export async function resolveWebSessionOrganization(
  userId: string,
  documentOrganizationId: string,
  explicitOrganizationId?: string | null,
  options?: { shouldPersist?: () => boolean }
): Promise<{
  organizationId: string
  membership: Record<string, unknown> | null
  listedRole: string | null
  probe: OrgAccessProbe
}> {
  const remembered = readWebActiveOrg(userId)
  const checked = await probeSessionOrganizations(
    [explicitOrganizationId, remembered, documentOrganizationId],
    (organizationId) => membershipForDeviceOrg(userId, organizationId),
    () => ({ probe: 'unknown' as const, membership: null, listedRole: null })
  )
  const probes = new Map<string, OrgAccessProbe>()
  const details = new Map<
    string,
    { probe: OrgAccessProbe; membership: Record<string, unknown> | null; listedRole: string | null }
  >()
  for (const [organizationId, value] of checked) {
    probes.set(organizationId, value.probe)
    details.set(organizationId, value)
  }

  const choice = chooseWebSessionOrganization({
    explicitOrganizationId,
    rememberedOrganizationId: remembered,
    documentOrganizationId,
    probes,
  })
  if (!choice.organizationId) return { organizationId: '', membership: null, listedRole: null, probe: 'unknown' }
  const rememberedProbe = remembered
    ? (Array.from(probes.entries()).find(([organizationId]) => organizationIdsMatch(organizationId, remembered))?.[1] ??
      'unknown')
    : null
  if (remembered && rememberedProbe === 'denied') noteRememberedOrgDenied(userId, remembered)
  else if (userId) clearRememberedOrgDenied(userId)
  // A newer sign-in or switch owns the browser choice. This probe must not overwrite it.
  if (choice.persistOrganizationId && options?.shouldPersist?.() !== false) {
    writeWebActiveOrg(userId, choice.persistOrganizationId)
  }

  let detail = {
    probe: 'unknown' as OrgAccessProbe,
    membership: null as Record<string, unknown> | null,
    listedRole: null as string | null,
  }
  for (const [organizationId, value] of details) {
    if (organizationIdsMatch(organizationId, choice.organizationId)) {
      detail = value
      break
    }
  }
  return {
    organizationId: choice.organizationId,
    membership: detail.membership,
    listedRole: detail.listedRole,
    probe: detail.probe,
  }
}

/** Ensure the primary org membership exists for org creators (backward compat). */
export async function ensurePrimaryOrgMembership(
  userId: string,
  organizationId: string,
  role: string,
  options?: { isSuperAdmin?: boolean }
): Promise<void> {
  const db = getFirebaseDb()
  const ref = doc(db, 'users', userId, 'orgMemberships', organizationId)
  const snap = await getDoc(ref)
  if (snap.exists()) return
  const now = Timestamp.now()
  const isSuperAdmin = options?.isSuperAdmin === true
  await setDoc(ref, {
    role,
    status: 'active',
    ...(isSuperAdmin ? { isSuperAdmin: true, permissions: permissionsToFirestoreMap(FOUNDER_PERMISSIONS) } : {}),
    invitedAt: now,
    acceptedAt: now,
  })
}

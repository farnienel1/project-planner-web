import { restFieldsToPlain } from '@/lib/owner/firestoreRest'
import { DELETED_PEOPLE_COLLECTION, formerPersonRecordFields } from '@/lib/canonical/formerPeople'
import { parseUserEmailClaim } from '@/lib/canonical/inviteEmailClaim'
import { MEMBER_DETAILS_COLLECTION } from '@/lib/canonical/memberDetails'
import { memberNameFor, memberNamePath, parseMemberNameDocuments } from '@/lib/canonical/memberNames'
import { idKey } from '@/lib/canonical/personIds'
import { accountIdKeys, type CompanyAccount } from '@/lib/canonical/sameEmailAccounts'
import { emailClaimGoesWithPerson, personRosterRowBelongs, type PersonRosterRowOwner } from '@/lib/canonical/userDelete'
import { parseFormerUserIds } from '@/lib/canonical/userProfile'
import { isGhostUser } from '@/lib/canonical/userRosterSegment'
import {
  adminDeleteAuthUser,
  adminGoogleAccessToken,
  adminRevokeRefreshTokens,
  firebaseAdminConfigured,
} from '@/lib/owner/identityToolkitAdmin'
import { firestoreValue } from '@/lib/stripe/writeOrgBilling'
import { PASSKEY_COLLECTION } from '@/lib/auth/passkeys/passkeyStore'
import {
  ACCOUNT_DELETE_JOB_EMAIL_FIELD,
  ACCOUNT_DELETE_JOB_TYPE,
  DELETED_PRODUCT_EVENT_USER_ID,
  DELETED_USER_DISPLAY_NAME,
  adminLikeFromUserFields,
  collectMembershipIds,
  changedAnonymisePatch,
  commentAnonymisePatch,
  accountOrgPaths,
  type AccountOrgPath,
  ideaAuthorAnonymisePatch,
  pickCreatorSuccessor,
  placeholderDeleteFallbackPatch,
  retryFinishesWithoutOrgScan,
  isUnusedInvitePlaceholder,
  resolveAccountDeleteEmail,
  unusedInvitationShouldDelete,
  rosterAnonymisePatch,
  timesheetSnapshotShouldStay,
  unsignedTimesheetAnonymisePatch,
  type OrgDeleteSnapshot,
} from '@/lib/account/accountDelete'

type AdminSession = {
  token: string
  projectId: string
  root: string
  headers: Record<string, string>
}

type RestDocument = {
  path: string
  fields: Record<string, unknown>
  plain: Record<string, unknown>
}

function projectFallback(): string {
  return process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || ''
}

function idFromName(name: string): string {
  const parts = name.split('/')
  return decodeURIComponent(parts[parts.length - 1] || '')
}

function pathFromName(name: string): string {
  const marker = '/documents/'
  const index = name.indexOf(marker)
  return index >= 0 ? name.slice(index + marker.length) : ''
}

async function datastoreSession(): Promise<AdminSession> {
  const { token, projectId } = await adminGoogleAccessToken(['https://www.googleapis.com/auth/datastore'])
  const project = projectId || projectFallback()
  if (!project) throw new Error('Firebase project id is missing.')
  return {
    token,
    projectId: project,
    root: `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(project)}/databases/(default)/documents`,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  }
}

async function readError(response: Response): Promise<string> {
  const text = await response.text()
  return text.slice(0, 500) || `Firestore request failed (${response.status})`
}

async function adminGet(session: AdminSession, path: string): Promise<RestDocument | null> {
  const response = await fetch(`${session.root}/${path}`, { headers: session.headers, cache: 'no-store' })
  if (response.status === 404) return null
  if (!response.ok) throw new Error(await readError(response))
  const document = (await response.json()) as { name?: string; fields?: Record<string, unknown> }
  return {
    path,
    fields: document.fields || {},
    plain: restFieldsToPlain(document.fields),
  }
}

async function adminDelete(session: AdminSession, path: string): Promise<void> {
  const response = await fetch(`${session.root}/${path}`, { method: 'DELETE', headers: session.headers })
  if (!response.ok && response.status !== 404) throw new Error(await readError(response))
}

async function adminPatch(
  session: AdminSession,
  path: string,
  plain: Record<string, unknown>,
  fieldPaths: string[]
): Promise<void> {
  const encoded = firestoreValue(plain) as { mapValue?: { fields?: Record<string, unknown> } }
  const url = new URL(`${session.root}/${path}`)
  for (const name of fieldPaths) url.searchParams.append('updateMask.fieldPaths', name)
  const response = await fetch(url, {
    method: 'PATCH',
    headers: session.headers,
    body: JSON.stringify({ fields: encoded.mapValue?.fields || {} }),
  })
  if (!response.ok) throw new Error(await readError(response))
}

async function adminCreateNamed(
  session: AdminSession,
  collectionPath: string,
  documentId: string,
  plain: Record<string, unknown>
): Promise<'created' | 'exists'> {
  const encoded = firestoreValue(plain) as { mapValue?: { fields?: Record<string, unknown> } }
  const url = `${session.root}/${collectionPath}?documentId=${encodeURIComponent(documentId)}`
  const response = await fetch(url, {
    method: 'POST',
    headers: session.headers,
    body: JSON.stringify({ fields: encoded.mapValue?.fields || {} }),
  })
  if (response.status === 409) return 'exists'
  if (!response.ok) {
    const text = await response.text()
    if (text.includes('ALREADY_EXISTS')) return 'exists'
    throw new Error(text.slice(0, 500) || `Could not create ${collectionPath}/${documentId}`)
  }
  return 'created'
}

async function adminList(session: AdminSession, collectionPath: string): Promise<RestDocument[]> {
  const rows: RestDocument[] = []
  let pageToken = ''
  do {
    const url = new URL(`${session.root}/${collectionPath}`)
    url.searchParams.set('pageSize', '200')
    if (pageToken) url.searchParams.set('pageToken', pageToken)
    const response = await fetch(url, { headers: session.headers, cache: 'no-store' })
    if (response.status === 404) return rows
    if (!response.ok) throw new Error(await readError(response))
    const body = (await response.json()) as {
      documents?: { name?: string; fields?: Record<string, unknown> }[]
      nextPageToken?: string
    }
    for (const document of body.documents || []) {
      const path = pathFromName(document.name || '')
      if (!path) continue
      rows.push({ path, fields: document.fields || {}, plain: restFieldsToPlain(document.fields) })
    }
    pageToken = body.nextPageToken || ''
  } while (pageToken && rows.length < 2000)
  return rows
}

/**
 * A member's place on the company document as Firestore's REST field paths want it: a name that starts with a digit
 * (an account id often does) is refused unless it is quoted.
 */
const memberFieldPath = (uid: string) => `members.\`${uid.replace(/[\\`]/g, '\\$&')}\``

const QUERY_PAGE = 300

/** Every document whose `field` is `value`, a page at a time; `firstPageOnly` for a caller that asks again itself. */
async function adminQueryEqual(
  session: AdminSession,
  parentPath: string,
  collectionId: string,
  field: string,
  value: string,
  firstPageOnly = false
): Promise<RestDocument[]> {
  const parent = parentPath ? `${session.root}/${parentPath}` : session.root
  const rows: RestDocument[] = []
  let after = ''
  for (;;) {
    const response = await fetch(`${parent}:runQuery`, {
      method: 'POST',
      headers: session.headers,
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId }],
          where: {
            fieldFilter: {
              field: { fieldPath: field },
              op: 'EQUAL',
              value: { stringValue: value },
            },
          },
          orderBy: [{ field: { fieldPath: '__name__' }, direction: 'ASCENDING' }],
          ...(after ? { startAt: { values: [{ referenceValue: after }], before: false } } : {}),
          limit: QUERY_PAGE,
        },
      }),
    })
    if (!response.ok) throw new Error(await readError(response))
    const hits = ((await response.json()) as { document?: { name?: string; fields?: Record<string, unknown> } }[]).filter(
      (row) => row.document?.name
    )
    for (const { document } of hits) {
      const path = pathFromName(document?.name || '')
      if (path) rows.push({ path, fields: document?.fields || {}, plain: restFieldsToPlain(document?.fields) })
    }
    after = hits.at(-1)?.document?.name || ''
    if (firstPageOnly || hits.length < QUERY_PAGE) return rows
  }
}

const COMMIT_WRITES = 400

/** `writes` in commits of `COMMIT_WRITES`, one after another. */
async function adminCommit(session: AdminSession, writes: Record<string, unknown>[]): Promise<void> {
  for (let index = 0; index < writes.length; index += COMMIT_WRITES) {
    const response = await fetch(
      `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(session.projectId)}/databases/(default)/documents:commit`,
      {
        method: 'POST',
        headers: session.headers,
        body: JSON.stringify({ writes: writes.slice(index, index + COMMIT_WRITES) }),
      }
    )
    if (!response.ok) throw new Error(await readError(response))
  }
}

const documentName = (session: AdminSession, path: string) => `projects/${session.projectId}/databases/(default)/documents/${path}`

async function adminCommitUpdates(
  session: AdminSession,
  updates: { path: string; plain: Record<string, unknown>; fieldPaths: string[] }[]
): Promise<void> {
  await adminCommit(
    session,
    updates.map((update) => {
      const encoded = firestoreValue(update.plain) as { mapValue?: { fields?: Record<string, unknown> } }
      return {
        update: { name: documentName(session, update.path), fields: encoded.mapValue?.fields || {} },
        updateMask: { fieldPaths: update.fieldPaths },
      }
    })
  )
}

async function deleteStorageObject(path: string): Promise<void> {
  const bucket = (process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || '').trim()
  if (!bucket || !path) return
  try {
    const { token } = await adminGoogleAccessToken(['https://www.googleapis.com/auth/devstorage.full_control'])
    const response = await fetch(
      `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(path)}`,
      { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } }
    )
    if (!response.ok && response.status !== 404) {
      console.warn('[account/delete] storage', path, response.status)
    }
  } catch (error) {
    console.warn('[account/delete] storage', path, error)
  }
}

function orgNameOf(plain: Record<string, unknown>): string {
  return typeof plain.name === 'string' && plain.name.trim() ? plain.name.trim() : ''
}

function membersMap(plain: Record<string, unknown>): Record<string, string> {
  const raw = plain.members
  if (!raw || typeof raw !== 'object') return {}
  return Object.fromEntries(
    Object.entries(raw as Record<string, unknown>).map(([key, value]) => [key, String(value || '')])
  )
}

async function loadOrgSnapshot(
  session: AdminSession,
  orgId: string,
  uid: string
): Promise<OrgDeleteSnapshot | null> {
  const org = await adminGet(session, `organizations/${orgId}`)
  if (!org) return null
  const members = membersMap(org.plain)
  const memberFlags = []
  const seen = new Set<string>()
  for (const memberUid of Object.keys(members)) {
    seen.add(memberUid)
    const user = await adminGet(session, `users/${memberUid}`)
    memberFlags.push({
      uid: memberUid,
      flags: adminLikeFromUserFields(user?.plain || {}, members[memberUid]),
      profile: user?.plain || {},
    })
  }
  const creator = typeof org.plain.creatorUserId === 'string' ? org.plain.creatorUserId.trim() : ''
  for (const extra of [uid, creator]) {
    if (!extra || seen.has(extra)) continue
    seen.add(extra)
    const user = await adminGet(session, `users/${extra}`)
    memberFlags.push({
      uid: extra,
      flags: adminLikeFromUserFields(user?.plain || {}, members[extra] || ''),
      profile: user?.plain || {},
    })
  }
  // Everybody who joined by an invitation: their account names the company, its list does not name them. A ghost
  // operative has no login, so nobody could hand the company to them. A failed read stops the delete.
  const colleagues = (await adminQueryEqual(session, '', 'users', 'organizationId', orgId))
    .map((row) => ({ uid: idFromName(row.path), flags: adminLikeFromUserFields(row.plain), profile: row.plain }))
    .filter((row) => !seen.has(row.uid) && !isGhostUser(row.profile))
  return {
    orgId,
    orgName: orgNameOf(org.plain),
    creatorUserId: typeof org.plain.creatorUserId === 'string' ? org.plain.creatorUserId : '',
    members,
    memberFlags,
    colleagues,
    deletion: org.plain.deletion ?? null,
  }
}

async function discoverOrgIds(session: AdminSession, uid: string, userOrganizationId: string): Promise<string[]> {
  const memberships = await adminList(session, `users/${uid}/orgMemberships`)
  // A failed read stops the delete before anything is touched: a company it missed would keep the person's details.
  const asMember: string[] = []
  for (const role of ['admin', 'manager', 'operative'] as const) {
    const hits = await adminQueryEqual(session, '', 'organizations', memberFieldPath(uid), role)
    for (const row of hits) asMember.push(idFromName(row.path))
  }
  const created = await adminQueryEqual(session, '', 'organizations', 'creatorUserId', uid)
  return collectMembershipIds({
    membershipDocIds: memberships.map((row) => idFromName(row.path)),
    userOrganizationId,
    memberMapOrgIds: asMember,
    creatorOrgIds: created.map((row) => idFromName(row.path)),
  })
}

const emailClaimPath = (orgId: string, email: string) => `organizations/${orgId}/userEmails/${encodeURIComponent(email)}`

/** Who is deleted. `profile`: their users document as it was when this run began; the name is gone when it is tried again. */
type DeletedPerson = { id: string; formerUserIds?: string[]; profile?: Record<string, unknown> }

const companyAccount = (id: string, email: string, plain: Record<string, unknown>): CompanyAccount => {
  const { firstName, surname, lastName, name, displayName } = plain as CompanyAccount
  const passwordSet = typeof plain.passwordSet === 'boolean' ? plain.passwordSet : null
  return { id, email, firstName, surname, lastName, name, displayName, passwordSet, formerUserIds: parseFormerUserIds(plain) }
}

/** Everybody else of the company on this email, as stored now. */
async function othersOnEmail(session: AdminSession, orgId: string, personId: string, email: string): Promise<CompanyAccount[]> {
  const sharing = email ? (await adminQueryEqual(session, '', 'users', 'email', email)).filter((row) => idFromName(row.path) !== personId) : []
  if (sharing.length === 0) return []
  const org = (await adminGet(session, `organizations/${orgId}`))?.plain ?? {}
  const members = membersMap(org)
  return sharing
    .filter((row) => row.plain.organizationId === orgId || idFromName(row.path) in members || idFromName(row.path) === org.creatorUserId)
    .map((row) => companyAccount(idFromName(row.path), email, row.plain))
}

/**
 * Rulebook 1.186.0 §11 (P812): the company's claim on the email goes with the account, unless it names somebody else who
 * still has an account: two people of one company can have one email. An old id of the person that a colleague on the email
 * took over is the colleague's.
 */
async function deleteEmailClaim(session: AdminSession, orgId: string, person: DeletedPerson, email: string): Promise<void> {
  const path = emailClaimPath(orgId, email)
  const claimUserId = parseUserEmailClaim((await adminGet(session, path))?.plain)
  const byOldId = claimUserId && idKey(claimUserId) !== idKey(person.id) && emailClaimGoesWithPerson({ person, claimUserId })
  if (byOldId && accountIdKeys(await othersOnEmail(session, orgId, person.id, email)).has(idKey(claimUserId))) return
  if (!emailClaimGoesWithPerson({ person, claimUserId })) {
    const named = await adminGet(session, `users/${encodeURIComponent(claimUserId ?? '')}`)
    if (named && typeof named.plain.email === 'string' && named.plain.email.trim()) return
  }
  await adminDelete(session, path)
}

/** The person as `personRosterRowBelongs` asks for them, with everybody else of the company on their email. */
async function rosterRowOwner(session: AdminSession, orgId: string, person: DeletedPerson, email: string): Promise<PersonRosterRowOwner> {
  const owner = { ids: [person.id, ...(person.formerUserIds ?? [])], email }
  const others = await othersOnEmail(session, orgId, person.id, email)
  if (others.length === 0) return owner
  const accounts = [companyAccount(person.id, email, person.profile ?? {}), ...others]
  const names = parseMemberNameDocuments(
    await Promise.all(accounts.map(async ({ id }) => ({ id, data: (await adminGet(session, memberNamePath(orgId, id)))?.plain })))
  )
  return {
    ...owner,
    ownAccountDelete: true,
    accounts: accounts.map((account) => ({ ...account, companyName: memberNameFor(account, names) })),
    emailClaimUserId: parseUserEmailClaim((await adminGet(session, emailClaimPath(orgId, email)))?.plain),
  }
}

async function anonymiseRosterDocs(
  session: AdminSession,
  orgId: string,
  person: DeletedPerson,
  email: string
): Promise<void> {
  const uid = person.id
  const owner = await rosterRowOwner(session, orgId, person, email)
  const collections = ['operatives', 'managers'] as const
  for (const collectionId of collections) {
    const seen = new Set<string>()
    const candidates: RestDocument[] = []
    const byId = await adminGet(session, `organizations/${orgId}/${collectionId}/${uid}`)
    if (byId) candidates.push(byId)
    if (email) {
      for (const row of await adminQueryEqual(session, `organizations/${orgId}`, collectionId, 'email', email)) {
        if (personRosterRowBelongs({ id: idFromName(row.path), data: row.plain }, owner)) candidates.push(row)
      }
    }
    // An entry linked to the account is theirs whatever email it still has.
    for (const link of ['userId', 'linkedUserId']) {
      candidates.push(...(await adminQueryEqual(session, `organizations/${orgId}`, collectionId, link, uid)))
    }
    for (const row of candidates) {
      if (seen.has(row.path)) continue
      seen.add(row.path)
      const patch = changedAnonymisePatch(row.plain, rosterAnonymisePatch(row.plain))
      if (Object.keys(patch).length === 0) continue
      await adminPatch(session, row.path, patch, Object.keys(patch))
    }
  }
}

async function anonymiseUnsignedTimesheets(session: AdminSession, orgId: string, uid: string): Promise<void> {
  const rows = await adminQueryEqual(session, `organizations/${orgId}`, 'settings', 'userId', uid)
  for (const row of rows) {
    if (!idFromName(row.path).startsWith('timesheet_')) continue
    if (timesheetSnapshotShouldStay(row.plain)) continue
    const patch = changedAnonymisePatch(row.plain, unsignedTimesheetAnonymisePatch(row.plain))
    if (Object.keys(patch).length === 0) continue
    await adminPatch(session, row.path, patch, Object.keys(patch))
  }
}

async function anonymiseVariations(session: AdminSession, orgId: string, uid: string): Promise<void> {
  const rows = await adminQueryEqual(session, `organizations/${orgId}`, 'variations', 'createdByUid', uid)
  for (const row of rows) {
    if (!('createdByName' in row.plain)) continue
    if (row.plain.createdByName === DELETED_USER_DISPLAY_NAME) continue
    await adminPatch(session, row.path, { createdByName: DELETED_USER_DISPLAY_NAME }, ['createdByName'])
  }
}

async function deleteQueryMatches(
  session: AdminSession,
  parentPath: string,
  collectionId: string,
  field: string,
  value: string
): Promise<void> {
  const rows = await adminQueryEqual(session, parentPath, collectionId, field, value)
  await adminCommit(session, rows.map((row) => ({ delete: documentName(session, row.path) })))
}

/**
 * Rulebook 1.59.0 §11, §12: a person who deletes their own account keeps no name or email anywhere, but their past
 * bookings in each organisation they leave still read "Former: Deleted user" instead of "Unknown person": an
 * anonymised `deletedPeople` record (`formerPersonRecordFields` with `anonymised`), created once (never overwriting).
 * Best effort: a failure never stops the account delete.
 */
async function writeAnonymousFormerPerson(
  session: AdminSession,
  orgId: string,
  personId: string,
  deletedBy: string,
  formerUserIds: unknown = []
): Promise<void> {
  const former = Array.isArray(formerUserIds) ? formerUserIds.filter((id): id is string => typeof id === 'string') : []
  const record = formerPersonRecordFields({ person: { id: personId, formerUserIds: former }, deletedBy, anonymised: true })
  if (!record || !orgId) return
  try {
    await adminCreateNamed(session, `organizations/${orgId}/${DELETED_PEOPLE_COLLECTION}`, personId, {
      ...record.fields,
      deletedAt: new Date(),
    })
  } catch (error) {
    console.warn('[account/delete] former-person record skipped', orgId, error)
  }
}

async function leaveOrganisation(
  session: AdminSession,
  uid: string,
  email: string,
  snapshot: OrgDeleteSnapshot,
  profile: Record<string, unknown>
): Promise<void> {
  const { orgId } = snapshot
  const person = { id: uid, formerUserIds: parseFormerUserIds(profile), profile }
  await writeAnonymousFormerPerson(session, orgId, uid, uid, profile.formerUserIds)
  await anonymiseRosterDocs(session, orgId, person, email)
  await anonymiseUnsignedTimesheets(session, orgId, uid)
  await anonymiseVariations(session, orgId, uid)
  await deleteQueryMatches(session, `organizations/${orgId}`, 'notifications', 'userId', uid)
  if (email) await deleteEmailClaim(session, orgId, person, email)
  await adminDelete(session, `organizations/${orgId}/operativeProfiles/${uid}`)
  await adminDelete(session, `organizations/${orgId}/dashboardLayouts/${uid}`)
  // Rulebook 1.82.0 §11: the person's own name in this organisation goes with them; self-delete keeps no name (1.59.0).
  await adminDelete(session, `organizations/${orgId}/memberNames/${uid}`)
  // And this company's record of them (`memberDetails`): mobile number, photo, trade and leave settings.
  await adminDelete(session, `organizations/${orgId}/${MEMBER_DETAILS_COLLECTION}/${uid}`)
  await deleteStorageObject(`organizations/${orgId}/userProfiles/${uid}/profile.jpg`)
  if (snapshot.members[uid] != null) {
    await adminPatch(session, `organizations/${orgId}`, {}, [memberFieldPath(uid)])
  }
  const successor = pickCreatorSuccessor(uid, snapshot)
  if (successor) {
    await adminPatch(session, `organizations/${orgId}`, { creatorUserId: successor }, ['creatorUserId'])
  }
  await adminDelete(session, `users/${uid}/orgMemberships/${orgId}`)
}

async function deleteUnusedInvitations(
  session: AdminSession,
  uid: string,
  email: string
): Promise<string[]> {
  const rows = [
    ...(await adminQueryEqual(session, '', 'invitations', 'invitedBy', uid)),
    ...(email ? await adminQueryEqual(session, '', 'invitations', 'email', email) : []),
  ]
  const seen = new Set<string>()
  const orgIds: string[] = []
  for (const row of rows) {
    if (seen.has(row.path)) continue
    seen.add(row.path)
    if (!unusedInvitationShouldDelete(row.plain)) continue
    const inviteEmail = typeof row.plain.email === 'string' ? row.plain.email.trim().toLowerCase() : ''
    const orgId = typeof row.plain.organizationId === 'string' ? row.plain.organizationId.trim() : ''
    if (email && inviteEmail === email && orgId) orgIds.push(orgId)
    await adminDelete(session, row.path)
  }
  return orgIds
}

async function scrubInvitePlaceholder(
  session: AdminSession,
  placeholderId: string,
  email: string,
  orgId: string,
  profile: Record<string, unknown>
): Promise<void> {
  if (orgId) {
    await writeAnonymousFormerPerson(session, orgId, placeholderId, placeholderId)
    await anonymiseRosterDocs(session, orgId, { id: placeholderId, profile }, email)
    await anonymiseUnsignedTimesheets(session, orgId, placeholderId)
    await anonymiseVariations(session, orgId, placeholderId)
    await deleteQueryMatches(session, `organizations/${orgId}`, 'notifications', 'userId', placeholderId)
    await adminDelete(session, `organizations/${orgId}/memberNames/${placeholderId}`)
    await unlinkScrubbedOrg(session, placeholderId, email, orgId)
  }
  const user = await adminGet(session, `users/${placeholderId}`)
  if (user) {
    const patch = changedAnonymisePatch(user.plain, rosterAnonymisePatch(user.plain))
    if (Object.keys(patch).length > 0) await adminPatch(session, user.path, patch, Object.keys(patch))
  }
  try {
    await adminDelete(session, `users/${placeholderId}/private/taxIds`)
    await adminDelete(session, `users/${placeholderId}`)
  } catch (error) {
    console.warn('[account/delete] placeholder delete', placeholderId, error)
    const leftover = await adminGet(session, `users/${placeholderId}`)
    if (!leftover) return
    const patch = changedAnonymisePatch(leftover.plain, placeholderDeleteFallbackPatch(leftover.plain))
    if (Object.keys(patch).length > 0) await adminPatch(session, leftover.path, patch, Object.keys(patch))
  }
}

/** Unused invitations + passwordSet:false users/{uuid} that still hold this email. */
async function deleteUnusedInvitesAndPlaceholders(
  session: AdminSession,
  uid: string,
  email: string
): Promise<void> {
  const inviteOrgIds = await deleteUnusedInvitations(session, uid, email)
  if (!email) return
  const placeholders = await adminQueryEqual(session, '', 'users', 'email', email)
  const seenOrgs = new Set<string>()
  for (const row of placeholders) {
    const placeholderId = idFromName(row.path)
    if (
      !isUnusedInvitePlaceholder({
        userId: placeholderId,
        deletingUid: uid,
        email,
        userEmail: row.plain.email,
        passwordSet: row.plain.passwordSet,
      })
    ) {
      continue
    }
    const orgId = typeof row.plain.organizationId === 'string' ? row.plain.organizationId.trim() : ''
    if (orgId) seenOrgs.add(orgId)
    await scrubInvitePlaceholder(session, placeholderId, email, orgId, row.plain)
  }
  for (const orgId of inviteOrgIds) {
    if (!orgId || seenOrgs.has(orgId)) continue
    await deleteEmailClaim(session, orgId, { id: uid }, email)
  }
}

async function anonymiseProductFeedback(session: AdminSession, uid: string): Promise<void> {
  await deleteQueryMatches(session, '', 'productFeedbackVotes', 'userId', uid)
  const comments = await adminQueryEqual(session, '', 'productFeedbackComments', 'authorUserId', uid)
  for (const row of comments) {
    const patch = changedAnonymisePatch(row.plain, commentAnonymisePatch(row.plain))
    if (Object.keys(patch).length === 0) continue
    await adminPatch(session, row.path, patch, Object.keys(patch))
  }
  const ideas = await adminQueryEqual(session, '', 'productFeedback', 'authorUserId', uid)
  for (const row of ideas) {
    const patch = changedAnonymisePatch(row.plain, ideaAuthorAnonymisePatch(row.plain))
    if (Object.keys(patch).length === 0) continue
    await adminPatch(session, row.path, patch, Object.keys(patch))
  }
}

async function anonymiseProductEvents(session: AdminSession, uid: string): Promise<void> {
  let guard = 0
  while (guard < 20) {
    guard += 1
    const rows = await adminQueryEqual(session, '', 'productEvents', 'userId', uid, true)
    const pending = rows.filter((row) => row.plain.userId !== DELETED_PRODUCT_EVENT_USER_ID)
    if (pending.length === 0) return
    await adminCommitUpdates(
      session,
      pending.map((row) => ({
        path: row.path,
        plain: { userId: DELETED_PRODUCT_EVENT_USER_ID },
        fieldPaths: ['userId'],
      }))
    )
    if (rows.length < QUERY_PAGE) return
  }
}

async function writeAccountDeleteAudit(
  session: AdminSession,
  entry: { uid: string; orgIds: string[]; ip?: string }
): Promise<void> {
  const encoded = firestoreValue({
    action: 'accountDelete',
    actorUid: entry.uid,
    targetUserId: entry.uid,
    at: new Date(),
    reason: `self-serve account delete · orgs ${entry.orgIds.join(',') || 'none'}`,
    ip: entry.ip || '',
  }) as { mapValue?: { fields?: Record<string, unknown> } }
  const response = await fetch(`${session.root}/adminAuditLog`, {
    method: 'POST',
    headers: session.headers,
    body: JSON.stringify({ fields: encoded.mapValue?.fields || {} }),
  })
  if (!response.ok) console.warn('[account/delete] audit', await readError(response))
}

async function anonymiseRosterDocById(
  session: AdminSession,
  orgId: string,
  collectionId: 'operatives' | 'managers',
  uid: string
): Promise<void> {
  const row = await adminGet(session, `organizations/${orgId}/${collectionId}/${uid}`)
  if (!row) return
  const patch = changedAnonymisePatch(row.plain, rosterAnonymisePatch(row.plain))
  if (Object.keys(patch).length === 0) return
  await adminPatch(session, row.path, patch, Object.keys(patch))
}

/** Point deletes for one org. Does not list other people, bookings, qualifications, or events. */
async function unlinkScrubbedOrg(session: AdminSession, uid: string, email: string, orgId: string): Promise<void> {
  const org = await adminGet(session, `organizations/${orgId}`)
  const tasks: Promise<unknown>[] = [
    adminDelete(session, `organizations/${orgId}/operativeProfiles/${uid}`),
    adminDelete(session, `organizations/${orgId}/dashboardLayouts/${uid}`),
    adminDelete(session, `organizations/${orgId}/${MEMBER_DETAILS_COLLECTION}/${uid}`),
    adminDelete(session, `users/${uid}/orgMemberships/${orgId}`),
    anonymiseRosterDocById(session, orgId, 'operatives', uid),
    anonymiseRosterDocById(session, orgId, 'managers', uid),
    deleteStorageObject(`organizations/${orgId}/userProfiles/${uid}/profile.jpg`),
  ]
  if (email) tasks.push(deleteEmailClaim(session, orgId, { id: uid }, email))
  if (org && membersMap(org.plain)[uid] != null) {
    tasks.push(adminPatch(session, `organizations/${orgId}`, {}, [memberFieldPath(uid)]))
  }
  await Promise.all(tasks)
}

async function persistAccountDeleteJob(
  session: AdminSession,
  input: { uid: string; email: string; status: 'running' | 'completed'; existing: RestDocument | null }
): Promise<void> {
  const jobPath = `adminJobs/${input.uid}`
  const fields: Record<string, unknown> = {
    type: ACCOUNT_DELETE_JOB_TYPE,
    status: input.status,
    uid: input.uid,
    [ACCOUNT_DELETE_JOB_EMAIL_FIELD]: input.email,
    updatedAt: new Date(),
  }
  const fieldPaths = ['type', 'status', 'uid', ACCOUNT_DELETE_JOB_EMAIL_FIELD, 'updatedAt']
  if (input.status === 'completed') {
    fields.completedAt = new Date()
    fieldPaths.push('completedAt')
  }
  if (input.existing) {
    await adminPatch(session, jobPath, fields, fieldPaths)
    return
  }
  await adminCreateNamed(session, 'adminJobs', input.uid, { ...fields, createdAt: new Date() })
}

async function markAccountDeleteCompleted(session: AdminSession, uid: string, email: string): Promise<void> {
  const jobPath = `adminJobs/${uid}`
  const existing = await adminGet(session, jobPath)
  await persistAccountDeleteJob(session, { uid, email, status: 'completed', existing })
}

export async function readAccountDeleteJobEmail(uid: string): Promise<string> {
  const session = await datastoreSession()
  const job = await adminGet(session, `adminJobs/${uid}`)
  if (!job || job.plain.type !== ACCOUNT_DELETE_JOB_TYPE) return ''
  return resolveAccountDeleteEmail({ storedEmail: job.plain[ACCOUNT_DELETE_JOB_EMAIL_FIELD] })
}

async function finishAlreadyScrubbedAccount(
  session: AdminSession,
  input: { uid: string; email: string; ip?: string },
  user: RestDocument
): Promise<void> {
  const organizationId = typeof user.plain.organizationId === 'string' ? user.plain.organizationId : ''
  const orgIds = await discoverOrgIds(session, input.uid, organizationId)
  const job = await adminGet(session, `adminJobs/${input.uid}`)
  const email = resolveAccountDeleteEmail({
    authEmail: input.email,
    storedEmail: job?.plain.type === ACCOUNT_DELETE_JOB_TYPE ? job.plain[ACCOUNT_DELETE_JOB_EMAIL_FIELD] : '',
    profileEmail: user.plain.email,
  })
  for (const orgId of orgIds) {
    await unlinkScrubbedOrg(session, input.uid, email, orgId)
  }
  await deleteUnusedInvitesAndPlaceholders(session, input.uid, email)
  await adminDelete(session, `users/${input.uid}/private/taxIds`)
  await deleteQueryMatches(session, '', PASSKEY_COLLECTION, 'uid', input.uid)
  await adminDelete(session, `users/${input.uid}`)
  await markAccountDeleteCompleted(session, input.uid, email)
  await writeAccountDeleteAudit(session, { uid: input.uid, orgIds, ip: input.ip })
  await adminRevokeRefreshTokens(input.uid).catch(() => undefined)
  await adminDeleteAuthUser(input.uid)
}

/**
 * Rulebook 1.15.0 (§11, §20, `accountDeletionPath`): `handover` when the account is the super admin of an
 * organisation with other active members (hand super admin over first); otherwise the snapshots, with `paths` naming
 * the organisations deleted with the account (`delete_with_company`). Replaces the 409 `sole_admin` block.
 */
export async function evaluateAccountOrgs(
  uid: string,
  userOrganizationId?: string
): Promise<{ handover: AccountOrgPath } | { snapshots: OrgDeleteSnapshot[]; paths: AccountOrgPath[] }> {
  if (!firebaseAdminConfigured()) throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is not set on the server.')
  const session = await datastoreSession()
  const user = await adminGet(session, `users/${uid}`)
  const memberships = await adminList(session, `users/${uid}/orgMemberships`)
  if (user && retryFinishesWithoutOrgScan({ profile: user.plain, membershipCount: memberships.length })) {
    return { snapshots: [], paths: [] }
  }
  const fromDoc =
    userOrganizationId ||
    (typeof user?.plain.organizationId === 'string' ? user.plain.organizationId : '')
  const orgIds = await discoverOrgIds(session, uid, fromDoc)
  const snapshots: OrgDeleteSnapshot[] = []
  for (const orgId of orgIds) {
    const snapshot = await loadOrgSnapshot(session, orgId, uid)
    if (snapshot) snapshots.push(snapshot)
  }
  const paths = accountOrgPaths(uid, user?.plain || null, snapshots)
  const handover = paths.find((row) => row.path === 'handover_required')
  if (handover) return { handover }
  return { snapshots, paths }
}

export async function executeAccountDelete(input: {
  uid: string
  email: string
  snapshots: OrgDeleteSnapshot[]
  ip?: string
}): Promise<'completed' | 'already'> {
  if (!firebaseAdminConfigured()) throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is not set on the server.')
  const session = await datastoreSession()
  const jobPath = `adminJobs/${input.uid}`
  const existing = await adminGet(session, jobPath)
  const user = await adminGet(session, `users/${input.uid}`)
  const storedEmail =
    existing?.plain.type === ACCOUNT_DELETE_JOB_TYPE ? existing.plain[ACCOUNT_DELETE_JOB_EMAIL_FIELD] : ''
  const email = resolveAccountDeleteEmail({
    authEmail: input.email,
    storedEmail,
    profileEmail: user?.plain.email,
  })

  if (email) {
    const status = existing?.plain.status === 'completed' ? 'completed' : 'running'
    await persistAccountDeleteJob(session, { uid: input.uid, email, status, existing })
  }

  if (existing?.plain.status === 'completed' && existing.plain.type === ACCOUNT_DELETE_JOB_TYPE) {
    await deleteUnusedInvitesAndPlaceholders(session, input.uid, email)
    await deleteQueryMatches(session, '', PASSKEY_COLLECTION, 'uid', input.uid)
    await adminRevokeRefreshTokens(input.uid).catch(() => undefined)
    await adminDeleteAuthUser(input.uid)
    return 'already'
  }

  const memberships = await adminList(session, `users/${input.uid}/orgMemberships`)
  if (user && retryFinishesWithoutOrgScan({ profile: user.plain, membershipCount: memberships.length })) {
    await finishAlreadyScrubbedAccount(session, { uid: input.uid, email, ip: input.ip }, user)
    return 'already'
  }

  if (!existing && !email) {
    await adminCreateNamed(session, 'adminJobs', input.uid, {
      type: ACCOUNT_DELETE_JOB_TYPE,
      status: 'running',
      uid: input.uid,
      createdAt: new Date(),
      updatedAt: new Date(),
    })
  }

  if (user) {
    const patch = changedAnonymisePatch(user.plain, rosterAnonymisePatch(user.plain))
    if (Object.keys(patch).length > 0) await adminPatch(session, user.path, patch, Object.keys(patch))
  }

  for (const snapshot of input.snapshots) {
    await leaveOrganisation(session, input.uid, email, snapshot, user?.plain ?? {})
  }
  await deleteUnusedInvitesAndPlaceholders(session, input.uid, email)
  await anonymiseProductFeedback(session, input.uid)
  await deleteQueryMatches(session, '', 'productSessions', 'userId', input.uid)
  await anonymiseProductEvents(session, input.uid)
  await adminDelete(session, `users/${input.uid}/private/taxIds`)
  // Passkeys of this account (server-only collection): a deleted account keeps no way back in.
  await deleteQueryMatches(session, '', PASSKEY_COLLECTION, 'uid', input.uid)
  await adminDelete(session, `users/${input.uid}`)

  await persistAccountDeleteJob(session, {
    uid: input.uid,
    email,
    status: 'completed',
    existing: (await adminGet(session, jobPath)) || existing,
  })
  await writeAccountDeleteAudit(session, {
    uid: input.uid,
    orgIds: input.snapshots.map((row) => row.orgId),
    ip: input.ip,
  })
  await adminRevokeRefreshTokens(input.uid).catch(() => undefined)
  await adminDeleteAuthUser(input.uid)
  return 'completed'
}

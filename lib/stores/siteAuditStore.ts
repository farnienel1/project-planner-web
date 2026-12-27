'use client'

import { plainErrorMessage } from '@/lib/errors/plainError'
import { useMemo } from 'react'
import { create } from 'zustand'
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  Timestamp,
  where,
  type Unsubscribe,
} from 'firebase/firestore'
import { isRetryableAuthLoadError } from '@/lib/auth/authBoot'
import { isTimeoutError, withTimeout } from '@/lib/client/withTimeout'
import { db } from '@/lib/firebase/config'
import { getFirebaseAuth } from '@/lib/firebase/ensureFirebase'
import { subscribeOrgCollectionLoaded } from '@/lib/firebase/subscribeOrgCollection'
import { liveResultStillCurrent } from '@/lib/firebase/liveResult'
import { readOrganizationDocument } from '@/lib/firebase/orgDocumentCache'
import { UserRole, type SiteAudit, type SiteAuditItem, type User } from '@/types'
import { parseOrgUser } from '@/lib/firebase/parseUser'
import { aliasIdsForRoster, dedupeUsersByEmail } from '@/lib/staff/userRosterUtils'
import {
  failedReadConfirmsMissing,
  mergeRetainedRoster,
  retainScopedRows,
  rosterParseRecord,
  rosterWithoutUser,
} from '@/lib/staff/rosterRetain'
import { rosterDocumentsAfter } from '@/lib/staff/rosterDocuments'
import { isMetadataOnlySnapshot } from '@/lib/firebase/orgCollectionMerge'
import {
  catalogueRowNeedsRead,
  explicitAccountIds,
  rosterLoadFailure,
  shouldRetryRosterLoad,
} from '@/lib/staff/rosterWaves'
import {
  isOrgLoadInFlight,
  optionsForUnappliedOrg,
  forgetOrgLoad,
  OrgLoadNotCached,
  runOrgLoad,
  invalidateOrgLoad,
  shouldSkipOrgLoad,
} from '@/lib/stores/orgLoadCache'
import { newUuid } from '@/lib/firebase/firestoreUtils'
import { documentOrganizationId, mergeStoredRows, organizationIdsMatch, parseSiteAuditDocument, parseUserEmailClaim, siteAuditEditFields, siteAuditListOrder, siteAuditWriteFields, type SiteAuditEdit, type SiteAuditEditPhotoItem, type PayViewer } from '@/lib/canonical'
import { documentAfterWrite, savePartialDocument } from '@/lib/firebase/partialWrite'
import { dateFromDayKeyInZone } from '@/lib/orgTime/zoneTime'
import { inboxActorUserId } from '@/lib/firebase/notifyInbox'
import { organizationZoneOr } from '@/lib/orgTime/activeOrganizationZone'
import { homeOf, isOfAnotherCompany, withTypeAsStored } from '@/lib/pay/organizationPayUser'
import { followViewer, rerunWhenViewerArrives } from '@/lib/pay/rosterViewerWait'
import { companyListNeedsRoster, companyMemberList, type CompanyMemberList } from '@/lib/staff/rosterLevel'
import { isPermissionDenied } from '@/lib/people/formerPeople'
import { holdEmailClaimsHere, holdStaffHere, readMembershipHere, watchMembershipHere, withLevelHere, withStatusHere } from '@/lib/staff/statusHere'
import { withDetailsHere } from '@/lib/staff/memberDetailsHere'
import { useOrganizationDocumentStore } from '@/lib/stores/organizationDocumentStore'
import {
  forgetPayProfiles,
  notePayRosterLoadFailed,
  notePayRosterOverlaid,
  onPayProfileCacheChange,
  overlayListedUserPay,
  overlayRosterPay,
  payProfileCacheVersion,
  refreshPayProfiles,
  refreshPayProfilesForNewPeople,
  refreshPayProfilesForViewer,
} from '@/lib/pay/payProfileOverlay'

/** `siteAudits/{id}` through the rulebook reader `parseSiteAuditDocument` (rulebook 1.8.0). */
function mapSiteAudit(docId: string, data: Record<string, unknown>): SiteAudit | null {
  const parsed = parseSiteAuditDocument(docId, data, { timeZone: organizationZoneOr() })
  if (!parsed) return null
  const createdAt = parsed.createdAtMs != null ? new Date(parsed.createdAtMs) : new Date()
  return {
    id: parsed.id,
    projectId: parsed.projectId,
    projectJobNumber: parsed.projectJobNumber,
    projectName: parsed.projectName,
    type: parsed.type,
    customTitle: parsed.customTitle || undefined,
    authorName: parsed.authorName,
    date: parsed.dateMs != null ? new Date(parsed.dateMs) : createdAt,
    createdByUserId: parsed.createdByUserId,
    visibleToOperatives: parsed.visibleToOperatives,
    items: parsed.items.map((item) => ({
      id: item.id,
      title: item.title,
      location: item.location,
      assignee: item.assignee,
      comments: item.comments,
      annotations: item.annotations || undefined,
      imageURL: item.imageURL ?? undefined,
      imageCapturedAt: item.imageCapturedAtMs != null ? new Date(item.imageCapturedAtMs) : undefined,
      createdAt: item.createdAtMs != null ? new Date(item.createdAtMs) : createdAt,
    })),
    createdAt,
  }
}

export type SaveSiteAuditInput = {
  id?: string
  projectId: string
  projectJobNumber: string
  projectName: string
  type: string
  customTitle?: string
  authorName: string
  date: Date
  /** When it was submitted; its photos may have been uploading since. Now when left out. */
  createdAt?: Date
  createdByUserId: string
  visibleToOperatives: boolean
  items: (Omit<SiteAuditItem, 'id' | 'createdAt'> & { id?: string; createdAt?: Date })[]
}

interface SiteAuditState {
  audits: SiteAudit[]
  loading: boolean
  error: string | null
  loadAudits: (organizationId: string) => Promise<void>
  saveAudit: (organizationId: string, input: SaveSiteAuditInput) => Promise<string>
  /**
   * A change to a saved audit (`siteAuditEditFields`): only what was changed since it was opened; nothing changed writes
   * nothing. With `itemsOpened` and `itemsNow` items and photos are changed too; the answer is the ids of the items this
   * person changed that somebody else took off meanwhile.
   */
  editAudit: (
    organizationId: string,
    auditId: string,
    change: { opened: SiteAuditEdit; next: SiteAuditEdit; user: User; itemsOpened?: SiteAuditEditPhotoItem[]; itemsNow?: SiteAuditEditPhotoItem[] }
  ) => Promise<string[]>
}

let siteAuditOrgId = ''

/** The order of every list and picker of a job's audits (`siteAuditListOrder`, rulebook §29): they take it from here. */
function inListOrder(audits: readonly SiteAudit[]): SiteAudit[] {
  const rows = audits.map((audit) => ({ audit, id: audit.id, dateMs: audit.date.getTime(), createdAtMs: audit.createdAt.getTime() }))
  return siteAuditListOrder(rows, organizationZoneOr()).map((row) => row.audit)
}

/** An item of a changed audit with its times as they are stored. */
function itemWithStoredTimes(item: SiteAuditEditPhotoItem): SiteAuditEditPhotoItem {
  const stored = (value: unknown) => (value instanceof Date ? Timestamp.fromDate(value) : value)
  return { ...item, imageCapturedAt: stored(item.imageCapturedAt), createdAt: stored(item.createdAt) }
}

/** A change to a saved audit that is not written, in words for the person who made it. */
export class SiteAuditEditRefused extends Error {}

export const useSiteAuditStore = create<SiteAuditState>((set, get) => ({
  audits: [],
  loading: false,
  error: null,

  saveAudit: async (organizationId, input) => {
    const auditId = input.id || newUuid()
    const now = new Date()
    const ref = doc(db, 'organizations', organizationId, 'siteAudits', auditId)
    // Rulebook 1.8.0 §1: a partial update (`siteAuditWriteFields`): `createdAt` and the author are never rewritten,
    // and each item is laid over its stored row (`mergeStoredRows`) so iOS-only item fields (`imageCapturedAt`) stay.
    const stored = await getDoc(ref)
    const storedItems = stored.exists() ? (stored.data() as Record<string, unknown>).items : []
    const items = mergeStoredRows(
      storedItems,
      input.items.map((item) => ({
        id: item.id || newUuid(),
        title: item.title,
        location: item.location,
        assignee: item.assignee,
        comments: item.comments,
        annotations: item.annotations || '',
        imageURL: item.imageURL || null,
        // The photo's taken time, the field iOS writes (`imageCapturedAt`); a null leaves a stored one alone.
        imageCapturedAt: item.imageCapturedAt ? Timestamp.fromDate(item.imageCapturedAt) : null,
        createdAt: Timestamp.fromDate(item.createdAt || now),
      }))
    )
    const payload = {
      id: auditId,
      organizationId,
      projectId: input.projectId,
      projectJobNumber: input.projectJobNumber,
      projectName: input.projectName,
      type: input.type,
      customTitle: input.customTitle?.trim() || '',
      authorName: input.authorName,
      date: Timestamp.fromDate(input.date),
      createdAt: Timestamp.fromDate(input.createdAt ?? now),
      createdByUserId: input.createdByUserId,
      visibleToOperatives: input.visibleToOperatives,
      items,
    }
    await savePartialDocument(ref, payload, siteAuditWriteFields, { userId: inboxActorUserId() || input.createdByUserId })
    const storedCreatedAt = stored.exists() ? (stored.data() as Record<string, unknown>).createdAt : undefined
    const mapped = mapSiteAudit(auditId, { ...payload, createdAt: storedCreatedAt ?? payload.createdAt })
    // Another company opened while the photos uploaded: the audit is saved, and stays out of that company's list.
    if (mapped && liveResultStillCurrent(organizationId)) {
      set({ audits: inListOrder([mapped, ...get().audits.filter((a) => a.id !== auditId)]) })
    }
    return auditId
  },

  editAudit: async (organizationId, auditId, { itemsOpened, itemsNow, ...change }) => {
    const { user } = change
    const zone = organizationZoneOr()
    const input = { ...change, auditId, itemsOpened: itemsOpened?.map(itemWithStoredTimes), itemsNow: itemsNow?.map(itemWithStoredTimes) }
    const asked = siteAuditEditFields({ ...input, stored: {} })
    if (Object.keys(asked.fields).length === 0 && !asked.dateKey) return []
    const ref = doc(db, 'organizations', organizationId, 'siteAudits', auditId)
    let after: Record<string, unknown> | null = null
    let dropped: string[] = []
    await savePartialDocument(
      ref,
      {},
      (before) => {
        const { fields, dateKey, droppedItemIds, error } = siteAuditEditFields({ ...input, stored: before ?? {} })
        if (error) throw new SiteAuditEditRefused(error)
        dropped = droppedItemIds ?? []
        // The day is stored as a new audit's is (`sendSiteAudit`): midnight of that day in the company's time zone.
        const write = siteAuditWriteFields(before, dateKey ? { ...fields, date: Timestamp.fromDate(dateFromDayKeyInZone(dateKey, zone)) } : fields)
        after = documentAfterWrite(before, write)
        return write
      },
      // An audit deleted elsewhere is refused, never made again; one read and write, so a colleague's change stays.
      { userId: inboxActorUserId() || user.id, missing: 'refuse', atomic: true }
    )
    const mapped = after ? mapSiteAudit(auditId, after) : null
    if (mapped && liveResultStillCurrent(organizationId)) {
      set({ audits: inListOrder(get().audits.map((audit) => (audit.id === auditId ? mapped : audit))) })
    }
    return dropped
  },

  loadAudits: async (organizationId) => {
    if (!organizationId) return
    if (siteAuditOrgId !== organizationId || get().audits.length === 0) set({ loading: true, error: null })
    else set({ error: null })
    try {
      // Rulebook 1.9.0 §1 (`LIVE_COLLECTIONS`): a live listener; the load resolves on its first snapshot.
      await subscribeOrgCollectionLoaded('siteAuditStore:audits', organizationId, 'siteAudits', (docs, meta) => {
        if (!liveResultStillCurrent(organizationId)) return
        const mapped = docs
          .map((entry) => mapSiteAudit(entry.id, entry.data))
          .filter((item): item is SiteAudit => item !== null)
        const previous = siteAuditOrgId === organizationId ? get().audits : []
        const audits = inListOrder(retainScopedRows(`siteAudits:${organizationId}`, previous, mapped, meta))
        siteAuditOrgId = organizationId
        set({ audits, loading: false })
      })
      set({ loading: false })
    } catch (error: unknown) {
      set({ error: plainErrorMessage(error, 'Failed to load site audits'), loading: false })
      throw error
    }
  },
}))

function mapOrgUser(docId: string, data: Record<string, unknown>): User | null {
  return parseOrgUser(docId, data)
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function userForThisOrganisation(id: string, data: Record<string, unknown>, organizationId: string, allowNamedOrg = false): User | null {
  // Rulebook 1.26.0 §8: pay is read pay profile first (`overlayPayProfile`), the users document second.
  const prepared = rosterParseRecord(overlayRosterPay(organizationId, id, data), organizationId, { allowNamedOrg })
  if (!prepared) return null
  const user = mapOrgUser(id, prepared)
  // 1.197.0 (P950): the open company is filled in above, so an account that names none says so itself.
  if (user && !documentOrganizationId(data.organizationId)) user.accountNamesNoCompany = true
  if (!user || !isOfAnotherCompany(organizationId, user)) return user
  // 1.191.0: active here, never whether they are in their own company. And this company's details, none of the account's.
  return withDetailsHere(withStatusHere(withTypeAsStored(organizationId, user, prepared), organizationId), organizationId)
}

async function fetchOrganisationRoster(
  organizationId: string,
  options?: { finalAttempt?: boolean }
): Promise<{
  users: User[]
  complete: boolean
  presentIds: Set<string>
  presentEmails: Set<string>
  /** `userEmails` document ids after a successful read. Null when that read failed. */
  claimedEmails: string[] | null
  /** People the `users where organizationId ==` query did not return (members of another current company). */
  fallbackIds: string[]
  /** Members whose account the security rules hide from the signed-in person. */
  hiddenIds: string[]
  memberList: CompanyMemberList
}> {
  const collected: User[] = []
  const queriedIds = new Set<string>()
  const presentIds = new Set<string>()
  const presentEmails = new Set<string>()
  let complete = true
  let firstFailure: unknown = null
  let listedMemberCount = 0
  const noteFailure = (reason: unknown) => {
    complete = false
    if (firstFailure == null) firstFailure = reason
  }

  const remember = (user: User | null) => {
    if (!user) return
    const withOrg = user.organizationId ? user : { ...user, organizationId }
    const email = withOrg.email.trim().toLowerCase()
    if (collected.some((row) => row.id === withOrg.id)) {
      presentIds.add(withOrg.id)
      if (email) presentEmails.add(email)
      return
    }
    collected.push(withOrg)
    presentIds.add(withOrg.id)
    if (email) presentEmails.add(email)
  }

  const loadUserDocument = async (id: string, allowNamedOrg = false): Promise<User | null> => {
    if (!id) return null
    try {
      const [snap, membership] = await Promise.all([
        getDoc(doc(db, 'users', id)),
        readMembershipHere(organizationId, id),
      ])
      if (!snap.exists()) return null
      const data = snap.data() as Record<string, unknown>
      const membershipStatus = membership?.status
      const status =
        membershipStatus === 'pending'
          ? 'pending'
          : membershipStatus === 'active'
            ? 'active'
            : data.status
      const user = userForThisOrganisation(
        snap.id,
        status ? { ...data, status } : data,
        organizationId,
        allowNamedOrg
      )
      return user && withLevelHere(user, data, organizationId, memberList)
    } catch {
      return null
    }
  }

  // Rulebook 1.23.1 §11 (owner 3A): a `managers` row only finds the person's users document; it never sets
  // `manager: true` on it. Which list a person is on is their level (`rosterListFor`), the same on iOS.
  const noteUser = (user: User | null, _kind?: 'manager') => {
    if (!user) return
    remember(user)
  }

  const userIdForEmail = async (email: string): Promise<string> => {
    const needle = email.trim().toLowerCase()
    if (!needle) return ''
    try {
      const pointer = await getDoc(doc(db, 'organizations', organizationId, 'userEmails', needle))
      const userId = parseUserEmailClaim(pointer.data())
      if (userId) return userId
    } catch {
      /* The users query below still runs. */
    }
    const variants = email.trim() === needle ? [needle] : [needle, email.trim()]
    for (const variant of variants) {
      try {
        const snapshot = await getDocs(query(collection(db, 'users'), where('email', '==', variant), limit(5)))
        for (const entry of snapshot.docs) {
          const user = userForThisOrganisation(entry.id, entry.data() as Record<string, unknown>, organizationId, true)
          if (user) return user.id
        }
      } catch {
        /* Try the next spelling. */
      }
    }
    return ''
  }

  const cachedUser = (id: string): User | undefined => collected.find((row) => row.id === id)

  const cachedUserByEmail = (email: string): User | undefined => {
    const needle = email.trim().toLowerCase()
    if (!needle) return undefined
    return collected.find((row) => row.email.trim().toLowerCase() === needle)
  }

  /**
   * A project open used to read every manager document and then read that
   * person's user document again, even when the organisation query had already
   * returned them. Use the rows already in memory first.
   */
  const resolveRosterLink = async (entryId: string, data: Record<string, unknown>): Promise<User | null> => {
    const email = text(data.email)
    const explicitIds = [text(data.userId), text(data.userID), text(data.uid), text(data.linkedUserId)].filter(
      (id, index, all) => id !== '' && all.indexOf(id) === index
    )
    const cachedExplicit = explicitIds.map((id) => cachedUser(id)).find((row): row is User => Boolean(row))
    if (cachedExplicit) return cachedExplicit
    const cachedEmail = cachedUserByEmail(email)
    if (explicitIds.length === 0 && cachedEmail) return cachedEmail

    const linkedIds = [...explicitIds, entryId].filter((id, index, all) => id !== '' && all.indexOf(id) === index)
    for (const id of linkedIds) {
      const cached = cachedUser(id)
      if (cached) return cached
      const user = await loadUserDocument(id, true)
      if (user) return user
    }
    if (cachedEmail) return cachedEmail
    const userId = await userIdForEmail(email)
    if (!userId) return null
    return cachedUser(userId) || loadUserDocument(userId, true)
  }

  const readTogether = async <T>(
    items: readonly T[],
    read: (item: T, index: number) => Promise<void>
  ): Promise<void> => {
    let cursor = 0
    const workers = Array.from({ length: Math.min(8, items.length) }, async () => {
      while (cursor < items.length) {
        const index = cursor
        cursor += 1
        await read(items[index], index)
      }
    })
    await Promise.all(workers)
  }

  // Wave 1: every source that does not depend on another read, all at once.
  // This used to be a chain of a dozen round trips (three users queries, the
  // organisation document, each member, userEmails, operatives, managers, then
  // a per-person lookup), so the roster — and every page that waits for it —
  // took seconds on a cold session.
  type CatalogueEntry = { id: string; data: Record<string, unknown>; kind?: 'manager' }
  const [usersResult, orgResult, emailsResult, operativesResult, managersResult] = await Promise.allSettled([
    getDocs(query(collection(db, 'users'), where('organizationId', '==', organizationId))),
    readOrganizationDocument(db, organizationId),
    getDocs(collection(db, 'organizations', organizationId, 'userEmails')),
    getDocs(collection(db, 'organizations', organizationId, 'operatives')),
    getDocs(collection(db, 'organizations', organizationId, 'managers')),
  ])

  // The first read after sign-in can be refused before Firestore holds the ID
  // token. Hand that failure back so runOrgLoad retries the whole load instead
  // of caching a roster built only from the fallbacks (or nothing at all).
  if (
    shouldRetryRosterLoad({
      usersQueryFailure: usersResult.status === 'rejected' ? usersResult.reason : null,
      finalAttempt: options?.finalAttempt === true,
    })
  ) {
    throw usersResult.status === 'rejected' ? usersResult.reason : new Error('Failed to load users')
  }

  if (usersResult.status === 'fulfilled') {
    for (const entry of usersResult.value.docs) {
      queriedIds.add(entry.id)
      remember(userForThisOrganisation(entry.id, entry.data() as Record<string, unknown>, organizationId, true))
    }
  } else {
    noteFailure(usersResult.reason)
  }

  const memberIds: string[] = []
  const memberList = companyMemberList(organizationId, orgResult.status === 'fulfilled' ? orgResult.value.data() : null)
  if (orgResult.status === 'fulfilled') {
    // Rulebook 1.11.0 `rosterMembersForOrganization`: the anchored people are the members keys and the creator.
    const listedIds = [...Object.keys(memberList.members), memberList.creatorUserId].filter((id, index, all) => Boolean(id) && all.indexOf(id) === index)
    listedMemberCount = listedIds.length
    for (const id of listedIds) {
      if (!presentIds.has(id)) memberIds.push(id)
    }
  } else {
    noteFailure(orgResult.reason)
  }

  const emailUserIds: string[] = []
  let claimedEmails: string[] | null = null
  const claims: Record<string, string> = {}
  if (emailsResult.status === 'fulfilled') {
    claimedEmails = []
    for (const entry of emailsResult.value.docs) {
      const claim = entry.id.trim().toLowerCase()
      if (claim) claimedEmails.push(claim)
      const userId = parseUserEmailClaim(entry.data())
      if (claim && userId) claims[claim] = userId
      if (userId && !presentIds.has(userId) && !memberIds.includes(userId) && !emailUserIds.includes(userId)) {
        emailUserIds.push(userId)
      }
    }
  } else {
    noteFailure(emailsResult.reason)
  }

  const catalogue: CatalogueEntry[] = []
  if (operativesResult.status === 'fulfilled') {
    for (const entry of operativesResult.value.docs) {
      catalogue.push({ id: entry.id, data: entry.data() as Record<string, unknown> })
    }
  } else {
    noteFailure(operativesResult.reason)
  }
  if (managersResult.status === 'fulfilled') {
    for (const entry of managersResult.value.docs) {
      catalogue.push({ id: entry.id, data: entry.data() as Record<string, unknown>, kind: 'manager' })
    }
  } else {
    noteFailure(managersResult.reason)
  }
  if (operativesResult.status === 'fulfilled' || managersResult.status === 'fulfilled') {
    const users = usersResult.status === 'fulfilled' ? usersResult.value.docs.map((entry) => ({ id: entry.id, data: entry.data() as Record<string, unknown> })) : []
    holdStaffHere({ organizationId, rows: catalogue, users, emailClaims: claimedEmails && claims })
  }

  // Wave 2: only the people wave 1 did not already return.
  const memberRows: Array<User | null | 'failed'> = new Array(memberIds.length)
  let memberReadFailure: unknown = null
  const hiddenIds: string[] = []
  const emailUsers: Array<User | null> = new Array(emailUserIds.length)
  await Promise.all([
    readTogether(memberIds, async (id, index) => {
      try {
        const [snap] = await Promise.all([getDoc(doc(db, 'users', id)), readMembershipHere(organizationId, id)])
        if (!snap.exists()) {
          memberRows[index] = null
          return
        }
        const data = snap.data() as Record<string, unknown>
        const row = userForThisOrganisation(snap.id, data, organizationId, true)
        // The document as stored: an account that names no company has its level from this company's list too.
        memberRows[index] = row ? withDetailsHere(withLevelHere(row, data, organizationId, memberList), organizationId) : row
      } catch (error) {
        // Refused is an answer, not a failed read: the security rules let a person who works here beside their own
        // company read the people of those two companies only, never somebody whose own company is a third one. The
        // list is finished without that account (as on the iPhone), or every page that waits for it waits for ever;
        // the account is remembered as hidden (`rosterKnowsEverybody`).
        if (isPermissionDenied(error)) {
          hiddenIds.push(id)
          memberRows[index] = null
          return
        }
        if (memberReadFailure == null) memberReadFailure = error
        memberRows[index] = 'failed'
      }
    }),
    readTogether(emailUserIds, async (userId, index) => {
      emailUsers[index] = await loadUserDocument(userId, true)
    }),
  ])
  for (const row of memberRows) {
    if (row === 'failed') {
      noteFailure(memberReadFailure ?? new Error('A member document could not be read'))
      continue
    }
    noteUser(row)
  }
  for (const user of emailUsers) noteUser(user)

  // Catalogue rows (operatives / managers) link to an account by id or email.
  // When every source above answered, an entry that names no account id and
  // matches nobody has no account, so there is nothing more to read for it.
  // An entry that does name an account id is still read: that person's user
  // document can name another organisation (it records the company they last
  // opened), and they may be on neither the members map nor userEmails.
  // An incomplete wave falls back to the full per-entry lookup.
  const catalogueLink = (entry: CatalogueEntry): User | null => {
    for (const id of [...explicitAccountIds(entry.data), entry.id]) {
      const cached = id ? cachedUser(id) : undefined
      if (cached) return cached
    }
    return cachedUserByEmail(text(entry.data.email)) ?? null
  }
  const explicitOnly = async (entry: CatalogueEntry): Promise<User | null> => {
    for (const id of explicitAccountIds(entry.data)) {
      const user = cachedUser(id) ?? (await loadUserDocument(id, true))
      if (user) return user
    }
    return null
  }
  const unresolved: CatalogueEntry[] = []
  for (const entry of catalogue) {
    const linked = catalogueLink(entry)
    if (linked) noteUser(linked, entry.kind)
    else if (catalogueRowNeedsRead({ complete, data: entry.data })) unresolved.push(entry)
  }
  if (unresolved.length > 0) {
    const lateUsers: Array<User | null> = new Array(unresolved.length)
    await readTogether(unresolved, async (entry, index) => {
      lateUsers[index] = complete ? await explicitOnly(entry) : await resolveRosterLink(entry.id, entry.data)
    })
    unresolved.forEach((entry, index) => noteUser(lateUsers[index], entry.kind))
  }

  // A denied or empty read is not an empty company when this organisation has
  // members. The failure is retryable so the first open of Manage users loads
  // again once auth is ready. Profiles that share an email are all kept; the
  // store maps the duplicates with aliasIdsForRoster.
  const failure = rosterLoadFailure({ collectedCount: collected.length, complete, firstFailure, listedMemberCount })
  if (failure) throw failure
  return {
    users: collected,
    complete,
    presentIds,
    presentEmails,
    claimedEmails,
    fallbackIds: collected.map((user) => user.id).filter((id) => !queriedIds.has(id)),
    hiddenIds,
    memberList,
  }
}

/** Users documents this browser session deleted (Manage Users → Delete), so a refused read of them counts as gone. */
const deletedUserIdsThisSession = new Set<string>()

async function confirmMissingUserDocuments(
  previous: User[],
  presentIds: Set<string>,
  presentEmails: Set<string>
): Promise<Set<string>> {
  const missing = previous.filter((user) => {
    if (presentIds.has(user.id)) return false
    const email = user.email.trim().toLowerCase()
    if (email && presentEmails.has(email)) return false
    return true
  })
  const confirmed = new Set<string>()
  await Promise.all(
    missing.map(async (user) => {
      try {
        const snap = await getDoc(doc(db, 'users', user.id))
        if (!snap.exists()) confirmed.add(user.id)
      } catch {
        // Not confirmed gone — keep them on the roster, unless this session deleted them itself.
        if (failedReadConfirmsMissing(user.id, deletedUserIdsThisSession)) confirmed.add(user.id)
      }
    })
  )
  return confirmed
}

// ─── Live roster ────────────────────────────────────────────────────────────
// The full roster load above stays the source of who is on the list (members map, userEmails,
// catalogue links, the canonical fold downstream). After it lands, listeners keep the rows live:
// the `users where organizationId ==` query, one document listener per person that query does
// not return (the per-member fallback reads), and `userEmails`. A change to a listed person is
// applied in place; anything that can change who is listed (a removed document, a new email
// claim) schedules one forced reload of the full roster.
let liveRosterOrgId = ''
/** The company's own list as the last full load read it, for a live row that arrives before the company's document. */
let liveRosterMemberList: CompanyMemberList | null = null
let liveRosterUnsubs: Unsubscribe[] = []
let liveFallbackKey = ''
/**
 * Rulebook 1.38.0 §27 (the data check): the users document ids the live `organizationId ==` query currently returns
 * on this device, kept from its document changes. Null until its first snapshot; false when the server refused it.
 */
let liveRosterQueryIds: Set<string> | null = null
let liveRosterQueryLive = false
/** A server (not cache) snapshot of the roster query has arrived; the last snapshot carried unconfirmed writes. */
let liveRosterServerSnapshot = false
let liveRosterPendingWrites = false
let liveReloadTimer: ReturnType<typeof setTimeout> | null = null
const LIVE_FALLBACK_LIMIT = 60

function stopLiveRoster(): void {
  for (const unsub of liveRosterUnsubs) unsub()
  liveRosterUnsubs = []
  liveRosterOrgId = ''
  liveFallbackKey = ''
  liveRosterQueryIds = null
  liveRosterQueryLive = false
  liveRosterServerSnapshot = false
  liveRosterPendingWrites = false
  if (liveReloadTimer) clearTimeout(liveReloadTimer)
  liveReloadTimer = null
}

/** Rulebook 1.38.0 §27: the roster listener's held ids for the data check, or null when it is not listening. */
export function liveRosterParitySource(
  organizationId: string
): { heldIds: string[]; live: boolean; serverSnapshot: boolean; pendingWrites: boolean } | null {
  if (!organizationId || liveRosterOrgId !== organizationId || !liveRosterQueryIds) return null
  return {
    heldIds: [...liveRosterQueryIds],
    live: liveRosterQueryLive,
    serverSnapshot: liveRosterServerSnapshot || !liveRosterQueryLive,
    pendingWrites: liveRosterPendingWrites,
  }
}

/** Rulebook 1.38.0 §27 self-heal: start the roster listener again and reload the roster from the server. */
export async function reattachLiveRoster(organizationId: string): Promise<boolean> {
  if (!organizationId || liveRosterOrgId !== organizationId) return false
  const fallback = liveFallbackKey ? liveFallbackKey.split('|') : []
  stopLiveRoster()
  startLiveRoster(organizationId, fallback)
  await useOrgUserStore.getState().loadUsers(organizationId, { force: true }).catch(() => undefined)
  return true
}

function scheduleLiveRosterReload(organizationId: string): void {
  if (liveReloadTimer) clearTimeout(liveReloadTimer)
  liveReloadTimer = setTimeout(() => {
    liveReloadTimer = null
    if (liveRosterOrgId !== organizationId) return
    void useOrgUserStore.getState().loadUsers(organizationId, { force: true }).catch(() => undefined)
  }, 1500)
}

function sortRoster(users: User[]): User[] {
  return [...users].sort((a, b) => {
    if (a.isSuperAdmin !== b.isSuperAdmin) return a.isSuperAdmin ? -1 : 1
    return a.email.localeCompare(b.email)
  })
}

/**
 * Rulebook 1.30.3 §11: every users document of the roster, NOT folded by email. `users` keeps one document per email
 * (`rosterPeople`, admin first), so a stale admin copy can stand in for a live manager; the job-manager picker
 * (`jobManagerCandidates`) and Change user type (`accountTypeChangeWrites`, every same-email document) need them all.
 */
function upsertRosterDocuments(organizationId: string, rows: readonly User[], replace = false): void {
  const state = useOrgUserStore.getState()
  const current = state.rosterDocumentsOrgId === organizationId ? state.rosterDocuments : []
  useOrgUserStore.setState({ rosterDocuments: rosterDocumentsAfter(current, rows, replace), rosterDocumentsOrgId: organizationId })
}

function applyLiveRosterRows(organizationId: string, rows: User[]): void {
  if (rows.length === 0 || listedRosterOrgId !== organizationId || liveRosterOrgId !== organizationId) return
  upsertRosterDocuments(organizationId, rows)
  const state = useOrgUserStore.getState()
  const users = [...state.users]
  let changed = false
  for (const incoming of rows) {
    const row = incoming
    const index = users.findIndex((existing) => existing.id === row.id)
    if (index < 0) {
      users.push(row)
      changed = true
      continue
    }
    if (JSON.stringify(users[index]) !== JSON.stringify(row)) {
      users[index] = row
      changed = true
    }
  }
  if (!changed) return
  // 1.14.0: the full load keeps one profile per email (`dedupeUsersByEmail`, the rulebook's `rosterPeople` fold). The
  // listener's first snapshot (and any edit to the other document, e.g. `accountTypeChangeWrites` updating every
  // same-email users doc) used to push the folded-away document back, so pickers listed the person twice.
  const sorted = sortRoster(dedupeUsersByEmail(users))
  writeStoredRoster(organizationId, sorted)
  useOrgUserStore.setState({
    users: sorted,
    userIdAliases: { ...state.userIdAliases, ...aliasIdsForRoster(users) },
  })
  // Re-review #342 item 2: a person the last pay read did not plan for (added since) has unknown pay — read for them.
  // A change re-reads the roster through the cache-change listener; until the read answers they read `loading`. Asked
  // for each time: whether somebody is missing is known only once a read under way has answered.
  void import('@/lib/stores/authStore')
    .then(({ useAuthStore }) =>
      refreshPayProfilesForNewPeople(organizationId, () => payViewerOf(organizationId, useAuthStore), () => useOrgUserStore.getState().users as never)
    )
    .catch(() => undefined)
}

/** This company's list of its people: the live document while it is open, else the last full load's. */
function liveMemberList(organizationId: string): CompanyMemberList | null {
  const open = useOrganizationDocumentStore.getState()
  if (open.organizationId === organizationId && open.data) return companyMemberList(organizationId, open.data)
  return liveRosterMemberList?.organizationId === organizationId ? liveRosterMemberList : null
}

function startLiveRoster(organizationId: string, fallbackIds: string[]): void {
  if (!db || typeof window === 'undefined') return
  const fallback = [...new Set(fallbackIds.filter(Boolean))].slice(0, LIVE_FALLBACK_LIMIT).sort()
  const fallbackKey = fallback.join('|')
  if (liveRosterOrgId === organizationId && liveFallbackKey === fallbackKey && liveRosterUnsubs.length > 0) return
  stopLiveRoster()
  liveRosterOrgId = organizationId
  liveFallbackKey = fallbackKey
  const stillLive = () => liveRosterOrgId === organizationId

  // The live query below never returns somebody whose account names another company, or none: their level is on this
  // company's own list, and the document that holds it is live already.
  let listSeen = liveMemberList(organizationId)
  liveRosterUnsubs.push(
    useOrganizationDocumentStore.subscribe((open) => {
      if (!stillLive() || open.organizationId !== organizationId || !open.data) return
      const before = listSeen
      listSeen = companyMemberList(organizationId, open.data)
      if (before && companyListNeedsRoster(before, listSeen, liveRosterQueryIds ?? new Set())) scheduleLiveRosterReload(organizationId)
    })
  )

  liveRosterUnsubs.push(
    onSnapshot(
      query(collection(db, 'users'), where('organizationId', '==', organizationId)),
      // Rulebook 1.38.0 §27: metadata changes only tell the data check the server answered.
      { includeMetadataChanges: true },
      (snap) => {
        if (!stillLive()) return
        if (isMetadataOnlySnapshot({ documentChangeCount: snap.docChanges().length, deliveredBefore: liveRosterQueryIds !== null })) {
          if (!snap.metadata.fromCache) liveRosterServerSnapshot = true
          liveRosterPendingWrites = snap.metadata.hasPendingWrites
          return
        }
        const rows: User[] = []
        let removed = false
        const heldIds = liveRosterQueryIds ?? new Set<string>()
        liveRosterQueryLive = true
        for (const change of snap.docChanges()) {
          if (change.type === 'removed') {
            heldIds.delete(change.doc.id)
            removed = true
            continue
          }
          heldIds.add(change.doc.id)
          const user = userForThisOrganisation(
            change.doc.id,
            change.doc.data() as Record<string, unknown>,
            organizationId,
            true
          )
          if (user) rows.push(user.organizationId ? user : { ...user, organizationId })
        }
        liveRosterQueryIds = heldIds
        if (!snap.metadata.fromCache) liveRosterServerSnapshot = true
        liveRosterPendingWrites = snap.metadata.hasPendingWrites
        applyLiveRosterRows(organizationId, rows)
        // A document leaving the query moved company or was deleted: the full load decides.
        if (removed && !snap.metadata.fromCache) scheduleLiveRosterReload(organizationId)
      },
      () => {
        /* The roster already on screen stands; the next visit reloads it. */
        liveRosterQueryLive = false
        if (!liveRosterQueryIds) liveRosterQueryIds = new Set()
      }
    )
  )

  for (const id of fallback) {
    liveRosterUnsubs.push(
      watchMembershipHere(organizationId, id, () => {
        if (!stillLive()) return
        const { rosterDocuments, users } = useOrgUserStore.getState()
        const row = rosterDocuments.find((user) => user.id === id) ?? users.find((user) => user.id === id)
        // Their status, level and switches here are all on it (Timesheet self-sign: whose finished sheet waits for nobody).
        if (row) applyLiveRosterRows(organizationId, [withLevelHere(withStatusHere(row, organizationId), { organizationId: homeOf(row) }, organizationId, liveMemberList(organizationId))])
      }),
      onSnapshot(
        doc(db, 'users', id),
        (snap) => {
          if (!stillLive()) return
          if (!snap.exists()) {
            if (!snap.metadata.fromCache) scheduleLiveRosterReload(organizationId)
            return
          }
          const data = snap.data() as Record<string, unknown>
          const row = userForThisOrganisation(snap.id, data, organizationId, true)
          // Their level here, as the full load gives it: the document's own is their level in another company.
          const user = row && withDetailsHere(withLevelHere(row, data, organizationId, liveMemberList(organizationId)), organizationId)
          if (user) applyLiveRosterRows(organizationId, [user.organizationId ? user : { ...user, organizationId }])
        },
        () => undefined
      )
    )
  }

  let firstClaims = true
  liveRosterUnsubs.push(
    onSnapshot(
      collection(db, 'organizations', organizationId, 'userEmails'),
      (snap) => {
        if (!stillLive()) return
        const claims = snap.docs.map((entry) => entry.id.trim().toLowerCase()).filter(Boolean)
        const known = new Set(useOrgUserStore.getState().users.map((user) => user.id))
        const unknownClaim = snap.docs.some((entry) => {
          const userId = parseUserEmailClaim(entry.data())
          return userId !== null && !known.has(userId)
        })
        if (!snap.metadata.fromCache) {
          holdEmailClaimsHere(
            organizationId,
            Object.fromEntries(snap.docs.flatMap((entry) => {
              const email = entry.id.trim().toLowerCase()
              const userId = parseUserEmailClaim(entry.data())
              return email && userId ? [[email, userId]] : []
            }))
          )
          useOrgUserStore.setState({ claimedEmails: claims })
        }
        if (!firstClaims && !snap.metadata.fromCache && (unknownClaim || snap.docChanges().some((c) => c.type === 'removed'))) {
          scheduleLiveRosterReload(organizationId)
        }
        if (!snap.metadata.fromCache) firstClaims = false
      },
      () => undefined
    )
  )
}

interface OrgUserState {
  users: User[]
  loading: boolean
  error: string | null
  /** Organisation whose roster load has finished. Empty users before this is still loading. */
  rosterLoadedOrgId: string | null
  /**
   * Final review of #386: organisation whose roster the server answered in full (`fetchOrganisationRoster` complete).
   * Never set from the stored copy, a timed-out or failed read, or a patch — so "Unknown person" timesheet rows wait for
   * a real answer (`rosterLoadedOrgId` is set by those too, for screens that only need something to show).
   */
  rosterServerOrgId?: string | null
  /** With `rosterServerOrgId`: members of that company whose account the server hides from the signed-in person. */
  rosterHiddenIds?: string[]
  /**
   * Document ids from `organizations/{orgId}/userEmails` after a successful
   * collection read. Null when that read has not finished or failed — people
   * lists must then keep a pending invite rather than drop it.
   */
  claimedEmails: string[] | null
  /** Duplicate profile ids that share an email, pointing at the account kept on the roster. */
  userIdAliases: Record<string, string>
  /** Rulebook 1.30.3: every users document loaded for `rosterDocumentsOrgId`, not folded by email. */
  rosterDocuments: User[]
  rosterDocumentsOrgId: string | null
  loadUsers: (organizationId: string, options?: { force?: boolean }) => Promise<void>
  patchListedUser: (user: User) => void
  setListedUserActive: (userId: string, isActive: boolean) => void
  /** Takes a person this session has just deleted off the roster (and the stored copy) straight away. */
  removeListedUser: (userId: string) => void
}

let listedUserRevision = 0
let listedRosterOrgId = ''
let rosterLoadGeneration = 0
/** How often the list was forgotten (`forgetRoster`): a load asked for before that never reads or answers after it. */
let timesRosterForgotten = 0
const ORG_USER_LOAD_KEY = 'orgUserStore:users'
// Pay strip: the pay-profile cache version the listed roster was parsed with, and the version a re-read was last
// started for (one re-read per cache change).
let rosterParsedVersion = { organizationId: '', version: -1 }
let rosterRereadForVersion = -1

/** The signed-in person as a pay read of `organizationId` starts; nobody once another company's people are listed. */
function payViewerOf(organizationId: string, authStore: { getState: () => { user: User | null } }): PayViewer | null {
  return listedRosterOrgId === organizationId ? (authStore.getState().user as never) : null
}

/** Reads the roster again so every row is laid over with the pay-profile cache as it is now (once per cache version). */
function rereadRosterForPay(organizationId: string): Promise<void> | undefined {
  const version = payProfileCacheVersion()
  if (rosterRereadForVersion === version) return undefined
  rosterRereadForVersion = version
  return useOrgUserStore.getState().loadUsers(organizationId, { force: true }).catch(() => undefined)
}

// Another store's pay-profile read (the operatives rows, a switch change) changed the cache after the roster was
// parsed: read the roster again, so its pay is never the stripped users document's.
onPayProfileCacheChange((organizationId) => {
  if (listedRosterOrgId !== organizationId) return
  if (rosterParsedVersion.organizationId !== organizationId) return
  if (rosterParsedVersion.version === payProfileCacheVersion()) return
  void rereadRosterForPay(organizationId)
})

const ROSTER_STORAGE_PREFIX = 'pp.roster'

/**
 * The stored list is the signed-in person's own: it holds the pay they may see. One stored without a person
 * (`pp.roster:{organisation}`, before 1.193.0) is never read. Null while nobody is signed in.
 */
function rosterStorageKey(organizationId: string): string | null {
  const uid = getFirebaseAuth()?.currentUser?.uid
  return uid ? `${ROSTER_STORAGE_PREFIX}:${uid}:${organizationId}` : null
}

/**
 * Signed out, or somebody else is signed in: the people list and the pay on it go, in memory and in this tab's storage.
 * `openOrganizationId`: the company somebody has open now (they took the last person's place from another tab: the
 * screens stay, so nothing else would ask for its list again).
 */
function forgetRoster(openOrganizationId: string): void {
  stopLiveRoster()
  timesRosterForgotten += 1
  rosterLoadGeneration += 1
  listedRosterOrgId = ''
  rosterParsedVersion = { organizationId: '', version: -1 }
  forgetOrgLoad(ORG_USER_LOAD_KEY)
  forgetPayProfiles(openOrganizationId)
  useOrgUserStore.setState({
    users: [],
    loading: false,
    rosterLoadedOrgId: null,
    rosterServerOrgId: null,
    rosterHiddenIds: [],
    claimedEmails: null,
    userIdAliases: {},
    rosterDocuments: [],
    rosterDocumentsOrgId: null,
  })
  try {
    for (const key of Object.keys(sessionStorage)) if (key.startsWith(ROSTER_STORAGE_PREFIX)) sessionStorage.removeItem(key)
  } catch {
    /* No storage, or it is blocked: nothing was stored. */
  }
  if (openOrganizationId) void useOrgUserStore.getState().loadUsers(openOrganizationId).catch(() => undefined)
}

/** From the first list on: who is signed in decides whose pay is read, and nothing of theirs is kept for the next person. */
function followSignedInPerson(): void {
  void import('@/lib/stores/authStore')
    .then(({ useAuthStore }) =>
      followViewer(
        useAuthStore as never,
        // Made an admin, or their level here answered after the list. Never asked for the people of another company.
        () => {
          const listed = listedRosterOrgId
          const viewer = () => (organizationIdsMatch(useAuthStore.getState().user?.organizationId, listed) ? payViewerOf(listed, useAuthStore) : null)
          void refreshPayProfilesForViewer(listed, viewer, () => useOrgUserStore.getState().users as never).catch(() => undefined)
        },
        () => {
          const { user, organization } = useAuthStore.getState()
          forgetRoster(user && organizationIdsMatch(user.organizationId, organization?.id) ? organization?.id || '' : '')
        }
      )
    )
    .catch(() => undefined)
}

function readStoredRoster(organizationId: string): User[] {
  try {
    if (typeof sessionStorage === 'undefined') return []
    const key = rosterStorageKey(organizationId)
    const raw = key ? sessionStorage.getItem(key) : null
    if (!raw) return []
    const rows = JSON.parse(raw) as User[]
    if (!Array.isArray(rows)) return []
    return rows.flatMap((row) => {
      if (!row || typeof row.id !== 'string') return []
      const createdAt = new Date(row.createdAt)
      const updatedAt = new Date(row.updatedAt)
      // Invented roster rows used the epoch. They are not user accounts.
      if (createdAt.getTime() === 0 && updatedAt.getTime() === 0) return []
      const permissions = { ...row.permissions }
      const admin = row.isSuperAdmin || permissions.adminAccess || row.role === 'admin'
      if (admin) permissions.operativeMode = false
      const revive = (value: unknown): Date | undefined => {
        if (value == null || value === '') return undefined
        const parsed = new Date(value as string | number | Date)
        return Number.isNaN(parsed.getTime()) ? undefined : parsed
      }
      return [
        // Kept from before the pay and details of this company were read, or by an older version: the same rule as a row
        // just read.
        withDetailsHere(overlayListedUserPay(organizationId, {
          ...row,
          createdAt,
          updatedAt,
          employmentTypeEffectiveAt: revive(row.employmentTypeEffectiveAt),
          lastSeenAt: revive(row.lastSeenAt),
          policyAcceptedAt: revive(row.policyAcceptedAt),
          permissions,
          role: admin && row.role === UserRole.OPERATIVE ? UserRole.ADMIN : row.role,
        }), organizationId),
      ]
    })
  } catch {
    return []
  }
}

function writeStoredRoster(organizationId: string, users: User[]): void {
  try {
    if (typeof sessionStorage === 'undefined') return
    if (users.length === 0) {
      // An empty read must not wipe the last roster. The next visit still has people to show.
      return
    }
    const key = rosterStorageKey(organizationId)
    if (key) sessionStorage.setItem(key, JSON.stringify(users))
  } catch {
    /* The in-memory roster still stands when storage is full or blocked. */
  }
}

/**
 * Whether the list holds every member, so that somebody who is not on it is gone. A page that only waits for the list
 * asks `rosterServerOrgId`; one that says somebody is gone, left over or alone on an email asks this: a colleague whose
 * account is hidden from the signed-in person is not gone.
 */
export function rosterKnowsEverybody(
  state: Pick<OrgUserState, 'rosterServerOrgId' | 'rosterHiddenIds'>,
  organizationId: string | null | undefined
): boolean {
  return Boolean(organizationId) && state.rosterServerOrgId === organizationId && (state.rosterHiddenIds ?? []).length === 0
}

/**
 * Somebody of another company who does not work in the open one: their page was opened from an address kept from while
 * their own company was open. What is saved there would land in the open company.
 */
export function worksElsewhereOnly(
  state: Pick<OrgUserState, 'rosterServerOrgId' | 'rosterHiddenIds' | 'rosterDocuments' | 'users'>,
  organizationId: string | null | undefined,
  account: User | null
): boolean {
  if (!account || !organizationId || state.rosterServerOrgId !== organizationId || !isOfAnotherCompany(organizationId, account)) return false
  return !(state.rosterHiddenIds ?? []).includes(account.id) && ![...state.rosterDocuments, ...state.users].some((row) => row.id === account.id)
}

export const useOrgUserStore = create<OrgUserState>((set, get) => ({
  users: [],
  loading: false,
  error: null,
  rosterLoadedOrgId: null,
  rosterServerOrgId: null,
  rosterHiddenIds: [],
  claimedEmails: null,
  userIdAliases: {},
  rosterDocuments: [],
  rosterDocumentsOrgId: null,

  loadUsers: async (organizationId, options?: { force?: boolean }) => {
    followSignedInPerson()
    const revisionAtStart = listedUserRevision
    const forgottenAtStart = timesRosterForgotten
    // The org-load cache can still be warm after the in-memory roster was cleared.
    // Put the last roster back before that skip, or Warnings scans nobody and shows
    // "No active warnings".
    if (get().rosterLoadedOrgId !== organizationId && get().users.length === 0) {
      const stored = readStoredRoster(organizationId)
      if (stored.length > 0) {
        listedRosterOrgId = organizationId
        set({
          users: stored,
          loading: false,
          error: null,
          rosterLoadedOrgId: organizationId,
          claimedEmails: null,
        })
      }
    }
    const loadOptions = optionsForUnappliedOrg(
      ORG_USER_LOAD_KEY,
      organizationId,
      get().rosterLoadedOrgId === organizationId,
      options
    )
    const willLoad = !shouldSkipOrgLoad(ORG_USER_LOAD_KEY, organizationId, loadOptions)
    if (willLoad) {
      const inMemory = listedRosterOrgId === organizationId ? get().users : []
      const previous = inMemory.length > 0 ? inMemory : readStoredRoster(organizationId)
      if (inMemory.length === 0 && previous.length > 0) {
        listedRosterOrgId = organizationId
        set({ users: previous, loading: true, error: null })
      } else {
        set({ loading: true, error: null })
      }
    }

    await runOrgLoad(
      ORG_USER_LOAD_KEY,
      organizationId,
      async (attempt) => {
        if (forgottenAtStart !== timesRosterForgotten) throw new OrgLoadNotCached()
        const generation = ++rosterLoadGeneration
        // Pay strip: the pay-profile cache version this read is parsed with (`overlayRosterPay`).
        const versionAtFetch = payProfileCacheVersion()
        const inMemory = listedRosterOrgId === organizationId ? get().users : []
        const previous = inMemory.length > 0 ? inMemory : readStoredRoster(organizationId)
        const applyLoaded = async (loaded: Awaited<ReturnType<typeof fetchOrganisationRoster>>) => {
          if (generation !== rosterLoadGeneration) throw new OrgLoadNotCached()
          const live = listedRosterOrgId === organizationId ? get().users : []
          if (revisionAtStart !== listedUserRevision && live.length > 0) {
            set({ loading: false })
            throw new OrgLoadNotCached()
          }
          const baseline = live.length > previous.length ? live : previous
          const confirmedMissing = loaded.complete
            ? await confirmMissingUserDocuments(baseline, loaded.presentIds, loaded.presentEmails)
            : new Set<string>()
          if (generation !== rosterLoadGeneration || revisionAtStart !== listedUserRevision) {
            if (generation === rosterLoadGeneration) set({ loading: false })
            throw new OrgLoadNotCached()
          }
          const users = mergeRetainedRoster(baseline, loaded.users, confirmedMissing).sort((a, b) => {
            if (a.isSuperAdmin !== b.isSuperAdmin) return a.isSuperAdmin ? -1 : 1
            return a.email.localeCompare(b.email)
          })
          const userIdAliases = {
            ...get().userIdAliases,
            ...aliasIdsForRoster([...baseline, ...loaded.users]),
          }
          listedRosterOrgId = organizationId
          writeStoredRoster(organizationId, users)
          // Somebody who was read before and is hidden now is still there.
          const documents = get().rosterDocumentsOrgId === organizationId ? get().rosterDocuments : []
          const hidden = [...previous, ...documents].filter((row) => loaded.hiddenIds.includes(row.id))
          upsertRosterDocuments(
            organizationId,
            loaded.complete ? [...hidden, ...loaded.users] : [...previous, ...loaded.users].filter((row) => !confirmedMissing.has(row.id)),
            loaded.complete
          )
          set({
            users,
            userIdAliases,
            claimedEmails: loaded.claimedEmails,
            loading: false,
            error: null,
            rosterLoadedOrgId: organizationId,
            rosterServerOrgId: loaded.complete ? organizationId : (get().rosterServerOrgId ?? null),
            ...(loaded.complete ? { rosterHiddenIds: loaded.hiddenIds } : {}),
          })
          if (loaded.memberList.creatorUserId || Object.keys(loaded.memberList.members).length > 0) liveRosterMemberList = loaded.memberList
          startLiveRoster(organizationId, loaded.fallbackIds)
          // Rulebook 1.26.0 §8: read the pay profiles this viewer may read; when they changed, read the roster again
          // so every person's pay is laid over (`payProfileReadPlan`, `overlayPayProfile`).
          // Pay strip: the roster counts as laid over only when it was parsed with the cache as it is after this read
          // (another store's read may have changed the cache meanwhile — then it is read again).
          rosterParsedVersion = { organizationId, version: versionAtFetch }
          void import('@/lib/stores/authStore')
            .then(({ useAuthStore }) => {
              // Review #342 item 4: no signed-in person yet — nothing can be read for them. Read the roster again as
              // soon as they are known, so the overlay runs (the gate stays `loading` until then, never `ready`).
              rerunWhenViewerArrives({
                organizationId,
                authStore: useAuthStore as never,
                stillListed: () => listedRosterOrgId === organizationId,
                reload: () => void useOrgUserStore.getState().loadUsers(organizationId, { force: true }).catch(() => undefined),
              })
              // 1.189.0: the list as it stands in the store, so this company's own line managers
              // (`memberLineManagers`, laid over there) decide whose pay is read, never those of the other company.
              return refreshPayProfiles(organizationId, () => payViewerOf(organizationId, useAuthStore), () => get().users as never)
            })
            .then(() => {
              if (listedRosterOrgId !== organizationId || generation !== rosterLoadGeneration) return undefined
              if (versionAtFetch === payProfileCacheVersion()) {
                notePayRosterOverlaid(organizationId, versionAtFetch)
                return undefined
              }
              return rereadRosterForPay(organizationId)
            })
            .catch(() => undefined)
        }
        try {
          const rosterPromise = fetchOrganisationRoster(organizationId, { finalAttempt: attempt.final })
          let loaded: Awaited<ReturnType<typeof fetchOrganisationRoster>>
          try {
            loaded = await withTimeout(rosterPromise, 20_000, 'The user list did not finish loading.')
          } catch (error: unknown) {
            if (!isTimeoutError(error) || generation !== rosterLoadGeneration) throw error
            // Leave the error on screen instead of spinning, then take the list if the read finishes.
            // Review #342 item 4: a timed-out roster is not laid over — the pay gate reads `failed` (with Retry) until
            // the late read lands.
            notePayRosterLoadFailed(organizationId)
            set({
              error: plainErrorMessage(error, 'The user list did not finish loading.'),
              loading: false,
              // An empty timeout is not a finished company. Leave the roster unsettled so the screen keeps loading.
              ...(get().users.length > 0 ? { rosterLoadedOrgId: organizationId } : {}),
            })
            void rosterPromise.then(
              (late) => {
                void applyLoaded(late).catch(() => {
                  /* A newer load owns the list. */
                })
              },
              () => {
                /* The error already on screen stands. */
              }
            )
            throw new OrgLoadNotCached()
          }
          await applyLoaded(loaded)
        } catch (error: unknown) {
          if (error instanceof OrgLoadNotCached) {
            if (generation === rosterLoadGeneration) set({ loading: false })
            throw error
          }
          if (generation !== rosterLoadGeneration) throw new OrgLoadNotCached()
          // runOrgLoad retries auth-token races; keep "Loading users..." up until the last attempt fails.
          if (!attempt.final && isRetryableAuthLoadError(error)) throw error
          notePayRosterLoadFailed(organizationId)
          set({
            error: plainErrorMessage(error, 'Failed to load users'),
            loading: false,
            // A failed read must not settle an empty company. Manage users stays on the error
            // until a retry applies people, and a later visit is not skipped for 60 seconds.
            ...(get().users.length > 0 ? { rosterLoadedOrgId: organizationId } : {}),
          })
          throw error
        }
      },
      loadOptions
    )

    if (get().loading && !isOrgLoadInFlight(ORG_USER_LOAD_KEY, organizationId)) {
      set({ loading: false })
    }
  },

  patchListedUser: (saved) => {
    // Edit user opens the account itself: somebody of another company keeps the level and the list they have here.
    const visiting = Boolean(listedRosterOrgId) && isOfAnotherCompany(listedRosterOrgId, saved)
    const user = visiting
      ? withDetailsHere(withLevelHere(saved, { organizationId: homeOf(saved) }, listedRosterOrgId, liveMemberList(listedRosterOrgId)), listedRosterOrgId)
      : saved
    listedUserRevision += 1
    invalidateOrgLoad(ORG_USER_LOAD_KEY)
    const email = user.email.trim().toLowerCase()
    const existing = get().users
    const index = existing.findIndex(
      (row) => row.id === user.id || (email !== '' && row.email.trim().toLowerCase() === email)
    )
    const users = index >= 0 ? existing.map((row, i) => (i === index ? user : row)) : [...existing, user]
    const documents = get().rosterDocuments
    set({
      users,
      rosterLoadedOrgId: (visiting ? listedRosterOrgId : user.organizationId) || get().rosterLoadedOrgId,
      rosterDocuments: documents.some((row) => row.id === user.id)
        ? documents.map((row) => (row.id === user.id ? user : row))
        : documents.length > 0
          ? [...documents, user]
          : documents,
    })
  },

  setListedUserActive: (userId, isActive) => {
    listedUserRevision += 1
    invalidateOrgLoad(ORG_USER_LOAD_KEY)
    set({
      users: get().users.map((user) =>
        user.id === userId ? { ...user, isActive, updatedAt: new Date() } : user
      ),
      rosterDocuments: get().rosterDocuments.map((user) =>
        user.id === userId ? { ...user, isActive, updatedAt: new Date() } : user
      ),
    })
  },

  removeListedUser: (userId) => {
    if (!userId) return
    deletedUserIdsThisSession.add(userId)
    listedUserRevision += 1
    invalidateOrgLoad(ORG_USER_LOAD_KEY)
    const users = rosterWithoutUser(get().users, userId)
    const { [userId]: _removedAlias, ...userIdAliases } = get().userIdAliases
    void _removedAlias
    set({
      users,
      userIdAliases,
      rosterDocuments: rosterWithoutUser(get().rosterDocuments, userId),
    })
    if (listedRosterOrgId && users.length > 0) writeStoredRoster(listedRosterOrgId, users)
  },
}))

/**
 * Rulebook 1.30.3 §11: the roster as every users document (unfolded) for this organisation, with the folded list's
 * fresher copies laid over by id. Falls back to the folded list when the documents have not loaded (stored roster).
 */
export function rosterDocumentsFor(
  state: Pick<OrgUserState, 'users' | 'rosterDocuments' | 'rosterDocumentsOrgId'>,
  organizationId: string | null | undefined
): User[] {
  if (!organizationId || state.rosterDocumentsOrgId !== organizationId || state.rosterDocuments.length === 0) return state.users
  const byId = new Map(state.rosterDocuments.map((row) => [row.id, row]))
  for (const row of state.users) byId.set(row.id, row)
  return [...byId.values()]
}

/** `rosterDocumentsFor` as a hook (rulebook 1.30.3: job-manager rules read every users document). */
export function useRosterDocuments(organizationId: string | null | undefined): User[] {
  const users = useOrgUserStore((state) => state.users)
  const rosterDocuments = useOrgUserStore((state) => state.rosterDocuments)
  const rosterDocumentsOrgId = useOrgUserStore((state) => state.rosterDocumentsOrgId)
  return useMemo(
    () => rosterDocumentsFor({ users, rosterDocuments, rosterDocumentsOrgId }, organizationId),
    [users, rosterDocuments, rosterDocumentsOrgId, organizationId]
  )
}

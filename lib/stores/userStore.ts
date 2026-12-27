'use client'

import { create } from 'zustand'
import { addPayProfileWrite } from '@/lib/pay/payProfileService'
import { isOfAnotherCompany, withTypeAsStored } from '@/lib/pay/organizationPayUser'
import { payEditorRead, startPayEditorProfileRead } from '@/lib/pay/payProfileOverlay'
import { collection, doc, getDoc, getDocFromServer, getDocs, getDocsFromServer, limit, query, serverTimestamp, setDoc, updateDoc, Timestamp, where, writeBatch, type WriteBatch } from 'firebase/firestore'
import { jsonAuthHeaders } from '@/lib/security/clientAuthHeaders'
import type { Operative, User } from '@/types'
import { auth, db } from '@/lib/firebase/config'
import { formerPersonNeededFor } from '@/lib/people/formerPeople'
import { resumeUserDelete, runUserDelete, type UserDeleteResult } from '@/lib/staff/userDeleteRun'
import { formerPersonRecordFields } from '@/lib/canonical/formerPeople'
import { applyExclusiveRateFields, buildSaveUserPayload, changedUserPayload } from '@/lib/firebase/userPayload'
import {
  MEMBER_DETAILS_NOT_LOADED_MESSAGE,
  ORG_MEMBERSHIP_PERMISSION_KEYS,
  JOB_MANAGER_REMOVED_NOTICE_TYPE,
  canManageOperatives,
  jobManagerRemovalWrites,
  jobManagerRemovedNoticeText,
  memberDetailsWrites,
  superAdminTransferWrites,
  userActiveWrites,
  type PersonAccessChange,
  orgMembershipWriteFields,
  canChangePersonPay,
  operativeProfileWriteFields,
  organizationTimeZone,
  parseBookingDocument,
  parseManagerSiteBookingDocument,
  userDeleteRefusal,
  userDeleteRefusalText,
  userDeleteWrites,
  USER_DELETE_EMAIL_UNREAD_MESSAGE,
  USER_DELETE_ROWS_UNREAD_MESSAGE,
  writeMetadataFields,
  isSuperAdminHere,
  linkedRosterRowFor,
  staffRowsActiveWrites,
  organizationLevelFor,
  ownCompanyIsAnother,
  linkedRosterRowProfileFields,
  type LinkedRosterRowActor,
  personRosterRowBelongs,
  personRosterRowLink,
  personRosterRowsReadPlan,
  personSignatureName,
  COMPANY_DETAILS_UNREAD_MESSAGE,
  SUPER_ADMIN_NOT_DEACTIVATED_MESSAGE,
} from '@/lib/canonical'
import { staffAccountRole } from '@/lib/permissions'
import { companyMemberList, membershipLevel, membershipTogglesHeld, withCompanyLevel, withMembershipLevel, type CompanyMemberList } from '@/lib/staff/rosterLevel'
import { savedOverStored } from '@/lib/staff/editUserCopies'
import { readDetailsHere, withDetailsHere } from '@/lib/staff/memberDetailsHere'
import { emailsGivenHere, holdStatusHere, readMembershipHere, withStatusHere } from '@/lib/staff/statusHere'
import { useOrganizationDocumentStore } from '@/lib/stores/organizationDocumentStore'
import { useAuthStore } from '@/lib/stores/authStore'
import { parseOrgUser } from '@/lib/firebase/parseUser'
import { applyAccountTypeChange } from '@/lib/staff/accountTypeChange'
import { levelFromRole } from '@/lib/canonical/orgRoster'
import { accountTypeChangeWrites, permissionLevelOf, type PermissionLevel } from '@/lib/canonical/permissionLevels'
import { homeCompanyEditRefusal, invitationListConstraints, invitationReadErrorIsSkippable, parseUserEmailClaim, parseFormerUserIds, PAY_RATE_HISTORY_COLLECTION, payKeptInCompanyProfile, sharedDocumentPayWrite } from '@/lib/canonical'
import { privatePayFor, securitySwitchesReady } from '@/lib/access/securitySwitches'
import { addPartialDocumentToBatch, firestoreUpdateFields } from '@/lib/firebase/partialWrite'
import { notifyCompanyActivity, notifyOperativeDeleted } from '@/lib/notifications/companyActivity'
import { createGhostOperative } from '@/lib/staff/ghostWrites'
import {
  documentOrganizationId,
  personIdentityWrites,
  type PersonIdentity,
  type PersonIdentityInput,
  type UserDeleteRow,
  ORG_LINE_MANAGER_HOME_UNKNOWN_MESSAGE,
  MEMBER_LINE_MANAGERS_COLLECTION,
  memberLineManagerWriteFields,
  orgLineManagerEditTarget,
} from '@/lib/canonical'
import { newEmailRefusal, type CompanyAccount } from '@/lib/canonical'
import { normalizeEmailText } from '@/lib/canonical/emailChange'
import { readCompanyAccounts, storedPersonName } from '@/lib/staff/companyAccounts'
import { accountNameOf } from '@/lib/staff/memberNameOverlay'
import { currentMemberNames, overlayMemberName } from '@/lib/staff/memberNamesLive'
import { webWriterManagesOperative } from '@/lib/staff/memberNameOverlay'

interface UserStoreState {
  saving: boolean
  error: string | null
  /**
   * `options.payEditor` (rulebook 1.26.1 §8, `payEditorStartingValues`): the copy a pay editor starts from and diffs its
   * save against — while `privatePay` is on for the organisation the person's pay profile is laid over the users
   * document (the same pay the people profile shows); while it is off the users document exactly as stored.
   */
  getUser: (userId: string, options?: { payEditor?: boolean }) => Promise<User | null>
  /**
   * `options.baseline`: the copy the editor loaded. With it only changed fields are written
   * (never a stale photo, mobile or rate from a copy loaded before another device saved).
   */
  saveUser: (
    user: User,
    organizationId?: string,
    previousEmail?: string,
    options?: {
      baseline?: User | null
      /** Rulebook 1.10.0 §8: pay history rows (`payHistoryBatchRows`) written in the same batch as the profile. */
      payHistoryRows?: ReadonlyArray<{ id: string; fields: Record<string, unknown> }>
    }
  ) => Promise<void>
  /**
   * `saveUser` in two steps (review of #371): every read runs in `prepareSaveUser`; the returned `commit` hands the
   * one batch to Firestore (queued at once, resolves when the server confirms). A caller can bound the reads and start
   * its confirmation timer only once the batch is queued.
   */
  prepareSaveUser: (
    user: User,
    organizationId?: string,
    previousEmail?: string,
    options?: {
      baseline?: User | null
      payHistoryRows?: ReadonlyArray<{ id: string; fields: Record<string, unknown> }>
      /** 1.191.0: writes that belong in the same batch (`prepareChangeAccountType` gives them). */
      alongside?: (batch: WriteBatch) => void
    }
  ) => Promise<{ commit: () => Promise<void> }>
  transferSuperAdmin: (organizationId: string, fromUserId: string, toUserId: string, roster: User[]) => Promise<void>
  /** Rulebook 1.31.0 `userActiveWrites`: `roster` is every users document of the organisation (same-email copies). */
  setUserActive: (
    userId: string,
    isActive: boolean,
    organizationId?: string,
    roster?: ReadonlyArray<User>,
    /** `onQueued` is called just before the first write is handed to Firestore (`whenQueued`, review of #371). */
    opts?: { onQueued?: () => void }
  ) => Promise<void>
  /**
   * Resolves with `formerRecordSkipped` true when a former-person record (rulebook 1.59.0) was refused and the delete
   * went ahead without it — the screen tells the person (review of #370, L1). `left`: what is not finished, for the
   * screen to say; calling it again carries on (`runUserDelete`). Rejects only when the person is still there.
   * `onEmail` is for `removeFromManagedJobs`.
   */
  deleteUser: (
    userId: string,
    /** `onQueued` is called just before the first batch is handed to Firestore (`whenQueued`, review of #371). */
    opts?: { organizationId?: string; email?: string; roster?: ReadonlyArray<User>; onQueued?: () => void }
  ) => Promise<UserDeleteResult>
  /** Manage Users / Edit User: an admin's reset for this person (`POST /api/users/send-password-reset`). */
  sendPasswordReset: (user: Pick<User, 'id'>, organizationId?: string) => Promise<void>
  applyAccountType: (user: User, accountType: 'operative' | 'manager' | 'admin') => User
  /**
   * Rulebook 1.11.0 `accountTypeChangeWrites`: write the new user type to every document that decides it in this
   * organisation (users docs, `members.{uid}`, the membership). Throws the rulebook's message when refused.
   */
  changeAccountType: (
    user: User,
    accountType: 'operative' | 'manager' | 'admin',
    organizationId: string,
    roster: ReadonlyArray<User>,
    permissions?: object | null
  ) => Promise<string | null>
  /** `changeAccountType` in two steps (reads, then `commit` queues the one batch); `note` is its message. */
  prepareChangeAccountType: (
    user: User,
    accountType: 'operative' | 'manager' | 'admin',
    organizationId: string,
    roster: ReadonlyArray<User>,
    permissions?: object | null
    /** `alongside`: of an account that names no company; give it to `prepareSaveUser` in place of `commit`. */
  ) => Promise<{ commit: () => Promise<void>; note: string | null; alongside?: (batch: WriteBatch) => void }>
  /**
   * Rulebook 1.113.0 §11, §16: copy the saved profile (names, phone, trade; staff also email, active flag and pay) onto
   * the person's own `operatives` row (`linkedRosterRowFor`, `linkedRosterRowProfileFields`). `actor` is who saved:
   * the person (`self`, My Profile) or staff (Edit User, the default). `roster` is the organisation's users documents.
   * 1.179.0: `activeHere` is the status this save gave the person here; of somebody whose own company is another one
   * the active flag is copied only then, and their account's pay never. 1.191.0: that status goes on every entry of theirs
   * here, the Managers entry too, through `staffRowsActiveWrites` alone; it is what a manager sees. `opened`: the copy Edit
   * user was opened with; what the save did not change is then copied as it is stored now (`savedOverStored`).
   */
  syncLinkedOperative: (
    organizationId: string,
    user: User,
    operatives: Operative[],
    options?: { actor?: LinkedRosterRowActor; roster?: ReadonlyArray<User>; previousEmail?: string; previousMobile?: string; activeHere?: boolean; opened?: User }
  ) => Promise<void>
  /** Rulebook 1.34.0 §11 `ghostCreateWrites`: add a ghost operative (bookable, no app login). */
  createGhost: typeof createGhostOperative
  /**
   * Rulebook 1.31.0 `jobManagerRemovalWrites`: a person made an operative, deactivated or deleted is taken off every
   * job they manage (one batch) and the admins are told (`job_manager_removed`). Returns the number of jobs changed.
   */
  removeFromManagedJobs: (
    person: User,
    change: PersonAccessChange,
    organizationId: string,
    roster: ReadonlyArray<User>,
    /** After a delete: as `deleteUser` found it, so somebody else on the same email keeps their jobs (1.186.0). */
    onEmail?: AccountsOnEmail
  ) => Promise<number>
}

/** The company's accounts and whose its claim on the person's email was (`readCompanyAccounts`). */
export type AccountsOnEmail = { accounts: CompanyAccount[]; emailClaimUserId: string | null }

/** What a name, email or mobile edit reads of a person (`personIdentityWrites`). */
const identityOf = ({ firstName, surname, email, mobileNumber }: User): PersonIdentity => ({ firstName, surname, email, mobileNumber })

/**
 * Who in this organisation has the email the person has after the save, and whose its claim is (rulebook §11, 1.186.0).
 * For a new email everybody is read; for the one they have, the accounts on it. The person's own document and another
 * company's are left out. A failed read is `emailUnread`: a new email is refused then, any other save goes on.
 */
async function accountsOnNewEmail(
  user: User,
  organizationId: string,
  emailBefore: string | undefined
): Promise<Pick<PersonIdentityInput, 'sameEmailAccounts' | 'emailClaimUserId' | 'emailUnread'>> {
  const org = organizationId.trim()
  const email = normalizeEmailText(user.email)
  if (!org || !email) return { sameEmailAccounts: [], emailClaimUserId: null }
  try {
    const { accounts, emailClaimUserId } = await readCompanyAccounts(org, email, { everybody: email !== normalizeEmailText(emailBefore), personId: user.id })
    return { sameEmailAccounts: accounts.filter((row) => row.id !== user.id && normalizeEmailText(row.email) === email), emailClaimUserId }
  } catch (error) {
    console.warn('[userStore] accounts on the email not read', error)
    return { sameEmailAccounts: [], emailUnread: true }
  }
}

/** Why the signed-in person's new sign-in email is refused, asked before its confirmation is sent (`newEmailRefusal`). */
export async function ownNewEmailRefusal(user: User, organizationId: string, before: User): Promise<string | null> {
  const found = await accountsOnNewEmail(user, organizationId, before.email)
  return newEmailRefusal({ person: { ...user, accountName: accountNameOf(before) }, before: identityOf(before), next: identityOf(user), ...found })
}

/**
 * Rulebook 1.113.0 (review of #530): the organisation's `userEmails/{email}` claims for the emails a profile save can
 * match a row on, for `linkedRosterRowFor`. A claim that cannot be read is left out; when none can be read, null (the
 * rulebook then reads the claim from the users documents, `matchUsersByEmail`).
 */
async function linkedRowEmailClaims(
  organizationId: string,
  emails: ReadonlyArray<string | null | undefined>
): Promise<Map<string, string> | null> {
  const keys = [...new Set(emails.map((email) => (email ?? '').trim().toLowerCase()).filter(Boolean))]
  const claims = new Map<string, string>()
  let readAny = false
  await Promise.all(
    keys.map(async (email) => {
      try {
        const snap = await getDoc(doc(db, 'organizations', organizationId, 'userEmails', email))
        readAny = true
        const userId = parseUserEmailClaim(snap.data())
        if (userId) claims.set(email, userId)
      } catch (error) {
        console.warn('[userStore] email claim read skipped', error)
      }
    })
  )
  return readAny ? claims : null
}

/** The company's `operatives` and `managers` rows, for the name sync. */
async function staffRows(organizationId: string): Promise<PersonIdentityInput['staffRows']> {
  const rows: Array<PersonIdentityInput['staffRows'][number]> = []
  for (const name of ['operatives', 'managers'] as const) {
    try {
      const snapshot = await getDocs(collection(db, 'organizations', organizationId, name))
      for (const entry of snapshot.docs) {
        const data = entry.data()
        const { email, linkedUserId, userId, uid } = data
        rows.push({ collection: name, id: entry.id, email: String(email || ''), linkedUserId, userId, uid, ...storedPersonName(data) })
      }
    } catch (error) {
      console.warn(`[userStore] ${name} read skipped`, error)
    }
  }
  return rows
}

/**
 * An admin's change to someone's membership (rulebook 1.10.0, `orgMembershipWriteFields` shape): role, super admin
 * and the nested `permissions.{key}` flags only — a flat flag key is written as its nested key, never flat. Admins
 * cannot read another person's membership, so an update is sent blind and a missing document is created whole.
 */
async function writeMembershipFlags(
  userId: string,
  organizationId: string,
  fields: Record<string, unknown>
): Promise<void> {
  const ref = doc(db, 'users', userId, 'orgMemberships', organizationId)
  const update: Record<string, unknown> = {}
  const permissions: Record<string, boolean> = {}
  for (const [key, value] of Object.entries(fields)) {
    const flag = key.startsWith('permissions.') ? key.slice('permissions.'.length) : key
    if ((ORG_MEMBERSHIP_PERMISSION_KEYS as readonly string[]).includes(flag) && typeof value === 'boolean') {
      permissions[flag] = value
      update[`permissions.${flag}`] = value
    } else if (!key.startsWith('permissions.')) {
      update[key] = value
    }
  }
  try {
    await updateDoc(ref, update)
  } catch (error) {
    const code = (error as { code?: string }).code || ''
    if (code !== 'not-found') return
    const create = orgMembershipWriteFields({
      organizationId,
      stored: null,
      next: {
        role: typeof fields.role === 'string' ? fields.role : null,
        isSuperAdmin: typeof fields.isSuperAdmin === 'boolean' ? fields.isSuperAdmin : null,
        permissions,
      },
      writer: 'admin',
      now: serverTimestamp(),
    })
    if (create) await setDoc(ref, create.fields)
  }
}

/**
 * 1.191.0 `staffRowsActiveWrites`: the status just given here on this company's own entries, and on the membership here
 * which entries those were. All read now, and written together.
 */
async function writeStaffRowsActive(organizationId: string, user: User, isActive: boolean, level: string, roster: ReadonlyArray<User>): Promise<void> {
  const read = async <T extends string>(name: T) => {
    const snapshot = await getDocs(collection(db, 'organizations', organizationId, name))
    return snapshot.docs.map((entry) => ({ collection: name, id: entry.id, data: entry.data() as Record<string, unknown> }))
  }
  const membershipRef = doc(db, 'users', user.id, 'orgMemberships', organizationId)
  const [operatives, managers, claims, membership] = await Promise.all([
    read('operatives'),
    read('managers'),
    read('userEmails'),
    // A manager may not read it: then nothing is noted, and the entries are written all the same.
    getDoc(membershipRef).then(
      (snap) => (snap.exists() ? (snap.data() as Record<string, unknown>) : null),
      (error: { code?: string }) => {
        if (error?.code === 'permission-denied') return null
        throw error
      }
    ),
  ])
  const writes = staffRowsActiveWrites({
    organizationId,
    homeOrganizationId: user.homeOrganizationId || user.organizationId,
    user: { id: user.id, data: { ...user } },
    // The same three the people list asks (`statusHere.ts`), so both choose the same entries.
    rows: [...operatives, ...managers],
    users: roster.filter((row) => !isOfAnotherCompany(organizationId, row)).map((row) => ({ id: row.id, data: { ...row } })),
    emailClaims: Object.fromEntries(claims.map((claim) => [claim.id.trim().toLowerCase(), parseUserEmailClaim(claim.data) ?? ''])),
    membership,
    isActive,
    level,
  })
  const note = firestoreUpdateFields(writes.membership)
  if (writes.entries.length === 0 && Object.keys(note).length === 0) return
  const batch = writeBatch(db)
  for (const write of writes.entries) {
    batch.update(doc(db, 'organizations', organizationId, write.collection, write.id), {
      isActive: write.isActive,
      updatedAt: serverTimestamp(),
      ...(writeMetadataFields(auth?.currentUser?.uid, 'web') ?? {}),
    })
  }
  if (Object.keys(note).length > 0) batch.update(membershipRef, { ...note, updatedAt: serverTimestamp() })
  await batch.commit()
}
/** One after the other: Reactivate pressed straight after Deactivate reads what Deactivate wrote. */
let staffRowsQueue: Promise<unknown> = Promise.resolve()

const roleFields = {
  isSuperAdmin: false,
  adminAccess: true,
  role: 'admin',
  'permissions.adminAccess': true,
} as const

/** The open company's own list, when its document is at hand. */
const listOf = (organizationId: string) => {
  const open = useOrganizationDocumentStore.getState()
  return organizationId && open.organizationId === organizationId && open.data ? companyMemberList(organizationId, open.data) : null
}

/**
 * 1.191.0: who made this company and who is on its list, asked before somebody whose account is not this company's is
 * turned off or given another level: as the open document has it, else read now. Not read: refused, nothing is changed.
 */
async function companyListNow(organizationId: string): Promise<CompanyMemberList> {
  const open = listOf(organizationId)
  if (open) return open
  const snap = await getDoc(doc(db, 'organizations', organizationId)).catch((error: unknown) => {
    console.warn('[userStore] company document not read', error)
    throw new Error(COMPANY_DETAILS_UNREAD_MESSAGE)
  })
  if (!snap.exists()) throw new Error(COMPANY_DETAILS_UNREAD_MESSAGE)
  return companyMemberList(organizationId, snap.data())
}

const isListedHere = (userId: string, organizationId: string): boolean => {
  const list = listOf(organizationId)
  return list != null && (list.creatorUserId === userId || Object.prototype.hasOwnProperty.call(list.members, userId))
}

/** Somebody whose account names no company, at the level on this company's own list (`organizationLevelFor`). */
const atListedLevel = (user: User, stored: Record<string, unknown>, organizationId: string): User => withCompanyLevel(user, stored, listOf(organizationId))

/**
 * Somebody whose own company is another one as the open company has them, read now: whether they are active (1.191.0
 * `isActiveHere`), their level and toggles (`withMembershipLevel`) and their details (`withDetailsHere`). Never the
 * account's; `detailsHere` says `failed` when the details could not be read.
 */
async function asKeptHere(read: User, stored: Record<string, unknown>, organizationId: string): Promise<User> {
  const [membership, details, list] = await Promise.all([
    readMembershipHere(organizationId, read.id),
    readDetailsHere(organizationId, read.id),
    companyListNow(organizationId).catch(() => null),
  ])
  const user = withMembershipLevel(withStatusHere(read, organizationId), stored, organizationId, list, membership)
  return withDetailsHere(user, organizationId, details)
}

type UserTogglesHere = Record<(typeof ORG_MEMBERSHIP_PERMISSION_KEYS)[number], boolean>

/**
 * The toggles an admin changed on somebody whose own company is another one: on their membership of this company
 * (`orgMembershipWriteFields`), read now, never on their account. One that is not there is made whole. One with no toggle at
 * all gives the ones of their level only while it has none: it gets every one as the screen shows them. One whose role names
 * no level has the level of this company's list (`membershipLevel`) and gets that role with it.
 */
async function membershipToggles(user: User, organizationId: string, next: UserTogglesHere, before: UserTogglesHere | null): Promise<((batch: WriteBatch) => void) | null> {
  const changed = ORG_MEMBERSHIP_PERMISSION_KEYS.filter((key) => next[key] !== before?.[key])
  if (changed.length === 0) return null
  const ref = doc(db, 'users', user.id, 'orgMemberships', organizationId)
  const snap = await getDoc(ref)
  const stored = snap.exists() ? (snap.data() as Record<string, unknown>) : null
  let role: PermissionLevel | null = null
  let whole = stored != null && Object.keys(membershipTogglesHeld(stored)).length === 0
  if (stored && !levelFromRole(stored.role)) {
    const list = await companyListNow(organizationId)
    // Nobody says their level: the change alone is written, and nothing a level would bring with it.
    if (!levelFromRole(list.members[user.id])) whole = false
    else role = membershipLevel(user.id, {}, organizationId, list, stored).level
    // Shown at another level than the one they have here: the page is older than that, or the list was not read for it.
    if (role && role !== permissionLevelOf(user)) throw new Error(COMPANY_DETAILS_UNREAD_MESSAGE)
  }
  const write = orgMembershipWriteFields({
    organizationId,
    stored,
    next: stored
      ? { role, permissions: Object.fromEntries((whole ? ORG_MEMBERSHIP_PERMISSION_KEYS : changed).map((key) => [key, next[key] === true])) }
      : { permissions: next, role: permissionLevelOf(user), accountActive: user.isActive !== false },
    writer: 'admin',
    now: serverTimestamp(),
  })
  if (!write) return null
  if (write.mode === 'create') return (batch) => batch.set(ref, { organizationId, ...write.fields })
  return (batch) => batch.update(ref, firestoreUpdateFields({ set: write.fields, remove: write.remove }))
}

const prepareSaveUserImpl: UserStoreState['prepareSaveUser'] = async (user, organizationId, _previousEmail, options) => {
  const full = buildSaveUserPayload(user)
  delete full.organizationId
  // Always a partial update (rulebook §1, §11, `userProfileWriteFields`): against the copy the editor
  // loaded, else the stored document read now. Never a whole-document rewrite from a possibly stale copy.
  let baseline = options?.baseline && options.baseline.id === user.id ? options.baseline : null
  // Rulebook 1.81.0 §11 (review of #439): a name edit is judged only against the copy the editor loaded (§1), never a
  // copy read now — an editor opened before this company's names arrived holds the users-document name.
  const editorBaseline = baseline
  if (!baseline) {
    const stored = await getDoc(doc(db, 'users', user.id))
    if (stored.exists()) {
      // Rulebook 1.26.1 §8 (`payEditorStartingValues`): the pay half of the baseline is the pay profile while
      // `privatePay` is on (where the pay is saved), the users document while it is off.
      const { record: data, payRefused } = await payEditorRead(
        organizationId?.trim() || user.organizationId,
        stored.id,
        stored.data() as Record<string, unknown>
      )
      baseline = parseOrgUser(stored.id, {
        ...data,
        organizationId: (typeof data.organizationId === 'string' && data.organizationId.trim()) || user.organizationId,
        email: (typeof data.email === 'string' && data.email.trim()) || user.email,
      })
      if (baseline) baseline = withTypeAsStored(organizationId, payRefused ? { ...baseline, payRefused } : baseline, data)
      const storedHome = documentOrganizationId(data.organizationId)
      const openId = organizationId?.trim() || user.organizationId
      if (baseline && ownCompanyIsAnother({ organizationId: openId, homeOrganizationId: storedHome })) baseline = await asKeptHere(baseline, data, openId)
      // 1.191.0 (97): an account that names no company is compared at the level on this company's own list, as it is shown.
      if (baseline && !storedHome) baseline = atListedLevel(baseline, data, openId)
    }
  }
  let payload = full
  if (baseline) {
    const before = buildSaveUserPayload(baseline)
    delete before.organizationId
    payload = changedUserPayload(full, before)
  }
  payload.updatedAt = serverTimestamp()
  // updatedBy / updatedFrom only where firestore.rules lets them change: the person themselves
  // or an admin. A manager editing an operative is limited to a fixed changedKeys() list
  // (canManagerUpdateOperativeProfile) that does not include them yet.
  const saverId = auth?.currentUser?.uid || ''
  const saver = useAuthStore.getState().user
  const saverIsAdmin = Boolean(saver && (saver.isSuperAdmin || saver.permissions.adminAccess))
  const metadata = writeMetadataFields(saverId, 'web')
  if (metadata && (saverId === user.id || saverIsAdmin)) Object.assign(payload, metadata)
  const orgId = organizationId?.trim() || user.organizationId
  // Rulebook 1.31.0 §11 (audit finding 8): ONE batch — the profile, its pay history and pay profile, the email
  // claim, the same-email copies' names, the linked operatives / managers rows' names and the operativeProfiles
  // mirror land together or not at all. Before 1.31.0 only the first three were batched and the rest followed one by
  // one, so a refusal half way left the documents disagreeing. Everything is read first.
  // Rulebook 1.82.0 §11 `memberNameEditPlan` (owner 24 Nov, item 3): a name edit made in this organisation is this
  // company's own name for them (`memberNames/{uid}`) — always written, so no other company reads it. Only in the
  // person's home organisation (the one their users document names) does the users document's name change as well
  // (account emails and older builds read it); outside it the users document's name is never touched.
  // Review of #442 (fail closed): the home organisation is the stored users document's, read now; a read that fails
  // or a document naming none is "unknown", and then only this organisation's entry is written.
  let homeOrganizationId: unknown = null
  // 1.191.0 (97): the account names no company and this company's own list has them. Only what is this company's is
  // written (its name for them, their level, their pay profile): no admin may write such an account.
  let listedOnly = false
  try {
    const stored = await getDoc(doc(db, 'users', user.id))
    homeOrganizationId = stored.exists() ? (stored.data() as Record<string, unknown>).organizationId ?? null : null
    listedOnly = saverId !== user.id && stored.exists() && !documentOrganizationId(homeOrganizationId) && isListedHere(user.id, orgId)
  } catch {
    homeOrganizationId = null
  }
  // When the read above failed, the company on the copy the editor loaded decides.
  const home = homeOrganizationId ?? (baseline?.homeOrganizationId || baseline?.organizationId)
  const otherCompanyPerson = ownCompanyIsAnother({ organizationId: orgId, homeOrganizationId: home })
  // Who the name, the email and the mobile go to besides this document, and what refuses them (`personIdentityWrites`).
  // Outside their own company the mobile is none of it: it is one of the details this company keeps (`memberDetailsWrites`).
  const mobileAsOpened = otherCompanyPerson ? { mobileNumber: (editorBaseline ?? baseline)?.mobileNumber } : null
  const [onEmail, rows] = await Promise.all([
    accountsOnNewEmail(user, orgId, (editorBaseline ?? baseline)?.email),
    orgId ? staffRows(orgId) : [],
  ])
  const identity = personIdentityWrites({
    organizationId: orgId,
    person: { id: user.id, formerUserIds: user.formerUserIds, ghost: user.ghost, accountName: baseline && accountNameOf(baseline) },
    homeOrganizationId,
    openedHomeOrganizationId: baseline?.homeOrganizationId || baseline?.organizationId,
    opened: editorBaseline && identityOf(editorBaseline),
    stored: baseline && identityOf(baseline),
    next: { ...identityOf(user), ...mobileAsOpened },
    writer: {
      userId: saverId,
      isAdmin: saverIsAdmin,
      // 1.82.0 (owner correction): an Operatives manager of this organisation names any operative who is a member of it.
      managesOperative: webWriterManagesOperative(saver, user),
      platform: 'web',
    },
    ...onEmail,
    staffRows: rows,
    nowMs: Date.now(),
  })
  if (identity.refusal) throw new Error(identity.refusal)
  // These fields of the document are the plan's, in place of the ones worked out from the whole form above.
  for (const field of ['firstName', 'surname', 'lastName', 'name', 'displayName', 'email', ...(otherCompanyPerson ? [] : ['mobileNumber'])]) delete payload[field]
  Object.assign(payload, firestoreUpdateFields(identity.account))
  // Rulebook 1.88.0 §8, §11 `orgLineManagerEditTarget`: a line-manager change made in the person's home company is
  // saved on their users document (as before); in any other company it is that company's own line manager for them —
  // its record `organizations/{orgId}/memberLineManagers/{uid}` (`memberLineManagerWriteFields`), written by this
  // company's admin — and the users document's line manager is never touched. Never on the membership (owner decision
  // 24 Nov, review of #455 fix (a)). An unknown home (a failed read) refuses the change rather than guess.
  const lineManagerKeys = ['assignedManagerUserIds', 'assignedManagerUserId', 'hasNoLineManager']
  const lineManagerTarget = orgLineManagerEditTarget({ organizationId: orgId, homeOrganizationId })
  let lineManagerRecord: Record<string, unknown> | null = null
  if (lineManagerKeys.some((key) => key in payload) && lineManagerTarget !== 'users') {
    for (const key of lineManagerKeys) delete payload[key]
    if (!lineManagerTarget || !orgId) throw new Error(ORG_LINE_MANAGER_HOME_UNKNOWN_MESSAGE)
    lineManagerRecord = memberLineManagerWriteFields({
      assignedManagerUserIds: user.assignedManagerUserIds ?? [],
      assignedManagerUserId: user.assignedManagerUserId ?? null,
      hasNoLineManager: user.hasNoLineManager === true,
      writerUserId: saverId,
      platform: 'web',
    })
  }
  // Owner decision 26 Dec (§11, §14): outside the person's own company what an admin changes of their details and toggles
  // goes on this company's record of them (`memberDetailsWrites`) and on their membership here, and leaves the account's
  // part of the save. Whatever is then still in it refuses the whole save (`homeCompanyEditRefusal`: the email). Their pay
  // here is this company's own, on its pay profile with `privatePay` on or off (`payKeptInCompanyProfile`).
  await securitySwitchesReady()
  const privatePay = orgId ? payKeptInCompanyProfile({ organizationId: orgId, homeOrganizationId: home, privatePay: privatePayFor(orgId) }) : false
  // Rulebook 1.13.0 (Q1): someone who may change this person's pay also writes the changed pay fields to their
  // private pay profile (organizations/{orgId}/payProfiles/{uid}), in the same batch. 1.189.0: of somebody of another
  // company only an admin may, and only when their pay here was read: any other save leaves all of it as it is.
  const payWriter =
    baseline?.payRefused !== true &&
    canChangePersonPay(
      {
        userId: saverId,
        isAdmin: saverIsAdmin || Boolean(saver?.role === 'admin' && !saver?.permissions.operativeMode),
        isManager: Boolean(saver && (saver.permissions.manager || saver.role === 'manager')),
        hasOperativesAccess: Boolean(saver?.permissions.operatives),
        isOperativeMode: Boolean(saver?.permissions.operativeMode),
      },
      { userId: user.id, isOperative: Boolean(user.permissions.operativeMode || user.role === 'operative'), otherCompanyPerson }
    )
  const historyRows = otherCompanyPerson && !payWriter ? [] : options?.payHistoryRows ?? []
  // 1.191.0 (90): whether they are active here is on their membership here (`setUserActive`), never on their account.
  if (otherCompanyPerson) delete payload.isActive
  const details = otherCompanyPerson
    ? memberDetailsWrites({ organizationId: orgId, homeOrganizationId: home, userId: user.id, set: payload, writer: { userId: saverId, isAdmin: saverIsAdmin, platform: 'web' } })
    : null
  let writeToggles: ((batch: WriteBatch) => void) | null = null
  if (details) {
    // Never saved against details that were not read: what is not there could not be told from what is empty.
    if (details.record && baseline?.detailsHere && baseline.detailsHere !== 'loaded') throw new Error(MEMBER_DETAILS_NOT_LOADED_MESSAGE)
    payload = details.account.set
    if (saverIsAdmin && orgId) {
      writeToggles = await membershipToggles(user, orgId, full.permissions as UserTogglesHere, baseline && (buildSaveUserPayload(baseline).permissions as UserTogglesHere))
      for (const key of [...ORG_MEMBERSHIP_PERMISSION_KEYS, 'permissions']) delete payload[key]
    }
  }
  const homeRefusal = homeCompanyEditRefusal({
    organizationId: orgId,
    homeOrganizationId: home,
    changedFields: [...Object.keys(payload), ...(details?.refused ?? [])],
    firstName: user.firstName,
    privatePay,
    isSelf: saverId === user.id,
  })
  if (homeRefusal) throw new Error(homeRefusal)
  // Rulebook 1.26.0 (`sharedDocumentPayWrite`): with the pay kept on the pay profile, the users document takes
  // no pay value (the rules refuse it); pay goes to the pay profile and the rate history in the same batch.
  const accountPayload = sharedDocumentPayWrite(payload, { privatePay })
  // Outside the person's home company the users document is not this company's to write: with nothing left for it
  // (only write metadata, so also a change of private pay alone), it is not updated at all.
  const accountUpdateNeeded =
    (lineManagerTarget !== 'record' && !listedOnly && !otherCompanyPerson) || Object.keys(accountPayload).some((key) => !['updatedAt', 'updatedBy', 'updatedFrom'].includes(key))
  const batch = writeBatch(db)
  options?.alongside?.(batch)
  if (accountUpdateNeeded) batch.update(doc(db, 'users', user.id), accountPayload)
  if (details?.record) {
    const { path, set, remove, serverTimeFields } = details.record
    const times = Object.fromEntries(serverTimeFields.map((field) => [field, serverTimestamp()]))
    batch.set(doc(db, path), { ...firestoreUpdateFields({ set, remove }), ...times }, { merge: true })
  }
  writeToggles?.(batch)
  if (lineManagerRecord && orgId) {
    batch.set(doc(db, 'organizations', orgId, MEMBER_LINE_MANAGERS_COLLECTION, user.id), { ...lineManagerRecord, updatedAt: serverTimestamp() })
  }
  if (orgId) {
    for (const row of historyRows) batch.set(doc(db, 'organizations', orgId, PAY_RATE_HISTORY_COLLECTION, row.id), row.fields)
    if (payWriter) addPayProfileWrite(batch, orgId, user.id, payload, saverId)
    for (const write of identity.writes) {
      const ref = doc(db, write.path)
      if (write.op === 'delete') {
        batch.delete(ref)
        continue
      }
      const fields = { ...write.fields }
      for (const field of write.timestampFields) fields[field] = Timestamp.fromMillis(Number(fields[field]))
      for (const field of write.serverTimestampFields) fields[field] = serverTimestamp()
      if (write.op === 'set') batch.set(ref, fields)
      else batch.update(ref, fields)
    }
    // The operativeProfiles mirror holds pay, so only someone who may change this person's pay writes it
    // (`canChangePersonPay`; firestore.rules `canChangePayOf`). A person's own save never touches it.
    if (
      payWriter &&
      (user.permissions.operativeMode || user.permissions.manager || user.permissions.adminAccess || user.isSuperAdmin)
    ) {
      const profile: Record<string, unknown> = { userId: user.id }
      applyExclusiveRateFields(profile, user)
      // Rulebook 1.8.0: a partial update of the mirror (`operativeProfileWriteFields`); unchanged pay writes nothing.
      await addPartialDocumentToBatch(
        batch,
        doc(db, 'organizations', orgId, 'operativeProfiles', user.id),
        profile,
        operativeProfileWriteFields,
        { userId: saverId }
      )
    }
  }
  return { commit: () => batch.commit() }
}

/**
 * The account of somebody whose own company is another one with the toggles of their membership here in place of its own
 * ones: a change of user type keeps the toggles its page does not show, and those are this company's. Read now; not
 * readable, nothing is changed.
 */
async function withTogglesHere(userId: string, account: Record<string, unknown>, organizationId: string): Promise<Record<string, unknown>> {
  let membership: Record<string, unknown>
  try {
    membership = (await getDoc(doc(db, 'users', userId, 'orgMemberships', organizationId))).data() ?? {}
  } catch (cause) {
    throw new Error(COMPANY_DETAILS_UNREAD_MESSAGE, { cause })
  }
  const permissions = membershipTogglesHeld(membership)
  const rest = Object.fromEntries(Object.entries(account).filter(([key]) => !(ORG_MEMBERSHIP_PERMISSION_KEYS as readonly string[]).includes(key)))
  return { ...rest, ...permissions, permissions }
}

const prepareChangeAccountTypeImpl: UserStoreState['prepareChangeAccountType'] = async (user, accountType, organizationId, roster, permissions) => {
  const stored = await getDoc(doc(db, 'users', user.id))
  // An account that is not there is no account that names no company: it is refused as before.
  const account: Record<string, unknown> = stored.exists() ? stored.data() : { organizationId }
  const home = documentOrganizationId(account.organizationId)
  const isElsewhere = ownCompanyIsAnother({ organizationId, homeOrganizationId: home })
  const person = { ...(isElsewhere ? await withTogglesHere(user.id, account, organizationId) : account), id: user.id, email: user.email }
  // Rulebook 1.30.3: the roster screens hold one document per email (the fold), so a same-email duplicate was never
  // in `roster` and kept the old level — after admin → manager → admin the two documents disagreed and the fold could
  // show the stale one. Read this organisation's documents on the email so `accountTypeChangeWrites` updates them all.
  type Row = { id: string; email: string; organizationId?: string; accountNamesNoCompany?: boolean | null }
  const rows = new Map<string, Row>(
    roster.map((row) => [row.id, { id: row.id, email: row.email, organizationId: row.organizationId, accountNamesNoCompany: row.accountNamesNoCompany }])
  )
  const email = user.email.trim().toLowerCase()
  if (email.includes('@')) {
    try {
      const snapshot = await getDocs(
        query(collection(db, 'users'), where('organizationId', '==', organizationId), where('email', '==', email), limit(10))
      )
      for (const entry of snapshot.docs) {
        if (!rows.has(entry.id)) rows.set(entry.id, { id: entry.id, email, organizationId })
      }
    } catch (error) {
      console.warn('[userStore] same-email users read skipped', error)
    }
  }
  // Rulebook 1.31.0 (audit finding 3): same-email documents already listed in `members` get the new role too.
  const orgData = useOrganizationDocumentStore.getState().data
  // 1.191.0: for somebody whose account names another company, or none, this company's own document decides.
  const list = !home || isElsewhere ? await companyListNow(organizationId) : null
  const members =
    list?.members ?? (orgData && typeof orgData.members === 'object' && orgData.members ? (orgData.members as Record<string, unknown>) : null)
  const buildPlan = (rosterRows: Row[]) =>
    accountTypeChangeWrites({
      person,
      kind: accountType,
      organizationId,
      roster: rosterRows,
      permissions: (permissions as Record<string, unknown> | null | undefined) ?? null,
      members,
      creatorUserId: list?.creatorUserId ?? null,
    })
  const plan = buildPlan([...rows.values()])
  if (!plan.ok) throw new Error(plan.message)
  // Rulebook 1.12.2: one atomic batch — users documents, `members.{uid}` and the membership land together or not at
  // all. Before 1.12.2 the membership was written after the batch and a refusal there was swallowed, so a change
  // could stop half way (the rules read `members.{uid}` and the membership, the screens read the users document).
  // The membership is a merge-set of its role and nested `permissions` (admins may not read another person's
  // membership on older rules, so it cannot be read first); a missing one is created, status and dates are kept.
  const addTo = (batch: WriteBatch) => {
    const metadata = writeMetadataFields(auth?.currentUser?.uid, 'web') ?? {}
    for (const write of plan.writes) {
      const ref = doc(db, ...(write.path.split('/') as [string, ...string[]]))
      if (write.kind === 'membership') {
        const permissions: Record<string, boolean> = {}
        for (const key of ORG_MEMBERSHIP_PERMISSION_KEYS) {
          const value = (write.permissions as Record<string, unknown>)[key]
          if (typeof value === 'boolean') permissions[key] = value
        }
        batch.set(ref, { organizationId, role: write.role, permissions, updatedAt: serverTimestamp() }, { merge: true })
        continue
      }
      batch.update(ref, write.kind === 'userProfile' ? { ...write.fields, ...metadata, updatedAt: serverTimestamp() } : write.fields)
    }
  }
  const commit = () => {
    const batch = writeBatch(db)
    addTo(batch)
    return batch.commit()
  }
  // 1.191.0 (97): the level of an account that names no company goes on this company's list, the rest of the save may be
  // refused on the account: one batch, so both are stored or neither.
  return { commit, note: plan.note, ...(home ? {} : { alongside: addTo }) }
}

/** The level this company's own list gives somebody whose own company is another one (`organizationLevelFor`). */
const levelOnList = (organizationId: string, userId: string) => {
  const open = useOrganizationDocumentStore.getState()
  const members = open.organizationId === organizationId ? (open.data?.members as Record<string, unknown> | undefined) : undefined
  return organizationLevelFor({ organizationId, userId, membersRole: members?.[userId] }).level
}

const copyProfileOntoOperativeRow: UserStoreState['syncLinkedOperative'] = async (organizationId, saved, operatives, options) => {
  const now = options?.opened ? await useUserStore.getState().getUser(saved.id) : null
  // Details this company keeps that could not be read are not "none": what the page has is copied then.
  const given = options?.opened && now && (!now.detailsHere || now.detailsHere === 'loaded') ? savedOverStored(saved, options.opened, now) : saved
  // 26 Dec: of somebody whose own company is another one only this company's details go on its entry, never the account's.
  const user = given.detailsHere ? given : withDetailsHere(given, organizationId)
  // 1.179.0: the level on the account of somebody whose own company is another one is their level there; here they
  // may be an operative all the same (`organizationLevelFor`), and then their entry here follows this save too.
  const homeOrganizationId = user.homeOrganizationId || user.organizationId
  if (!user.permissions.operativeMode && !(ownCompanyIsAnother({ organizationId, homeOrganizationId }) && levelOnList(organizationId, user.id) === 'operative')) return
  const actor: LinkedRosterRowActor = options?.actor === 'self' ? 'self' : 'staff'
  const roster = options?.roster && options.roster.length > 0 ? options.roster : [user]
  const signedInEmail = actor === 'self' ? (auth?.currentUser?.email ?? '').trim().toLowerCase() : null
  // A staff save here asks about them as somebody of this company, though their account names another one: an entry linked
  // to them, or on an email this company gave them, is theirs too. Their own save stays as it was: the rules decide it.
  const visitor = actor === 'staff' && ownCompanyIsAnother({ organizationId, homeOrganizationId })
  const onEntries = visitor
    ? [...emailsGivenHere(organizationId, user.id), ...operatives.filter((row) => row.linkedUserId?.toLowerCase() === user.id.toLowerCase()).map((row) => row.email)]
    : []
  const emailClaims = await linkedRowEmailClaims(organizationId, [signedInEmail, user.email, options?.previousEmail, ...onEntries])
  const linked = linkedRosterRowFor({
    organizationId,
    user: { id: user.id, data: (visitor ? { ...user, organizationId } : user) as unknown as Record<string, unknown> },
    rows: operatives.map((row) => ({
      id: row.id,
      data: {
        email: row.email,
        linkedUserId: row.linkedUserId,
        isActive: row.isActive,
        // Which of several rows is the person's (`preferredOperativeRow`).
        qualifications: row.qualifications,
        qualificationCertificateURLs: row.qualificationCertificateURLs,
        qualificationExpiryDates: row.qualificationExpiryDates,
        updatedAt: row.updatedAt,
      },
    })),
    users: roster.map((row) => ({ id: row.id, data: row as unknown as Record<string, unknown> })),
    // The organisation's email claims (`userEmails/{email}`), so a row on a shared email goes to the claimed account.
    emailClaims,
    actor,
    // A person's own write is allowed only on the row on their signed-in email (firestore.rules), so that is the match.
    signedInEmail,
    previousEmail: options?.previousEmail ?? null,
  })
  if (!linked) return

  await securitySwitchesReady()
  const ref = doc(db, 'organizations', organizationId, 'operatives', linked.id)
  const stored = await getDoc(ref)
  // A profile save edits the person's row; a row that is gone is never created again (rulebook §1).
  if (!stored.exists()) return
  const write = linkedRosterRowProfileFields({
    user,
    row: stored.data(),
    actor,
    privatePay: privatePayFor(organizationId),
    organizationId,
    homeOrganizationId,
    previousMobile: options?.previousMobile,
  })
  if (Object.keys(write.set).length === 0 && write.remove.length === 0) return
  await updateDoc(ref, {
    ...firestoreUpdateFields(write),
    updatedAt: serverTimestamp(),
    ...(writeMetadataFields(auth?.currentUser?.uid, 'web') ?? {}),
  })
}

export const useUserStore = create<UserStoreState>(() => ({
  saving: false,
  error: null,

  getUser: async (userId, options) => {
    // The pay editor's own pay profile is read alongside the users document, not after it. It is used only when the
    // users document exists and the organisation open after that read is still the one it was started for;
    // otherwise `payEditorRead` reads as before (same reads, same result).
    const provisionalOrgId = useAuthStore.getState().organization?.id || ''
    const loadProfile = options?.payEditor ? startPayEditorProfileRead(provisionalOrgId, userId) : undefined
    const snap = await getDoc(doc(db, 'users', userId))
    if (!snap.exists()) return null
    const stored = snap.data() as Record<string, unknown>
    // 1.81.0 (review of #439): an organisation stored as a path or reference is read as its id (`documentOrganizationId`).
    const orgOnDoc = documentOrganizationId(stored.organizationId) || ''
    // Read after the users document, exactly as before.
    const openOrgId = useAuthStore.getState().organization?.id || ''
    // Rulebook 1.26.1 §8 (`payEditorStartingValues`): a pay editor's copy has the pay profile laid over only while
    // `privatePay` is on for the open organisation; off (and for every other caller) `stored` is used unchanged.
    const { record: data, payRefused } = options?.payEditor
      ? await payEditorRead(openOrgId || orgOnDoc, snap.id, stored, loadProfile)
      : { record: stored, payRefused: false }
    // Rulebook 1.81.0 §11: the person's name in the open organisation (`memberNameFor`); none → the users document's.
    const named = (user: User | null) => overlayMemberName(user, currentMemberNames(openOrgId))
    if (orgOnDoc) {
      const read = named(parseOrgUser(snap.id, { ...data, organizationId: orgOnDoc }))
      if (!read || !isOfAnotherCompany(openOrgId, read)) return read
      return asKeptHere(options?.payEditor ? { ...withTypeAsStored(openOrgId, read, data), ...(payRefused ? { payRefused } : {}) } : read, stored, openOrgId)
    }
    const fallback = openOrgId || useAuthStore.getState().user?.organizationId || ''
    if (!fallback) return named(parseOrgUser(snap.id, data))
    const user = named(parseOrgUser(snap.id, { ...data, organizationId: fallback }))
    // An account that names no company: their level is the one on this company's own list, as on the people list.
    return user && { ...atListedLevel(user, stored, fallback), accountNamesNoCompany: true }
  },

  saveUser: async (user, organizationId, previousEmail, options) => {
    const { commit } = await prepareSaveUserImpl(user, organizationId, previousEmail, options)
    await commit()
  },

  prepareSaveUser: (...args) => prepareSaveUserImpl(...args),
  transferSuperAdmin: async (organizationId, fromUserId, toUserId, roster) => {
    if (!organizationId || !toUserId || fromUserId === toUserId) return
    const orgSnap = await getDoc(doc(db, 'organizations', organizationId))
    const previousCreator = orgSnap.exists() ? String(orgSnap.data().creatorUserId || '') : ''
    // Rulebook 1.31.0 `superAdminTransferWrites`: one batch — the organisation's creator and members entry, the new
    // Super Admin (both self-manage toggles on), and every outgoing Super Admin (kept self-approved when they have no
    // line manager). Before 1.31.0 these were separate writes and the outgoing Super Admin lost self-approval.
    // 1.191.0: the account of somebody whose own company is another one is left alone, the signed-in person's too when
    // the list does not hold them.
    const self = useAuthStore.getState().user
    const people = self && !roster.some((row) => row.id.toLowerCase() === self.id.toLowerCase()) ? [...roster, self] : roster
    const writes = superAdminTransferWrites({
      organizationId,
      fromUserId,
      toUserId,
      previousCreatorUserId: previousCreator || null,
      roster: people.map((row) => ({
        id: row.id,
        email: row.email,
        organizationId: row.organizationId,
        homeOrganizationId: row.homeOrganizationId,
        accountNamesNoCompany: row.accountNamesNoCompany,
        isActive: row.isActive,
        role: row.role,
        isSuperAdmin: row.isSuperAdmin,
        ghost: row.ghost,
        formerUserIds: row.formerUserIds ?? [],
        assignedManagerUserIds: row.assignedManagerUserIds ?? null,
        assignedManagerUserId: row.assignedManagerUserId ?? null,
        hasNoLineManager: row.hasNoLineManager ?? null,
        permissions: row.permissions as unknown as Record<string, unknown>,
      })),
    })
    // Refused (1.196.0: a ghost has no login; 1.197.0: an account that names no company): never shown as passed on.
    if (!writes) throw new Error('Could not change super admin.')
    const batch = writeBatch(db)
    const metadata = writeMetadataFields(auth?.currentUser?.uid, 'web') ?? {}
    for (const write of writes) {
      const ref = doc(db, ...(write.path.split('/') as [string, ...string[]]))
      if (write.kind === 'membership') {
        // Admins may not read another person's membership: a merge-set of the nested flags (created when missing).
        const nested: Record<string, unknown> = {}
        const flat: Record<string, unknown> = {}
        for (const [key, value] of Object.entries(write.fields)) {
          if (key.startsWith('permissions.')) nested[key.slice('permissions.'.length)] = value
          else flat[key] = value
        }
        batch.set(ref, { organizationId, ...flat, permissions: nested, updatedAt: serverTimestamp() }, { merge: true })
      } else if (write.kind === 'userProfile') {
        batch.update(ref, { ...write.fields, ...metadata, updatedAt: serverTimestamp() })
      } else {
        batch.update(ref, { ...write.fields, updatedAt: serverTimestamp() })
      }
    }
    await batch.commit()
  },

  setUserActive: async (userId, isActive, organizationId, roster, opts) => {
    if (!isActive) {
      const existing = await getDoc(doc(db, 'users', userId))
      // 1.191.0 `isSuperAdminHere`: the mark on the account of somebody of another company is not this company's.
      const stored = existing.exists() ? existing.data() : {}
      const openId = organizationId?.trim() ?? ''
      const elsewhere = ownCompanyIsAnother({ organizationId: openId, homeOrganizationId: stored.organizationId })
      const creatorUserId = (elsewhere ? await companyListNow(openId) : listOf(openId))?.creatorUserId
      if (isSuperAdminHere({ organizationId, creatorUserId, person: { id: userId, organizationId: stored.organizationId, isSuperAdmin: stored.isSuperAdmin === true } })) {
        throw new Error(SUPER_ADMIN_NOT_DEACTIVATED_MESSAGE)
      }
    }
    const orgId = organizationId?.trim()
    if (!orgId) {
      opts?.onQueued?.()
      await updateDoc(doc(db, 'users', userId), { isActive, updatedAt: Timestamp.now() })
      return
    }
    // Rulebook 1.31.0 `userActiveWrites` (audit finding 9): every users document of the person in this organisation
    // (their same-email copies included) and the membership. Before 1.31.0 only one document changed. 1.33.0: the
    // person's own document is left out when it names another company, and the membership is only ever updated —
    // never created (a merge-set made a bare `{ accountActive }` membership).
    const person = (roster || []).find((row) => row.id === userId)
    const writes = userActiveWrites({
      organizationId: orgId,
      person: { id: userId, email: person?.email ?? null, organizationId: person?.organizationId ?? null },
      isActive,
      roster: (roster || []).map((row) => ({ id: row.id, email: row.email, organizationId: row.organizationId })),
    })
    const batch = writeBatch(db)
    const updatedAt = Timestamp.now()
    const actor = useAuthStore.getState().user
    const actorIsAdmin = Boolean(actor && (actor.isSuperAdmin || actor.permissions.adminAccess || actor.role === 'admin'))
    let profileWrites = 0
    const memberships: Array<{ path: string; fields: Record<string, unknown> }> = []
    for (const write of writes) {
      // A manager with the Operatives permission (1.31.0) writes the users documents only — memberships are admin writes.
      if (write.kind === 'membership') {
        if (actorIsAdmin) memberships.push(write)
        continue
      }
      batch.update(doc(db, ...(write.path.split('/') as [string, ...string[]])), { ...write.fields, updatedAt })
      profileWrites += 1
    }
    if (profileWrites === 0 && memberships.length === 0) {
      throw new Error('This account belongs to another company. Only an admin can change whether it is active here.')
    }
    opts?.onQueued?.()
    if (profileWrites > 0) await batch.commit()
    // Admins can update a membership but cannot read it: an update, so a missing membership stays missing (it fails
    // and is skipped once the users documents are saved, as on iOS). With no users document here, it is the change.
    for (const membership of memberships) {
      try {
        await updateDoc(doc(db, ...(membership.path.split('/') as [string, ...string[]])), { ...membership.fields, updatedAt })
        holdStatusHere(orgId, userId, isActive)
      } catch (error) {
        if (profileWrites === 0) throw error
      }
    }
  },


  deleteUser: async (userId, opts) => {
    // Pressed again after a delete that did not get to its end: the same plan is finished, never a new one.
    const resumed = await resumeUserDelete(opts?.organizationId, userId, opts?.onQueued)
    if (resumed) return resumed
    // Rulebook 1.10.0 §11 (`canDeleteUser`, `userDeleteWrites`): gate first, then one plan in order. The first
    // batch deletes users/{uid} with the documents only it guards, so a refusal changes nothing.
    const existing = await getDoc(doc(db, 'users', userId))
    const stored = existing.exists() ? (existing.data() as Record<string, unknown>) : {}
    const orgId = (opts?.organizationId || String(stored.organizationId || '')).trim()
    const email = (opts?.email || String(stored.email || '')).trim().toLowerCase()
    const target = parseOrgUser(userId, { ...stored, organizationId: orgId, email })
    const actor = useAuthStore.getState().user
    let creatorUserId: string | null = null
    if (orgId) {
      const orgSnap = await getDoc(doc(db, 'organizations', orgId)).catch(() => null)
      creatorUserId = orgSnap?.exists() ? String(orgSnap.data().creatorUserId || '') || null : null
    }
    // Rulebook 1.31.0 (owner decision 7): a manager with the Operatives permission deletes operatives too.
    const refusal = userDeleteRefusal(
      actor ? { id: actor.id, email: actor.email, role: staffAccountRole(actor), formerUserIds: actor.formerUserIds } : null,
      { id: userId, email, role: staffAccountRole(target), formerUserIds: parseFormerUserIds(stored), homeOrganizationId: stored.organizationId },
      {
        creatorUserId,
        organizationId: orgId,
        actorManagesOperatives: Boolean(actor && canManageOperatives(actor.permissions ? { ...actor.permissions, role: actor.role } : actor)),
      }
    )
    // The name as this company knows them, as on the screen.
    if (refusal) throw new Error(userDeleteRefusalText(refusal, opts?.roster?.find((row) => row.id === userId)?.firstName || stored.firstName))
    if (!orgId) throw new Error('Organisation not loaded.')

    const personIds = [userId, ...parseFormerUserIds(stored)]
    // P812: who else in the company has this email, and whose its claim is, read now. As the other reads of this plan: when
    // it cannot be read, nothing is deleted.
    const onEmail: AccountsOnEmail | null = email
      ? await readCompanyAccounts(orgId, email, { everybody: true, personId: userId }).catch((error: unknown) => {
          console.warn('[userStore] accounts on the email not read', error)
          throw new Error(USER_DELETE_EMAIL_UNREAD_MESSAGE)
        })
      : null
    // Data health 2 Dec (rows left behind): the person's rows are read by every stored spelling of their email, by their
    // own ids and by account link (`personRosterRowsReadPlan`); those that are theirs are kept (`personRosterRowBelongs`).
    const rowReads = personRosterRowsReadPlan({ ids: personIds, emails: [opts?.email, String(stored.email || ''), email] })
    const rowsFor = async (collectionName: 'operatives' | 'managers') => {
      const base = collection(db, 'organizations', orgId, collectionName)
      const found = new Map<string, UserDeleteRow & { data: Record<string, unknown> }>()
      const add = (id: string, data: Record<string, unknown>) => {
        const row = { id, data }
        if (found.has(id) || !personRosterRowBelongs(row, { ids: personIds, email, ...onEmail })) return
        found.set(id, { id, email: String(data.email || ''), userId: personRosterRowLink(row), ...storedPersonName(data), data })
      }
      try {
        const reads = rowReads.queries.map(({ field, op, values }) => getDocsFromServer(query(base, where(field, op, values))))
        for (const snap of await Promise.all(reads)) {
          for (const row of snap.docs) add(row.id, row.data() as Record<string, unknown>)
        }
        for (const id of rowReads.documentIds) {
          const own = await getDocFromServer(doc(db, 'organizations', orgId, collectionName, id))
          if (own.exists()) add(id, own.data() as Record<string, unknown>)
        }
      } catch (error: unknown) {
        // A row that is not seen would stay behind with its bookings, so nothing is deleted.
        console.warn(`[userStore] ${collectionName} rows not read`, error)
        throw new Error(USER_DELETE_ROWS_UNREAD_MESSAGE)
      }
      return Array.from(found.values())
    }
    const [operativeRows, managerRows] = await Promise.all([rowsFor('operatives'), rowsFor('managers')])
    const lookup = Array.from(
      new Set(
        [...personIds, ...operativeRows.map((row) => row.id), ...managerRows.map((row) => row.id)].flatMap((id) => [
          id,
          id.toUpperCase(),
          id.toLowerCase(),
        ])
      )
    )
    const bookings: Array<{ id: string; operativeId: string; dateMs: number }> = []
    const managerSiteBookings: Array<{ id: string; userId: string; dateMs: number }> = []
    for (let i = 0; i < lookup.length; i += 30) {
      const chunk = lookup.slice(i, i + 30)
      const [labour, site] = await Promise.all([
        getDocs(query(collection(db, 'organizations', orgId, 'bookings'), where('operativeId', 'in', chunk))),
        getDocs(query(collection(db, 'organizations', orgId, 'managerSiteBookings'), where('userId', 'in', chunk))),
      ])
      for (const row of labour.docs) {
        const parsed = parseBookingDocument(row.id, row.data() as Record<string, unknown>)
        if (parsed.ok) bookings.push({ id: row.id, operativeId: parsed.booking.operativeId, dateMs: parsed.booking.dateMs })
      }
      for (const row of site.docs) {
        const parsed = parseManagerSiteBookingDocument(row.id, row.data() as Record<string, unknown>)
        if (parsed.ok) managerSiteBookings.push({ id: row.id, userId: parsed.booking.userId, dateMs: parsed.booking.dateMs })
      }
    }
    const actorManagesOperatives = Boolean(
      actor && !(actor.isSuperAdmin || actor.permissions.adminAccess || actor.role === 'admin') &&
        canManageOperatives({ ...actor.permissions, role: actor.role })
    )
    // Rulebook 1.31.1 (fourth review, B-1): an operatives manager lists only the invitations they sent, so their query
    // names `invitedBy` (the rules refuse any other); an admin's lists every invitation on the email in the organisation.
    const invitationActorId = auth?.currentUser?.uid || actor?.id || ''
    // Rulebook 1.31.1 (fifth review, S-E): iOS stores invitedBy as the sender's email, web as their users id; an
    // operatives manager's clean-up asks for both (the rules let them read only invitations they sent).
    const invitationSenders = Array.from(
      new Set([invitationActorId, auth?.currentUser?.email || '', (auth?.currentUser?.email || '').toLowerCase(), actor?.email || ''].filter(Boolean))
    )
    // Rulebook 1.32.0 `invitationListConstraints`: this organisation and email; an operatives manager's also name
    // `invitedBy` (one query per sender value).
    // Rulebook 1.32.0 (review fix r274 S5): the email as stored (not pre-lowered); the helper asks both forms.
    const typedInvitationEmail = (opts?.email || String(stored.email || '')).trim()
    const invitationQueries = invitationListConstraints({
      organizationId: orgId,
      email: typedInvitationEmail,
      actorManagesOperatives,
      senderIds: invitationSenders,
    }).map((constraints) => query(collection(db, 'invitations'), ...constraints.map(([field, value]) => where(field, '==', value))))
    const invitationRows = new Map<string, { id: string; email: string }>()
    for (const q of invitationQueries) {
      // Rulebook 1.32.0 (`invitationReadErrorIsSkippable`): skip only an invitation read the rules refuse; any other
      // failure stops the delete before anything is written.
      const snap = await getDocs(q).catch((error: unknown) => {
        if (invitationReadErrorIsSkippable((error as { code?: unknown })?.code)) return null
        throw error
      })
      for (const row of snap?.docs ?? []) invitationRows.set(row.id, { id: row.id, email: String(row.data().email || '') })
    }
    const invitations = Array.from(invitationRows.values())
    const orgData = useOrganizationDocumentStore.getState().data
    const orgMembers = orgData && typeof orgData.members === 'object' && orgData.members ? (orgData.members as Record<string, unknown>) : null
    // Rulebook 1.59.0 §11: keep a former-person record when they have bookings, leave, pay history or timesheets, so
    // old bookings read "Former: Jane Smith" (`formerPersonRecordNeeded`, `formerPersonRecordFields`).
    const allPersonIds = Array.from(new Set([...personIds, ...operativeRows.map((row) => row.id), ...managerRows.map((row) => row.id)]))
    const keepFormer = await formerPersonNeededFor(db, orgId, allPersonIds, {
      bookings: bookings.length,
      managerSiteBookings: managerSiteBookings.length,
    }, [String(stored.email || ''), ...operativeRows.map((row) => String(row.data.email || ''))].filter((email) => email.trim()))
    // Review of #370 (M1): each record holds only what its deleted document carries (the rules check it against that
    // document) — the person's own record from their users document, and one per deleted operatives / managers row.
    const deletedBy = auth?.currentUser?.uid || actor?.id || ''
    const idList = (value: unknown) => (Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [])
    // Read as the rules read them: anything that is not text is '' (a stored null is never "null").
    const str = (value: unknown) => (typeof value === 'string' ? value : '')
    // Review of #370 (S1, judgement call): only an admin writes the record of an invite placeholder (not signed up) or
    // of an operatives / managers row — an operatives manager could create or edit those documents first. Their delete
    // leaves it out and they are told (`formerRecordSkipped`); an admin can link the id later in Data health.
    const adminDelete = !actorManagesOperatives
    const placeholder = stored.passwordSet !== true
    // An entry with the account's own id needs no record of its own: the person's record above has that id.
    const rowUnrecorded = [...operativeRows, ...managerRows].some((row) => row.id.toLowerCase() !== userId.toLowerCase())
    const formerRecordSkipped = keepFormer && !adminDelete && (placeholder || rowUnrecorded)
    const formerPerson = keepFormer && (adminDelete || !placeholder)
      ? formerPersonRecordFields({
          person: {
            id: userId,
            firstName: str(stored.firstName),
            surname: str(stored.surname),
            lastName: str(stored.lastName),
            displayName: str(stored.displayName) || null,
            name: str(stored.name) || null,
            email: str(stored.email),
            formerUserIds: idList(stored.formerUserIds),
            sameEmailUserIds: idList(stored.sameEmailUserIds),
          },
          deletedBy,
        })
      : null
    const formerRows: Record<string, { fields: Record<string, unknown>; serverTimestampFields: string[] }> = {}
    if (keepFormer && adminDelete) {
      for (const [collectionName, rows] of [['operatives', operativeRows], ['managers', managerRows]] as const) {
        for (const row of rows) {
          const data = row.data
          const record = formerPersonRecordFields({
            person: {
              id: row.id,
              firstName: str(data.firstName),
              lastName: str(data.lastName),
              surname: str(data.surname),
              displayName: str(data.displayName) || null,
              name: str(data.name) || null,
              email: str(data.email),
              linkedIds: [data.linkedUserId, data.userId, data.uid],
            },
            deletedBy,
          })
          if (record) formerRows[`${collectionName}/${row.id}`] = record
        }
      }
    }
    const steps = userDeleteWrites({
      formerPerson,
      formerRows,
      actorManagesOperatives,
      // 1.31.0: remove `members.{uid}` only when it is listed (an operatives manager may remove only a listed entry).
      listedInMembers: orgMembers ? Object.prototype.hasOwnProperty.call(orgMembers, userId) : true,
      orgId,
      user: {
        id: userId,
        email,
        role: staffAccountRole(target),
        formerUserIds: parseFormerUserIds(stored),
        ghost: stored.ghost === true,
        passwordSet: stored.passwordSet === true,
      },
      actorUserId: auth?.currentUser?.uid || actor?.id || '',
      platform: 'web',
      ...onEmail,
      bookings,
      managerSiteBookings,
      operativeRows,
      // Review of #490 (finding 3): only admins delete managers rows (firestore.rules), so an operatives manager's plan
      // leaves them out — otherwise the whole row step is refused after users/{id} is gone and the operatives row stays.
      managerRows: actorManagesOperatives ? [] : managerRows,
      invitations,
      nowIso: new Date().toISOString(),
      tz: organizationTimeZone(orgData && typeof orgData.countryCode === 'string' ? orgData.countryCode : null),
    })
    // Each step is looked at on the server when it is refused, and what did not finish is kept for a second press.
    return runUserDelete(
      {
        organizationId: orgId,
        userId,
        accountOrganizationId: stored.organizationId,
        steps,
        formerRecordSkipped,
        onEmail: onEmail ?? undefined,
        // Rulebook 1.31.0 §13: the admins hear that an operative was deleted, never the actor (`operativeDeletedNotice`,
        // 1.178.0). Best effort — the delete is done.
        onGone: () => {
          if (!target) return
          void notifyOperativeDeleted({
            organizationId: orgId,
            person: { id: userId, firstName: target.firstName, surname: target.surname, email, role: staffAccountRole(target) },
            actor,
            users: opts?.roster ?? [],
          }).catch((error) => console.warn('[userStore] operative_deleted notice skipped', error))
        },
      },
      opts?.onQueued
    )
  },

  removeFromManagedJobs: async (person, change, organizationId, roster, onEmail) => {
    const org = organizationId.trim()
    if (!org) return 0
    const [projects, smallWorks, managers] = await Promise.all([
      getDocs(collection(db, 'organizations', org, 'projects')),
      getDocs(collection(db, 'organizations', org, 'smallWorks')),
      getDocs(collection(db, 'organizations', org, 'managers')).catch(() => null),
    ])
    const ids = (value: unknown) => (Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [])
    const jobs = [
      ...projects.docs.map((row) => ({ row, collection: 'projects' as const })),
      ...smallWorks.docs.map((row) => ({ row, collection: 'smallWorks' as const })),
    ].map(({ row, collection: kind }) => {
      const data = row.data() as Record<string, unknown>
      return {
        id: row.id,
        collection: kind,
        managerId: typeof data.managerId === 'string' ? data.managerId : null,
        managerIds: ids(data.managerIds),
        managerUserIds: ids(data.managerUserIds),
        assignedManagerUserIds: ids(data.assignedManagerUserIds),
      }
    })
    // Rulebook 1.31.0 `jobManagerRemovalWrites`: every id of the person (same-email documents, the catalogue rows on
    // their email) off each job; the job stays, with no manager when none is left.
    const writes = jobManagerRemovalWrites({
      organizationId: org,
      person: { id: person.id, email: person.email, role: person.role, formerUserIds: person.formerUserIds ?? [], ...person.permissions },
      change,
      jobs,
      roster: roster.map((row) => ({ id: row.id, email: row.email, isActive: row.isActive, formerUserIds: row.formerUserIds ?? [] })),
      managers:
        managers?.docs.map((row) => ({
          id: row.id,
          email: String(row.data().email || ''),
          userId: personRosterRowLink({ id: row.id, data: row.data() }),
          ...storedPersonName(row.data()),
        })) ?? [],
      ...onEmail,
    })
    if (writes.length === 0) return 0
    const metadata = writeMetadataFields(auth?.currentUser?.uid, 'web') ?? {}
    for (let i = 0; i < writes.length; i += 400) {
      const batch = writeBatch(db)
      for (const write of writes.slice(i, i + 400)) {
        batch.update(doc(db, ...(write.path.split('/') as [string, ...string[]])), {
          ...firestoreUpdateFields({ set: write.set, remove: write.remove }),
          ...metadata,
          updatedAt: serverTimestamp(),
        })
      }
      await batch.commit()
    }
    const name = personSignatureName(person)
    const text = jobManagerRemovedNoticeText(name, writes.length)
    void notifyCompanyActivity({
      organizationId: org,
      type: JOB_MANAGER_REMOVED_NOTICE_TYPE,
      title: text.title,
      message: text.message,
      relatedId: person.id,
      actor: useAuthStore.getState().user,
      users: roster,
    }).catch((error) => console.warn('[userStore] job_manager_removed notice skipped', error))
    return writes.length
  },

  sendPasswordReset: async (user, organizationId) => {
    // Review of #361: an admin's reset is not the public forgot-password route (no per-email cap; the server checks
    // the caller may edit this person and reports the real result).
    const orgId = organizationId || useAuthStore.getState().organization?.id || ''
    const response = await fetch('/api/users/send-password-reset', {
      method: 'POST',
      headers: await jsonAuthHeaders(),
      body: JSON.stringify({ organizationId: orgId, userId: user.id }),
    })
    if (response.ok) return
    const data = (await response.json().catch(() => ({}))) as { error?: string }
    throw new Error(data.error || 'Failed to send password reset.')
  },

  applyAccountType: (user, accountType) => applyAccountTypeChange(user, accountType),

  changeAccountType: async (user, accountType, organizationId, roster, permissions) => {
    const { commit, note } = await prepareChangeAccountTypeImpl(user, accountType, organizationId, roster, permissions)
    await commit()
    return note
  },

  prepareChangeAccountType: (...args) => prepareChangeAccountTypeImpl(...args),
  createGhost: async (input) => createGhostOperative(input),

  syncLinkedOperative: async (organizationId, user, operatives, options) => {
    await copyProfileOntoOperativeRow(organizationId, user, operatives, options)
    const elsewhere = ownCompanyIsAnother({ organizationId, homeOrganizationId: user.homeOrganizationId || user.organizationId })
    if (elsewhere && options?.actor !== 'self' && typeof options?.activeHere === 'boolean') {
      const { activeHere, roster = [] } = options
      const write = () => writeStaffRowsActive(organizationId, user, activeHere, levelOnList(organizationId, user.id), roster)
      const written = staffRowsQueue.then(write, write)
      staffRowsQueue = written.catch(() => undefined)
      await written
    }
  },

}))

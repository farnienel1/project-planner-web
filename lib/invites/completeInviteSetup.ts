import {
  inviteAcceptWrites,
  inviteMembershipWrites,
  invitationProfileFields,
  invitePayProfileCopyWrite,
} from '@/lib/canonical/inviteAccept'
import { PAY_PROFILES_COLLECTION } from '@/lib/canonical/payProfile'
import { MEMBER_LINE_MANAGERS_COLLECTION } from '@/lib/canonical/orgLineManagers'
import { writeMetadataFields } from '@/lib/canonical/writeMetadata'
import { parseUserEmailClaim } from '@/lib/canonical/inviteEmailClaim'
import { inviteAcceptPlaceholderFields } from '@/lib/canonical/ghostOperatives'
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  type UserCredential,
} from 'firebase/auth'
import { deleteDoc, doc, getDoc, runTransaction, serverTimestamp, setDoc, Timestamp, updateDoc, writeBatch } from 'firebase/firestore'
import { waitForOrganizationClaims } from '@/lib/auth/authClaimsRefresh'
import { withSignedOutFlagLifted } from '@/lib/auth/mfa/mfaClient'
import { getFirebaseAuth, getFirebaseDb } from '@/lib/firebase/ensureFirebase'
import { isValidUuid } from '@/lib/security/validation'
import { ensurePrimaryOrgMembership } from '@/lib/orgMembership/membershipService'
import { writeWebActiveOrg } from '@/lib/orgMembership/webActiveOrg'
import { ageConfirmationWriteFields } from '@/lib/legal/ageConfirmation'
import { isAnonymisedDeletedProfile } from '@/lib/canonical/userRosterSegment'
import { inviteMigrationFormerIdWriteFields } from '@/lib/canonical/userProfile'
import { moveTaxIds } from '@/lib/sensitiveProfile/taxIdsService'
import { invitationUsedWriteFields } from '@/lib/canonical/createDocuments'
import { sharedDocumentPayWrite } from '@/lib/canonical/payProfile'
import { privatePayFor, securitySwitchesReady } from '@/lib/access/securitySwitches'
import { MEMBER_NAMES_COLLECTION, memberNameJoinEntry, memberNameWriteFields, type NamedPerson } from '@/lib/canonical/memberNames'
import { clearPendingJoinName, savePendingJoinName } from '@/lib/staff/pendingJoinName'
import { askForStaffEntries } from '@/lib/staff/staffEntries'

/**
 * Rulebook 1.82.0 §11 (owner 24 Nov, item 3): joining an organisation gives the person their own name there —
 * `memberNames/{uid}`, from the invitation's placeholder, else the invitation, else the account (`memberNameJoinEntry`)
 * — so a name edit in another of their organisations never changes it. Create-only (read in a transaction, never over
 * an entry), after the auth claims cover the organisation (the rules let a member write their own entry). A refusal
 * never stops the setup: the app creates the entry when the person first opens the organisation (`memberNamesLive`).
 */
async function ensureJoinMemberName(authUid: string, organizationId: string, candidates: ReadonlyArray<NamedPerson | null | undefined>) {
  const name = memberNameJoinEntry(candidates)
  const fields = name ? memberNameWriteFields({ ...name, writerUserId: authUid, platform: 'web' }) : null
  if (!fields) return
  // Kept on this device first, so a refusal (claims not on the token yet) or a lost connection still names the
  // person with the inviting company's name when they first open it (`memberNamesLive`), never the account's.
  savePendingJoinName(authUid, organizationId, name)
  const db = getFirebaseDb()
  const ref = doc(db, 'organizations', organizationId, MEMBER_NAMES_COLLECTION, authUid)
  try {
    await runTransaction(db, async (transaction) => {
      const snap = await transaction.get(ref)
      if (!snap.exists()) transaction.set(ref, { ...fields, updatedAt: serverTimestamp() })
    })
    clearPendingJoinName(authUid, organizationId)
  } catch (error) {
    console.warn('Organisation name not written on join; it is created when the organisation is first opened', error instanceof Error ? error.message : 'unknown')
  }
}

export type InvitationSummary = {
  invitationId: string
  email: string
  firstName: string
  surname: string
  organizationId: string
}

type InvitationRecord = InvitationSummary & {
  claimedUserId?: string
  permissions?: Record<string, boolean>
  role?: string
  employmentType?: string
  payBasis?: string
  dayRate?: number
  hourlyRate?: number
  /** The stored invitation (rulebook 1.11.0: accepting applies exactly what it stores). */
  raw: Record<string, unknown>
}

function asRecord(data: unknown): Record<string, unknown> {
  return data && typeof data === 'object' ? (data as Record<string, unknown>) : {}
}

function stringField(data: Record<string, unknown>, key: string): string {
  return typeof data[key] === 'string' ? data[key].trim() : ''
}

/**
 * The userEmails claim is this invite's placeholder, not the Auth uid.
 * A Deleted-user tombstone is never the invite and must not be migrated.
 */
export function invitePlaceholderIdToMigrate(params: {
  claimedUserId?: string | null
  authUid: string
  claimedUser?: Parameters<typeof isAnonymisedDeletedProfile>[0]
}): string {
  const claimed = typeof params.claimedUserId === 'string' ? params.claimedUserId.trim() : ''
  const authUid = params.authUid.trim()
  if (!claimed || !authUid || claimed === authUid) return ''
  if (isAnonymisedDeletedProfile(params.claimedUser ?? null)) return ''
  return claimed
}

export async function fetchInvitationSummary(invitationId: string): Promise<InvitationSummary> {
  const record = await loadInvitationRecord(invitationId)
  return {
    invitationId: record.invitationId,
    email: record.email,
    firstName: record.firstName,
    surname: record.surname,
    organizationId: record.organizationId,
  }
}

async function loadInvitationRecord(invitationId: string): Promise<InvitationRecord> {
  if (!isValidUuid(invitationId)) {
    throw new Error('Invitation not found')
  }

  const db = getFirebaseDb()
  const snap = await getDoc(doc(db, 'invitations', invitationId))
  if (!snap.exists()) {
    throw new Error('Invitation not found')
  }

  const invitation = asRecord(snap.data())
  if (invitation.isUsed === true) {
    throw new Error('This invitation has already been used')
  }

  const permissions =
    invitation.permissions && typeof invitation.permissions === 'object'
      ? (invitation.permissions as Record<string, boolean>)
      : undefined
  const claimedUserId =
    stringField(invitation, 'userId') ||
    stringField(invitation, 'invitedUserId') ||
    stringField(invitation, 'placeholderUserId')

  return {
    invitationId,
    email: stringField(invitation, 'email'),
    firstName: stringField(invitation, 'firstName'),
    surname: stringField(invitation, 'surname'),
    organizationId: stringField(invitation, 'organizationId'),
    claimedUserId: claimedUserId || undefined,
    permissions,
    role: stringField(invitation, 'role') || undefined,
    employmentType: stringField(invitation, 'employmentType') || undefined,
    payBasis: stringField(invitation, 'payBasis') || undefined,
    dayRate: typeof invitation.dayRate === 'number' ? invitation.dayRate : undefined,
    hourlyRate: typeof invitation.hourlyRate === 'number' ? invitation.hourlyRate : undefined,
    raw: invitation,
  }
}

async function authWithPassword(email: string, password: string): Promise<UserCredential> {
  const auth = getFirebaseAuth()
  try {
    return await createUserWithEmailAndPassword(auth, email, password)
  } catch (error) {
    const code =
      error && typeof error === 'object' && 'code' in error
        ? String((error as { code?: string }).code)
        : ''
    if (code === 'auth/email-already-in-use') {
      try {
        return await signInWithEmailAndPassword(auth, email, password)
      } catch (signInError) {
        const signInCode = signInError && typeof signInError === 'object' && 'code' in signInError ? String((signInError as { code?: string }).code) : ''
        if (signInCode === 'auth/wrong-password' || signInCode === 'auth/invalid-credential') {
          throw new Error(
            'This email already has a Project Planner login. Enter the password of that login here. If you have forgotten it, press Forgot password? on the sign-in page first, then open this link again.'
          )
        }
        throw signInError
      }
    }
    throw error
  }
}

/** The login of the person invited, made new or signed in, also where somebody signed out in this browser before. */
export function logInForInvitation(email: string, password: string): Promise<UserCredential> {
  return withSignedOutFlagLifted(() => authWithPassword(email, password))
}

/**
 * Own-email claim only, read after Auth exists. A denied read is not "no claim":
 * falling through would write a profile without the placeholder, so let it surface.
 */
async function claimedUserIdAfterSignIn(organizationId: string, email: string): Promise<string> {
  const db = getFirebaseDb()
  const snap = await getDoc(doc(db, 'organizations', organizationId, 'userEmails', email))
  return parseUserEmailClaim(snap.data()) ?? ''
}

/** users/{authUid} from an earlier Continue that failed after the profile write. */
async function loadOwnUserIfSetUp(authUid: string): Promise<Record<string, unknown> | null> {
  const db = getFirebaseDb()
  const snap = await getDoc(doc(db, 'users', authUid))
  if (!snap.exists()) return null
  const data = asRecord(snap.data())
  return data.passwordSet === true ? data : null
}

async function loadPlaceholderIfOwnInvite(userId: string): Promise<Record<string, unknown> | null> {
  if (!userId) return null
  const db = getFirebaseDb()
  try {
    const snap = await getDoc(doc(db, 'users', userId))
    if (!snap.exists()) return null
    return asRecord(snap.data())
  } catch (error) {
    console.warn('Invite placeholder could not be read; profile built from the invitation', userId, error)
    return null
  }
}

function userDocFromInvitation(record: InvitationRecord, now: Timestamp): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    email: record.email.toLowerCase().trim(),
    firstName: record.firstName,
    surname: record.surname,
    organizationId: record.organizationId,
    passwordSet: true,
    isActive: true,
    accountConfirmed: true,
    updatedAt: now,
    ...ageConfirmationWriteFields(now),
  }
  // Rulebook 1.11.0 `invitationProfileFields`: exactly what Add User stored — role, permissions, pay, line manager.
  Object.assign(payload, invitationProfileFields(record.raw))
  return payload
}

/**
 * Rulebook 1.10.0 (H3, `inviteAcceptWrites` mode `existingAccount`) and 1.11.0 (`inviteMembershipWrites`): an account
 * that already exists in another company. Its profile is never rewritten and the placeholder (the in-organisation row
 * with the invited pay and line manager) stays. One batch creates the membership with exactly the invitation's role
 * and permissions, adds `members.{uid}` with that role and marks the invitation used; the security rules accept it
 * only for this genuine, unused invitation to the signed-in email.
 */
async function acceptIntoAnotherCompany(authUid: string, record: InvitationRecord, invitationId: string) {
  const db = getFirebaseDb()
  const now = Timestamp.now()
  const writes = inviteMembershipWrites({ invitation: record.raw, invitationId, authUid, now })
  if (!writes) throw new Error('Invitation not found')
  const batch = writeBatch(db)
  batch.set(doc(db, 'users', authUid, 'orgMemberships', writes.organizationId), writes.membership)
  // Rulebook 1.88.0 §8, §11: the line manager the inviter set becomes this company's own record for the person
  // (`memberLineManagers/{uid}`, exactly as on the invitation; the rules accept it only in this accept batch).
  if (writes.lineManagerRecord) {
    batch.set(doc(db, 'organizations', writes.organizationId, MEMBER_LINE_MANAGERS_COLLECTION, authUid), writes.lineManagerRecord)
  }
  batch.update(doc(db, 'organizations', writes.organizationId), { [writes.membersField]: writes.role })
  batch.update(doc(db, 'invitations', invitationId), invitationUsedWriteFields(now).set)
  try {
    await batch.commit()
  } catch {
    throw new Error(
      'This email already has a Project Planner account, but the invitation could not be accepted. Ask an admin of the inviting company to send a new invitation.'
    )
  }
  await skipCodeAfterSetup(invitationId)
}

/** The invitation is used by now: a lost connection here must not end the setup, the sign-in then asks for the emailed code. */
async function skipCodeAfterSetup(invitationId: string) {
  try {
    const { grantMfaSkip } = await import('@/lib/auth/mfa/mfaClient')
    await grantMfaSkip({ invitationId })
  } catch (error) {
    console.warn('The emailed code could not be skipped after an invitation', error instanceof Error ? error.message : 'unknown')
  }
}

/** `joinedCompanyId`: the company whose invitation somebody with an account already just accepted, to be opened now. */
export async function completeInvitationPasswordSetup(params: {
  invitationId: string
  password: string
}): Promise<{ joinedCompanyId: string | null }> {
  const record = await loadInvitationRecord(params.invitationId)
  const email = record.email.toLowerCase().trim()
  if (!email || !record.organizationId) {
    throw new Error('Invitation not found')
  }

  const authResult = await logInForInvitation(email, params.password)
  const authUid = authResult.user.uid
  const db = getFirebaseDb()
  const now = Timestamp.now()

  // 1. Auth exists. 2. Read only this email's claim (rules: emailKey == token email).
  const claimedUserId = await claimedUserIdAfterSignIn(record.organizationId, email)
  // The claim is authoritative; the invitation only hints when the claim already moved to authUid.
  const hintedId = claimedUserId && claimedUserId !== authUid ? claimedUserId : record.claimedUserId || claimedUserId
  // 3. Read the placeholder the claim names (rules: its email must be this token email).
  const claimedUser = hintedId && hintedId !== authUid ? await loadPlaceholderIfOwnInvite(hintedId) : null
  const placeholderId = invitePlaceholderIdToMigrate({
    claimedUserId: hintedId,
    authUid,
    claimedUser,
  })
  const ownPlaceholder = Boolean(placeholderId && claimedUser && !isAnonymisedDeletedProfile(claimedUser))
  const ownUser = await loadOwnUserIfSetUp(authUid)
  // Rulebook 1.10.0 (H3) `inviteAcceptWrites`: whether users/{authUid} is written, whether the placeholder moves and
  // goes, and the role — from the invitation, never another company's profile.
  const plan = inviteAcceptWrites({
    existingProfile: ownUser,
    placeholder: ownPlaceholder ? claimedUser : null,
    invitation: { ...record, organizationId: record.organizationId },
    // Rulebook 1.59.0: the placeholder is removed only when the account already lists its id (formerUserIds).
    placeholderId: ownPlaceholder ? placeholderId : null,
  })
  const migrating = plan.movePlaceholder && ownPlaceholder

  if (plan.mode === 'existingAccount' && plan.joinsAnotherCompany) {
    await acceptIntoAnotherCompany(authUid, record, params.invitationId)
    // Pressing Continue chose this company (`chooseSessionOrganization`): it opens, not the one this browser had open. Held
    // here too, because the step with the emailed code keeps nothing of the address.
    writeWebActiveOrg(authUid, record.organizationId)
    // Rulebook 1.32.4 §16: the new company reaches the rules through the auth claims; wait (bounded) for them.
    await waitForOrganizationClaims(authResult.user, record.organizationId)
    // 1.82.0: the name the inviting company typed (its placeholder, else the invitation), never the other company's.
    await ensureJoinMemberName(authUid, record.organizationId, [claimedUser, record, ownUser])
    await askForStaffEntries(record.organizationId)
    // Again at the end: the sign-in above reads the remembered company, checks it and writes the same one back.
    writeWebActiveOrg(authUid, record.organizationId)
    return { joinedCompanyId: record.organizationId }
  }

  // 4. Copy the placeholder onto users/{authUid} (self-create; rules accept a claim that
  //    still names this invite's pending placeholder).
  const nextUser = migrating && claimedUser
    ? {
        // Rulebook 1.34.0 (`inviteAcceptWrites` dropPlaceholderFields): a ghost given app access stops being a ghost.
        ...inviteAcceptPlaceholderFields(claimedUser),
        email,
        organizationId: record.organizationId,
        passwordSet: true,
        accountConfirmed: true,
        updatedAt: now,
        ...ageConfirmationWriteFields(now),
        // Bookings, leave, and warning exclusions saved under the placeholder id stay with this person.
        ...inviteMigrationFormerIdWriteFields({
          placeholderId,
          authUid,
          existing: claimedUser,
        }),
      }
    : userDocFromInvitation(record, now)
  if (plan.writeProfile) {
    // Rulebook 1.26.0 (`sharedDocumentPayWrite`): with `privatePay` on, the new account's users document carries no
    // pay (the rules refuse it, and a person never writes their own pay profile). The invited pay stays on the
    // placeholder's pay profile, which readers find through the account's `formerUserIds`.
    await securitySwitchesReady()
    const accountUser = sharedDocumentPayWrite(nextUser, { privatePay: privatePayFor(record.organizationId) })
    // Rulebook 1.31.1 (F5): the account is created only with proof of the emailed invitation — its secret id on the new
    // users document and the invitation marked used in the same batch (firestore.rules inviteBeingAccepted). A sign-up
    // that only knows the invitee's email cannot take the placeholder.
    const batch = writeBatch(db)
    batch.set(doc(db, 'users', authUid), { ...accountUser, invitationId: params.invitationId })
    // Rulebook 1.31.1 (fourth review, S-1): the membership is written in the same batch, in the `inviteMembershipWrites`
    // shape the rules accept from an invitee (`membershipFromInvitation`). Written later, a non-admin invitee's own
    // membership write was refused after the account existed, and a retry then found the invitation used.
    const membershipWrite = inviteMembershipWrites({ invitation: record.raw, invitationId: params.invitationId, authUid, now, homeAccount: true })
    if (membershipWrite) {
      batch.set(doc(db, 'users', authUid, 'orgMemberships', membershipWrite.organizationId), membershipWrite.membership)
    }
    batch.update(doc(db, 'invitations', params.invitationId), invitationUsedWriteFields(now).set)
    await batch.commit()
  }

  // 4b. Move the placeholder's tax ids (users/{id}/private/taxIds) before the placeholder goes — only now that
  //     users/{authUid} is written.
  if (migrating) {
    try {
      await moveTaxIds(placeholderId, authUid)
    } catch (error) {
      console.warn('Invite tax ids were not moved; an admin can re-enter them', error instanceof Error ? error.message : 'unknown')
    }
  }

  // 4c. Rulebook 1.27.0 (§8, §11, owner decision 6) `invitePayProfileCopyWrite`: with `privatePay` on, the invited rate
  //     lives on the placeholder's pay profile. Copy it, exactly, to the account's own pay profile while the claim
  //     still names the placeholder (the rules allow this one create only then). Off: nothing is read or written.
  if (migrating) {
    await securitySwitchesReady()
    const privatePay = privatePayFor(record.organizationId)
    if (privatePay) {
      try {
        const profiles = (id: string) => doc(db, 'organizations', record.organizationId, PAY_PROFILES_COLLECTION, id)
        const [placeholderSnap, accountSnap] = await Promise.all([
          getDoc(profiles(placeholderId)),
          getDoc(profiles(authUid)).catch(() => null),
        ])
        const copy = invitePayProfileCopyWrite({
          privatePay,
          authUid,
          placeholderId,
          placeholderProfile: placeholderSnap.exists() ? (placeholderSnap.data() as Record<string, unknown>) : null,
          accountProfile: accountSnap && accountSnap.exists() ? (accountSnap.data() as Record<string, unknown>) : null,
        })
        if (copy) {
          await setDoc(profiles(copy.subjectId), {
            ...copy.set,
            updatedAt: serverTimestamp(),
            ...(writeMetadataFields(authUid, 'web') ?? {}),
          })
        }
      } catch (error) {
        // The rate stays on the placeholder's profile (readers find it through formerUserIds); an admin can save it.
        console.warn('Invited rate was not copied to the new pay profile', error instanceof Error ? error.message : 'unknown')
      }
    }
  }

  // 5. Point the claim at authUid.
  if (plan.claimToAccount) {
    await setDoc(doc(db, 'organizations', record.organizationId, 'userEmails', email), {
      userId: authUid,
    })
  }

  // 6. Remove the placeholder (best effort; it is not an Auth uid).
  if (migrating) {
    try {
      await deleteDoc(doc(db, 'users', placeholderId))
    } catch (error) {
      console.warn('Invite placeholder left in place after password setup', placeholderId, error)
    }
  }

  // The membership normally came with the account (step 4). An account created before 1.31.1 may lack one; that write
  // is an admin's for a non-admin, so a refusal here never stops the setup.
  try {
    await ensurePrimaryOrgMembership(authUid, record.organizationId, plan.role)
  } catch (error) {
    console.warn('Organisation membership not written; the users document still names the organisation', error instanceof Error ? error.message : 'unknown')
  }

  // 7. The invitation was marked used with the account (step 4). A retried Continue whose account already exists marks it
  //    here; the rules allow that only when the account carries this invitation's id (rulebook 1.31.1, F5).
  // Rulebook 1.9.0 `invitationUsedWriteFields`: a partial update, never a rewrite of the invitation.
  if (!plan.writeProfile) {
    try {
      await updateDoc(doc(db, 'invitations', params.invitationId), invitationUsedWriteFields(Timestamp.now()).set)
    } catch (error) {
      console.warn('Invitation left unused after a retried setup', error instanceof Error ? error.message : 'unknown')
    }
  }
  // Rulebook 1.32.4 §16: the app opens this company next; its rules read the auth claims the function sets from the
  // documents written above. Wait (bounded) until the token carries them.
  await waitForOrganizationClaims(authResult.user, record.organizationId)
  await ensureJoinMemberName(authUid, record.organizationId, [claimedUser, record, nextUser, ownUser])
  await skipCodeAfterSetup(params.invitationId)
  // Rulebook 1.202.0 §11: their entry on Operatives or Managers, without which nobody can pick them for a task. A failure
  // never stops the setup: a manager's or an admin's next visit makes it (`staffEntriesLive`).
  await askForStaffEntries(record.organizationId)
  // Invited again by their own company: a third one may be open in this browser.
  if (plan.mode === 'existingAccount') {
    writeWebActiveOrg(authUid, record.organizationId)
    return { joinedCompanyId: record.organizationId }
  }
  return { joinedCompanyId: null }
}

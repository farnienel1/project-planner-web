import { collection, doc, getDoc, getDocs, query, serverTimestamp, setDoc, Timestamp, where, writeBatch } from 'firebase/firestore'
import { getFirebaseDb } from '@/lib/firebase/ensureFirebase'
import { normalizeLineManagerIds, permissionsToFirestoreMap } from '@/lib/firebase/userPayload'
import { EMAIL_ALREADY_USED_MESSAGE, invitePlaceholderUserCreateFields, payProfileWriteFieldsFromProfileWrite, PAY_PROFILES_COLLECTION, sharedDocumentPayWrite, userMissingLevel, writeMetadataFields } from '@/lib/canonical'
import { privatePayFor, securitySwitchesReady } from '@/lib/access/securitySwitches'
import { invitationCreateFields } from '@/lib/canonical/createDocuments'
import { newUuid } from '@/lib/firebase/firestoreUtils'
import { createWritePayload } from '@/lib/firebase/partialWrite'
import { withTimeout } from '@/lib/client/withTimeout'
import { confirmedWrite, type WaitingWrite } from '@/lib/works/watchWrite'
import {
  invitationReadErrorIsSkippable,
  inviteEmailOrgLookupConstraints,
  inviteWritesOperativeProfile,
  resolveInviteEmailClaim,
  type InviteEmailClaimUser,
  parseUserEmailClaim,
} from '@/lib/canonical/inviteEmailClaim'
import { userCreateRequiresAgeConfirmation } from '@/lib/canonical/userProfile'
import type { UserPermissions } from '@/types'
import { saveTaxIds, taxIdsValidationError } from '@/lib/sensitiveProfile/taxIdsService'

const INVITE_LOOKUP_TIMEOUT_MS = 8000

export type InviteUserCoreInput = {
  email: string
  organizationId: string
  organizationName?: string
  firstName: string
  surname: string
  mobileNumber?: string
  permissions: UserPermissions
  /** Rulebook 1.11.0: the Add User level, stored on the invitation (`invitationCreateFields` `role`). */
  role?: 'admin' | 'manager' | 'operative'
  assignedManagerUserId?: string
  assignedManagerUserIds?: string[]
  dayRate?: number
  hourlyRate?: number
  payBasis?: 'day' | 'hourly'
  tradeTypePreset?: string
  tradeTypeCustom?: string
  employmentType?: 'paye' | 'self_employed' | 'selfEmployed'
  timesheetsEnabled?: boolean
  vatNumber?: string
  utrNumber?: string
  annualLeaveEnabled?: boolean
  annualLeaveDaysPerYear?: number
  annualLeaveYearStartMonth?: number
  annualLeaveYearEndMonth?: number
  annualLeaveCarriesOver?: boolean
  annualLeaveYearAllowance?: number
  annualLeaveYearAllowanceKey?: string
  hasNoLineManager?: boolean
  invitedBy: string
  /** Hears when the server has not answered the save yet (`confirmedWrite`), so the screen can say so. */
  onWaiting?: (state: WaitingWrite) => void
}

export type InviteUserCoreResult = {
  invitationId: string
  userId: string
  inviteType: 'new_user' | 'existing_user_org_add'
  /** What the person saving hears when they were added but a later step was refused; '' when everything was saved. */
  notSaved: string
}

/** Said after "was added": the person is there, so the save is neither undone nor tried again. Without a pay profile a PAYE person reads as self-employed. */
export const INVITE_PAY_NOT_SAVED_NOTE = 'Their pay details (PAYE or self-employed, and the rate) were not saved. Open their profile and set them.'
export const INVITE_TAX_IDS_NOT_SAVED_NOTE = 'Their VAT and UTR numbers were not saved. Open their profile and add them.'

function inviteClaimUserFromDoc(
  userId: string,
  data: Record<string, unknown> | undefined
): InviteEmailClaimUser {
  return {
    userId,
    email: typeof data?.email === 'string' ? data.email : '',
    firstName: typeof data?.firstName === 'string' ? data.firstName : '',
    surname: typeof data?.surname === 'string' ? data.surname : '',
    lastName: typeof data?.lastName === 'string' ? data.lastName : '',
    name: typeof data?.name === 'string' ? data.name : '',
    displayName: typeof data?.displayName === 'string' ? data.displayName : '',
    passwordSet: data?.passwordSet === true ? true : data?.passwordSet === false ? false : undefined,
    isActive: data?.isActive === true ? true : data?.isActive === false ? false : undefined,
    mobileNumber: typeof data?.mobileNumber === 'string' ? data.mobileNumber : '',
    mobile: typeof data?.mobile === 'string' ? data.mobile : '',
    phone: typeof data?.phone === 'string' ? data.phone : '',
  }
}

export async function loadInviteClaimState(
  organizationId: string,
  emailLower: string
): Promise<{
  existingUsers: InviteEmailClaimUser[]
  emailPointer: {
    exists: boolean
    pointedUserId?: string
    pointedUser: InviteEmailClaimUser | null
  }
}> {
  const db = getFirebaseDb()
  const lookup = inviteEmailOrgLookupConstraints(organizationId, emailLower)
  if (!lookup.organizationId || !lookup.email) {
    throw new Error('Organisation and email are required to invite a user.')
  }

  try {
    const existingInOrg = await withTimeout(
      getDocs(
        query(
          collection(db, 'users'),
          where('email', '==', lookup.email),
          where('organizationId', '==', lookup.organizationId)
        )
      ),
      INVITE_LOOKUP_TIMEOUT_MS,
      'invite-org-email-lookup'
    )
    const orgEmailSnap = await withTimeout(
      getDoc(doc(db, 'organizations', lookup.organizationId, 'userEmails', lookup.email)),
      INVITE_LOOKUP_TIMEOUT_MS,
      'invite-org-email-pointer'
    )
    const pointedId = orgEmailSnap.exists()
      ? (parseUserEmailClaim(orgEmailSnap.data()) ?? '')
      : ''
    // An account that is really gone cannot be read: the rules refuse it. That is the answer (nobody holds the email),
    // not a failure, as on the iPhone. No connection, or any other failure, still stops the invite.
    const pointedUserSnap = pointedId
      ? await withTimeout(
          getDoc(doc(db, 'users', pointedId)),
          INVITE_LOOKUP_TIMEOUT_MS,
          'invite-pointed-user'
        ).catch((error: unknown) => {
          if (invitationReadErrorIsSkippable((error as { code?: unknown } | null)?.code)) return null
          throw error
        })
      : null
    const existingUsers = existingInOrg.docs.map((row) =>
      inviteClaimUserFromDoc(row.id, row.data() as Record<string, unknown>)
    )
    const pointedUser = pointedUserSnap?.exists()
      ? inviteClaimUserFromDoc(pointedId, pointedUserSnap.data() as Record<string, unknown>)
      : null
    if (pointedUser && !existingUsers.some((user) => user.userId === pointedId)) {
      existingUsers.push(pointedUser)
    }
    return {
      existingUsers,
      emailPointer: {
        exists: orgEmailSnap.exists(),
        pointedUserId: pointedId || undefined,
        pointedUser,
      },
    }
  } catch (error) {
    if (error instanceof Error && error.name === 'TimeoutError') {
      throw new Error('Checking who already has this email took too long. Try again.')
    }
    throw error
  }
}

/** Rulebook 1.23.1 §11: the refusal when an invite has no user level, else null. Pure. */
export function inviteLevelError(input: Pick<InviteUserCoreInput, 'permissions'>): string | null {
  const flags = permissionsToFirestoreMap(input.permissions)
  return userMissingLevel({ id: 'invite', email: 'invite', ...flags }) ? 'Choose a user level (admin, manager or operative) before inviting this person.' : null
}

export async function inviteUserCore(input: InviteUserCoreInput): Promise<InviteUserCoreResult> {
  // Rulebook 1.23.1 §11: every user is created with a level (admin, manager or operative). Never write a profile or
  // an invitation without one (`userMissingLevel`).
  const levelError = inviteLevelError(input)
  if (levelError) throw new Error(levelError)
  const taxIds = input.utrNumber?.trim() || input.vatNumber?.trim() ? { utrNumber: input.utrNumber, vatNumber: input.vatNumber } : null
  const taxError = taxIds ? taxIdsValidationError(taxIds, input.invitedBy) : null
  if (taxError) throw new Error(taxError)
  const db = getFirebaseDb()
  const emailLower = input.email.toLowerCase().trim()
  const claim = await loadInviteClaimState(input.organizationId, emailLower)

  const decision = resolveInviteEmailClaim({
    inviteEmail: emailLower,
    existingUsers: claim.existingUsers,
    emailPointer: claim.emailPointer,
  })
  if (decision.action === 'block') {
    throw new Error(EMAIL_ALREADY_USED_MESSAGE)
  }

  const userId = decision.reuseUserId || newUuid()
  if (
    userCreateRequiresAgeConfirmation({
      creatorUserId: input.invitedBy,
      targetUserId: userId,
    })
  ) {
    throw new Error('Invite placeholders must not use the self-create path.')
  }

  const invitationId = newUuid()

  // Rulebook 1.9.0 `invitationCreateFields`: the shared invitation create shape (never UTR or VAT — the invitation is
  // readable by link; see saveTaxIds below).
  const invitationData = invitationCreateFields({
    email: emailLower,
    organizationId: input.organizationId,
    invitedBy: input.invitedBy,
    firstName: input.firstName,
    surname: input.surname,
    employmentType: input.employmentType,
    permissions: permissionsToFirestoreMap(input.permissions),
    role: input.role,
    createdAt: Timestamp.now(),
    mobileNumber: input.mobileNumber,
    assignedManagerUserIds: normalizeLineManagerIds(input.assignedManagerUserIds, input.assignedManagerUserId),
    hasNoLineManager: input.hasNoLineManager === true,
    payBasis: input.payBasis,
    dayRate: input.dayRate,
    hourlyRate: input.hourlyRate,
    tradeTypePreset: input.tradeTypePreset,
    tradeTypeCustom: input.tradeTypeCustom,
    timesheetsEnabled: input.timesheetsEnabled,
    annualLeaveEnabled: input.annualLeaveEnabled,
    annualLeaveDaysPerYear: input.annualLeaveDaysPerYear,
    annualLeaveYearStartMonth: input.annualLeaveYearStartMonth,
    annualLeaveYearEndMonth: input.annualLeaveYearEndMonth,
    annualLeaveCarriesOver: input.annualLeaveCarriesOver,
    annualLeaveYearAllowance: input.annualLeaveYearAllowance,
    annualLeaveYearAllowanceKey: input.annualLeaveYearAllowanceKey,
  })
  if (!invitationData) throw new Error('An invitation needs an email and an organisation.')

  // Rulebook 1.128.0 `invitePlaceholderUserCreateFields`: the whole placeholder, from the invitation as stored.
  const created = invitePlaceholderUserCreateFields(invitationData, { userId })
  if (!created.ok) throw new Error('This person could not be invited. Check their details and try again.')
  const placeholder: Record<string, unknown> = { ...created.set }
  // The server's clock, as the rulebook says (`serverTimeFields`). With this computer's clock in both fields the security
  // rules never answered the save of a founder, an admin with every switch on or a manager with Operatives
  // (tests/methodTernary.rules.test.ts).
  for (const key of created.serverTimeFields) placeholder[key] = serverTimestamp()
  // Rulebook 1.26.0 (`sharedDocumentPayWrite`): with `privatePay` on, the placeholder users document carries no pay;
  // the invited pay goes to the placeholder's pay profile (written after the placeholder exists, so the rules can
  // check who may change its pay). The invitation itself still stores the pay it will apply.
  await securitySwitchesReady()
  const privatePay = privatePayFor(input.organizationId)
  // Rulebook 1.31.0 §11 (audit finding 8): the invitation, the placeholder users document and the email claim are ONE
  // batch, so a refusal never leaves an invitation without its placeholder or a placeholder without its claim. The pay
  // profile and the tax ids follow: their rules check the placeholder that this batch creates.
  const batch = writeBatch(db)
  batch.set(doc(db, 'invitations', invitationId), invitationData)
  batch.set(doc(db, 'users', userId), sharedDocumentPayWrite(placeholder, { privatePay }))
  batch.set(doc(db, 'organizations', input.organizationId, 'userEmails', emailLower), { userId })
  const notSaved: string[] = []
  // The person is stored once the batch is: a later step that fails is told, never thrown, so the invitation email still goes out.
  const later = (note: string, write: Promise<unknown>) =>
    write.catch((error) => {
      console.warn('[inviteUserCore]', note, error)
      notSaved.push(note)
    })
  const save = async () => {
    await batch.commit()
    const payFields = privatePay ? payProfileWriteFieldsFromProfileWrite(userId, placeholder) : null
    if (payFields) {
      await later(
        INVITE_PAY_NOT_SAVED_NOTE,
        setDoc(
          doc(db, 'organizations', input.organizationId, PAY_PROFILES_COLLECTION, userId),
          { ...payFields, ...(writeMetadataFields(input.invitedBy, 'web') || {}), updatedAt: serverTimestamp() },
          { merge: true }
        )
      )
    }
    if (taxIds) await later(INVITE_TAX_IDS_NOT_SAVED_NOTE, saveTaxIds(userId, taxIds, input.invitedBy, { stripLegacy: false }))
  }
  await confirmedWrite(save(), input.onWaiting)
  if (inviteWritesOperativeProfile()) {
    throw new Error('inviteWritesOperativeProfile must stay false; rates belong on users/{uid}')
  }

  return { invitationId, userId, inviteType: 'new_user', notSaved: notSaved.join(' ') }
}

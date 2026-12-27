import { personSignatureName } from '@/lib/canonical'
import { collection, deleteField, doc, getDoc, getDocs, query, setDoc, Timestamp, updateDoc, where } from 'firebase/firestore'
import { withTimeout } from '@/lib/client/withTimeout'
import { companyLogoWriteFields } from '@/lib/canonical/companyLogo'
import { organizationCreateFields } from '@/lib/canonical/createDocuments'
import { seedOrgDefaultDashboard } from '@/lib/dashboard/dashboardLayoutStorage'
import { seedStarterMaterialCatalogue } from '@/lib/materials/starterCatalogue'
import { STARTER_CATALOGUE_ON_ITS_WAY } from '@/lib/materials/starterCatalogueProgress'
import {
  STARTER_QUALIFICATION_LIBRARY_VERSION,
  seedStarterQualificationLibrary,
} from '@/lib/qualifications/starterLibrary'
import { newUuid, parseFirestoreDate, sanitizeForFirestore } from '@/lib/firebase/firestoreUtils'
import { companyLogoPath, uploadFile } from '@/lib/firebase/storageUtils'
import { prepareClientUpload } from '@/lib/security/stripPhotoLocation'
import { getFirebaseAuth, getFirebaseDb } from '@/lib/firebase/ensureFirebase'
import { waitForOrganizationClaims } from '@/lib/auth/authClaimsRefresh'
import { permissionsToFirestoreMap } from '@/lib/firebase/userPayload'
import { FOUNDER_PERMISSIONS } from '@/lib/orgMembership/orgRoleFlags'
import { resolveAuthUserIdForOrgSetup } from '@/lib/orgSetup/resolveAuthForOrgSetup'
import {
  ensurePrimaryOrgMembership,
  snapshotCurrentMembership,
} from '@/lib/orgMembership/membershipService'
import {
  orgSetupSettingsToFirestoreFields,
  type OrgSetupSettings,
} from '@/lib/orgSetup/orgSetupSettings'
import {
  pickPendingOrganizationToReuse,
  shouldSwitchUserToNewOrganization,
  subscriptionStatusFromOrgData,
  madeCompanyIsRunning,
  unconfirmedFounderHasPaid,
  unfinishedOrganizationUpdateFields,
  type SetupAnswersGiven,
} from '@/lib/orgSetup/pendingOrganizationReuse'
import {
  ExistingProjectPlannerLoginError,
  shouldBlockPublicSetupForExistingLogin,
} from '@/lib/orgSetup/existingLogin'
import type { SubscriptionPlanKey } from '@/lib/stripe/plans'
import { ageConfirmationWriteFields } from '@/lib/legal/ageConfirmation'

export type CreateOrganizationInput = {
  email: string
  password?: string
  firstName: string
  surname: string
  mobileNumber?: string
  organizationName: string
  planKey: SubscriptionPlanKey
  orgSetupSettings?: OrgSetupSettings
  /** The set-up steps filled in on this visit (all, when left out): a second try leaves the others as saved. */
  setupAnswersGiven?: SetupAnswersGiven
  /** Test activation: skip logo, dashboard seed, and other non-essential writes. */
  skipOptionalAssets?: boolean
  /** Signed-in users creating another firm from Switch organisation. */
  allowAdditionalOrganization?: boolean
  /** Continue setup for a specific pending organisation. */
  resumeOrganizationId?: string
  /** The company this same set-up made on an earlier try (`SetupWizardDraft.companyId`). */
  madeOrganizationId?: string
}

export type CreateOrganizationResult = {
  userId: string
  organizationId: string
  confirmationToken: string
  isAdditionalOrganization: boolean
  needsEmailConfirmation: boolean
  reusedPendingOrganization: boolean
  switchedActiveOrganization: boolean
  /** Whether the chosen logo is on the company now; left out when none was chosen. */
  logoUploaded?: boolean
}

function founderPermissionFields() {
  const flags = permissionsToFirestoreMap(FOUNDER_PERMISSIONS)
  return {
    isSuperAdmin: true,
    adminAccess: true,
    manager: true,
    operatives: true,
    skills: false,
    qualifications: true,
    materials: true,
    projects: true,
    smallWorks: true,
    operativeMode: false,
    siteAudit: true,
    subContractors: true,
    wholesalersOrderHistory: true,
    weeklyReports: true,
    dailyOverview: true,
    permissions: flags,
    ...flags,
  }
}

/** "Continue setup" of a company this person can't finish: nothing is made and nothing is charged. */
export const SETUP_NOT_YOURS_MESSAGE =
  'This set-up can only be finished by the person who started it. Ask them to press Continue setup. If its subscription has ended, start it again under Settings → Billing.'

/** The company an earlier try of this set-up made; null when it is gone, or no longer theirs. No answer is not a no. */
async function companyMadeBefore(organizationId: string): Promise<Record<string, unknown> | null> {
  try {
    const snap = await withTimeout(
      getDoc(doc(getFirebaseDb(), 'organizations', organizationId)),
      6000,
      'Could not reach the server to create the organisation. Press Start trial again — your details are still on this page.'
    )
    return snap.exists() ? (snap.data() as Record<string, unknown>) : null
  } catch (error) {
    if ((error as { code?: unknown } | null)?.code === 'permission-denied') return null
    throw error
  }
}

export async function createPendingOrganization(
  input: CreateOrganizationInput
): Promise<CreateOrganizationResult> {
  const db = getFirebaseDb()
  const email = input.email.toLowerCase().trim()
  const userId = await resolveAuthUserIdForOrgSetup(email, input.password)
  const existingUserSnap = await withTimeout(
    getDoc(doc(db, 'users', userId)),
    6000,
    'Could not reach the server to create the organisation. Press Start trial again — your details are still on this page.'
  )
  const existingUser = existingUserSnap.exists()
    ? (existingUserSnap.data() as Record<string, unknown>)
    : null
  const currentOrganizationId = String(existingUser?.organizationId || '')
  let currentOrgSubscriptionStatus: string | null = null
  if (currentOrganizationId) {
    try {
      const currentOrgSnap = await withTimeout(
        getDoc(doc(db, 'organizations', currentOrganizationId)),
        6000,
        'Could not reach the server to create the organisation. Press Start trial again — your details are still on this page.'
      )
      if (currentOrgSnap.exists()) {
        currentOrgSubscriptionStatus = subscriptionStatusFromOrgData(
          currentOrgSnap.data() as Record<string, unknown>
        )
      }
    } catch (error) {
      // Not confirmed yet: whether this founder has paid already is not known, and a second company could cost twice.
      if (existingUser?.accountConfirmed === false) throw error
      currentOrgSubscriptionStatus = null
    }
  }

  if (unconfirmedFounderHasPaid(existingUser, currentOrgSubscriptionStatus)) {
    return {
      userId,
      organizationId: currentOrganizationId,
      confirmationToken: String(existingUser?.accountConfirmToken || ''),
      isAdditionalOrganization: false,
      needsEmailConfirmation: true,
      reusedPendingOrganization: true,
      switchedActiveOrganization: false,
    }
  }

  if (existingUser && input.madeOrganizationId && madeCompanyIsRunning(await companyMadeBefore(input.madeOrganizationId), userId)) {
    return {
      userId,
      organizationId: input.madeOrganizationId,
      confirmationToken: '',
      isAdditionalOrganization: input.madeOrganizationId !== currentOrganizationId,
      needsEmailConfirmation: existingUser.accountConfirmed === false,
      reusedPendingOrganization: true,
      switchedActiveOrganization: false,
    }
  }

  const switchActive = shouldSwitchUserToNewOrganization({
    existingUser: existingUser ? { organizationId: currentOrganizationId } : null,
    currentOrgSubscriptionStatus,
  })
  const isAdditionalOrganization = Boolean(existingUser) && !switchActive
  if (
    shouldBlockPublicSetupForExistingLogin({
      allowAdditionalOrganization: input.allowAdditionalOrganization === true,
      isAdditionalOrganization,
    })
  ) {
    throw new ExistingProjectPlannerLoginError({
      signedIn: true,
      isAdmin: existingUser?.isSuperAdmin === true || existingUser?.role === 'admin',
    })
  }
  const alreadyConfirmed = existingUser?.accountConfirmed !== false
  const needsEmailConfirmation = !existingUser || !alreadyConfirmed
  const skipOptional = input.skipOptionalAssets === true
  const now = new Date()

  if (isAdditionalOrganization && !skipOptional) {
    try {
      await withTimeout(snapshotCurrentMembership(userId), 8000, 'membership-snapshot')
    } catch {
      // Best-effort snapshot of the current org — do not block creating another organisation.
    }
  }

  let reusedPendingOrganization = false
  let lookedUp = true
  let organizationId = crypto.randomUUID()
  try {
    const creatorSnap = await getDocs(
      query(collection(db, 'organizations'), where('creatorUserId', '==', userId))
    )
    const reusable = pickPendingOrganizationToReuse(
      creatorSnap.docs.map((entry) => {
        const data = entry.data() as Record<string, unknown>
        return {
          id: entry.id,
          name: String(data.name || ''),
          creatorUserId: String(data.creatorUserId || ''),
          subscriptionStatus: subscriptionStatusFromOrgData(data),
          createdAt: parseFirestoreDate(data.createdAt) ?? null,
        }
      }),
      userId,
      input.organizationName,
      input.resumeOrganizationId,
      input.madeOrganizationId
    )
    if (reusable) {
      organizationId = reusable.id
      reusedPendingOrganization = true
    }
  } catch {
    // Index / permission: mint a new pending org rather than blocking Activate.
    lookedUp = false
  }
  // "Continue setup" is for that one company. Pressed by somebody else than its founder it made, and charged for, another.
  if (input.resumeOrganizationId && organizationId !== input.resumeOrganizationId) {
    throw new Error(lookedUp ? SETUP_NOT_YOURS_MESSAGE : 'Could not reach the server. Press Start trial again — your details are still on this page.')
  }

  const confirmationToken = needsEmailConfirmation ? newUuid() : ''

  const setupFields = input.orgSetupSettings
    ? orgSetupSettingsToFirestoreFields(input.orgSetupSettings, userId)
    : { creatorUserId: userId }

  const { settings: nestedSettings = {}, ...topLevelSetupFields } = setupFields as {
    settings?: Record<string, unknown>
    creatorUserId?: string
  }

  const organizationRef = doc(db, 'organizations', organizationId)
  // Rulebook 1.9.0 `organizationCreateFields`: the shared organisation create shape.
  const createFields =
    organizationCreateFields({
      name: input.organizationName,
      creatorUserId: userId,
      planKey: input.planKey,
      createdAt: now,
      updatedAt: now,
      // Marked with the company itself, so a list that is cut short is finished later (`installStarterCatalogueFinish`).
      settings: skipOptional || reusedPendingOrganization ? nestedSettings : { ...nestedSettings, ...STARTER_CATALOGUE_ON_ITS_WAY },
      setupFields: topLevelSetupFields,
    }) ?? {}
  const answersGiven = input.setupAnswersGiven ?? { companyDetails: true, features: true }
  const secondTry = unfinishedOrganizationUpdateFields(createFields, answersGiven)
  await withTimeout(
    reusedPendingOrganization
      ? updateDoc(organizationRef, {
          ...(sanitizeForFirestore(secondTry.set) as Record<string, unknown>),
          ...Object.fromEntries(secondTry.remove.map((field) => [field, deleteField()])),
        })
      : setDoc(organizationRef, sanitizeForFirestore(createFields) as Record<string, unknown>),
    6000,
    'Could not save the organisation. Press Start trial again — your details are still on this page.'
  )

  // Rulebook 1.32.4 §16: the rules decide the seeds below by role, read from the founder's auth claims, which the
  // auth-claims function sets from this organisation's members map. Wait (bounded) for the token to carry them.
  const signedIn = getFirebaseAuth().currentUser
  if (signedIn && signedIn.uid === userId) await waitForOrganizationClaims(signedIn, organizationId)

  const logoFile = skipOptional ? null : input.orgSetupSettings?.identity.logoFile
  let logoUploaded: boolean | undefined
  if (logoFile) {
    logoUploaded = false
    try {
      const prepared = await prepareClientUpload(logoFile, 'logo')
      if (prepared.error) throw new Error(prepared.error)
      const storagePath = companyLogoPath(organizationId, prepared.file.name)
      const companyLogoURL = await withTimeout(
        uploadFile(storagePath, prepared.file, prepared.file.type),
        8000,
        'Logo upload is taking too long.'
      )
      await updateDoc(doc(db, 'organizations', organizationId), {
        ...companyLogoWriteFields(companyLogoURL).set,
        updatedAt: now,
      })
      logoUploaded = true
    } catch (error) {
      // Continue without a logo — activation should not hang on Storage. The page after payment says it is missing.
      console.warn('[setup] logo not uploaded', error instanceof Error ? error.message : 'unknown')
    }
  }

  if (!skipOptional) {
    try {
      await withTimeout(seedOrgDefaultDashboard(organizationId), 10000, 'dashboard-seed')
    } catch {
      // Dashboard layout can be seeded later; do not block org creation.
    }
    const founderName = personSignatureName({ firstName: input.firstName, surname: input.surname, email })
    void seedStarterMaterialCatalogue({
      organizationId,
      createdByUserId: userId,
      createdByName: founderName,
    }).catch(() => undefined)
  }

  void seedStarterQualificationLibrary({ organizationId })
    .then((result) => {
      if (result.skipped) return
      return updateDoc(doc(db, 'organizations', organizationId), {
        starterQualificationLibraryVersion: STARTER_QUALIFICATION_LIBRARY_VERSION,
        updatedAt: Timestamp.now(),
      })
    })
    .catch(() => undefined)

  await withTimeout(
    setDoc(doc(db, 'organizations', organizationId, 'userEmails', email), {
      userId,
    }),
    8000,
    'Could not save the organisation email. Refresh this page, then press Start trial again.'
  )

  // A second try leaves the founder's own copy of an untouched step as saved, like the company's.
  const features =
    reusedPendingOrganization && existingUser && !answersGiven.features ? undefined : input.orgSetupSettings?.features
  const notificationPreferences = features?.notificationPreferences
  const annualLeaveDefaults = features?.annualLeaveDefaults
  const founderFields = founderPermissionFields()
  const leaveFields = annualLeaveDefaults
    ? {
        annualLeaveEnabled: true,
        annualLeaveDaysPerYear: annualLeaveDefaults.daysPerYear,
        annualLeaveYearStartMonth: annualLeaveDefaults.startMonth,
        annualLeaveYearEndMonth: annualLeaveDefaults.endMonth,
        annualLeaveCarriesOver: annualLeaveDefaults.carriesOver,
      }
    : {}

  if (existingUser && switchActive) {
    await withTimeout(
      updateDoc(
        doc(db, 'users', userId),
        sanitizeForFirestore({
          email,
          firstName: input.firstName.trim() || String(existingUser.firstName || ''),
          surname: input.surname.trim() || String(existingUser.surname || ''),
          ...(input.mobileNumber?.trim() ? { mobileNumber: input.mobileNumber.trim() } : {}),
          organizationId,
          role: 'admin',
          isActive: true,
          passwordSet: true,
          ...founderFields,
          ...leaveFields,
          ...(notificationPreferences ? { notificationPreferences } : {}),
          updatedAt: now,
        }) as Record<string, unknown>
      ),
      8000,
      'Could not update your account. Refresh this page, then press Start trial again.'
    )
  } else if (!existingUser) {
    // First users/{uid} for this Auth account (new signup or leftover Auth with a deleted
    // profile). Self-create rules require ageConfirmed / At / Years. Additional-org
    // updateDoc above must not rewrite those fields.
    await withTimeout(
      setDoc(
        doc(db, 'users', userId),
        sanitizeForFirestore({
          email,
          firstName: input.firstName,
          surname: input.surname,
          ...(input.mobileNumber?.trim() ? { mobileNumber: input.mobileNumber.trim() } : {}),
          organizationId,
          role: 'admin',
          isActive: true,
          passwordSet: true,
          accountConfirmed: false,
          accountConfirmToken: confirmationToken,
          ...founderFields,
          policyAccepted: false,
          policyAcceptedAt: null,
          ...ageConfirmationWriteFields(Timestamp.fromDate(now)),
          ...leaveFields,
          ...(notificationPreferences ? { notificationPreferences } : {}),
          createdAt: now,
          updatedAt: now,
        })
      ),
      8000,
      'Could not save your account. Refresh this page, then press Start trial again.'
    )
  }

  if (needsEmailConfirmation && confirmationToken) {
    try {
      await withTimeout(
        setDoc(doc(db, 'accountConfirmations', confirmationToken), {
          userId,
          email,
          organizationId,
          isUsed: false,
          createdAt: Timestamp.fromDate(now),
        }),
        8000,
        'confirm-token'
      )
    } catch {
      // Email confirm doc can be repaired later; the Auth user exists.
    }
  }

  try {
    await withTimeout(
      ensurePrimaryOrgMembership(userId, organizationId, 'admin', { isSuperAdmin: true }),
      8000,
      'membership'
    )
  } catch {
    // The organisation members map already includes this founder.
  }

  return {
    userId,
    organizationId,
    confirmationToken,
    isAdditionalOrganization,
    needsEmailConfirmation,
    reusedPendingOrganization,
    switchedActiveOrganization: switchActive,
    ...(logoUploaded === undefined ? {} : { logoUploaded }),
  }
}

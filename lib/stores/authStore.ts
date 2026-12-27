'use client'

import { create } from 'zustand'
import {
  signOut as firebaseSignOut,
  onAuthStateChanged,
  User as FirebaseUser,
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  reauthenticateWithCredential,
  updatePassword,
  signInWithCustomToken,
} from 'firebase/auth'
import { deleteDoc, doc, getDoc, onSnapshot, setDoc, updateDoc, Timestamp } from 'firebase/firestore'
import { seedOrgDefaultDashboard } from '@/lib/dashboard/dashboardLayoutStorage'
import { withTimeout, withTimeoutFallback, isTimeoutError } from '@/lib/client/withTimeout'
import { getFirebaseAuth, getFirebaseDb } from '@/lib/firebase/ensureFirebase'
import { keepListening } from '@/lib/firebase/keepListening'
import { isFirebaseConfigured } from '@/lib/firebase/env'
import { loadUserDocumentWithRetry } from '@/lib/firebase/loadUserDocument'
import { readOrganizationDocument } from '@/lib/firebase/orgDocumentCache'
import { parseAppUserDocument } from '@/lib/ios-parity/converters'
import type { User, Organization } from '@/types'
import { organizationAccessFields } from '@/lib/stripe/billing'
import { parseTeamOnboarding } from '@/lib/orgSetup/teamOnboarding'
import { topLevelAdminFlagPatch } from '@/lib/orgSetup/repairAdminFlags'
import { clearSetupWizardDraft } from '@/lib/orgSetup/setupWizardDraft'
import { ACCOUNT_UNCONFIRMED_MESSAGE } from '@/lib/orgSetup/accountConfirmation'
import { ensurePrimaryOrgMembership, resolveWebSessionOrganization } from '@/lib/orgMembership/membershipService'
import {
  adoptCurrentOrganization,
  coalesceOrganizationName,
  currentOrganizationId,
  parseOrganizationName,
  signInEmailSyncWrites,
  LAST_SEEN_TIMINGS,
  ORGANIZATION_NOT_MEMBER_MESSAGE,
  ORGANIZATION_OPEN_REFUSED_MESSAGE,
  WRITE_TIMINGS,
} from '@/lib/canonical'
// Rulebook 1.9.0 §1: listeners belong to the open organisation and stop when it changes.
import { unsubscribeOrgCollectionsOutside } from '@/lib/firebase/subscribeOrgCollection'
import { resetSharedRateHistoryListener, resetSharedRateHistoryOutsideCurrentOrganization } from '@/lib/timesheets/sharedRateHistory'
import {
  applyRememberedWebOrganization,
  clearRememberedOrgDenied,
  memberRoleHere,
  organizationIdsMatch,
  provisionalSessionUser,
  provisionalWebOrganizationId,
  readWebActiveOrg,
  rememberedOrgWasDenied,
  sessionUserForOrganizationProbe,
  withSuperAdminHere,
  clearWebActiveOrg,
  writeWebActiveOrg,
} from '@/lib/orgMembership/webActiveOrg'
import { sessionUserFromCurrentDocument } from '@/lib/auth/sessionUserFromCurrentDocument'
import { COMPANY_OPEN, listenToOwnMembership, visitOf, visitOpening, withRightsHere, type CompanyOpening, type VisitedCompany } from '@/lib/orgMembership/visitedCompany'
import {
  completeEmailSignIn,
  SIGN_IN_SLOW_MESSAGE,
} from '@/lib/auth/completeEmailSignIn'
import {
  clearWebIdleActivity,
  markWebIdleExpired,
  noteWebIdleActivity,
  readWebIdleLastActivity,
  webIdleSignOutDue,
} from '@/lib/auth/webIdleSession'
import { isPlatformOwnerEmail, PLATFORM_OWNER_EMAIL } from '@/lib/platform/owner'
import { platformOwnerProfilePayload, platformOwnerUser } from '@/lib/platform/ownerProfile'
import { requestPasswordReset } from '@/lib/auth/requestPasswordReset'
import {
  clearMfaCookiesOnly,
  clearMfaSession,
  grantMfaSkip,
  isMfaGateOpen,
  isMfaRequiredError,
  isMfaSetupError,
  isMfaStatusUnavailable,
  MfaRequiredError,
  mfaStatusRetryDelayMs,
  openMfaGate,
  readMfaGate,
  readMfaStatus,
  readSignedOutFlag,
  startEmailMfa,
  writeSignedOutFlag,
} from '@/lib/auth/mfa/mfaClient'
import { postSignOutHref, safePostMfaPath } from '@/lib/auth/mfa/mfaConstants'
import {
  authLoadRetryDelayMs,
  authProfileLoadErrorMessage,
  isRetryableAuthLoadError,
  shouldHoldSignedOutCallback,
} from '@/lib/auth/authBoot'
import { waitForAuthToken } from '@/lib/firebase/waitForAuthToken'
import { MISSING_USER_PROFILE_MESSAGE } from '@/lib/auth/missingProfile'
import { activeOrganizationIdentity, setActiveOrganizationIdentity } from '@/lib/staff/activeOrganizationIdentity'
import { AUTH_CLAIMS_REFRESHED_EVENT, watchAuthClaims } from '@/lib/auth/authClaimsRefresh'
import { clearPasskeyReminderDue } from '@/lib/auth/passkeys/passkeyReminder'

interface AuthState {
  user: User | null
  firebaseUser: FirebaseUser | null
  organization: Organization | null
  /** The signed-in person's users/{uid} document, as last read. Pages read per-user settings from here instead of re-fetching it. */
  currentUserDocument: Record<string, unknown> | null
  loading: boolean
  error: string | null
  /** Rulebook §14: whether the open company may be shown. Always open in the person's own company. */
  companyOpening: CompanyOpening
  mfaPending: boolean
  mfaVerified: boolean
  mfaStatusKnown: boolean
  mfaNext: string
  setMfaPending: (value: boolean) => void
  markMfaVerified: () => void
  signIn: (email: string, password: string, opts?: { next?: string }) => Promise<void>
  /**
   * Finish a passkey sign-in: the server has checked the passkey and set the MFA pass for its account; sign in to
   * Firebase with the custom token it returned. Throws MfaRequiredError like `signIn`, so the caller opens /auth/mfa,
   * whose status check finds the pass, mints the session cookie and goes on to the app.
   */
  signInWithPasskey: (customToken: string, opts?: { next?: string }) => Promise<void>
  signUp: (email: string, password: string, organizationName: string) => Promise<void>
  signUpOwner: (password: string) => Promise<void>
  changePassword: (currentPassword: string, nextPassword: string) => Promise<void>
  signOut: (opts?: { idle?: boolean }) => Promise<void>
  resetPassword: (email: string) => Promise<void>
  checkAuth: () => void
  recordLastSeenIfDue: () => Promise<void>
  /** Rulebook 1.13.0 §14: after Auth changed the sign-in email, bring users/{uid}.email and the email claim in line. */
  syncSignInEmail: () => Promise<void>
  ensureSignedInProfile: () => Promise<void>
  reloadSignedInProfile: () => Promise<void>
  /** "Try again" after the open company could not be opened. */
  openCompanyAgain: () => Promise<void>
}

const LAST_SEEN_THROTTLE_MS = LAST_SEEN_TIMINGS.minGapSeconds * 1000
const PROFILE_LOAD_MS = 20_000
const PROFILE_LOAD_GRACE_MS = 15_000
const PROFILE_STEP_MS = 4000

let lastSeenWriteAt = 0
let inFlightProfile: { uid: string; promise: Promise<void> } | null = null
let signingOut = false
let signingIn = false
let currentUserWatch: (() => void) | null = null
let organizationHydration = 0

/** This navigation asked to open a company. Leave the query in place until that company is open. */
function readExplicitSwitchOrganization(): string | null {
  if (typeof window === 'undefined') return null
  try {
    return new URL(window.location.href).searchParams.get('switchOrg')?.trim() || null
  } catch {
    return null
  }
}

function commitExplicitSwitchOrganization(organizationId: string) {
  if (typeof window === 'undefined' || !organizationId) return
  try {
    const url = new URL(window.location.href)
    const current = url.searchParams.get('switchOrg')?.trim() || ''
    if (!current || !organizationIdsMatch(current, organizationId)) return
    url.searchParams.delete('switchOrg')
    const next = `${url.pathname}${url.search}${url.hash}`
    window.history.replaceState(window.history.state, '', next)
  } catch {
    /* Keep ?switchOrg= so a retry still opens this company. */
  }
}

function webOrganizationIdFor(userId: string, currentOrganizationId: string): string {
  const remembered = readWebActiveOrg(userId)
  return applyRememberedWebOrganization({
    userOrganizationId: currentOrganizationId,
    rememberedOrganizationId: remembered,
    explicitOrganizationId: readExplicitSwitchOrganization(),
    rememberedProbe: remembered && rememberedOrgWasDenied(userId, remembered) ? 'denied' : 'unknown',
  })
}

function withWebOrganization(user: User): User {
  return provisionalSessionUser(user, user.organizationId, webOrganizationIdFor(user.id, user.organizationId))
}

function stubOrganization(organizationId: string, previous?: Organization | null): Organization {
  if (previous && organizationIdsMatch(previous.id, organizationId) && coalesceOrganizationName(previous.name)) {
    return previous
  }
  const now = new Date()
  return {
    id: organizationId,
    name: '',
    members: {},
    settings: {},
    createdAt: now,
    updatedAt: now,
  }
}

let visit: VisitedCompany | null = null
let visitSettled = false
let stopVisit: () => void = () => undefined

function endVisit() {
  stopVisit()
  stopVisit = () => undefined
  visit = null
}

/** The open company is, or is not, the person's own: what is asked before it is shown, and listened to while it is open. */
function startVisit(account: User, organizationId: string): CompanyOpening {
  endVisit()
  const started = isPlatformOwnerEmail(account.email) ? null : visitOf(account, organizationId)
  if (!started || typeof window === 'undefined') return COMPANY_OPEN
  visit = started
  visitSettled = false
  const stopListening = listenToOwnMembership(account.id, organizationId, hearVisit)
  const timer = setTimeout(() => settleVisit({}), WRITE_TIMINGS.membershipReadSeconds * 1000)
  stopVisit = () => {
    stopListening()
    clearTimeout(timer)
  }
  return visitOpening(started)
}

function hearVisit(answer: Partial<Pick<VisitedCompany, 'read' | 'membership' | 'membersRole'>>) {
  if (!visit) return
  const now = { ...visit, ...answer }
  visit = now
  const companyOpening = visitOpening(now)
  // Not refused before everything that is asked at the start has answered, or has had its time.
  if (companyOpening.decision !== 'open' && !visitSettled) return
  useAuthStore.setState((state) => {
    if (signingOut || state.user?.id !== now.account.id || !organizationIdsMatch(state.user.organizationId, now.organizationId)) return state
    const user = companyOpening.decision === 'open' ? withRightsHere(state.user, now) : state.user
    const same = state.companyOpening.decision === companyOpening.decision && state.companyOpening.message === companyOpening.message
    return same && user === state.user ? state : { user, companyOpening }
  })
}

function settleVisit(answer: Partial<Pick<VisitedCompany, 'read' | 'membership' | 'membersRole'>>) {
  if (!visit) return
  visitSettled = true
  hearVisit(visit.read === 'pending' && !answer.read ? { ...answer, read: 'failed' } : answer)
}

function stopCurrentUserWatch() {
  currentUserWatch?.()
  currentUserWatch = null
  endVisit()
}

/** iOS observeCurrentUserDocument — permission edits apply without a full reload. Asked again after a failed read. */
function watchCurrentUserDocument(uid: string) {
  currentUserWatch?.()
  currentUserWatch = null
  if (typeof window === 'undefined' || !uid) return
  const db = getFirebaseDb()
  currentUserWatch = keepListening((heard, failed) => onSnapshot(
    doc(db, 'users', uid),
    (snap) => {
      heard()
      if (signingOut || !snap.exists()) return
      let authUser: FirebaseUser | null = null
      try {
        authUser = getFirebaseAuth().currentUser
      } catch {
        return
      }
      if (!authUser || authUser.uid !== uid) return
      const state = useAuthStore.getState()
      if (!state.user || state.user.id !== uid || state.mfaPending) return
      const currentUserDocument = snap.data() as Record<string, unknown>
      if (state.currentUserDocument !== currentUserDocument) useAuthStore.setState({ currentUserDocument })
      // This page stays in the company it was opened in (§14): users/{uid}.organizationId is the last iOS switch, and the
      // company this browser remembers may be the one another tab has just changed to. Neither is this page's.
      const user = sessionUserFromCurrentDocument(state.user, currentUserDocument)
      if (user) useAuthStore.setState({ user })
    },
    (error) => {
      console.warn('Current user listener failed:', error)
      failed()
    }
  ))
}
let mfaStatusFailures = 0
let mfaStatusUnavailableRetries = 0
const PROFILE_ATTEMPTS = 4

function redirectAfterSignOut() {
  if (typeof window === 'undefined') return
  const path = window.location.pathname
  if (
    path === '/login' ||
    path === '/developer-login' ||
    path.startsWith('/auth/') ||
    path.startsWith('/setup') ||
    path.startsWith('/reset-password') ||
    path.startsWith('/confirm-account')
  ) {
    return
  }
  window.location.replace(postSignOutHref(path))
}

let lastVerifiedAt = 0

function recentlyMarkedVerified(): boolean {
  return Date.now() - lastVerifiedAt < 20_000
}

async function syncMfaStatusFromCookie() {
  const state = useAuthStore.getState()
  if (state.mfaPending || readMfaGate()) return
  let status: { pending: boolean; verified: boolean; next?: string } = {
    pending: false,
    verified: false,
    next: '',
  }
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      status = await withTimeout(readMfaStatus(), 8000, 'mfa-status')
      mfaStatusFailures = 0
      mfaStatusUnavailableRetries = 0
      break
    } catch (statusError) {
      if (isMfaSetupError(statusError)) {
        // A server setup problem (review of #359): retrying will not help. Send the person to the code screen,
        // which shows the setup message, rather than retrying forever or reading it as a passing failure.
        const latest = useAuthStore.getState()
        useAuthStore.setState({ mfaStatusKnown: true, mfaVerified: false, mfaPending: Boolean(latest.firebaseUser || latest.user) })
        return
      }
      if (attempt < 2) {
        await new Promise((resolve) => setTimeout(resolve, authLoadRetryDelayMs(attempt)))
        continue
      }
      if (isMfaStatusUnavailable(statusError)) {
        // The server could not check the sign-in right now (503 / no network): never read that as "not
        // verified" (it would send the person to the code screen). Keep the current state and try again with
        // backoff while someone is still signed in.
        mfaStatusUnavailableRetries += 1
        if (typeof window !== 'undefined') {
          window.setTimeout(() => {
            const latest = useAuthStore.getState()
            if (latest.firebaseUser || latest.user) void syncMfaStatusFromCookie()
          }, mfaStatusRetryDelayMs(mfaStatusUnavailableRetries))
        }
        return
      }
      mfaStatusFailures += 1
      if (mfaStatusFailures < 4 && typeof window !== 'undefined') {
        window.setTimeout(() => {
          void syncMfaStatusFromCookie()
        }, 1000)
        return
      }
      if (recentlyMarkedVerified()) {
        useAuthStore.setState({ mfaVerified: true, mfaStatusKnown: true, mfaPending: false })
      } else {
        useAuthStore.setState({ mfaStatusKnown: true, mfaVerified: false, mfaPending: false })
      }
      return
    }
  }
  if (useAuthStore.getState().mfaPending || readMfaGate()) return
  if (recentlyMarkedVerified() && !status.verified) {
    return
  }
  const latest = useAuthStore.getState()
  useAuthStore.setState({
    mfaVerified: status.verified,
    mfaStatusKnown: true,
    mfaPending: Boolean((latest.firebaseUser || latest.user) && !status.verified),
    mfaNext: status.next
      ? safePostMfaPath(status.next, latest.mfaNext === '/developer' ? '/developer' : '/dashboard')
      : latest.mfaNext,
  })
}

function loadSignedInProfile(firebaseUser: FirebaseUser): Promise<void> {
  if (inFlightProfile?.uid === firebaseUser.uid) return inFlightProfile.promise
  const promise = loadSignedInProfileInner(firebaseUser).finally(() => {
    if (inFlightProfile?.promise === promise) inFlightProfile = null
  })
  inFlightProfile = { uid: firebaseUser.uid, promise }
  return promise
}

async function loadSignedInProfileWithWait(firebaseUser: FirebaseUser): Promise<void> {
  const pending = loadSignedInProfile(firebaseUser)
  try {
    await withTimeout(pending, PROFILE_LOAD_MS, SIGN_IN_SLOW_MESSAGE)
  } catch (error) {
    if (useAuthStore.getState().user?.id === firebaseUser.uid) return
    if (isPlatformOwnerEmail(firebaseUser.email)) {
      keepOwnerSession(firebaseUser)
      return
    }
    if (!isTimeoutError(error)) throw error
    try {
      await withTimeout(pending, PROFILE_LOAD_GRACE_MS, SIGN_IN_SLOW_MESSAGE)
    } catch (graceError) {
      if (useAuthStore.getState().user?.id === firebaseUser.uid) return
      if (isPlatformOwnerEmail(firebaseUser.email)) {
        keepOwnerSession(firebaseUser)
        return
      }
      throw graceError
    }
  }
}

function keepOwnerSession(firebaseUser: FirebaseUser) {
  const owner = platformOwnerUser(firebaseUser.uid, firebaseUser.email || PLATFORM_OWNER_EMAIL)
  useAuthStore.setState({
    user: owner,
    firebaseUser,
    organization: null,
    companyOpening: COMPANY_OPEN,
    loading: false,
    error: null,
  })
  void firebaseUser.getIdToken(true).catch(() => undefined)
}

function recoverOwnerSession(email?: string | null): boolean {
  if (useAuthStore.getState().mfaPending) return false
  if (readSignedOutFlag()) return false
  try {
    const current = getFirebaseAuth().currentUser
    if (current && isPlatformOwnerEmail(current.email || email)) {
      keepOwnerSession(current)
      return true
    }
  } catch {
    /* Firebase not ready — fall through to the in-memory session. */
  }
  const loaded = useAuthStore.getState().user
  if (loaded && isPlatformOwnerEmail(loaded.email || email)) {
    useAuthStore.setState({ loading: false, error: null })
    return true
  }
  return false
}

async function loadProfileWithRetries(firebaseUser: FirebaseUser): Promise<void> {
  let lastError: unknown
  for (let attempt = 0; attempt < PROFILE_ATTEMPTS; attempt += 1) {
    if (useAuthStore.getState().user?.id === firebaseUser.uid) return
    try {
      await loadSignedInProfileWithWait(firebaseUser)
      if (useAuthStore.getState().user?.id === firebaseUser.uid) return
      const settled = useAuthStore.getState().error
      if (settled && !isRetryableAuthLoadError(new Error(settled))) return
      lastError = new Error(settled || 'Could not load your user profile from Firestore.')
    } catch (error) {
      lastError = error
      if (useAuthStore.getState().user?.id === firebaseUser.uid) return
    }
    if (attempt === PROFILE_ATTEMPTS - 1 || !isRetryableAuthLoadError(lastError)) break
    await new Promise((resolve) => setTimeout(resolve, authLoadRetryDelayMs(attempt)))
  }
  throw lastError instanceof Error ? lastError : new Error(authProfileLoadErrorMessage(lastError))
}

function invalidateOrganizationHydration() {
  organizationHydration += 1
}

function sessionStillOpen(uid: string, token: number): boolean {
  if (token !== organizationHydration || signingOut) return false
  const current = useAuthStore.getState()
  return current.user?.id === uid || current.firebaseUser?.uid === uid
}

async function loadOrganizationSnapshot(organizationId: string) {
  if (!organizationId) return null
  try {
    const snap = await readOrganizationDocument(getFirebaseDb(), organizationId)
    return snap.exists() ? snap : null
  } catch (error) {
    console.warn('Organisation details stayed pending:', error)
    return null
  }
}

function organizationFromSnapshot(
  orgDoc: NonNullable<Awaited<ReturnType<typeof loadOrganizationSnapshot>>>,
  previous?: Organization | null
) {
  const orgData = orgDoc.data()
  const parsedName = parseOrganizationName(orgData as Record<string, unknown>)
  const keptName =
    previous && organizationIdsMatch(previous.id, orgDoc.id) ? previous.name : ''
  const organization: Organization = {
    id: orgDoc.id,
    name: coalesceOrganizationName(parsedName, keptName),
    companyLogoURL: orgData.companyLogoURL || undefined,
    members: orgData.members || {},
    settings: orgData.settings || {},
    teamOnboarding: parseTeamOnboarding(orgData.teamOnboarding) || undefined,
    ...organizationAccessFields(orgData as Record<string, unknown>),
    creatorUserId: typeof orgData.creatorUserId === 'string' ? orgData.creatorUserId : undefined,
    countryCode: typeof orgData.countryCode === 'string' ? orgData.countryCode : undefined,
    createdAt: orgData.createdAt?.toDate() || new Date(),
    updatedAt: orgData.updatedAt?.toDate() || new Date(),
  }
  return { organization, orgData }
}

function publishOrganization(
  uid: string,
  token: number,
  organizationId: string,
  orgDoc: NonNullable<Awaited<ReturnType<typeof loadOrganizationSnapshot>>>
) {
  const previous = useAuthStore.getState().organization
  const built = organizationFromSnapshot(orgDoc, previous)
  useAuthStore.setState((state) => {
    if (token !== organizationHydration || signingOut) return state
    if (state.user?.id !== uid || !organizationIdsMatch(state.user.organizationId, organizationId)) return state
    return { organization: built.organization, user: withSuperAdminHere(state.user, built.organization.creatorUserId) }
  })
  if (visit && token === organizationHydration && organizationIdsMatch(visit.organizationId, organizationId) && !visit.membersRole) {
    const membersRole = memberRoleHere(built.orgData as Record<string, unknown>, uid)
    if (membersRole) hearVisit({ membersRole })
  }
  return built
}

/** Membership and the organisation document finish after the shell is open. */
async function hydrateSignedInOrganization(
  firebaseUser: FirebaseUser,
  documentUser: User,
  documentOrganizationId: string,
  explicitOrganizationId: string | null,
  provisionalOrganizationId: string,
  token: number
) {
  try {
    const snapPromise = provisionalOrganizationId
      ? loadOrganizationSnapshot(provisionalOrganizationId)
      : Promise.resolve(null)

    void snapPromise.then((snap) => {
      if (!snap || !sessionStillOpen(firebaseUser.uid, token)) return
      publishOrganization(firebaseUser.uid, token, provisionalOrganizationId, snap)
    })

    let sessionUser = documentUser
    let probe: 'allowed' | 'denied' | 'unknown' = 'unknown'
    let membershipKnown = false
    try {
      const session = await resolveWebSessionOrganization(
        firebaseUser.uid,
        documentOrganizationId,
        explicitOrganizationId,
        { shouldPersist: () => sessionStillOpen(firebaseUser.uid, token) }
      )
      if (!sessionStillOpen(firebaseUser.uid, token)) return
      probe = session.probe
      membershipKnown = session.membership != null
      // Another company than the one asked for: this person may not open that one.
      const opening = visit && !organizationIdsMatch(visit.organizationId, session.organizationId) ? startVisit(documentUser, session.organizationId) : null
      const membership = session.membership ?? visit?.membership ?? null
      const listedRole = session.listedRole ?? visit?.membersRole ?? null
      // The company just asked about, also when another tab chose another one meanwhile.
      sessionUser = sessionUserForOrganizationProbe(documentUser, documentOrganizationId, { ...session, membership, listedRole })
      adoptCurrentOrganization(sessionUser.organizationId || '', firebaseUser.uid)
      unsubscribeOrgCollectionsOutside(currentOrganizationId())
      resetSharedRateHistoryOutsideCurrentOrganization()
      useAuthStore.setState((state) => {
        if (token !== organizationHydration || signingOut || state.user?.id !== firebaseUser.uid) return state
        const organization =
          state.organization && organizationIdsMatch(state.organization.id, sessionUser.organizationId)
            ? state.organization
            : sessionUser.organizationId
              ? stubOrganization(sessionUser.organizationId, state.organization)
              : null
        return { user: sessionUser, organization, ...(opening ? { companyOpening: opening } : {}) }
      })
      if (membership || listedRole) settleVisit({ read: 'loaded', membership, membersRole: listedRole })
    } catch (sessionError) {
      console.warn('Device organisation lookup skipped:', sessionError)
      const current = useAuthStore.getState().user
      if (current?.id === firebaseUser.uid) sessionUser = current
    }

    if (!sessionStillOpen(firebaseUser.uid, token)) return
    const organizationId = sessionUser.organizationId
    if (!organizationId) return

    const snap = organizationIdsMatch(organizationId, provisionalOrganizationId)
      ? await snapPromise
      : await loadOrganizationSnapshot(organizationId)
    if (!snap || !sessionStillOpen(firebaseUser.uid, token)) return
    const built = publishOrganization(firebaseUser.uid, token, organizationId, snap)
    const live = useAuthStore.getState().user
    if (!live || live.id !== firebaseUser.uid || !organizationIdsMatch(live.organizationId, organizationId)) return
    if (probe !== 'allowed' && !organizationIdsMatch(organizationId, documentOrganizationId)) return

    // The membership probe just read this document. Only write when it was missing.
    if (!membershipKnown) {
      void withTimeoutFallback(
        ensurePrimaryOrgMembership(
          firebaseUser.uid,
          organizationId,
          String(built.orgData.members?.[firebaseUser.uid] || live.role || 'member'),
          live.isSuperAdmin ? { isSuperAdmin: true } : undefined
        ),
        PROFILE_STEP_MS,
        undefined
      )
    }

    // Rulebook 1.133.0 §35 (P155): menu words are the rulebook's; nothing is written to the organisation on sign-in.
  } catch (error) {
    console.warn('Organisation details stayed pending:', error)
  }
}

function profileLoadFailed(firebaseUser: FirebaseUser, error: unknown) {
  if (useAuthStore.getState().user?.id === firebaseUser.uid) return
  if (useAuthStore.getState().mfaPending) return
  useAuthStore.setState({
    user: null,
    firebaseUser,
    organization: null,
    loading: false,
    error: authProfileLoadErrorMessage(error),
  })
}

async function loadSignedInProfileInner(firebaseUser: FirebaseUser) {
  const token = ++organizationHydration
  await waitForAuthToken()
  const db = getFirebaseDb()
  // Rulebook 1.31.1 (F5) / 1.32.0: an invitee's account is written only by the invitation accept
  // (`completeInviteSetup`); the old sign-in placeholder merge was refused by the rules and is removed.
  const userDoc = await loadUserDocumentWithRetry(firebaseUser.uid)

  if (!userDoc.exists()) {
    if (isPlatformOwnerEmail(firebaseUser.email)) {
      keepOwnerSession(firebaseUser)
      void withTimeoutFallback(
        setDoc(doc(db, 'users', firebaseUser.uid), platformOwnerProfilePayload(firebaseUser.email || ''), { merge: true }),
        PROFILE_STEP_MS,
        undefined
      ).catch((ownerProfileError) => {
        console.warn('Platform owner profile write skipped:', ownerProfileError)
      })
      return
    }
    useAuthStore.setState({
      user: null,
      firebaseUser,
      organization: null,
      loading: false,
      error:
        MISSING_USER_PROFILE_MESSAGE,
    })
    return
  }

  const parsed = parseAppUserDocument(firebaseUser.uid, userDoc.data() as Record<string, unknown>)
  if (!parsed.ok) {
    if (isPlatformOwnerEmail(firebaseUser.email)) {
      keepOwnerSession(firebaseUser)
      return
    }
    useAuthStore.setState({
      user: null,
      firebaseUser,
      organization: null,
      loading: false,
      error: parsed.errors.join('; ') || 'Could not parse your user profile.',
    })
    return
  }

  const user: User = {
    ...parsed.value,
    email: parsed.value.email || firebaseUser.email || '',
  }

  const patch: Record<string, unknown> = {
    ...topLevelAdminFlagPatch(userDoc.data() as Record<string, unknown>, user),
  }
  if (!user.passwordSet) {
    user.passwordSet = true
    patch.passwordSet = true
  }
  if (user.role === 'operative' && !user.permissions.operativeMode) {
    user.permissions = { ...user.permissions, operativeMode: true }
    patch.operativeMode = true
  }
  if (user.permissions.skills) {
    user.permissions = { ...user.permissions, skills: false }
    patch.skills = false
  }

  const raw = userDoc.data() as Record<string, unknown>
  if (raw.accountConfirmed === false) {
    const token =
      (typeof raw.accountConfirmToken === 'string' && raw.accountConfirmToken) ||
      user.accountConfirmToken ||
      ''
    if (token) {
      try {
        const confirmSnap = await withTimeout(
          getDoc(doc(db, 'accountConfirmations', token)),
          PROFILE_STEP_MS,
          SIGN_IN_SLOW_MESSAGE
        )
        if (confirmSnap.exists() && confirmSnap.data().isUsed === true) {
          patch.accountConfirmed = true
          patch.accountConfirmedAt = Timestamp.now()
          user.accountConfirmed = true
        }
      } catch (confirmError) {
        console.warn('Account confirmation lookup skipped:', confirmError)
      }
    }
  }

  if (Object.keys(patch).length > 0) {
    user.updatedAt = new Date()
  }

  const documentOrganizationId = user.organizationId
  const explicitOrganizationId = readExplicitSwitchOrganization()
  const rememberedOrganizationId = readWebActiveOrg(firebaseUser.uid)
  const provisionalOrganizationId = provisionalWebOrganizationId({
    explicitOrganizationId,
    rememberedOrganizationId,
    documentOrganizationId,
  })
  const sessionUser = withWebOrganization(
    provisionalSessionUser(user, documentOrganizationId, provisionalOrganizationId)
  )
  // Remember an explicit switch or the company already stored for this browser.
  // Do not copy users/{uid}.organizationId into pp.webActiveOrg.
  const rememberProvisional =
    Boolean(explicitOrganizationId) ||
    Boolean(rememberedOrganizationId && organizationIdsMatch(provisionalOrganizationId, rememberedOrganizationId))
  if (provisionalOrganizationId && rememberProvisional) {
    writeWebActiveOrg(firebaseUser.uid, provisionalOrganizationId)
  }

  adoptCurrentOrganization(sessionUser.organizationId || '', firebaseUser.uid)
  unsubscribeOrgCollectionsOutside(currentOrganizationId())
  resetSharedRateHistoryOutsideCurrentOrganization()
  const currentOrganization = useAuthStore.getState().organization
  const companyOpening = startVisit(user, sessionUser.organizationId)
  useAuthStore.setState({
    user: sessionUser,
    companyOpening,
    firebaseUser,
    currentUserDocument: raw,
    organization:
      currentOrganization && organizationIdsMatch(currentOrganization.id, sessionUser.organizationId)
        ? currentOrganization
        : sessionUser.organizationId
          ? stubOrganization(sessionUser.organizationId, currentOrganization)
          : null,
    loading: false,
    error: null,
  })
  commitExplicitSwitchOrganization(sessionUser.organizationId)
  watchCurrentUserDocument(firebaseUser.uid)
  void hydrateSignedInOrganization(
    firebaseUser,
    user,
    documentOrganizationId,
    explicitOrganizationId,
    provisionalOrganizationId,
    token
  )

  void import('@/lib/analytics/trackEvent').then(({ maybeTrackSignedInEvents }) => {
    maybeTrackSignedInEvents({
      userId: user.id,
      organizationId: user.organizationId,
      email: user.email,
    })
  })

  if (Object.keys(patch).length > 0) {
    patch.updatedAt = Timestamp.now()
    void withTimeoutFallback(
      updateDoc(doc(db, 'users', firebaseUser.uid), patch),
      PROFILE_STEP_MS,
      undefined
    ).catch((profileFixError) => {
      console.warn('Profile flag repair skipped:', profileFixError)
    })
  }
}

export const useAuthStore = create<AuthState>((set) => {
  if (typeof window !== 'undefined' && isFirebaseConfigured()) {
    const auth = getFirebaseAuth()
    void auth.authStateReady().catch(() => undefined)

    // Rulebook 1.32.4 §16: new auth claims (role or company change) — reload the open organisation's data with them.
    window.addEventListener(AUTH_CLAIMS_REFRESHED_EVENT, () => {
      const orgId = currentOrganizationId()
      if (!orgId) return
      void import('@/lib/stores/refreshOrgData')
        .then(({ refreshAllOrgData }) => refreshAllOrgData(orgId))
        .catch(() => undefined)
    })

    onAuthStateChanged(auth, async (firebaseUser) => {
      // Rulebook 1.32.4 §16: follow the auth-claims marker of whoever is signed in (stops on sign-out).
      watchAuthClaims(firebaseUser)
      if (signingIn) {
        if (firebaseUser) {
          useAuthStore.setState({ firebaseUser, loading: true })
        }
        return
      }
      if (
        signingOut ||
        (readSignedOutFlag() && !useAuthStore.getState().mfaPending && !isMfaGateOpen(firebaseUser?.uid))
      ) {
        invalidateOrganizationHydration()
        if (firebaseUser) {
          try {
            await firebaseSignOut(getFirebaseAuth())
          } catch {
            /* already signed out */
          }
        }
        set({
          user: null,
          firebaseUser: null,
          currentUserDocument: null,
          organization: null,
          loading: false,
          mfaPending: false,
          mfaVerified: false,
          mfaStatusKnown: true,
          mfaNext: '',
        })
        return
      }
      if (firebaseUser) {
        // Idle sign-out on reload applies to everyone, the platform owner included (owner decision 17 Nov).
        if (
          webIdleSignOutDue({
            now: Date.now(),
            lastActivityAt: readWebIdleLastActivity(),
            signedIn: true,
            mfaPending: useAuthStore.getState().mfaPending,
          }) &&
          !isMfaGateOpen(firebaseUser.uid)
        ) {
          // Clear the 2-step cookie as a normal sign-out does (POST /api/auth/mfa/logout).
          await clearMfaSession()
          try {
            await firebaseSignOut(getFirebaseAuth())
          } catch (idleSignOutError) {
            console.warn('Idle sign-out skipped:', idleSignOutError)
          }
          markWebIdleExpired()
          stopCurrentUserWatch()
          invalidateOrganizationHydration()
          adoptCurrentOrganization('', '')
          unsubscribeOrgCollectionsOutside(currentOrganizationId())
          resetSharedRateHistoryOutsideCurrentOrganization()
          set({ user: null, firebaseUser: null, currentUserDocument: null, organization: null, loading: false, error: null })
          return
        }
        if (readWebIdleLastActivity() == null) noteWebIdleActivity()
        if (!useAuthStore.getState().user) {
          useAuthStore.setState({ firebaseUser, loading: true, error: null })
        }
        if (!useAuthStore.getState().mfaPending && !isMfaGateOpen(firebaseUser.uid)) {
          void syncMfaStatusFromCookie()
        }
        try {
          await loadProfileWithRetries(firebaseUser)
        } catch (authLoadError) {
          if (isPlatformOwnerEmail(firebaseUser.email)) {
            keepOwnerSession(firebaseUser)
            return
          }
          console.error('Failed to load user profile:', authLoadError)
          profileLoadFailed(firebaseUser, authLoadError)
        }
      } else if (!signingIn && !useAuthStore.getState().mfaPending) {
        if (recentlyMarkedVerified()) return
        try {
          await withTimeout(auth.authStateReady(), 5000, 'auth-ready')
        } catch {
          /* Persistence can be slow on the first visit. */
        }
        const restored = auth.currentUser
        if (shouldHoldSignedOutCallback({ authReady: true, hasCurrentUser: Boolean(restored) })) {
          if (restored && useAuthStore.getState().user?.id !== restored.uid) {
            void loadProfileWithRetries(restored).catch((error) => profileLoadFailed(restored, error))
          }
          return
        }
        stopCurrentUserWatch()
        invalidateOrganizationHydration()
        set({
          user: null,
          firebaseUser: null,
          currentUserDocument: null,
          organization: null,
          loading: false,
          mfaPending: false,
          mfaVerified: false,
          mfaStatusKnown: true,
          mfaNext: '',
        })
      }
    })
  }

  return {
    user: null,
    firebaseUser: null,
    currentUserDocument: null,
    organization: null,
    loading: true,
    error: null,
    companyOpening: COMPANY_OPEN,
    mfaPending: false,
    mfaVerified: false,
    mfaStatusKnown: false,
    mfaNext: '',
    setMfaPending: (mfaPending) => set({ mfaPending }),
    markMfaVerified: () => {
      lastVerifiedAt = Date.now()
      const hasUser = Boolean(useAuthStore.getState().user)
      set({ mfaPending: false, mfaVerified: true, mfaStatusKnown: true, loading: hasUser ? false : true })
    },

    signIn: async (email: string, password: string, opts) => {
      const nextPath = safePostMfaPath(opts?.next, opts?.next?.startsWith('/developer') ? '/developer' : '/dashboard')
      signingIn = true
      writeSignedOutFlag(false)
      noteWebIdleActivity()
      try {
        set({
          loading: true,
          error: null,
          mfaPending: true,
          mfaVerified: false,
          mfaStatusKnown: true,
          mfaNext: nextPath,
        })
        const auth = getFirebaseAuth()
        const firebaseUser = await completeEmailSignIn(auth, email, password)
        openMfaGate(firebaseUser.uid, nextPath)
        await clearMfaCookiesOnly()
        set({
          firebaseUser,
          mfaPending: true,
          mfaVerified: false,
          mfaStatusKnown: true,
          mfaNext: nextPath,
          loading: false,
          error: null,
        })
        void startEmailMfa(nextPath).catch((startError) => {
          console.warn('Verification email is still sending:', startError)
        })
        throw new MfaRequiredError()
      } catch (error: unknown) {
        if (isMfaRequiredError(error)) {
          set({ loading: false, error: null, mfaPending: true, mfaVerified: false, mfaStatusKnown: true })
          throw error
        }
        set({
          loading: false,
          mfaPending: false,
          mfaVerified: false,
          mfaStatusKnown: true,
        })
        const message = error instanceof Error ? error.message : 'Sign in failed'
        set({ loading: false, error: message })
        throw error
      } finally {
        signingIn = false
        try {
          const current = getFirebaseAuth().currentUser
          if (current && useAuthStore.getState().user?.id !== current.uid) {
            void loadProfileWithRetries(current).catch((error) => profileLoadFailed(current, error))
          }
        } catch {
          /* Auth is not ready yet. The listener will load the profile. */
        }
      }
    },

    signInWithPasskey: async (customToken: string, opts) => {
      const nextPath = safePostMfaPath(opts?.next, opts?.next?.startsWith('/developer') ? '/developer' : '/dashboard')
      signingIn = true
      writeSignedOutFlag(false)
      noteWebIdleActivity()
      try {
        set({ loading: true, error: null, mfaPending: true, mfaVerified: false, mfaStatusKnown: true, mfaNext: nextPath })
        const auth = getFirebaseAuth()
        // Never clear the MFA cookies here: the passkey route has just set the pass for this account.
        const credential = await signInWithCustomToken(auth, customToken)
        openMfaGate(credential.user.uid, nextPath)
        set({
          firebaseUser: credential.user,
          mfaPending: true,
          mfaVerified: false,
          mfaStatusKnown: true,
          mfaNext: nextPath,
          loading: false,
          error: null,
        })
        throw new MfaRequiredError('Finishing your passkey sign-in…')
      } catch (error: unknown) {
        if (isMfaRequiredError(error)) {
          set({ loading: false, error: null, mfaPending: true, mfaVerified: false, mfaStatusKnown: true })
          throw error
        }
        set({ loading: false, mfaPending: false, mfaVerified: false, mfaStatusKnown: true })
        await clearMfaCookiesOnly()
        const message = error instanceof Error ? error.message : 'Sign in failed'
        set({ loading: false, error: message })
        throw error
      } finally {
        signingIn = false
        try {
          const current = getFirebaseAuth().currentUser
          if (current && useAuthStore.getState().user?.id !== current.uid) {
            void loadProfileWithRetries(current).catch((error) => profileLoadFailed(current, error))
          }
        } catch {
          /* Auth is not ready yet. The listener will load the profile. */
        }
      }
    },

    signUp: async (email: string, password: string, organizationName: string) => {
      try {
        set({ loading: true, error: null })
        const auth = getFirebaseAuth()
        const db = getFirebaseDb()
        const result = await createUserWithEmailAndPassword(auth, email, password)

        const orgId = crypto.randomUUID().toUpperCase()
        await setDoc(doc(db, 'organizations', orgId), {
          name: organizationName,
          members: { [result.user.uid]: 'admin' },
          settings: {},
          createdAt: new Date(),
          updatedAt: new Date(),
        })

        await seedOrgDefaultDashboard(orgId)

        await setDoc(doc(db, 'users', result.user.uid), {
          email,
          firstName: '',
          surname: '',
          organizationId: orgId,
          role: 'admin',
          isActive: true,
          passwordSet: true,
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
          dailyOverview: true,
          policyAccepted: false,
          accountConfirmed: true,
          employmentType: 'self_employed',
          createdAt: new Date(),
          updatedAt: new Date(),
        })

        await grantMfaSkip({ organizationId: orgId })
        set({ loading: false, mfaPending: false, mfaVerified: true, mfaStatusKnown: true })
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : 'Sign up failed'
        set({ loading: false, error: message })
        throw error
      }
    },

    signUpOwner: async (password: string) => {
      try {
        set({ loading: true, error: null })
        const auth = getFirebaseAuth()
        const db = getFirebaseDb()
        const result = await createUserWithEmailAndPassword(auth, PLATFORM_OWNER_EMAIL, password)
        await result.user.getIdToken(true).catch(() => undefined)
        await setDoc(doc(db, 'users', result.user.uid), platformOwnerProfilePayload(PLATFORM_OWNER_EMAIL), { merge: true })
        await loadSignedInProfileWithWait(result.user)
        await grantMfaSkip()
        noteWebIdleActivity()
        set({ loading: false, mfaPending: false, mfaVerified: true, mfaStatusKnown: true })
      } catch (error: unknown) {
        if (recoverOwnerSession(PLATFORM_OWNER_EMAIL) || useAuthStore.getState().user) {
          set({ loading: false, error: null })
          return
        }
        const message = error instanceof Error ? error.message : 'Could not create the owner login'
        set({ loading: false, error: message })
        throw error
      }
    },

    changePassword: async (currentPassword: string, nextPassword: string) => {
      const auth = getFirebaseAuth()
      const current = auth.currentUser
      if (!current?.email) throw new Error('You need to be signed in to change your password.')
      const credential = EmailAuthProvider.credential(current.email, currentPassword)
      await reauthenticateWithCredential(current, credential)
      await updatePassword(current, nextPassword)
    },

    signOut: async (opts) => {
      signingOut = true
      invalidateOrganizationHydration()
      stopCurrentUserWatch()
      adoptCurrentOrganization('', '')
      unsubscribeOrgCollectionsOutside(currentOrganizationId())
      resetSharedRateHistoryOutsideCurrentOrganization()
      // 1.16.0: the inbox listener and rows never outlive the session.
      void import('@/lib/stores/notificationStore').then(({ useNotificationStore }) => useNotificationStore.getState().reset())
      // The shared pay-history listener (kept open briefly between Edit User pages) never outlives the session.
      resetSharedRateHistoryListener()
      const signedOutId = useAuthStore.getState().user?.id
      if (signedOutId) clearRememberedOrgDenied(signedOutId)
      // Keep pp.webActiveOrg:{userId}. Same-user login must reopen this company.
      // Keep pp.analyticsConsent.v1. Same-browser login must not re-prompt Accept/Reject.
      writeSignedOutFlag(true)
      // A passkey reminder due from this sign-in never carries over to the next one in this tab (review of #449).
      try {
        clearPasskeyReminderDue(typeof window === 'undefined' ? null : window.sessionStorage)
      } catch {
        /* storage blocked */
      }
      clearSetupWizardDraft()
      try {
        if (opts?.idle) markWebIdleExpired()
        else clearWebIdleActivity()
        await clearMfaSession()
        await firebaseSignOut(getFirebaseAuth())
        set({
          user: null,
          firebaseUser: null,
          currentUserDocument: null,
          organization: null,
          mfaPending: false,
          mfaVerified: false,
          mfaStatusKnown: true,
          mfaNext: '',
          error: null,
          loading: false,
        })
      } catch (error: unknown) {
        try {
          await firebaseSignOut(getFirebaseAuth())
        } catch {
          /* still clear local state */
        }
        set({
          user: null,
          firebaseUser: null,
          currentUserDocument: null,
          organization: null,
          mfaPending: false,
          mfaVerified: false,
          mfaStatusKnown: true,
          mfaNext: '',
          error: null,
          loading: false,
        })
        const message = error instanceof Error ? error.message : 'Sign out failed'
        set({ error: message })
        throw error
      } finally {
        signingOut = false
        redirectAfterSignOut()
      }
    },

    resetPassword: async (email: string) => {
      try {
        set({ loading: true, error: null })
        await requestPasswordReset(getFirebaseAuth(), email)
        set({ loading: false })
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : 'Reset failed'
        set({ loading: false, error: message })
        throw error
      }
    },

    checkAuth: () => {
      // Auth state is handled by onAuthStateChanged
    },

    reloadSignedInProfile: async () => {
      let current: FirebaseUser | null = null
      try {
        current = getFirebaseAuth().currentUser
      } catch {
        return
      }
      if (!current) return
      await loadProfileWithRetries(current)
    },

    openCompanyAgain: async () => {
      let current: FirebaseUser | null = null
      try {
        current = getFirebaseAuth().currentUser
      } catch {
        return
      }
      if (!current) return
      // Not a member there: this browser forgets that company, so their own one opens.
      if (useAuthStore.getState().companyOpening.message === ORGANIZATION_NOT_MEMBER_MESSAGE) {
        clearWebActiveOrg(current.uid)
        commitExplicitSwitchOrganization(readExplicitSwitchOrganization() ?? '')
      }
      set({ companyOpening: { decision: 'wait', message: null } })
      try {
        await loadSignedInProfile(current)
      } catch {
        set((state) => (state.companyOpening.decision === 'wait' ? { companyOpening: { decision: 'refuse', message: ORGANIZATION_OPEN_REFUSED_MESSAGE } } : state))
      }
    },

    ensureSignedInProfile: async () => {
      let current: FirebaseUser | null = null
      try {
        current = getFirebaseAuth().currentUser
      } catch {
        return
      }
      if (!current) return
      if (useAuthStore.getState().user?.id === current.uid && !useAuthStore.getState().error) return
      set({ loading: true, error: null, firebaseUser: current })
      try {
        await loadProfileWithRetries(current)
      } catch (error) {
        profileLoadFailed(current, error)
      }
    },

    syncSignInEmail: async () => {
      const { firebaseUser, user, organization } = useAuthStore.getState()
      if (!firebaseUser || !user || firebaseUser.uid !== user.id) return
      const writes = signInEmailSyncWrites({
        userId: user.id,
        organizationId: organization?.id || user.organizationId,
        storedEmail: user.email,
        tokenEmail: firebaseUser.email,
        tokenEmailVerified: firebaseUser.emailVerified,
      })
      if (!writes) return
      const db = getFirebaseDb()
      try {
        // The rules allow a person's own `email` only as their token email, so the token must carry the new address.
        await firebaseUser.getIdToken(true)
        await updateDoc(doc(db, 'users', user.id), { ...writes.userFields, updatedAt: Timestamp.now() })
        if (writes.claimSet) {
          await setDoc(doc(db, writes.claimSet.path), writes.claimSet.fields)
        }
        if (writes.claimDelete) {
          const old = await getDoc(doc(db, writes.claimDelete)).catch(() => null)
          if (old?.exists() && String(old.data()?.userId || '') === user.id) await deleteDoc(doc(db, writes.claimDelete))
        }
        const latest = useAuthStore.getState().user
        if (latest && latest.id === user.id) useAuthStore.setState({ user: { ...latest, email: writes.userFields.email } })
      } catch (error) {
        console.warn('sign-in email sync failed:', error)
      }
    },

    recordLastSeenIfDue: async () => {
      const { firebaseUser, user } = useAuthStore.getState()
      if (!firebaseUser || !user) return
      const now = Date.now()
      if (now - lastSeenWriteAt < LAST_SEEN_THROTTLE_MS) return
      lastSeenWriteAt = now
      try {
        // Only lastSeenAt is written, and only lastSeenAt changes in memory: the copy read before
        // the await may be older than a profile the users/{uid} listener applied meanwhile.
        await updateDoc(doc(getFirebaseDb(), 'users', firebaseUser.uid), {
          lastSeenAt: Timestamp.now(),
        })
        const latest = useAuthStore.getState().user
        if (latest && latest.id === user.id) {
          useAuthStore.setState({ user: { ...latest, lastSeenAt: new Date() } })
        }
      } catch (error) {
        console.warn('lastSeenAt heartbeat failed:', error)
      }
    },
  }
})

// Rulebook 1.28.0: the open organisation and its creator, for `rulebookPerson` (`isOrganizationSuperAdmin`).
// The auth store only says WHICH organisation is open; once it is, the live organisation listener owns the creator
// (`organizationDocumentStore`), so a stale or stub copy here never overwrites a live Change Super Admin.
useAuthStore.subscribe((state) => {
  const organization = state.organization
  if (!organization) {
    setActiveOrganizationIdentity(null)
    return
  }
  const current = activeOrganizationIdentity()
  // A copy without its creator (the document had not been read yet) takes the creator from here once it is known.
  if (current && current.organizationId === organization.id && (current.creatorUserId || !organization.creatorUserId)) return
  setActiveOrganizationIdentity({ organizationId: organization.id, creatorUserId: organization.creatorUserId ?? null })
})

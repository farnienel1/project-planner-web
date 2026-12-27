'use client'

import { plainErrorMessage } from '@/lib/errors/plainError'
import { Fragment, useEffect, useRef } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import type { User } from '@/types'
import { useAuthStore } from '@/lib/stores/authStore'
import { useOrganizationDocument } from '@/lib/stores/organizationDocumentStore'
import { usePagesDrawnInZone } from '@/lib/orgTime/pagesDrawnInZone'
import { AppShell } from '@/components/shell/AppShell'
import { BillingReadOnlyBanner } from '@/components/billing/BillingReadOnlyBanner'
import { ProductAnalyticsProvider } from '@/components/analytics/ProductAnalyticsProvider'
import { AnalyticsConsentHost } from '@/components/analytics/AnalyticsConsentHost'
import { SplashScreen } from '@/components/auth/SplashScreen'
import { PolicyGate } from '@/components/auth/PolicyGate'
import { CheckEmailScreen } from '@/components/auth/CheckEmailScreen'
import { hasCustomerOrganisation, isPlatformOwnerEmail } from '@/lib/platform/owner'
import { CompanyNotOpenedScreen } from '@/components/auth/CompanyNotOpenedScreen'
import { DeactivatedAccountScreen } from '@/components/auth/DeactivatedAccountScreen'
import { isMfaGateOpen, mfaVerifyHref } from '@/lib/auth/mfa/mfaClient'
import { MISSING_USER_PROFILE_SETUP_HREF } from '@/lib/auth/missingProfile'
import { legalPackNeedsAcceptance, organizationDeletionState, subscriptionAccess } from '@/lib/canonical'
import { OrganizationDeletedScreen } from '@/components/billing/OrganizationDeletedScreen'
import { hasAdminAccess } from '@/lib/navigation/menuPermissions'
import { LAPSED_BILLING_PATH, LapsedBillingOnly, SubscriptionLapsedScreen } from '@/components/billing/SubscriptionLapsedScreen'
import { LEGAL_ENTITY } from '@/lib/legal/customerLegalPack'
import { WebUpdateGate } from '@/components/client/WebUpdateGate'
import { PasskeyReminder } from '@/components/auth/PasskeyReminder'
import { installMemberNames } from '@/lib/staff/memberNamesLive'
import { installMemberLineManagers } from '@/lib/staff/memberLineManagersLive'
import { installMemberDetails } from '@/lib/staff/memberDetailsLive'
import { installStaffEntries } from '@/lib/staff/staffEntriesLive'
import { installUnfinishedGuidedSetup } from '@/lib/orgSetup/unfinishedGuidedSetup'
import { installStarterCatalogueFinish } from '@/lib/materials/starterCatalogueLive'

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const router = useRouter()
  const { user, firebaseUser, loading, error, mfaPending, mfaVerified, mfaStatusKnown, ensureSignedInProfile } =
    useAuthStore()
  const companyOpening = useAuthStore((state) => state.companyOpening)
  const profileRetryStarted = useRef(false)
  // Rulebook 1.81.0 §11: the open organisation's names for people, laid over the roster and the signed-in user.
  useEffect(() => installMemberNames(), [])
  // Rulebook 1.88.0 §8, §11: a visiting member's line manager in this company (their membership here).
  useEffect(() => installMemberLineManagers(), [])
  // §11, §14: what this company keeps of a visiting member (mobile, photo, trade, leave settings, Timesheets).
  useEffect(() => installMemberDetails(), [])
  // Rulebook 1.202.0 §11: colleagues without an entry on Operatives or Managers get one.
  useEffect(() => installStaffEntries(), [])
  const needsMfa =
    mfaPending ||
    isMfaGateOpen(user?.id || firebaseUser?.uid) ||
    (mfaStatusKnown && !mfaVerified && Boolean(user || firebaseUser))

  useEffect(() => {
    if (needsMfa) {
      router.replace(mfaVerifyHref('/dashboard'))
      return
    }
    if (!loading && !user && !firebaseUser) {
      router.push('/login')
      return
    }
    if (!loading && mfaVerified && user && isPlatformOwnerEmail(user.email) && !hasCustomerOrganisation(user.organizationId)) {
      router.replace('/developer')
    }
  }, [needsMfa, user, firebaseUser, loading, mfaVerified, router])

  useEffect(() => {
    if (profileRetryStarted.current || needsMfa || loading || user || !firebaseUser) return
    profileRetryStarted.current = true
    void ensureSignedInProfile()
  }, [needsMfa, loading, user, firebaseUser, ensureSignedInProfile])

  if (needsMfa) return <SplashScreen />
  if (loading) return <SplashScreen />
  if (!mfaStatusKnown && (firebaseUser || user)) return <SplashScreen />
  if (!user && firebaseUser && error) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-white px-6">
        <div className="w-full max-w-md text-center">
          <p className="text-lg font-semibold text-slate-900">Signing in did not finish loading</p>
          <p className="mt-2 text-sm text-slate-600">{plainErrorMessage(new Error(error), 'Your account could not be loaded.')}</p>
          <div className="mt-6 flex flex-col items-center gap-3">
            <button
              type="button"
              className="btn primary"
              onClick={() => {
                profileRetryStarted.current = false
                void ensureSignedInProfile()
              }}
            >
              Try again
            </button>
            <Link href={MISSING_USER_PROFILE_SETUP_HREF} className="btn">
              Set up an organisation
            </Link>
            <p className="text-xs text-slate-500">If you were invited back, open the link in that email instead.</p>
          </div>
        </div>
      </div>
    )
  }
  if (!user && firebaseUser) return <SplashScreen />
  if (!user) return <SplashScreen />
  if (!mfaVerified) return <SplashScreen />
  // Rulebook 1.130.0 §14 (`organizationOpenDecision`): another company than the person's own opens once it says what they
  // are here; the menu of their own company is never drawn for it.
  if (companyOpening.decision === 'wait') return <SplashScreen />
  if (companyOpening.decision === 'refuse') return <CompanyNotOpenedScreen message={companyOpening.message} />
  if (user.isActive === false && !isPlatformOwnerEmail(user.email)) return <DeactivatedAccountScreen />
  if (user.accountConfirmed === false) return <CheckEmailScreen email={user.email} />
  if (
    legalPackNeedsAcceptance({
      policyAccepted: user.policyAccepted,
      acceptedVersion: user.legalPackVersion,
      currentVersion: LEGAL_ENTITY.version,
    })
  ) {
    return <PolicyGate />
  }

  return <CompanyGate user={user}>{children}</CompanyGate>
}

/**
 * The open company as it is now: it follows the live document, so a page that stays open locks and opens again by itself
 * when the subscription lapses or is renewed, or the company is deleted or restored. Behind the sign-in checks above,
 * because the rules refuse the live document before them.
 */
function CompanyGate({ user, children }: { user: User; children: React.ReactNode }) {
  const pathname = usePathname()
  const organization = useAuthStore((state) => state.organization)
  const zone = usePagesDrawnInZone(useOrganizationDocument())

  // Rulebook 1.15.0 §20 (`organizationDeletionState`): a deleted organisation is locked until it is restored or erased;
  // the platform owner is never locked out.
  if (
    organizationDeletionState({ deletion: organization?.deletion ?? null }).state !== 'active' &&
    !isPlatformOwnerEmail(user.email)
  ) {
    return <OrganizationDeletedScreen />
  }

  // Rulebook 1.13.0 §19 (`subscriptionAccess`): a lapsed subscription blocks the app; admins reach billing only.
  const access = subscriptionAccess({
    billing: organization?.billing,
    viewerIsAdmin: hasAdminAccess(user),
    viewerIsPlatformOwner: isPlatformOwnerEmail(user.email),
  })
  if (access === 'blocked') return <SubscriptionLapsedScreen admin={false} />
  if (access === 'adminBillingOnly') {
    if (pathname?.startsWith(LAPSED_BILLING_PATH)) return <LapsedBillingOnly>{children}</LapsedBillingOnly>
    return <SubscriptionLapsedScreen admin />
  }

  return (
    <AppShell>
      <WebUpdateGate />
      <UnfinishedGuidedSetup />
      <BillingReadOnlyBanner />
      <AnalyticsConsentHost autoPrompt />
      <PasskeyReminder />
      {/* A page that shows nothing yet (the company or its lists are on their way) says "Loading…", never a blank screen. */}
      <div className="page-content">
        <ProductAnalyticsProvider>{zone ? <Fragment key={zone}>{children}</Fragment> : null}</ProductAnalyticsProvider>
      </div>
    </AppShell>
  )
}

/** Inside the gates: only a company that is open here, and running, has its sign-up answers saved. */
function UnfinishedGuidedSetup() {
  useEffect(() => installUnfinishedGuidedSetup(), [])
  // Rulebook 1.203.0 §28: the ready-made materials list, when it was cut short.
  useEffect(() => installStarterCatalogueFinish(), [])
  return null
}

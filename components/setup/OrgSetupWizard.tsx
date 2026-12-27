'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { doc, getDoc } from 'firebase/firestore'
import { useAuthStore } from '@/lib/stores/authStore'
import type { SubscriptionPlanKey } from '@/lib/stripe/plans'
import {
  PLAN_KEYS,
  getSubscriptionPlanDisplayOptions,
  normalizePlanKey,
  PRICES_NOT_LOADED,
  stripeNotConfiguredMessage,
} from '@/lib/stripe/plans'
import { MARKETING_PLANS } from '@/lib/marketing/content'
import {
  formatTrialChargeCopy,
  REVIEW_PAY_TRIAL_CTA,
  RENEWAL_CONSENT_MISSING,
  SUBSCRIPTION_RENEWAL_CONSENT,
} from '@/lib/stripe/billing'
import { SubscriptionDisclosure } from '@/components/marketing/SubscriptionDisclosure'
import { MarketingShell } from '@/components/marketing/MarketingShell'
import { PlanCards } from '@/components/marketing/PlanCards'
import { MktIcon } from '@/components/marketing/icons'
import { getFirebaseConfigError } from '@/lib/firebase/env'
import { getFirebaseAuth, getFirebaseDb } from '@/lib/firebase/ensureFirebase'
import { reloadOnceOnStaleChunk } from '@/lib/client/chunkLoadError'
import { withTimeout } from '@/lib/client/withTimeout'
import { formatSetupError } from '@/lib/orgSetup/formatSetupError'
import { createPendingOrganization } from '@/lib/orgSetup/createOrganization'
import { existingLoginSignInHref, isExistingProjectPlannerLoginError } from '@/lib/orgSetup/existingLogin'
import { ExistingLoginModal } from '@/components/setup/ExistingLoginModal'
import { LiveOrgSetupModal } from '@/components/setup/LiveOrgSetupModal'
import { isLiveOrgAlreadyMemberError } from '@/lib/orgSetup/liveOrgLookup'
import { requestLiveOrgLookup } from '@/lib/orgSetup/liveOrgLookupClient'
import { activateOrganizationSubscription } from '@/lib/orgSetup/activateSubscription'
import { switchActiveOrganization } from '@/lib/orgMembership/membershipService'
import { requestFounderConfirmEmail } from '@/lib/orgSetup/requestFounderConfirmEmail'
import { saveFounderConfirmEmailPayload } from '@/lib/orgSetup/founderConfirmEmail'
import {
  clearSetupWizardDraft,
  setupDraftFor,
  readSetupWizardDraft,
  restoredOrgSetupSettings,
  saveSetupWizardDraft,
  setupSettingsToKeep,
} from '@/lib/orgSetup/setupWizardDraft'
import { guidedSetupSummary, hasRequiredGuidedProject } from '@/lib/orgSetup/guidedSetupComplete'
import { saveGuidedSetupDraft } from '@/lib/orgSetup/persistGuidedSetup'
import { jsonAuthHeaders } from '@/lib/security/clientAuthHeaders'
import { HoneypotField } from '@/components/security/HoneypotField'
import { postPublicForm } from '@/lib/security/publicFormClient'
import { grantMfaSkip } from '@/lib/auth/mfa/mfaClient'
import { SetupExplainer } from '@/components/setup/SetupExplainer'
import { OrganisationDetailsStep } from '@/components/setup/OrganisationDetailsStep'
import { OrganisationFeaturesStep } from '@/components/setup/OrganisationFeaturesStep'
import { GuidedOrgSetup, createEmptyGuidedSetupData, type GuidedSetupData } from '@/components/setup/GuidedOrgSetup'
import { setupOnboardingChecklist } from '@/lib/orgSetup/onboardingPreview'
import {
  createDefaultOrgSetupSettings,
  type OrgSetupSettings,
} from '@/lib/orgSetup/orgSetupSettings'
import { LegalLinks } from '@/components/legal/LegalLinks'
import { AGE_CONFIRMATION_LABEL, validateAccountStep as validateSetupAccountStep } from '@/lib/legal/ageConfirmation'

type WizardStep =
  | 'account'
  | 'organization'
  | 'explore'
  | 'org-details'
  | 'org-features'
  | 'guided'
  | 'plan'
  | 'review'

type PlanOption = ReturnType<typeof getSubscriptionPlanDisplayOptions>[number]

const ACTIVATION_OVERALL_MS = 15000
const ACTIVATION_TIMEOUT_MESSAGE =
  'This is taking too long. Your answers are saved in this tab — press the button again. If it still sticks, open this page in a new private window.'
/**
 * The whole way from "Start trial" to the payment page. It has to outlast its longest single wait, the 20 seconds
 * `waitForOrganizationClaims` gives the server to let the new login into its company.
 */
const CHECKOUT_OVERALL_MS = 50000

const STEPS: { id: WizardStep; label: string }[] = [
  { id: 'account', label: 'Your Account' },
  { id: 'organization', label: 'Organisation' },
  { id: 'explore', label: "What's Next" },
  { id: 'org-details', label: 'Organisation Details' },
  { id: 'org-features', label: 'Features & Functions' },
  { id: 'guided', label: 'Team & Data' },
  { id: 'plan', label: 'Choose Plan' },
  { id: 'review', label: 'Review & Pay' },
]

const FEATURE_RAIL = [
  'Working hours & overtime',
  'Annual leave & bank holidays',
  'Schedule options',
  'Payment runs & timesheets',
  'Warnings',
  'Material order cut-off',
]

const TEAM_RAIL = [
  'First manager',
  'First operative',
  'First project',
  'Client details',
  'Sub contractor',
  'Wholesaler',
  'Qualification',
  'Job type',
  'Summary',
]

const IS_PROD = process.env.NODE_ENV === 'production'

export function OrgSetupWizard() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { user: signedInUser, firebaseUser } = useAuthStore()
  const hasAuthSession = Boolean(firebaseUser)
  const creatingAdditionalOrg = Boolean(signedInUser)
  const signedInWithoutProfile = hasAuthSession && !creatingAdditionalOrg
  // Back from the payment page the founder is signed in, but this is still their first company.
  const addingToOtherCompanies = creatingAdditionalOrg && signedInUser?.accountConfirmed !== false
  const resumeOrgId = (searchParams.get('resumeOrgId') || '').trim()
  const wizardTopRef = useRef<HTMLDivElement>(null)
  const activationRunRef = useRef(0)
  const [step, setStep] = useState<WizardStep>('account')
  const [plans, setPlans] = useState<PlanOption[]>(() => getSubscriptionPlanDisplayOptions(false))
  const [loadingPlans, setLoadingPlans] = useState(true)
  const [pricingLoaded, setPricingLoaded] = useState(false)
  const [pricingMessage, setPricingMessage] = useState<string | null>(null)
  const firebaseConfigError = getFirebaseConfigError()
  const [submitting, setSubmitting] = useState(false)
  const [submittingStatus, setSubmittingStatus] = useState('')
  const [error, setError] = useState('')
  const [existingLogin, setExistingLogin] = useState<{ email: string; signedIn: boolean; isAdmin: boolean } | null>(
    null
  )
  const [liveOrgEmail, setLiveOrgEmail] = useState<string | null>(null)
  const [checkingEmail, setCheckingEmail] = useState(false)
  const [paymentCancelled, setPaymentCancelled] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [farthestIndex, setFarthestIndex] = useState(0)

  const [firstName, setFirstName] = useState('')
  const [surname, setSurname] = useState('')
  const [mobileNumber, setMobileNumber] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [website, setWebsite] = useState('')
  const [organizationName, setOrganizationName] = useState('')
  const [planKey, setPlanKey] = useState<SubscriptionPlanKey>('month')
  const [renewConsent, setRenewConsent] = useState(false)
  const [ageConfirmed, setAgeConfirmed] = useState(false)

  const [emptyOrgSetup] = useState<OrgSetupSettings>(createDefaultOrgSetupSettings)
  const [orgSetupSettings, setOrgSetupSettings] = useState<OrgSetupSettings>(emptyOrgSetup)
  const [featuresStepIndex, setFeaturesStepIndex] = useState(0)

  // Guided team & data setup — team entities written after activation (see handoff note).
  const [emptyGuidedData] = useState<GuidedSetupData>(createEmptyGuidedSetupData)
  const [guidedData, setGuidedData] = useState<GuidedSetupData>(emptyGuidedData)
  const [guidedStepIndex, setGuidedStepIndex] = useState(0)
  const [draftReady, setDraftReady] = useState(false)
  const companyMade = useRef(false)
  const personId = firebaseUser?.uid ?? ''
  // The company of this set-up: opened with "Continue setup", or made by an earlier try.
  const [companyId, setCompanyId] = useState(resumeOrgId)
  // Said on the page after payment. It stays through a second try, which no longer holds the file, until a logo uploads.
  const [logoNotUploaded, setLogoNotUploaded] = useState(false)
  // Whose set-up this is when the page opens. `SetupAuthGuard` opens a new one when somebody else signs in.
  const [openedFor] = useState({ personId, resuming: resumeOrgId })

  useEffect(() => {
    const draft = setupDraftFor(readSetupWizardDraft<WizardStep>(), openedFor)
    if (draft) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- restores the saved wizard draft from browser storage after mount
      if (draft.companyId) setCompanyId(draft.companyId)
      if (draft.logoNotUploaded) setLogoNotUploaded(true)
      if (draft.firstName) setFirstName(draft.firstName)
      if (draft.surname) setSurname(draft.surname)
      if (draft.mobileNumber) setMobileNumber(draft.mobileNumber)
      if (draft.email) setEmail(draft.email)
      if (draft.organizationName) setOrganizationName(draft.organizationName)
      if (draft.planKey) setPlanKey(normalizePlanKey(draft.planKey))
      if (draft.settings) setOrgSetupSettings((empty) => restoredOrgSetupSettings(draft.settings!, empty))
      if (draft.guided) setGuidedData((empty) => ({ ...empty, ...draft.guided }))
      if (draft.step && draft.step !== 'account') {
        setStep(draft.step)
        setFarthestIndex(STEPS.findIndex((row) => row.id === draft.step))
      }
    }
    setDraftReady(true)
  }, [openedFor])

  useEffect(() => {
    if (!draftReady) return
    const plan = searchParams.get('plan')
    if (plan && PLAN_KEYS.includes(plan as SubscriptionPlanKey)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the URL's plan and Stripe "cancelled" return apply after the saved draft
      setPlanKey(plan as SubscriptionPlanKey)
    }
    if (searchParams.get('cancelled') === '1') {
      setPaymentCancelled(true)
      // Signed out meanwhile (too long on the payment page): the answers are gone with the login, so start at the first step.
      if (!openedFor.personId) return
      setStep('review')
      setFarthestIndex(STEPS.length - 1)
      setRenewConsent(false)
    }
  }, [draftReady, searchParams, openedFor])

  // The browser's own Back button can bring this page back as it was left: waiting for the payment page. Read again, it
  // takes the answers from the draft.
  useEffect(() => {
    const cameBack = (event: PageTransitionEvent) => {
      if (event.persisted) window.location.reload()
    }
    window.addEventListener('pageshow', cameBack)
    return () => window.removeEventListener('pageshow', cameBack)
  }, [])

  useEffect(() => {
    if (!draftReady || companyMade.current) return
    saveSetupWizardDraft({
      ...(personId ? { personId } : {}),
      ...(companyId ? { companyId } : {}),
      step,
      firstName,
      surname,
      mobileNumber,
      email,
      organizationName,
      planKey,
      // Only what was filled in: a step nobody touched stays "skipped" (`setupAnswersGiven`).
      ...(orgSetupSettings === emptyOrgSetup ? {} : { settings: setupSettingsToKeep(orgSetupSettings, emptyOrgSetup) }),
      ...(guidedData === emptyGuidedData ? {} : { guided: guidedData }),
      ...(logoNotUploaded ? { logoNotUploaded } : {}),
    })
  }, [
    draftReady,
    personId,
    companyId,
    step,
    firstName,
    surname,
    mobileNumber,
    email,
    organizationName,
    planKey,
    orgSetupSettings,
    emptyOrgSetup,
    guidedData,
    emptyGuidedData,
    logoNotUploaded,
  ])

  useEffect(() => {
    let cancelled = false
    async function loadPlans() {
      setLoadingPlans(true)
      try {
        const response = await fetch('/api/stripe/plans')
        const data = (await response.json()) as {
          plans?: PlanOption[]
          error?: string
          pricingLoaded?: boolean
          pricingError?: string
        }
        if (!cancelled) {
          if (response.ok && Array.isArray(data.plans) && data.plans.length > 0) {
            setPlans(data.plans)
            setPricingLoaded(Boolean(data.pricingLoaded))
            setPricingMessage(
              data.pricingLoaded
                ? null
                : data.pricingError ||
                    stripeNotConfiguredMessage()
            )
          } else {
            setPlans(getSubscriptionPlanDisplayOptions(false))
            setPricingLoaded(false)
            setPricingMessage(
              data.pricingError ||
                data.error ||
                PRICES_NOT_LOADED
            )
          }
        }
      } catch {
        if (!cancelled) {
          setPlans(getSubscriptionPlanDisplayOptions(false))
          setPricingLoaded(false)
          setPricingMessage(
            `${PRICES_NOT_LOADED} Check your connection, then refresh the page.`
          )
        }
      } finally {
        if (!cancelled) {
          setLoadingPlans(false)
        }
      }
    }
    if (step === 'plan' || step === 'review') {
      void loadPlans()
    }
    return () => {
      cancelled = true
    }
  }, [step])

  const selectedPlan = useMemo(
    () => plans.find((plan) => plan.key === planKey),
    [plans, planKey]
  )

  const stripeConfigured = useMemo(
    () => plans.some((plan) => plan.configured),
    [plans]
  )

  function goToStep(next: WizardStep) {
    setStep(next)
    const idx = STEPS.findIndex((row) => row.id === next)
    setFarthestIndex((current) => Math.max(current, idx))
    window.requestAnimationFrame(() => {
      wizardTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
  }

  useEffect(() => {
    wizardTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [step, featuresStepIndex, guidedStepIndex])

  useEffect(() => {
    if (!firebaseUser) return
    if (signedInUser) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- prefills the sign-up form from the signed-in Firebase account (sign-up flow left as it is)
      setFirstName((value) => value || signedInUser.firstName)
      setSurname((value) => value || signedInUser.surname)
      setEmail(signedInUser.email || firebaseUser.email || '')
      setMobileNumber((value) => value || signedInUser.mobileNumber || '')
      if (signedInUser.firstName.trim() && signedInUser.surname.trim()) {
        setStep((current) => (current === 'account' ? 'organization' : current))
      }
      return
    }
    if (firebaseUser.email) setEmail(firebaseUser.email)
  }, [firebaseUser, signedInUser])

  useEffect(() => {
    if (!resumeOrgId || !firebaseUser) return
    let cancelled = false
    void (async () => {
      try {
        const snap = await getDoc(doc(getFirebaseDb(), 'organizations', resumeOrgId))
        if (!snap.exists() || cancelled) return
        const data = snap.data() as Record<string, unknown>
        const nested = data.subscription
        const status =
          nested && typeof nested === 'object' && nested !== null && 'status' in nested
            ? String((nested as { status?: unknown }).status || '')
            : String(data.subscriptionStatus || '')
        if (status.toLowerCase() !== 'pending') {
          router.replace('/dashboard/change-organisation')
          return
        }
        const name = String(data.name || '').trim()
        const planFromOrg =
          nested && typeof nested === 'object' && nested !== null && 'planKey' in nested
            ? String((nested as { planKey?: unknown }).planKey || '')
            : ''
        if (name) setOrganizationName(name)
        if (planFromOrg && PLAN_KEYS.includes(planFromOrg as SubscriptionPlanKey)) {
          setPlanKey(planFromOrg as SubscriptionPlanKey)
        }
        setStep('review')
        setFarthestIndex(STEPS.length - 1)
      } catch {
        // Stay on the wizard — they can still name the organisation.
      }
    })()
    return () => {
      cancelled = true
    }
  }, [firebaseUser, resumeOrgId, router])

  function showExistingLogin(err: unknown, fallbackEmail: string) {
    const signedIn =
      Boolean(getFirebaseAuth().currentUser) ||
      (isExistingProjectPlannerLoginError(err) && err.signedIn)
    const isAdmin = isExistingProjectPlannerLoginError(err) ? err.isAdmin : Boolean(signedInUser?.isSuperAdmin)
    setExistingLogin({
      email: (getFirebaseAuth().currentUser?.email || fallbackEmail).trim(),
      signedIn,
      isAdmin,
    })
    setError('')
  }

  async function checkSignedOutSetupEmail(): Promise<'ok' | 'stopped'> {
    const lookup = await requestLiveOrgLookup(email, website)
    if (!lookup.ok) {
      setError(lookup.error)
      return 'stopped'
    }
    if (lookup.result.hasLiveOrg) {
      setLiveOrgEmail(email.trim())
      setError('')
      return 'stopped'
    }
    return 'ok'
  }

  async function assertSignupGate(): Promise<string | null> {
    const gated = await postPublicForm('/api/auth/public-gate', {
      form: 'signup',
      email: email.trim(),
      firstName: firstName.trim(),
      lastName: surname.trim(),
      mobileNumber: mobileNumber.trim(),
      website,
    })
    if (!gated.ok) return gated.error
    if (!gated.proceed) return 'Check the form and try again.'
    return null
  }

  function validateAccountStep(): string | null {
    return validateSetupAccountStep({
      firstName,
      surname,
      email,
      password,
      confirmPassword,
      creatingAdditionalOrg,
      ageConfirmed,
      signedInWithoutProfile,
    })
  }

  function validateOrganizationStep(): string | null {
    if (!organizationName.trim()) return 'Please enter your organisation name.'
    return null
  }

  function validatePlanStep(requireStripe = false): string | null {
    if (!selectedPlan) return 'Please choose a subscription plan.'
    if (requireStripe && !selectedPlan.configured) {
      return stripeNotConfiguredMessage()
    }
    return null
  }

  async function goNext() {
    setError('')
    if (step === 'account') {
      const validationError = validateAccountStep()
      if (validationError) {
        setError(validationError)
        return
      }
      if (!hasAuthSession) {
        const gateError = await assertSignupGate()
        if (gateError) {
          setError(gateError)
          return
        }
        setCheckingEmail(true)
        try {
          if ((await checkSignedOutSetupEmail()) === 'stopped') return
        } finally {
          setCheckingEmail(false)
        }
      }
      goToStep('organization')
      return
    }
    if (step === 'organization') {
      const validationError = validateOrganizationStep()
      if (validationError) {
        setError(validationError)
        return
      }
      goToStep('explore')
      return
    }
    if (step === 'plan') {
      const validationError = validatePlanStep(false)
      if (validationError) {
        setError(validationError)
        return
      }
      goToStep('review')
    }
  }

  function goBack() {
    setError('')
    if (step === 'organization') {
      if (!creatingAdditionalOrg) goToStep('account')
      return
    }
    if (step === 'plan') {
      goToStep(organizationName.trim() ? 'organization' : 'guided')
    }
    if (step === 'review') goToStep('plan')
  }

  function patchOrgSetup(patch: Partial<OrgSetupSettings>) {
    setOrgSetupSettings((prev) => ({ ...prev, ...patch }))
  }

  async function skipToReview() {
    setError('')
    const accountError = validateAccountStep()
    if (accountError) {
      setError(accountError)
      goToStep('account')
      return
    }
    if (!hasAuthSession) {
      const gateError = await assertSignupGate()
      if (gateError) {
        setError(gateError)
        goToStep('account')
        return
      }
      setCheckingEmail(true)
      try {
        if ((await checkSignedOutSetupEmail()) === 'stopped') {
          goToStep('account')
          return
        }
      } finally {
        setCheckingEmail(false)
      }
    }
    const orgError = validateOrganizationStep()
    if (orgError) {
      setError(orgError)
      goToStep('organization')
      return
    }
    goToStep('review')
  }

  async function createOrganizationRecord(options?: { skipOptionalAssets?: boolean }) {
    const auth = getFirebaseAuth()
    const signedIn = Boolean(auth.currentUser)
    if (!signedIn && !hasAuthSession) {
      const gateError = await assertSignupGate()
      if (gateError) throw new Error(gateError)
    }
    const record = await createPendingOrganization({
      email: (auth.currentUser?.email || firebaseUser?.email || email).trim(),
      ...(signedIn ? {} : { password }),
      firstName: firstName.trim(),
      surname: surname.trim(),
      mobileNumber: mobileNumber.trim(),
      organizationName: organizationName.trim(),
      planKey,
      orgSetupSettings,
      // A step nobody filled in on this visit must not be saved over the answers of an earlier try.
      setupAnswersGiven: {
        companyDetails: orgSetupSettings.identity !== emptyOrgSetup.identity,
        features: orgSetupSettings.features !== emptyOrgSetup.features,
      },
      skipOptionalAssets: options?.skipOptionalAssets === true,
      allowAdditionalOrganization: creatingAdditionalOrg,
      ...(resumeOrgId ? { resumeOrganizationId: resumeOrgId } : {}),
      ...(companyId ? { madeOrganizationId: companyId } : {}),
    })
    // Kept with the answers: the next try goes on with this company, and never makes a second one beside a paid one.
    setCompanyId(record.organizationId)
    if (record.logoUploaded !== undefined) setLogoNotUploaded(!record.logoUploaded)
    return record
  }

  /** Test path: create org + activate without Stripe. Skip guided writes so this is fast. */
  async function handleTestActivation() {
    setError('')
    const accountError = validateAccountStep()
    const orgError = validateOrganizationStep()
    const planError = validatePlanStep(false)
    if (accountError || orgError || planError) {
      setError(accountError || orgError || planError || 'Please complete all steps.')
      return
    }

    let didNavigate = false
    const runId = activationRunRef.current + 1
    activationRunRef.current = runId
    const watchdog = window.setTimeout(() => {
      if (activationRunRef.current !== runId) return
      setError(ACTIVATION_TIMEOUT_MESSAGE)
      setSubmitting(false)
      setSubmittingStatus('')
    }, ACTIVATION_OVERALL_MS)

    setSubmitting(true)
    setSubmittingStatus('Creating your organisation…')
    try {
      const created = await withTimeout(
        (async () => {
          const record = await createOrganizationRecord({ skipOptionalAssets: true })
          setSubmittingStatus('Activating…')
          await withTimeout(
            activateOrganizationSubscription(record.organizationId, {
              status: 'active',
              planKey,
              activatedAt: new Date(),
            }),
            6000,
            'Could not finish activating. Press the button again — your details are still on this page.'
          )
          if (record.isAdditionalOrganization) {
            await withTimeout(
              switchActiveOrganization(record.userId, record.organizationId),
              8000,
              'Organisation is ready. Open Switch organisation to move into it.'
            )
          }
          return record
        })(),
        ACTIVATION_OVERALL_MS,
        ACTIVATION_TIMEOUT_MESSAGE
      )
      window.clearTimeout(watchdog)
      companyMade.current = true
      clearSetupWizardDraft()

      if (!created.needsEmailConfirmation) {
        didNavigate = true
        await grantMfaSkip({ organizationId: created.organizationId }).catch(() => undefined)
        window.location.href = '/dashboard'
        return
      }

      const to = (
        getFirebaseAuth().currentUser?.email ||
        firebaseUser?.email ||
        email
      )
        .trim()
        .toLowerCase()
      const payload = {
        confirmationToken: created.confirmationToken,
        organizationName: organizationName.trim(),
        firstName: firstName.trim() || 'there',
        to,
      }
      setSubmittingStatus('Sending confirmation email…')
      try {
        await requestFounderConfirmEmail(payload)
      } catch {
        try {
          await requestFounderConfirmEmail(payload)
        } catch (emailError) {
          saveFounderConfirmEmailPayload({
            ...payload,
            lastError: formatSetupError(emailError),
          })
        }
      }
      didNavigate = true
      router.push('/setup/check-email')
    } catch (err) {
      if (reloadOnceOnStaleChunk(err)) return
      if (isLiveOrgAlreadyMemberError(err)) {
        setLiveOrgEmail(email.trim())
        setError('')
        return
      }
      if (isExistingProjectPlannerLoginError(err)) {
        showExistingLogin(err, email)
        return
      }
      setError(formatSetupError(err))
    } finally {
      window.clearTimeout(watchdog)
      if (activationRunRef.current === runId && !didNavigate) {
        setSubmitting(false)
        setSubmittingStatus('')
      }
    }
  }

  async function handleCheckout() {
    setError('')
    if (!renewConsent) {
      setError(RENEWAL_CONSENT_MISSING)
      wizardTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      return
    }
    const accountError = validateAccountStep()
    const orgError = validateOrganizationStep()
    const planError = validatePlanStep(true)
    if (accountError || orgError || planError) {
      setError(accountError || orgError || planError || 'Please complete all steps.')
      wizardTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      return
    }

    const runId = activationRunRef.current + 1
    activationRunRef.current = runId
    setPaymentCancelled(false)
    setSubmitting(true)
    setSubmittingStatus('Creating your organisation…')
    try {
      await withTimeout(
        (async () => {
          const { userId, organizationId, reusedPendingOrganization } = await createOrganizationRecord()

          setSubmittingStatus('Saving setup draft…')
          try {
            // The first try's team and data stay when a second try, back from the payment page, holds none.
            if (!reusedPendingOrganization || guidedData !== emptyGuidedData) {
              await withTimeout(saveGuidedSetupDraft(organizationId, guidedData), 8000, 'draft')
            }
          } catch {
            // Checkout can still proceed: the page after payment takes them from this tab (`SetupWizardDraft.guided`).
          }

          setSubmittingStatus('Opening Stripe…')
          const checkoutResponse = await fetch('/api/stripe/create-checkout-session', {
            method: 'POST',
            headers: await jsonAuthHeaders(),
            body: JSON.stringify({
              planKey,
              organizationId,
              userId,
              email: (firebaseUser?.email || email).trim().toLowerCase(),
            }),
          })

          const checkoutData = await checkoutResponse.json()
          if (!checkoutResponse.ok) {
            throw new Error(checkoutData.error || 'Could not start Stripe checkout')
          }

          // A try that was given up on, or replaced by a newer one, never opens a payment page afterwards.
          if (activationRunRef.current === runId) window.location.href = checkoutData.url
        })(),
        CHECKOUT_OVERALL_MS,
        'Opening the payment page is taking too long. Nothing was charged. Check your connection, then try again.'
      )
    } catch (err) {
      activationRunRef.current += 1
      if (reloadOnceOnStaleChunk(err)) return
      if (isLiveOrgAlreadyMemberError(err)) {
        setLiveOrgEmail(email.trim())
        setError('')
        setSubmitting(false)
        setSubmittingStatus('')
        return
      }
      if (isExistingProjectPlannerLoginError(err)) {
        showExistingLogin(err, email)
        setSubmitting(false)
        setSubmittingStatus('')
        return
      }
      setError(formatSetupError(err))
      setSubmitting(false)
      setSubmittingStatus('')
    }
  }

  const showGenericNav =
    step !== 'explore' &&
    step !== 'org-details' &&
    step !== 'org-features' &&
    step !== 'guided'

  const currentIndex = STEPS.findIndex((row) => row.id === step)
  const progress = Math.round(((currentIndex + 1) / STEPS.length) * 100)
  const marketingPlan = MARKETING_PLANS.find((plan) => plan.key === planKey)
  const displayPrice =
    selectedPlan?.priceLabel && selectedPlan.priceLabel !== '—'
      ? selectedPlan.priceLabel
      : marketingPlan
        ? `£${marketingPlan.price.toLocaleString('en-GB')}`
        : selectedPlan?.priceLabel || '—'
  const settingsSkipped =
    !orgSetupSettings.identity.officeAddress.addressLine1 && !orgSetupSettings.identity.officeAddress.town

  const stepTitle: Record<WizardStep, string> = {
    account: 'Create your admin account',
    organization: 'Name your organisation',
    explore: "What's next",
    'org-details': 'Organisation details',
    'org-features': 'Features & functions',
    guided: 'Team & data',
    plan: 'Choose your plan',
    review: 'Review & pay',
  }

  function jumpTo(id: WizardStep) {
    if (submitting) return
    const idx = STEPS.findIndex((row) => row.id === id)
    if (idx <= Math.max(currentIndex, farthestIndex)) goToStep(id)
  }

  return (
    <MarketingShell>
      <section className="s" style={{ paddingTop: 36 }}>
        <div className="wrap" ref={wizardTopRef}>
          <div className="row wr" style={{ justifyContent: 'space-between', marginBottom: 18 }}>
            <div>
              <h1 style={{ fontSize: 32, fontWeight: 800 }}>
                {addingToOtherCompanies ? 'Set up another organisation' : 'Set up your organisation'}
              </h1>
              <p className="muted" style={{ marginTop: 6 }}>
                {addingToOtherCompanies
                  ? 'You can belong to as many organisations as you need. This new workspace is billed separately and does not replace your existing ones.'
                  : 'Create your admin account, name your company, then choose a plan. Payment is handled by Stripe on the last step.'}
              </p>
            </div>
            {addingToOtherCompanies ? (
              <Link href="/dashboard/change-organisation" className="btn ghost">
                Back to organisations
              </Link>
            ) : (
              <Link href={existingLoginSignInHref('')} className="btn ghost">
                Already have an account? Sign in
              </Link>
            )}
          </div>

          <div className="wz">
            <aside className="card wz-rail">
              <div className="muted small" style={{ fontWeight: 800 }}>
                Progress
              </div>
              <div className="prog">
                <i style={{ width: `${progress}%` }} />
              </div>
              <div className="muted xs" style={{ marginBottom: 10 }}>
                {progress}% complete
              </div>
              {STEPS.map((row, index) => {
                const done = index < currentIndex
                const on = row.id === step
                const locked = index > Math.max(currentIndex, farthestIndex)
                return (
                  <div key={row.id}>
                    <button
                      type="button"
                      className={`st${on ? ' on' : ''}${done ? ' done' : ''}`}
                      disabled={locked || submitting}
                      onClick={() => jumpTo(row.id)}
                    >
                      <span className="n">{done ? <MktIcon name="check" size={16} /> : index + 1}</span>
                      {row.label}
                    </button>
                    {row.id === 'org-features' && (step === 'org-features' || done) ? (
                      <div className="subs">
                        {FEATURE_RAIL.map((label, sub) => (
                          <button
                            key={label}
                            type="button"
                            className={`${featuresStepIndex === sub && step === 'org-features' ? 'on' : ''}${sub < featuresStepIndex || done ? ' done' : ''}`}
                            onClick={() => {
                              jumpTo('org-features')
                              setFeaturesStepIndex(sub)
                            }}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    ) : null}
                    {row.id === 'guided' && (step === 'guided' || done) ? (
                      <div className="subs">
                        {TEAM_RAIL.map((label, sub) => (
                          <button
                            key={label}
                            type="button"
                            className={`${guidedStepIndex === sub && step === 'guided' ? 'on' : ''}${sub < guidedStepIndex || done ? ' done' : ''}`}
                            onClick={() => {
                              jumpTo('guided')
                              setGuidedStepIndex(sub)
                            }}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                )
              })}
            </aside>

            <div className="card wz-card">
              <h2>{stepTitle[step]}</h2>

              {firebaseConfigError ? (
                <div className="banner" data-hue="warn" style={{ margin: '16px 0' }}>
                  <span className="ico-chip">
                    <MktIcon name="alert" size={18} />
                  </span>
                  <div>
                    <b>Environment setup required</b>
                    <div className="small ink2">{firebaseConfigError}</div>
                  </div>
                </div>
              ) : null}

              {error ? (
                <div className="banner" data-hue="red" style={{ margin: '16px 0' }} role="alert">
                  <span className="ico-chip">
                    <MktIcon name="alert" size={18} />
                  </span>
                  <div className="small">{error}</div>
                </div>
              ) : null}

              {paymentCancelled && step === 'review' ? (
                <div className="banner" data-hue="warn" style={{ margin: '16px 0' }}>
                  <span className="ico-chip">
                    <MktIcon name="alert" size={18} />
                  </span>
                  <div>
                    <b>Payment cancelled.</b>
                    <div className="small ink2">Nothing was charged and your details are still here.</div>
                  </div>
                </div>
              ) : null}

              {submitting && submittingStatus ? (
                <div className="banner" data-hue="blue" style={{ margin: '16px 0' }} aria-live="polite">
                  <span className="ico-chip">
                    <span className="spin" />
                  </span>
                  <div>
                    <b>{submittingStatus}</b>
                    <div className="small ink2">Please keep this tab open.</div>
                  </div>
                </div>
              ) : null}

              {step === 'account' ? (
                <div>
                  <p className="muted" style={{ marginBottom: 26 }}>
                    You&apos;ll be the organisation admin. You can add more admins later.
                  </p>
                  <div className="form">
                    <div className="f">
                      <label>
                        First name <span className="req">*</span>
                      </label>
                      <input aria-label="First name" className="in" value={firstName} onChange={(e) => setFirstName(e.target.value)} autoComplete="given-name" />
                    </div>
                    <div className="f">
                      <label>
                        Last name <span className="req">*</span>
                      </label>
                      <input aria-label="Last name" className="in" value={surname} onChange={(e) => setSurname(e.target.value)} autoComplete="family-name" />
                    </div>
                    <div className="f full">
                      <label>
                        Work email <span className="req">*</span>
                      </label>
                      <input
                        aria-label="Work email"
                        className="in"
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        autoComplete="email"
                        disabled={hasAuthSession}
                        placeholder="you@company.co.uk"
                      />
                    </div>
                    <div className="f full">
                      <label>
                        Mobile number <span className="muted" style={{ fontWeight: 500 }}>(optional)</span>
                      </label>
                      <input aria-label="Mobile number" className="in" value={mobileNumber} onChange={(e) => setMobileNumber(e.target.value)} autoComplete="tel" placeholder="07…" />
                    </div>
                    <HoneypotField id="signup-website" value={website} onChange={setWebsite} />
                    {!hasAuthSession ? (
                      <>
                        <div className="f">
                          <label>
                            Password <span className="req">*</span>
                          </label>
                          <div className="pw">
                            <input
                              aria-label="Password"
                              className="in"
                              type={showPassword ? 'text' : 'password'}
                              value={password}
                              onChange={(e) => setPassword(e.target.value)}
                              autoComplete="new-password"
                            />
                            <button type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword((v) => !v)}>
                              <MktIcon name={showPassword ? 'eyeoff' : 'eye'} size={18} />
                            </button>
                          </div>
                          <span className="help">At least 8 characters</span>
                        </div>
                        <div className="f">
                          <label>
                            Confirm password <span className="req">*</span>
                          </label>
                          <input
                            aria-label="Confirm password"
                            className="in"
                            type={showPassword ? 'text' : 'password'}
                            value={confirmPassword}
                            onChange={(e) => setConfirmPassword(e.target.value)}
                            autoComplete="new-password"
                          />
                        </div>
                      </>
                    ) : null}
                  </div>
                  {!hasAuthSession ? (
                    <div
                      className="meter"
                      data-hue={password.length >= 12 ? 'green' : password.length >= 8 ? 'warn' : 'red'}
                      aria-hidden
                    >
                      {[4, 8, 12].map((n) => (
                        <i key={n} className={password.length >= n ? 'on' : ''} />
                      ))}
                    </div>
                  ) : null}
                  {!creatingAdditionalOrg ? (
                    <div className="row" style={{ alignItems: 'flex-start', gap: 12, marginTop: 18 }}>
                      <input
                        type="checkbox"
                        id="age-confirmation"
                        checked={ageConfirmed}
                        onChange={(event) => setAgeConfirmed(event.target.checked)}
                        className="mt-0.5 h-[22px] w-[22px] shrink-0 accent-(--blue)"
                      />
                      <label htmlFor="age-confirmation" className="small ink2" style={{ fontWeight: 600 }}>
                        {AGE_CONFIRMATION_LABEL}
                      </label>
                    </div>
                  ) : null}
                  <p className="muted small" style={{ marginTop: 18 }}>
                    Privacy Policy and Terms of Service apply before you create this account.{' '}
                    <LegalLinks />
                  </p>
                </div>
              ) : null}

              {step === 'organization' ? (
                <div>
                  <p className="muted" style={{ marginBottom: 26 }}>
                    This is how your company appears to your team, on reports and in the app header.
                  </p>
                  <div className="form" style={{ gridTemplateColumns: '1fr' }}>
                    <div className="f">
                      <label>
                        Organisation / company name <span className="req">*</span>
                      </label>
                      <input
                        aria-label="Organisation / company name"
                        className="in"
                        value={organizationName}
                        onChange={(e) => setOrganizationName(e.target.value)}
                        placeholder="e.g. Acme Construction Ltd"
                        autoComplete="organization"
                      />
                    </div>
                  </div>
                  <div className="banner" data-hue="blue" style={{ marginTop: 22 }}>
                    <span className="ico-chip">
                      <MktIcon name="rocket" size={18} />
                    </span>
                    <div className="grow">
                      <b>In a hurry?</b>
                      <div className="small ink2">
                        Name, email, password and organisation name are enough. You can add the rest after you are in the
                        app.
                      </div>
                    </div>
                    <button type="button" className="btn sm" onClick={skipToReview}>
                      Skip extra details and go to Review &amp; pay
                    </button>
                  </div>
                </div>
              ) : null}

              {step === 'explore' ? (
                <SetupExplainer
                  organizationName={organizationName.trim()}
                  firstName={firstName.trim()}
                  onBack={() => goToStep('organization')}
                  onContinue={() => goToStep('org-details')}
                  onSkip={skipToReview}
                />
              ) : null}

              {step === 'org-details' ? (
                <OrganisationDetailsStep
                  organizationName={organizationName.trim()}
                  value={orgSetupSettings.identity}
                  onChange={(identity) => patchOrgSetup({ identity })}
                  onBack={() => goToStep('explore')}
                  onContinue={() => goToStep('org-features')}
                />
              ) : null}

              {step === 'org-features' ? (
                <OrganisationFeaturesStep
                  value={orgSetupSettings.features}
                  countryCode={orgSetupSettings.identity.countryCode}
                  countryLabel={orgSetupSettings.identity.countryLabel}
                  onChange={(features) => patchOrgSetup({ features })}
                  onRegionChange={(countryCode, countryLabel) =>
                    patchOrgSetup({
                      identity: { ...orgSetupSettings.identity, countryCode, countryLabel },
                    })
                  }
                  stepIndex={featuresStepIndex}
                  onStepIndexChange={setFeaturesStepIndex}
                  onBack={() => goToStep('org-details')}
                  onComplete={() => goToStep('guided')}
                />
              ) : null}

              {step === 'guided' ? (
                <GuidedOrgSetup
                  data={guidedData}
                  onChange={setGuidedData}
                  stepIndex={guidedStepIndex}
                  onStepIndexChange={setGuidedStepIndex}
                  organizationName={organizationName.trim()}
                  onExitToExplainer={() => goToStep('org-features')}
                  onComplete={() => goToStep('plan')}
                />
              ) : null}

              {step === 'plan' ? (
                <div>
                  <p className="muted" style={{ marginBottom: 22 }}>
                    30-day free trial. You will not be charged until day 31. Cancel any time from Settings → Billing.
                  </p>
                  {!loadingPlans && pricingMessage && !pricingLoaded ? (
                    <div className="banner" data-hue="warn" style={{ marginBottom: 16 }}>
                      <span className="ico-chip">
                        <MktIcon name="alert" size={18} />
                      </span>
                      <div className="small">{pricingMessage}</div>
                    </div>
                  ) : null}
                  {loadingPlans ? (
                    <div className="flex justify-center py-10">
                      <span className="spin" style={{ width: 28, height: 28, borderColor: 'var(--line2)', borderTopColor: 'var(--blue)' }} />
                    </div>
                  ) : (
                    <PlanCards
                      plans={MARKETING_PLANS}
                      selectedKey={planKey}
                      onSelect={(key) => setPlanKey(key)}
                      ctaMode="choose"
                    />
                  )}
                </div>
              ) : null}

              {step === 'review' ? (
                <div className="stack">
                  <div className="card pad" style={{ boxShadow: 'none', background: 'var(--soft)' }}>
                    <h3 style={{ fontSize: 16, marginBottom: 12 }}>Summary</h3>
                    {(
                      [
                        ['Admin', `${firstName} ${surname}`.trim(), 'account'],
                        ['Email', email, 'account'],
                        ['Organisation', organizationName, 'organization'],
                        ['Plan', `${selectedPlan?.name || 'ProjectPlanner'} · ${displayPrice}${planKey === 'year' ? ' a year' : ' a month'}. VAT is not charged.`, 'plan'],
                      ] as const
                    ).map(([label, value, target]) => (
                      <div key={label} className="sumrow">
                        <div className="grow min-w-0 wrap-anywhere">
                          <div className="muted small" style={{ fontWeight: 700 }}>
                            {label}
                          </div>
                          <b>{value || '—'}</b>
                        </div>
                        <button type="button" className="btn xs" onClick={() => goToStep(target)} disabled={submitting}>
                          Edit
                        </button>
                      </div>
                    ))}
                    <p className="muted small" style={{ marginTop: 12 }}>
                      {formatTrialChargeCopy()}
                    </p>
                  </div>

                  <div className="banner" data-hue={settingsSkipped ? 'lib' : 'green'}>
                    <span className="ico-chip">
                      <MktIcon name={settingsSkipped ? 'settings' : 'check'} size={18} />
                    </span>
                    <div className="grow">
                      <b>{settingsSkipped ? 'Skipped — defaults applied' : 'Organisation settings configured'}</b>
                      <div className="small ink2">
                        {settingsSkipped
                          ? 'You can add office, hours, leave and pay runs later in Settings.'
                          : `${orgSetupSettings.identity.countryLabel} · ${orgSetupSettings.identity.currency} · ${orgSetupSettings.features.payrollTimePolicy.standardDayStart}–${orgSetupSettings.features.payrollTimePolicy.standardDayEnd}`}
                      </div>
                      <div className="muted xs" style={{ marginTop: 6 }}>
                        All settings sync to your organisation in Settings — no need to re-enter after sign-in.
                      </div>
                    </div>
                  </div>

                  {(() => {
                    // Rulebook 1.85.0 §32: the same Getting started list admins see on Home.
                    const onboarding = setupOnboardingChecklist({
                      settings: orgSetupSettings,
                      organizationName,
                      guidedProjectName: hasRequiredGuidedProject(guidedData) ? guidedData.project.siteName : '',
                    })
                    return (
                      <div className="card pad" style={{ boxShadow: 'none', background: 'var(--soft)' }} aria-labelledby="setup-getting-started">
                        <h3 id="setup-getting-started" style={{ fontSize: 16, marginBottom: 4 }}>
                          {onboarding.title} · {onboarding.progressLabel}
                        </h3>
                        <div className="muted small" style={{ marginBottom: 8 }}>
                          The rest is on your Home screen after you sign in. Each step ticks itself off when it’s done.
                        </div>
                        <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                          {onboarding.items.map((item) => (
                            <li key={item.key} className="small ink2" style={{ display: 'flex', gap: 8, padding: '4px 0' }}>
                              <span aria-hidden>{item.done ? '✓' : '○'}</span>
                              <span>
                                {item.title}
                                {item.optional ? ' (optional)' : ''}
                                <span className="sr-only">{item.done ? ' — done' : ' — not done yet'}</span>
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )
                  })()}

                  <div className="card pad" style={{ boxShadow: 'none', background: 'var(--soft)' }}>
                    <h3 style={{ fontSize: 16, marginBottom: 8 }}>Team &amp; data you set up</h3>
                    <div className="small ink2">
                      {guidedSetupSummary(guidedData)}
                    </div>
                  </div>

                  {stripeConfigured ? (
                    <div className="banner" data-hue="blue">
                      <span className="ico-chip">
                        <MktIcon name="lock" size={18} />
                      </span>
                      <div className="small ink2">
                        {addingToOtherCompanies
                          ? "You'll be redirected to Stripe to enter payment details securely. After payment you'll stay signed in and can switch to this organisation from Change organisation."
                          : "You'll be redirected to Stripe to enter payment details securely. After payment we email a confirmation link — click it, then sign in and accept the customer terms before entering the app."}
                      </div>
                    </div>
                  ) : (
                    <div className="banner" data-hue="warn">
                      <span className="ico-chip">
                        <MktIcon name="alert" size={18} />
                      </span>
                      <div className="small ink2">{stripeNotConfiguredMessage()}</div>
                    </div>
                  )}

                  <SubscriptionDisclosure />
                  <div className="row" style={{ alignItems: 'flex-start', gap: 12, marginTop: 8 }}>
                    <input
                      type="checkbox"
                      id="renew-consent"
                      checked={renewConsent}
                      onChange={(event) => setRenewConsent(event.target.checked)}
                      disabled={submitting}
                      className="mt-0.5 h-[22px] w-[22px] shrink-0 accent-(--blue)"
                    />
                    <label htmlFor="renew-consent" className="small ink2" style={{ fontWeight: 600 }}>
                      {SUBSCRIPTION_RENEWAL_CONSENT}
                    </label>
                  </div>
                </div>
              ) : null}

              {showGenericNav ? (
                <div className="wz-foot">
                  {step !== 'account' && !(creatingAdditionalOrg && step === 'organization') ? (
                    <button type="button" className="btn" onClick={goBack} disabled={submitting}>
                      Back
                    </button>
                  ) : (
                    <Link href="/" className="btn ghost">
                      Back
                    </Link>
                  )}
                  {step !== 'account' && step !== 'review' ? (
                    <button type="button" className="btn ghost" onClick={skipToReview} disabled={submitting || checkingEmail}>
                      Skip extra setup and go to Review &amp; pay
                    </button>
                  ) : null}
                  <span className="grow" />
                  {step !== 'review' ? (
                    <button
                      type="button"
                      className="btn primary"
                      onClick={() => void goNext()}
                      disabled={submitting || checkingEmail}
                    >
                      {checkingEmail ? 'Checking…' : 'Continue'}
                    </button>
                  ) : (
                    <>
                      {!IS_PROD ? (
                        <button
                          type="button"
                          className="btn tint"
                          data-hue="green"
                          onClick={() => void handleTestActivation()}
                          disabled={submitting}
                        >
                          {submitting ? 'Activating…' : 'Activate without payment'}
                          <span className="pill" data-hue="warn" style={{ height: 22, fontSize: 11 }}>
                            Dev only
                          </span>
                        </button>
                      ) : null}
                      {(stripeConfigured || IS_PROD) ? (
                        <button
                          type="button"
                          className="btn primary"
                          onClick={() => void handleCheckout()}
                          disabled={submitting || !renewConsent}
                          style={{ whiteSpace: 'normal', height: 'auto', minHeight: 48, paddingTop: 12, paddingBottom: 12 }}
                        >
                          {submitting ? (
                            <>
                              <span className="spin" /> Preparing checkout…
                            </>
                          ) : (
                            REVIEW_PAY_TRIAL_CTA
                          )}
                        </button>
                      ) : null}
                    </>
                  )}
                </div>
              ) : null}

              <p className="muted xs" style={{ marginTop: 18, textAlign: 'center' }}>
                Prefer mobile? You can still use the iOS and Android apps after setup — we recommend creating your
                organisation here on a computer first.
              </p>
            </div>
          </div>
        </div>
      </section>
      {liveOrgEmail ? (
        <LiveOrgSetupModal email={liveOrgEmail} onClose={() => setLiveOrgEmail(null)} />
      ) : null}
      {existingLogin ? (
        <ExistingLoginModal
          email={existingLogin.email}
          signedIn={existingLogin.signedIn}
          isAdmin={existingLogin.isAdmin}
          onClose={() => setExistingLogin(null)}
        />
      ) : null}
    </MarketingShell>
  )
}

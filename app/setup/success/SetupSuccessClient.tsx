'use client'

import { plainErrorMessage } from '@/lib/errors/plainError'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { activateOrganizationSubscription } from '@/lib/orgSetup/activateSubscription'
import { switchActiveOrganization } from '@/lib/orgMembership/membershipService'
import { persistGuidedSetupDraftIfNeeded } from '@/lib/orgSetup/persistGuidedSetup'
import { getFirebaseAuth, getFirebaseDb } from '@/lib/firebase/ensureFirebase'
import { doc, getDoc } from 'firebase/firestore'
import { requestFounderConfirmEmail } from '@/lib/orgSetup/requestFounderConfirmEmail'
import { saveFounderConfirmEmailPayload } from '@/lib/orgSetup/founderConfirmEmail'
import { clearSetupWizardDraft, readSetupWizardDraft, setupDraftFor, setupNotices } from '@/lib/orgSetup/setupWizardDraft'
import { askForStaffEntries } from '@/lib/staff/staffEntries'
import { withTimeout } from '@/lib/client/withTimeout'
import { grantMfaSkip } from '@/lib/auth/mfa/mfaClient'
import { jsonAuthHeaders } from '@/lib/security/clientAuthHeaders'
import { waitForSignedInUser } from '@/lib/firebase/waitForAuthToken'
import { SUPPORT_EMAIL } from '@/lib/marketing/content'

type VerifiedSession = {
  organizationId: string
  planKey: string
  stripeCustomerId?: string
  stripeSubscriptionId?: string
  stripePriceId?: string
  currentPeriodEnd?: string | null
  status: 'active' | 'trialing'
}

type AdditionalChoice = {
  newOrganizationId: string
  newOrganizationName: string
  currentOrganizationName: string
}

/** The longest the sign-up waits for the first project, client and lists; the save itself goes on after that. */
const DETAILS_WAIT_MS = 20_000
/** Time to read what did not arrive before the next page opens by itself. */
const NOTICE_READ_MS = 15_000

export default function SetupSuccessClient() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const sessionId = searchParams.get('session_id')
  const [sessionStatus, setStatus] = useState<'loading' | 'success' | 'choose' | 'error'>('loading')
  const [sessionMessage, setMessage] = useState('Confirming your subscription…')
  // No Stripe session in the link is an error straight away (derived, not set in the effect).
  const status = sessionId ? sessionStatus : 'error'
  const message = sessionId ? sessionMessage : 'Missing Stripe session. Please contact support if you were charged.'
  const [choice, setChoice] = useState<AdditionalChoice | null>(null)
  const [switching, setSwitching] = useState(false)
  const [signedOut, setSignedOut] = useState(false)
  const [notices, setNotices] = useState<string[]>([])
  /** Opens the next page at once, while a notice holds it back. */
  const [goOn, setGoOn] = useState<{ now: () => void } | null>(null)

  useEffect(() => {
    if (!sessionId) return

    let cancelled = false
    let noticeTimer: number | undefined

    const verifiedSessionId = sessionId

    /** The next page: after a moment, or once a notice could be read. "Continue" does not wait for that. */
    function openNext(next: () => void, delayMs: number, noticed: boolean) {
      const open = () => {
        // This company is made: what is kept in the tab must not answer for the next one set up here.
        clearSetupWizardDraft()
        next()
      }
      if (!noticed) {
        window.setTimeout(open, delayMs)
        return
      }
      noticeTimer = window.setTimeout(open, NOTICE_READ_MS)
      setGoOn({
        now: () => {
          window.clearTimeout(noticeTimer)
          setGoOn(null)
          open()
        },
      })
    }

    async function verifyAndActivate() {
      try {
        const signedIn = await waitForSignedInUser()
        if (!signedIn) {
          if (!cancelled) setSignedOut(true)
          throw new Error('Sign in again to confirm this payment. You have not been charged twice.')
        }
        const response = await fetch(
          `/api/stripe/verify-session?session_id=${encodeURIComponent(verifiedSessionId)}`,
          { headers: await jsonAuthHeaders() }
        )
        const data = (await response.json()) as VerifiedSession & { error?: string }

        if (!response.ok) {
          throw new Error(data.error || 'Could not verify payment')
        }

        await activateOrganizationSubscription(data.organizationId, {
          status: data.status === 'trialing' ? 'trialing' : 'active',
          planKey: data.planKey,
          stripeCustomerId: data.stripeCustomerId,
          stripeSubscriptionId: data.stripeSubscriptionId,
          stripePriceId: data.stripePriceId,
          currentPeriodEnd: data.currentPeriodEnd ? new Date(data.currentPeriodEnd) : undefined,
          activatedAt: new Date(),
        })

        const adminUserId = getFirebaseAuth().currentUser?.uid
        let noticed = false
        if (adminUserId) {
          // Rulebook 1.202.0 §11: the founder's own staff entry, so the phone finds it too. Nothing waits for it.
          void askForStaffEntries(data.organizationId)
          // Only what this person typed for this company; the tab may hold another set-up.
          const typedHere = setupDraftFor(readSetupWizardDraft(), { personId: adminUserId, resuming: data.organizationId })
          let detailsSaved = true
          try {
            await withTimeout(
              persistGuidedSetupDraftIfNeeded(data.organizationId, adminUserId, typedHere?.guided).then(clearSetupWizardDraft),
              DETAILS_WAIT_MS,
              'guided-setup'
            )
          } catch (saveError) {
            // The company is paid for: go on. The dashboard finishes what the company holds (`installUnfinishedGuidedSetup`).
            console.warn('[setup] first details not saved', saveError instanceof Error ? saveError.message : 'unknown')
            detailsSaved = false
          }
          const missing = setupNotices(typedHere, detailsSaved)
          noticed = missing.length > 0
          if (!cancelled) setNotices(missing)
          const db = getFirebaseDb()
          const userSnap = await getDoc(doc(db, 'users', adminUserId))
          const userData = userSnap.data()
          const alreadyConfirmed = userData?.accountConfirmed !== false
          const token = String(userData?.accountConfirmToken || '')
          const firstName = String(userData?.firstName || 'there')
          const to = String(userData?.email || getFirebaseAuth().currentUser?.email || '')
          const orgSnap = await getDoc(doc(db, 'organizations', data.organizationId))
          const organizationName = String(orgSnap.data()?.name || 'your organisation')
          const currentOrgId = String(userData?.organizationId || '')
          const isAdditionalOrg = Boolean(alreadyConfirmed && currentOrgId && currentOrgId !== data.organizationId)

          if (!alreadyConfirmed) {
            if (token && to) {
              const payload = {
                confirmationToken: token,
                organizationName,
                firstName,
                to,
              }
              try {
                await requestFounderConfirmEmail(payload)
              } catch (emailError) {
                saveFounderConfirmEmailPayload({
                  ...payload,
                  lastError: plainErrorMessage(emailError, 'Could not send confirmation email.'),
                })
              }
            }
            if (!cancelled) {
              setStatus('success')
              setMessage('Payment confirmed. Check your email for a link to open your account, then sign in.')
              openNext(() => router.push('/setup/check-email'), 1200, noticed)
            }
            return
          }

          if (isAdditionalOrg) {
            let currentName = 'your current organisation'
            try {
              const currentSnap = await getDoc(doc(db, 'organizations', currentOrgId))
              currentName = String(currentSnap.data()?.name || currentName)
            } catch {
              // Names are display-only.
            }
            if (!cancelled) {
              setChoice({
                newOrganizationId: data.organizationId,
                newOrganizationName: organizationName,
                currentOrganizationName: currentName,
              })
              setStatus('choose')
              setMessage('Payment confirmed. You can switch to the new organisation now, or stay where you are.')
            }
            return
          }
        }

        if (!cancelled) {
          setStatus('success')
          setMessage('Payment confirmed. Opening your new organisation…')
          openNext(
            () => {
              void grantMfaSkip({ organizationId: data.organizationId })
                .catch(() => undefined)
                .finally(() => {
                  window.location.href = '/dashboard'
                })
            },
            900,
            noticed
          )
        }
      } catch (error) {
        if (!cancelled) {
          setStatus('error')
          setMessage(plainErrorMessage(error, 'Could not activate your subscription.'))
        }
      }
    }

    void verifyAndActivate()
    return () => {
      cancelled = true
      window.clearTimeout(noticeTimer)
    }
  }, [sessionId, router])

  async function goToDashboard() {
    await grantMfaSkip({ organizationId: choice?.newOrganizationId }).catch(() => undefined)
    clearSetupWizardDraft()
    window.location.href = '/dashboard'
  }

  async function switchToNewOrganisation() {
    const adminUserId = getFirebaseAuth().currentUser?.uid
    if (!adminUserId || !choice) {
      await goToDashboard()
      return
    }
    setSwitching(true)
    try {
      await switchActiveOrganization(adminUserId, choice.newOrganizationId)
      await goToDashboard()
    } catch (error) {
      setSwitching(false)
      setStatus('error')
      setMessage(plainErrorMessage(error, 'The organisation is ready. Open Switch organisation to move into it.'))
    }
  }

  const heading =
    status === 'error'
      ? 'Setup issue'
      : status === 'choose'
        ? 'Organisation ready'
        : status === 'success'
          ? 'Payment confirmed'
          : 'Finishing setup'

  return (
    <div className="dark pp-site-dark flex min-h-screen items-center justify-center bg-(--bg) px-5">
      <div className="w-full max-w-lg rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-[0_2px_30px_rgba(15,23,42,0.08)]">
        {status === 'loading' && (
          <div className="mx-auto mb-4 h-12 w-12 animate-spin rounded-full border-b-2 border-blue-600" />
        )}
        {(status === 'success' || status === 'choose') && (
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-2xl text-emerald-700">
            ✓
          </div>
        )}
        {status === 'error' && (
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-red-100 text-2xl text-red-700">
            !
          </div>
        )}
        <h1 className="text-2xl font-extrabold text-slate-900">{heading}</h1>
        <p className="mt-3 text-sm text-slate-600">{message}</p>
        {status === 'error' && sessionId ? (
          <p className="mt-2 text-sm text-slate-600">Please do not pay again. Your payment page is kept, and checking again never charges you.</p>
        ) : null}
        {notices.map((notice) => (
          <p key={notice} role="status" className="mt-4 rounded-xl bg-amber-50 px-4 py-3 text-left text-sm font-semibold text-amber-900">
            {notice}
          </p>
        ))}
        {status === 'success' && goOn ? (
          <button
            type="button"
            className="mt-4 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
            onClick={goOn.now}
          >
            Continue
          </button>
        ) : null}
        {status === 'choose' && choice ? (
          <div className="mt-6 grid gap-3">
            <p className="text-sm text-slate-500">
              You stay in whichever organisation you last switched to. Switching now makes {choice.newOrganizationName}{' '}
              the one you are working in.
            </p>
            <button
              type="button"
              className="rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
              onClick={() => void switchToNewOrganisation()}
              disabled={switching}
            >
              {switching ? 'Switching…' : `Switch to ${choice.newOrganizationName} now`}
            </button>
            <button
              type="button"
              className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              onClick={() => void goToDashboard()}
              disabled={switching}
            >
              Stay in {choice.currentOrganizationName}
            </button>
            <Link href="/dashboard/change-organisation" className="text-sm font-semibold text-blue-700 hover:underline">
              Open Switch organisation
            </Link>
          </div>
        ) : null}
        {status === 'error' && (
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            {signedOut ? (
              <Link href="/login" className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700">
                Sign in
              </Link>
            ) : null}
            {sessionId ? (
              // Asks again for this same payment. The set-up page would lead to a new one.
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
              >
                Check again
              </button>
            ) : (
              <Link href="/setup" className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700">
                Back to set-up
              </Link>
            )}
            <a href={`mailto:${SUPPORT_EMAIL}`} className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">
              Contact support
            </a>
          </div>
        )}
      </div>
    </div>
  )
}

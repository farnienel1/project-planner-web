'use client'

import { plainErrorMessage } from '@/lib/errors/plainError'
import { FormEvent, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useAuthStore } from '@/lib/stores/authStore'
import { AppLogoMark } from '@/components/ui/AppLogoMark'
import { maskEmail } from '@/lib/auth/maskEmail'
import { extractMfaCode } from '@/lib/auth/mfa/mfaCode'
import {
  clearMfaGate,
  isMfaGateOpen,
  readMfaGate,
  clearMfaBounces,
  isMfaSetupError,
  MFA_BOUNCE_TRY_AGAIN_LABEL,
  isMfaStatusUnavailable,
  MFA_BOUNCE_LOOP_MESSAGE,
  MFA_SETUP_ERROR_MESSAGE,
  readMfaStatus,
  recordMfaBounce,
  readMfaStatusWithRetry,
  resendEmailMfa,
  safePostMfaPath,
  startEmailMfa,
  verifyEmailMfa,
} from '@/lib/auth/mfa/mfaClient'
import {
  WELCOME_NAVIGATION_HOLD_MS,
  playPrimedWelcomeSound,
  primeWelcomeSound,
} from '@/lib/feedbackSounds/feedback'
import {
  MFA_SCREEN_CHECKING_MAX_MS,
  MFA_SCREEN_SIGNING_IN_TEXT,
  mfaShowsCodeForm,
  mfaStepAfterStart,
  mfaStepAfterStatus,
  type MfaScreenStep,
} from '@/lib/auth/mfa/mfaScreenPhase'
import { markPasskeyReminderDue } from '@/lib/auth/passkeys/passkeyReminder'

function sessionStore(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage
  } catch {
    return null
  }
}

export function MfaVerifyScreen() {
  const router = useRouter()
  const search = useSearchParams()
  const { user, firebaseUser, signOut, loading, mfaPending, mfaNext, markMfaVerified } = useAuthStore()
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [looped, setLooped] = useState(false)
  const [notice, setNotice] = useState('Sending a verification code to your email…')
  const [submitting, setSubmitting] = useState(false)
  const [resending, setResending] = useState(false)
  const [cooldown, setCooldown] = useState(0)
  // Owner 24 Nov: start neutral, so a passkey sign-in (already verified) never flashes the code form.
  const [step, setStep] = useState<MfaScreenStep>('checking')
  const [waitedTooLong, setWaitedTooLong] = useState(false)
  const startedFor = useRef('')
  const submittingRef = useRef(false)
  const email = firebaseUser?.email || user?.email || ''
  const uid = firebaseUser?.uid || user?.id || ''
  const requestedNext = search.get('next') || mfaNext
  const fallback = safePostMfaPath(
    requestedNext,
    (requestedNext || '').startsWith('/developer') ? '/developer' : '/dashboard'
  )
  const loginHref = fallback === '/developer' ? '/developer-login' : '/login'

  useEffect(() => {
    if (loading || mfaPending || isMfaGateOpen(uid) || readMfaGate()) return
    if (firebaseUser || user) return
    router.replace(loginHref)
  }, [firebaseUser, loading, loginHref, mfaPending, router, uid, user])

  async function goToApp(nextPath?: string) {
    // Loop guard (review of #359): if the app keeps sending the person back here, stop and say so.
    if (!recordMfaBounce()) {
      setNotice('')
      setSubmitting(false)
      submittingRef.current = false
      setLooped(true)
      setError(MFA_BOUNCE_LOOP_MESSAGE)
      return
    }
    setLooped(false)
    clearMfaGate()
    markMfaVerified()
    const destination = safePostMfaPath(nextPath || requestedNext, fallback)
    // The verification and session cookies have to be visible before the dashboard request,
    // otherwise the proxy sends the first navigation back here until a refresh.
    // A 503 / network failure here is "try again", never a reason to stay; the loop is bounded either way.
    for (let attempt = 0; attempt < 6; attempt += 1) {
      try {
        const status = await readMfaStatus()
        if (status.verified) break
      } catch (statusError) {
        if (isMfaSetupError(statusError)) {
          setNotice('')
          setSubmitting(false)
          submittingRef.current = false
          setError(MFA_SETUP_ERROR_MESSAGE)
          return
        }
        if (!isMfaStatusUnavailable(statusError)) break
      }
      await new Promise((resolve) => setTimeout(resolve, 200))
    }
    // Owner 24 Nov: the sign-in chord plays here, on the page the person pressed on (the full page load below would
    // stop it and lose the audio the press unlocked). Only an arm from a press in this page plays (the code button,
    // or the sign-in / passkey button that led here); after a reload nothing plays.
    if (playPrimedWelcomeSound()) {
      await new Promise((resolve) => setTimeout(resolve, WELCOME_NAVIGATION_HOLD_MS))
    }
    window.location.assign(destination)
  }

  useEffect(() => {
    const readyUid = firebaseUser?.uid
    if (!readyUid) return
    if (startedFor.current === readyUid) return
    startedFor.current = readyUid
    let cancelled = false
    void (async () => {
      try {
        let status
        try {
          status = await readMfaStatusWithRetry(5)
        } catch (statusError) {
          if (cancelled) return
          if (isMfaSetupError(statusError)) {
            setNotice('')
            setError(MFA_SETUP_ERROR_MESSAGE)
            return
          }
          if (isMfaStatusUnavailable(statusError)) {
            // Do not email a code when we could not tell whether this person is already verified.
            setNotice('')
            setError('Could not check your sign-in right now. Reload the page to try again.')
            return
          }
          throw statusError
        }
        if (cancelled) return
        const statusStep = mfaStepAfterStatus(status)
        setStep(statusStep)
        if (statusStep === 'goToApp') {
          goToApp(status.next || fallback)
          return
        }
        if (statusStep === 'enterCode') {
          setNotice('Enter the 6-digit code from your email.')
          return
        }
        const result = await startEmailMfa(fallback)
        if (cancelled) return
        const startStep = mfaStepAfterStart(result)
        setStep(startStep)
        if (startStep === 'goToApp') {
          goToApp(fallback)
          return
        }
        setNotice('An email with your verification code has been sent.')
        if (result.retryAfterSec) setCooldown(result.retryAfterSec)
      } catch (err) {
        if (!cancelled) setError(plainErrorMessage(err, 'Could not send a verification code.'))
      }
    })()
    return () => {
      cancelled = true
    }
    // goToApp reads latest next from search params; mount once per uid
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fallback, firebaseUser?.uid])

  useEffect(() => {
    // Never leave the person with only "Signing you in…": after a while the full screen shows (resend, other account).
    const timer = window.setTimeout(() => setWaitedTooLong(true), MFA_SCREEN_CHECKING_MAX_MS)
    return () => window.clearTimeout(timer)
  }, [])

  useEffect(() => {
    if (cooldown <= 0) return
    const timer = window.setTimeout(() => setCooldown((value) => Math.max(0, value - 1)), 1000)
    return () => window.clearTimeout(timer)
  }, [cooldown])

  const submit = async (event?: FormEvent, raw?: string) => {
    event?.preventDefault()
    const digits = extractMfaCode(raw ?? code)
    if (digits.length !== 6 || submittingRef.current) return
    submittingRef.current = true
    setCode(digits)
    setError('')
    setSubmitting(true)
    // Owner 24 Nov: the code is the last sign-in step; this press arms the chord and starts audio (sounds on only).
    primeWelcomeSound()
    try {
      const result = await verifyEmailMfa(digits)
      const destination = result.next || requestedNext || fallback
      // A password + emailed code sign-in: the app may suggest a passkey once (owner 24 Nov). A passkey sign-in never
      // reaches this line (its status is already verified), so it is never reminded.
      // goToApp makes the path safe (once); the mark only notes a /dashboard destination and never navigates.
      markPasskeyReminderDue(uid, destination, sessionStore())
      goToApp(destination)
    } catch (err) {
      submittingRef.current = false
      setSubmitting(false)
      // A refused code left in the box went out again with every digit typed after it, and used up the five tries.
      // Without a connection (TypeError) nobody refused it, so it stays.
      if (!(err instanceof TypeError)) setCode((now) => (now === digits ? '' : now))
      setError(plainErrorMessage(err, 'That code was not accepted.'))
    }
  }

  const applyCode = (raw: string) => {
    const digits = extractMfaCode(raw)
    setCode(digits)
    if (digits.length === 6) {
      void submit(undefined, digits)
    }
  }

  const resend = async () => {
    setError('')
    try {
      setResending(true)
      const result = await resendEmailMfa()
      // The code of the email before; not one typed in the meantime.
      setCode((now) => (now === code ? '' : now))
      setNotice('A new verification code has been emailed to you.')
      setCooldown(result.retryAfterSec && result.retryAfterSec > 0 ? result.retryAfterSec : 8)
    } catch (err) {
      const retry = err && typeof err === 'object' && 'retryAfterSec' in err ? Number((err as { retryAfterSec?: number }).retryAfterSec) : 0
      if (retry > 0) {
        setCooldown(retry)
        setNotice(`Please wait ${retry} seconds before requesting another code.`)
      } else {
        setError(plainErrorMessage(err, 'Could not resend the code yet.'))
      }
    } finally {
      setResending(false)
    }
  }

  if (!mfaShowsCodeForm({ step, hasError: Boolean(error), waitedTooLong })) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-(--bg)" data-testid="mfa-signing-in">
        <div className="flex flex-col items-center gap-4" role="status" aria-live="polite">
          <AppLogoMark size={72} radius={18} />
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-(--blue) border-t-transparent" aria-hidden="true" />
          <p className="text-(--ink2) font-semibold">{MFA_SCREEN_SIGNING_IN_TEXT}</p>
        </div>
      </div>
    )
  }

  return (
    <div className="login">
      <div className="hero art" style={{ borderRadius: 0 }}>
        <Link href="/" className="relative z-1 flex items-center gap-3.5 text-white no-underline" aria-label="Project Planner home">
          <div className="overflow-hidden rounded-[14px]" style={{ background: 'rgba(255,255,255,.15)' }}>
            <AppLogoMark size={52} radius={14} />
          </div>
          <b className="font-(family-name:--head) text-[22px] font-extrabold tracking-tight">Project Planner</b>
        </Link>
        <div className="relative z-1">
          <div className="big" style={{ fontSize: 44, maxWidth: 520 }}>
            Check your email
          </div>
          <p style={{ opacity: 0.85, fontSize: 17, maxWidth: 460, marginTop: 12 }}>
            Enter the 6-digit code before opening the app. This page is required on every sign-in.
          </p>
        </div>
      </div>
      <div className="form-side">
        <div style={{ width: 'min(420px, 100%)' }}>
          <h1 className="text-[28px] font-extrabold">Enter verification code</h1>
          <p className="muted mt-1.5">
            {notice} {email ? `Sent to ${maskEmail(email)}.` : 'Stay on this page while the code is sent.'}
          </p>
          {error ? (
            <p className="banner mt-4" data-hue="red">
              {error}
            </p>
          ) : null}
          {looped ? (
            <button
              type="button"
              className="btn block mt-4"
              onClick={() => {
                // A deliberate retry starts the loop guard afresh (review of #359).
                clearMfaBounces()
                setLooped(false)
                setError('')
                void goToApp(requestedNext || fallback)
              }}
            >
              {MFA_BOUNCE_TRY_AGAIN_LABEL}
            </button>
          ) : null}
          <form onSubmit={(event) => void submit(event)} className="form mt-6" style={{ gridTemplateColumns: '1fr' }}>
            <label className="f">
              6-digit code
              <input
                inputMode="numeric"
                autoComplete="one-time-code"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                className="pp-in tracking-[0.4em] text-center text-lg font-extrabold"
                value={code}
                onChange={(event) => applyCode(event.target.value)}
                onPaste={(event) => {
                  const pasted = event.clipboardData.getData('text')
                  if (!pasted) return
                  event.preventDefault()
                  applyCode(pasted)
                }}
              />
            </label>
            <button type="submit" className="btn primary block" style={{ height: 52 }} disabled={submitting || extractMfaCode(code).length !== 6}>
              {submitting ? 'Checking…' : 'Verify and continue'}
            </button>
          </form>
          <p className="muted small mt-[18px] text-center">
            <button type="button" className="link" onClick={() => void resend()} disabled={resending || cooldown > 0 || !uid}>
              {resending ? 'Sending…' : cooldown > 0 ? `Resend available in ${cooldown}s` : 'Click here to resend'}
            </button>
          </p>
          <p className="muted small mt-3 text-center">
            <button
              type="button"
              className="link"
              onClick={() => {
                clearMfaGate()
                void signOut()
                router.replace(loginHref)
              }}
            >
              Use a different account
            </button>
          </p>
        </div>
      </div>
    </div>
  )
}

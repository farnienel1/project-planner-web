'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { confirmPasswordReset, verifyPasswordResetCode } from 'firebase/auth'
import { EyeIcon, EyeSlashIcon } from '@heroicons/react/24/outline'
import { AppLogoMark } from '@/components/ui/AppLogoMark'
import { awaitAppCheckToken, ensureAppCheck, initializedAppCheck } from '@/lib/firebase/appCheck'
import { ensureFirebaseApp, getFirebaseAuth } from '@/lib/firebase/ensureFirebase'
import { HoneypotField } from '@/components/security/HoneypotField'
import { PASSKEYS_MAYBE_REMOVED_NOTICE, reportPasswordChanged } from '@/lib/auth/passkeys/passkeyClient'
import { passkeysEnabled } from '@/lib/auth/passkeys/passkeyConfig'
import { postPublicForm } from '@/lib/security/publicFormClient'
import { ApplyEmailActionScreen } from '@/components/auth/ApplyEmailActionScreen'
import {
  formatPasswordResetError,
  isApplyEmailAction,
  isPasswordResetAction,
  loginPathForResetEmail,
  minPasswordLengthForEmail,
  parseEmailActionSearch,
} from '@/lib/auth/emailAction'

export function CompletePasswordResetScreen() {
  const searchParams = useSearchParams()
  const action = useMemo(() => {
    const fromHook = parseEmailActionSearch(searchParams)
    if (typeof window === 'undefined') return fromHook
    const fromWindow = parseEmailActionSearch(new URLSearchParams(window.location.search))
    return fromWindow.oobCode ? fromWindow : fromHook
  }, [searchParams])
  const [email, setEmail] = useState('')
  const [checking, setChecking] = useState(isPasswordResetAction(action))
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [done, setDone] = useState(false)
  const [website, setWebsite] = useState('')

  useEffect(() => {
    if (!isPasswordResetAction(action)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- auth flow left as it is: the link is checked once per action
      setChecking(false)
      setError('This reset link is missing its code. Request a new password reset from the sign-in page.')
      return
    }
    let cancelled = false
    setChecking(true)
    void (async () => {
      try {
        const app = ensureFirebaseApp()
        ensureAppCheck(app)
        await awaitAppCheckToken(initializedAppCheck())
        if (cancelled) return
        const resolvedEmail = await verifyPasswordResetCode(getFirebaseAuth(), action.oobCode)
        if (!cancelled) {
          setEmail(resolvedEmail)
          setChecking(false)
        }
      } catch (err) {
        if (!cancelled) {
          setError(formatPasswordResetError(err))
          setChecking(false)
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [action])

  const loginHref = loginPathForResetEmail(email)
  const minLength = minPasswordLengthForEmail(email)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    if (password.length < minLength) {
      setError(`Use at least ${minLength} characters.`)
      return
    }
    if (password !== confirm) {
      setError('Passwords do not match.')
      return
    }
    try {
      setSaving(true)
      const gated = await postPublicForm('/api/auth/public-gate', { form: 'reset-complete', website })
      if (!gated.ok) {
        setError(gated.error)
        return
      }
      if (!gated.proceed) return
      await awaitAppCheckToken(initializedAppCheck())
      await confirmPasswordReset(getFirebaseAuth(), action.oobCode, password)
      // Passkeys made before this reset stop working; ask the server to remove them now (best effort).
      await reportPasswordChanged({ email })
      setDone(true)
    } catch (err) {
      setError(formatPasswordResetError(err))
    } finally {
      setSaving(false)
    }
  }

  // Verify email, confirm a new login email and undo an email change share this action URL (17 Nov).
  if (isApplyEmailAction(action)) return <ApplyEmailActionScreen action={action} />

  return (
    <div className="login" style={{ gridTemplateColumns: '1fr' }}>
      <div className="form-side">
        <div style={{ width: 'min(420px, 100%)' }}>
          <div className="mb-6 flex items-center gap-3">
            <AppLogoMark size={40} radius={12} />
            <b className="font-(family-name:--head) text-lg">Project Planner</b>
          </div>
          {checking ? (
            <p className="muted">Checking this reset link…</p>
          ) : done ? (
            <>
              <div className="ico-chip lg" data-hue="green">
                ✓
              </div>
              <h1 className="mt-4 text-[28px] font-extrabold">Password updated</h1>
              <p className="muted mt-2">Sign in with your new password.</p>
              {passkeysEnabled() ? <p className="muted mt-2">{PASSKEYS_MAYBE_REMOVED_NOTICE}</p> : null}
              <Link href={loginHref} className="btn primary block mt-6">
                {loginHref === '/developer-login' ? 'Developer login' : 'Sign in'}
              </Link>
            </>
          ) : (
            <>
              <h1 className="text-[28px] font-extrabold">Choose a new password</h1>
              <p className="muted mt-1.5">
                {email ? `For ${email}.` : 'Enter a new password for this account.'}
              </p>
              {error ? (
                <p className="banner mt-4" data-hue="red">
                  {error}
                </p>
              ) : null}
              {email ? (
                <form className="form mt-6" style={{ gridTemplateColumns: '1fr' }} onSubmit={(e) => void submit(e)}>
                  <HoneypotField id="reset-complete-website" value={website} onChange={setWebsite} />
                  <label className="f">
                    New password
                    <span className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="pp-in pr-12"
                      />
                      <button
                        type="button"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        onClick={() => setShowPassword((v) => !v)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-(--ink3)"
                      >
                        {showPassword ? <EyeIcon className="h-5 w-5" /> : <EyeSlashIcon className="h-5 w-5" />}
                      </button>
                    </span>
                  </label>
                  <label className="f">
                    Confirm password
                    <input
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={confirm}
                      onChange={(e) => setConfirm(e.target.value)}
                      className="pp-in"
                    />
                  </label>
                  <button type="submit" disabled={saving || !password} className="btn primary block">
                    {saving ? 'Saving…' : 'Save password'}
                  </button>
                </form>
              ) : (
                <Link href="/reset-password" className="btn primary block mt-6">
                  Request a new reset link
                </Link>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

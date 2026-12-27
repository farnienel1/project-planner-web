'use client'

import { organizationZoneOr } from '@/lib/orgTime/activeOrganizationZone'
import { plainErrorMessage } from '@/lib/errors/plainError'
import { useEffect, useState } from 'react'
import { getAuth } from 'firebase/auth'
import { useAuthStore } from '@/lib/stores/authStore'
import { hasAccess } from '@/lib/canonical'
import { SUPPORT_EMAIL } from '@/lib/marketing/content'
import { paidPageRefused } from '@/lib/stripe/confirmPayment'
import {
  BILLING_PANEL_RENEWAL_COPY,
  RENEWAL_CONSENT_MISSING,
  SUBSCRIPTION_NO_TRIAL_DISCLOSURE,
  SUBSCRIPTION_RESTART_CONSENT,
  billingStatusLabel,
  formatTrialChargeCopy,
  priceLabelForBillingInterval,
  subscriptionHasEnded,
} from '@/lib/stripe/billing'
import { ANNUAL_PENCE, MONTHLY_PENCE } from '@/lib/stripe/plans'
import { PanelHeader, SettingsCard, ErrorBanner, SuccessBanner } from '@/components/settings/primitives'
import { useSettingsLeave } from '@/components/settings/SettingsDirty'
import { DeleteOrganizationCard } from '@/components/settings/panels/DeleteOrganizationCard'

export function BillingPanel({ onBack }: { onBack: () => void }) {
  const { organization, user } = useAuthStore()
  const requestLeave = useSettingsLeave()
  const billing = organization?.billing
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const interval = billing?.billingInterval === 'year' ? 'annual' : 'monthly'
  const amount = billing?.billingInterval === 'year' ? ANNUAL_PENCE : MONTHLY_PENCE
  const open = hasAccess(billing)
  const ended = subscriptionHasEnded(billing?.status)
  // Back from the payment page, whose id stays in the address, so a reload asks again. Stripe tells the server of the
  // payment as well, so an answer that does not come changes nothing here.
  const [paidPage] = useState(() => (typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('session_id')))
  const [refused, setRefused] = useState(false)
  const [renewConsent, setRenewConsent] = useState(false)
  const confirming = !open && Boolean(paidPage) && !refused
  useEffect(() => {
    if (!confirming || !paidPage) return
    let left = false
    void paidPageRefused(paidPage).then((no) => {
      if (no && !left) setRefused(true)
    })
    return () => {
      left = true
    }
  }, [confirming, paidPage])

  async function startSubscription(planKey: 'month' | 'year') {
    if (!organization?.id || !user?.id) return
    if (!renewConsent) {
      setError(RENEWAL_CONSENT_MISSING)
      return
    }
    setBusy(true)
    setError('')
    try {
      const signedIn = getAuth().currentUser
      const token = await signedIn?.getIdToken()
      const response = await fetch('/api/stripe/create-checkout-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token || ''}` },
        body: JSON.stringify({
          planKey,
          organizationId: organization.id,
          userId: signedIn?.uid,
          email: (signedIn?.email || user.email || '').trim().toLowerCase(),
          restart: true,
        }),
      })
      const data = (await response.json()) as { url?: string; error?: string }
      if (!response.ok || !data.url) throw new Error(data.error || 'Could not open the payment page.')
      window.location.href = data.url
    } catch (err) {
      setError(plainErrorMessage(err, 'Could not open the payment page.'))
    } finally {
      setBusy(false)
    }
  }

  async function openPortal() {
    if (!organization?.id) return
    setBusy(true)
    setError('')
    try {
      const token = await getAuth().currentUser?.getIdToken()
      const response = await fetch('/api/stripe/create-portal-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token || ''}` },
        body: JSON.stringify({ organizationId: organization.id }),
      })
      const data = (await response.json()) as { url?: string; error?: string }
      if (!response.ok || !data.url) throw new Error(data.error || 'Could not open billing.')
      window.location.href = data.url
    } catch (err) {
      setError(plainErrorMessage(err, 'Could not open billing.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <PanelHeader title="Billing" onBack={() => requestLeave(onBack)} />
      {notice ? <SuccessBanner message={notice} /> : null}
      {error ? <ErrorBanner message={error} /> : null}
      {confirming ? (
        <p className="banner" data-hue="blue">
          Thank you. Your payment is being confirmed. This page opens the app again by itself, usually within a minute. If
          it is still closed after 10 minutes, email <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>. Please do not
          pay again.
        </p>
      ) : ended ? (
        <p className="banner" data-hue="warn">
          The subscription has ended, so the app is closed for everyone in this organisation. Nothing has been deleted.
          Start a new subscription below to open it again.
        </p>
      ) : !open ? (
        <p className="banner" data-hue="warn">
          The app is closed for everyone in this organisation because of a problem with the subscription. Nothing has been
          deleted. Use Manage billing below to put it right.
        </p>
      ) : null}
      <SettingsCard>
        <div className="space-y-3 p-1">
          <p className="text-sm font-semibold text-slate-800">
            ProjectPlanner, {interval}
          </p>
          {confirming ? null : <p className="text-sm text-slate-600">{billingStatusLabel(billing)}</p>}
          {ended || confirming ? null : (
            <>
              <p className="text-sm text-slate-600">
                Next charge {amount === ANNUAL_PENCE ? '£1,490 a year' : '£149 a month'}
                {billing?.currentPeriodEnd ? ` on ${billing.currentPeriodEnd.toLocaleDateString('en-GB', { timeZone: organizationZoneOr() })}` : ''}. VAT is not charged.
              </p>
              <p className="text-sm text-slate-600">{BILLING_PANEL_RENEWAL_COPY}</p>
            </>
          )}
          {billing?.status === 'trialing' || billing?.status === 'pending' ? (
            <p className="text-xs text-slate-500">{formatTrialChargeCopy(billing?.trialStart || undefined)}</p>
          ) : null}
          {ended && !confirming ? (
            <>
              <p className="text-sm text-slate-600">{SUBSCRIPTION_NO_TRIAL_DISCLOSURE}</p>
              <label className="flex items-start gap-3 text-sm font-semibold text-slate-800">
                <input
                  type="checkbox"
                  checked={renewConsent}
                  onChange={(event) => {
                    setRenewConsent(event.target.checked)
                    setError('')
                  }}
                  disabled={busy}
                  className="mt-0.5 h-[22px] w-[22px] shrink-0 accent-(--blue)"
                />
                {SUBSCRIPTION_RESTART_CONSENT}
              </label>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn sm primary" disabled={busy || !user || !renewConsent} onClick={() => void startSubscription('month')}>
                  {`Start subscription, ${priceLabelForBillingInterval('month')}`}
                </button>
                <button type="button" className="btn sm" disabled={busy || !user || !renewConsent} onClick={() => void startSubscription('year')}>
                  {`Start subscription, ${priceLabelForBillingInterval('year')}`}
                </button>
              </div>
            </>
          ) : null}
          <button type="button" className={ended ? 'btn sm' : 'btn sm primary'} disabled={busy || !user} onClick={() => void openPortal()}>
            {busy ? 'Opening…' : 'Manage billing'}
          </button>
          <p className="text-xs text-slate-400">Cards, invoices and cancellation are handled in the Stripe customer portal.</p>
          <button type="button" className="text-xs text-(--ink3)" onClick={() => setNotice('Portal opens in Stripe. Invoices stay there.')}>
            Need a receipt? Use Manage billing → Invoice history.
          </button>
        </div>
      </SettingsCard>
      {/* Rulebook 1.15.0 §20: the super admin only. */}
      <DeleteOrganizationCard />
    </div>
  )
}

'use client'

import { useState } from 'react'
import Link from 'next/link'
import { MARKETING_PLANS, setupPathForPlan, type MarketingPlan } from '@/lib/marketing/content'
import { MktIcon } from '@/components/marketing/icons'
import { PRICING_TRIAL_CTA } from '@/lib/stripe/billing'
import type { SubscriptionPlanKey } from '@/lib/stripe/plans'
import { SubscriptionDisclosure } from '@/components/marketing/SubscriptionDisclosure'

export function PlanCards({
  plans = MARKETING_PLANS,
  selectedKey,
  onSelect,
  ctaMode = 'trial',
}: {
  plans?: MarketingPlan[]
  selectedKey?: string
  onSelect?: (key: MarketingPlan['key']) => void
  ctaMode?: 'trial' | 'choose'
}) {
  const monthly = plans.find((plan) => plan.key === 'month') || plans[0]
  const annual = plans.find((plan) => plan.key === 'year') || plans[1] || monthly
  const [interval, setInterval] = useState<SubscriptionPlanKey>(selectedKey === 'year' ? 'year' : 'month')

  // Follow a new `selectedKey` from the parent (adjusted while rendering, not in an effect).
  const [syncedKey, setSyncedKey] = useState(selectedKey)
  if (syncedKey !== selectedKey) {
    setSyncedKey(selectedKey)
    if (selectedKey === 'year' || selectedKey === 'month') setInterval(selectedKey)
  }

  const plan = interval === 'year' ? annual : monthly
  const selected = selectedKey ? selectedKey === plan.key : true

  const inner = (
    <>
      <span className="badge">30-day free trial</span>
      <div>
        <h3>ProjectPlanner</h3>
        <p className="muted small" style={{ marginTop: 4 }}>
          {plan.desc}
        </p>
      </div>
      <div className="row" style={{ gap: 8, marginTop: 4 }}>
        <button
          type="button"
          className={`chip ${interval === 'month' ? 'on' : ''}`}
          onClick={(event) => {
            event.preventDefault()
            event.stopPropagation()
            setInterval('month')
            onSelect?.('month')
          }}
        >
          Monthly
        </button>
        <button
          type="button"
          className={`chip ${interval === 'year' ? 'on' : ''}`}
          onClick={(event) => {
            event.preventDefault()
            event.stopPropagation()
            setInterval('year')
            onSelect?.('year')
          }}
        >
          Annual · save £298
        </button>
      </div>
      <div>
        <div className="price">
          £{plan.price.toLocaleString('en-GB')}
          <small>{interval === 'year' ? ' a year' : ' a month'}. VAT is not charged.</small>
        </div>
        <div className="muted xs" style={{ marginTop: 6 }}>
          {plan.users} · no feature tiers
        </div>
      </div>
      {onSelect ? (
        <span className={`btn ${selected ? 'primary' : ''} block`} style={{ whiteSpace: 'normal', height: 'auto', minHeight: 48, paddingTop: 12, paddingBottom: 12, textAlign: 'center' }}>
          {selected ? 'Selected' : ctaMode === 'choose' ? 'Choose this plan' : PRICING_TRIAL_CTA}
        </span>
      ) : (
        <span className="btn primary block" style={{ whiteSpace: 'normal', height: 'auto', minHeight: 48, paddingTop: 12, paddingBottom: 12, textAlign: 'center' }}>
          {ctaMode === 'choose' ? 'Choose this plan' : PRICING_TRIAL_CTA}
        </span>
      )}
      <SubscriptionDisclosure />
      <ul>
        {plan.features.map((feature) => (
          <li key={feature}>
            <MktIcon name="check" size={17} />
            {feature}
          </li>
        ))}
      </ul>
    </>
  )

  if (onSelect) {
    return (
      <div className="plans" style={{ gridTemplateColumns: 'minmax(0, 420px)', justifyContent: 'center' }}>
        <div className={`card plan pop ${selected ? 'pop' : ''}`}>
          {inner}
        </div>
      </div>
    )
  }

  return (
    <div className="plans" style={{ gridTemplateColumns: 'minmax(0, 420px)', justifyContent: 'center' }}>
      <Link href={setupPathForPlan(plan.key)} className="card plan pop">
        {inner}
      </Link>
    </div>
  )
}

import { organizationZoneOr } from '@/lib/orgTime/activeOrganizationZone'
import { PAYMENT_GRACE_MS, hasAccess as organizationHasAccess } from '@/lib/canonical'

export { PAYMENT_GRACE_MS }

export type OrgBillingStatus =
  | 'trialing'
  | 'active'
  | 'past_due'
  | 'canceled'
  | 'unpaid'
  | 'incomplete'
  | 'incomplete_expired'
  | 'paused'
  | 'none'
  | 'pending'

export type OrgBilling = {
  stripeCustomerId?: string
  stripeSubscriptionId?: string | null
  stripePriceId?: string | null
  billingInterval?: 'month' | 'year' | null
  status: OrgBillingStatus
  trialStart?: Date | null
  trialEnd?: Date | null
  currentPeriodEnd?: Date | null
  cancelAtPeriodEnd?: boolean
  canceledAt?: Date | null
  lastPaymentAt?: Date | null
  lastPaymentFailedAt?: Date | null
  trialUsed?: boolean
  mrrPence?: number
  updatedAt?: Date
  lastStripeEventId?: string
  /** Rulebook 1.13.0 §19 (`billingAccessFields`): written for the security rules. */
  accessOpen?: boolean
  accessClosesAt?: Date | null
}

function asDate(value: unknown): Date | null {
  if (!value) return null
  if (value instanceof Date && Number.isFinite(value.getTime())) return value
  if (typeof value === 'string') {
    const parsed = new Date(value)
    return Number.isFinite(parsed.getTime()) ? parsed : null
  }
  if (typeof value === 'object') {
    const record = value as { toDate?: () => Date; seconds?: number; _seconds?: number }
    if (typeof record.toDate === 'function') {
      const parsed = record.toDate()
      return parsed instanceof Date && Number.isFinite(parsed.getTime()) ? parsed : null
    }
    const seconds = typeof record.seconds === 'number' ? record.seconds : record._seconds
    if (typeof seconds === 'number') return new Date(seconds * 1000)
  }
  return null
}

function asStatus(value: unknown): OrgBillingStatus {
  const status = String(value || '').trim()
  if (
    status === 'trialing' ||
    status === 'active' ||
    status === 'past_due' ||
    status === 'canceled' ||
    status === 'unpaid' ||
    status === 'incomplete' ||
    status === 'incomplete_expired' ||
    status === 'paused' ||
    status === 'pending' ||
    status === 'none'
  ) {
    return status
  }
  return 'none'
}

export function parseOrgBilling(data: Record<string, unknown> | null | undefined): OrgBilling | null {
  if (!data) return null
  const raw = data.billing
  if (raw && typeof raw === 'object') {
    const billing = raw as Record<string, unknown>
    const interval = billing.billingInterval === 'year' ? 'year' : billing.billingInterval === 'month' ? 'month' : null
    return {
      stripeCustomerId: typeof billing.stripeCustomerId === 'string' ? billing.stripeCustomerId : undefined,
      stripeSubscriptionId: typeof billing.stripeSubscriptionId === 'string' ? billing.stripeSubscriptionId : null,
      stripePriceId: typeof billing.stripePriceId === 'string' ? billing.stripePriceId : null,
      billingInterval: interval,
      status: asStatus(billing.status),
      trialStart: asDate(billing.trialStart),
      trialEnd: asDate(billing.trialEnd),
      currentPeriodEnd: asDate(billing.currentPeriodEnd),
      cancelAtPeriodEnd: billing.cancelAtPeriodEnd === true,
      canceledAt: asDate(billing.canceledAt),
      lastPaymentAt: asDate(billing.lastPaymentAt),
      lastPaymentFailedAt: asDate(billing.lastPaymentFailedAt),
      trialUsed: billing.trialUsed === true,
      mrrPence: typeof billing.mrrPence === 'number' ? billing.mrrPence : 0,
      updatedAt: asDate(billing.updatedAt) || undefined,
      lastStripeEventId: typeof billing.lastStripeEventId === 'string' ? billing.lastStripeEventId : undefined,
    }
  }
  const subscription = data.subscription
  if (subscription && typeof subscription === 'object') {
    const sub = subscription as Record<string, unknown>
    const planKey = String(sub.planKey || '').toLowerCase()
    return {
      stripeCustomerId: typeof sub.stripeCustomerId === 'string' ? sub.stripeCustomerId : undefined,
      stripeSubscriptionId: typeof sub.stripeSubscriptionId === 'string' ? sub.stripeSubscriptionId : null,
      stripePriceId: typeof sub.stripePriceId === 'string' ? sub.stripePriceId : null,
      billingInterval: planKey === 'year' || planKey === 'annual' ? 'year' : planKey === 'month' ? 'month' : null,
      status: asStatus(sub.status),
      currentPeriodEnd: asDate(sub.currentPeriodEnd),
      trialUsed: false,
      mrrPence: 0,
    }
  }
  return null
}

/** What decides whether a company's app is open (rulebook §19, §20), as `Organization` holds it. */
export function organizationAccessFields(data: Record<string, unknown>): { billing?: OrgBilling; deletion: Record<string, unknown> | null } {
  return {
    billing: parseOrgBilling(data) || undefined,
    // Rulebook 1.15.0 §20: a deleted organisation is locked until it is restored or erased.
    deletion: data.deletion && typeof data.deletion === 'object' ? (data.deletion as Record<string, unknown>) : null,
  }
}

/**
 * Full access while trialing/active, or past_due within 7 days of lastPaymentFailedAt.
 * Missing billing (legacy orgs that pre-date Stripe) and pending setup stay writable.
 * Rule lives in `lib/canonical/billingAccess.ts` — do not copy it here.
 */
export function hasAccess(billing: OrgBilling | null | undefined, now = Date.now()): boolean {
  return organizationHasAccess(billing, now)
}

export function billingLabel(billing: OrgBilling | null | undefined): string {
  if (!billing || billing.status === 'none' || billing.status === 'pending') return 'None'
  if (billing.status === 'trialing') return 'Trial'
  if (billing.billingInterval === 'year') return 'Annual'
  if (billing.billingInterval === 'month') return 'Monthly'
  return billing.status
}

export function billingStatusLabel(billing: OrgBilling | null | undefined): string {
  if (!billing) return 'None'
  switch (billing.status) {
    case 'trialing':
      return billing.trialEnd ? `Trialing · ends ${shownDay(billing.trialEnd)}` : 'Trialing'
    case 'active':
      return billing.cancelAtPeriodEnd && billing.currentPeriodEnd
        ? `Cancels on ${shownDay(billing.currentPeriodEnd)}`
        : billing.currentPeriodEnd
          ? `Active · renews ${shownDay(billing.currentPeriodEnd)}`
          : 'Active'
    case 'past_due':
      return 'Past due'
    case 'canceled':
      return 'Cancelled'
    case 'incomplete_expired':
      return 'Ended'
    case 'paused':
      return 'Paused'
    case 'pending':
      return 'Setup pending'
    default:
      return billing.status
  }
}

/** A day as Billing and set-up show it, in the company's time zone. Display only. */
function shownDay(date: Date): string {
  return date.toLocaleDateString('en-GB', { timeZone: organizationZoneOr() })
}

export function trialChargeDate(from = new Date(), days = 30): Date {
  const date = new Date(from)
  date.setDate(date.getDate() + days)
  return date
}

export function formatTrialChargeCopy(from = new Date()): string {
  return `Your 30-day free trial starts today. You won't be charged until ${shownDay(trialChargeDate(from))}. Cancel any time before then.`
}

/** Settings → Billing during the trial, from `start` to the `end` Stripe gives. A day that is not known is not said. */
export function trialRunningCopy(start: Date | null | undefined, end?: Date | null): string {
  const charged = end || (start ? trialChargeDate(start) : null)
  return [
    start ? `Your 30-day free trial started on ${shownDay(start)}.` : 'You are on the 30-day free trial.',
    charged ? `You won't be charged until ${shownDay(charged)}. Cancel any time before then.` : 'You can cancel at any time before it ends.',
  ].join(' ')
}

/**
 * Settings → Billing: what is charged next and what the reader can do. Only a subscription that goes on reads as if it
 * goes on: one that was cancelled, is behind, is paused or was never started each says so.
 */
export function nextChargeLines(billing: OrgBilling | null | undefined): string[] {
  const price = billing?.billingInterval === 'year' ? '£1,490 a year' : '£149 a month'
  const end = billing?.currentPeriodEnd ? shownDay(billing.currentPeriodEnd) : ''
  switch (billing?.status) {
    case 'active':
    case 'trialing':
      if (billing.cancelAtPeriodEnd) {
        return [
          `The subscription is cancelled. Nothing more will be charged, and the app stays open for everyone${end ? ` until ${end}` : ' until the period you paid for ends'}.`,
          'Changed your mind? Use Manage billing before then to keep it.',
        ]
      }
      return [
        `Next charge ${price}${end ? ` on ${end}` : ''}. VAT is not charged.`,
        `This renews automatically until you cancel. To cancel: Manage billing → cancel the plan. Access continues until ${end ? 'that day' : 'the period you paid for ends'}.`,
      ]
    case 'past_due':
    case 'unpaid':
      return [
        `The last payment did not go through (${price}, VAT is not charged).`,
        !hasAccess(billing)
          ? 'Use Manage billing to check the card and pay. The app opens again for everyone once it is paid.'
          : billing.lastPaymentFailedAt
            ? 'Use Manage billing to check the card and pay. The app stays open for 7 days after a failed payment. After that it closes for everyone until it is paid. Nothing is deleted.'
            : 'Use Manage billing to check the card and pay. If it stays unpaid, the app closes for everyone until it is paid. Nothing is deleted.',
      ]
    case 'incomplete':
      return ['The first payment has not gone through yet. Use Manage billing to check the card and pay.']
    case 'paused':
      return ['The subscription is paused, so nothing is charged. Use Manage billing to add a card and go on.']
    case 'pending':
      return ['Nothing is charged. The payment step of the set-up has not been finished: open Switch organisation and press Continue setup.', 'If you have just paid, this changes by itself within a few minutes.']
    default:
      return ['There is no subscription for this organisation, so nothing is charged.']
  }
}

/** Legal subscribe/pay disclosure. Amounts stay £149 / £1,490 — do not read live Stripe prices here. */
export const SUBSCRIPTION_PRICE_DISCLOSURE =
  '£149 a month or £1,490 a year. VAT is not charged. After the 30-day free trial this renews automatically at that price until you cancel. Cancel any time from Settings → Billing → Manage billing. No email or phone needed.'

export const SUBSCRIPTION_RENEWAL_CONSENT =
  'I understand this subscription renews automatically after the trial until I cancel from Settings → Billing.'

/** The same tick for a company that starts again: it has no trial. */
export const SUBSCRIPTION_RESTART_CONSENT = 'I understand this subscription renews automatically until I cancel from Settings → Billing.'

export const RENEWAL_CONSENT_MISSING = 'Tick the box to confirm you understand the subscription renews until you cancel.'

export const PRICING_TRIAL_CTA = 'Start 30-day trial — renews until cancelled'

export const REVIEW_PAY_TRIAL_CTA = 'Start trial — renews until cancelled'

export const CHECKOUT_SUBMIT_MESSAGE =
  'After the 30-day free trial this renews automatically at that price until you cancel. Cancel any time from Settings → Billing → Manage billing.'

/** A company that starts again has had its free trial. */
export const CHECKOUT_RESTART_SUBMIT_MESSAGE =
  'This renews automatically at that price until you cancel. Cancel any time from Settings → Billing → Manage billing.'

/** The same terms without a free trial: beside the buttons on Settings → Billing and in the email after the payment. */
export const SUBSCRIPTION_NO_TRIAL_DISCLOSURE = `£149 a month or £1,490 a year. VAT is not charged. There is no free trial this time: the first payment is taken today. ${CHECKOUT_RESTART_SUBMIT_MESSAGE}`

/**
 * Settings → Billing offers "Start subscription": the subscription is over for good, so Stripe's own page can no longer
 * start it. One that is only behind (`past_due`, `unpaid`, `paused`) is paid or resumed there: a second one beside it
 * would be paid twice.
 */
export function subscriptionHasEnded(status: string | null | undefined): boolean {
  return status === 'canceled' || status === 'incomplete_expired'
}

export function priceLabelForBillingInterval(interval?: 'month' | 'year' | null): string {
  return interval === 'year' ? '£1,490 a year' : '£149 a month'
}

export function checkoutPurchaseEmailKind(input: {
  userFound: boolean
  accountConfirmed?: boolean | null
}): 'billing' | 'founder' {
  if (!input.userFound) return 'founder'
  return input.accountConfirmed === false ? 'founder' : 'billing'
}

export function shouldSendCheckoutPurchaseEmail(kind: 'billing' | 'founder' | string | null | undefined): boolean {
  return kind === 'billing'
}

export function billingIntervalFromPlanKey(planKey?: string | null): 'month' | 'year' {
  return planKey === 'year' || planKey === 'annual' || planKey === 'yearly' ? 'year' : 'month'
}

export function billingIntervalFromStripeSubscription(subscription: {
  items?: { data?: Array<{ price?: { recurring?: { interval?: string | null } | null } | null }> }
}): 'month' | 'year' | null {
  const interval = subscription.items?.data?.[0]?.price?.recurring?.interval
  if (interval === 'year') return 'year'
  if (interval === 'month') return 'month'
  return null
}

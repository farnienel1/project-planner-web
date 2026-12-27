import type Stripe from 'stripe'
import { subscriptionHasEnded } from '@/lib/stripe/billing'

/** Stripe's own "there is nothing with that id". Any other error is no answer at all. */
export function isMissingAtStripe(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === 'resource_missing'
}

/** The customer our copy names, or null when it was deleted at Stripe: nothing can be sold to it any more. */
export async function customerStillAtStripe(stripe: Stripe, customer: string): Promise<string | null> {
  try {
    return (await stripe.customers.retrieve(customer)).deleted ? null : customer
  } catch (error) {
    if (isMissingAtStripe(error)) return null
    throw error
  }
}

export type WayToStartAgain =
  /** Somebody paid on another payment page (`page`) a moment ago. */
  | { state: 'justPaid'; page: string }
  /** Stripe holds a subscription of this company that has not ended; `page` is where it was paid for, when Stripe still lists it. */
  | { state: 'running'; subscriptionId: string; status: string; page?: string }
  /** The very same payment page is open already. */
  | { state: 'open'; url: string }
  /** `after` is the newest payment page made so far. */
  | { state: 'clear'; after: string }

/**
 * Before a company starts, or starts again, so that it can never pay for two subscriptions: every other payment page still open
 * for it is closed (the other plan, an earlier try), then Stripe is asked for all its subscriptions, whatever our copy
 * says. In this order, because only an open page can be paid. `request` marks the page asked for (`metadata.request`).
 */
export async function clearWayToStartAgain(stripe: Stripe, customer: string, request: string): Promise<WayToStartAgain> {
  const { data: pages } = await stripe.checkout.sessions.list({ customer, limit: 100 })
  const open = pages.filter((page) => page.status === 'open')
  const same = open.find((page) => page.url && page.metadata?.request === request)
  let justPaid = ''
  for (const page of open) if (page !== same && !(await closePage(stripe, page.id))) justPaid = page.id
  const { data: subscriptions } = await stripe.subscriptions.list({ customer, status: 'all', limit: 100 })
  const held = subscriptions.filter((subscription) => !subscriptionHasEnded(subscription.status))
  // Of several, the one that is paid for.
  const running = held.find(({ status }) => status === 'active' || status === 'trialing') ?? held[0]
  if (justPaid || running) {
    if (same) await closePage(stripe, same.id)
    if (justPaid) return { state: 'justPaid', page: justPaid }
    const paidFor = pages.find(({ status, subscription }) => status === 'complete' && (typeof subscription === 'string' ? subscription : subscription?.id) === running.id)
    return { state: 'running', subscriptionId: running.id, status: running.status, page: paidFor?.id }
  }
  return same?.url ? { state: 'open', url: same.url } : { state: 'clear', after: pages[0]?.id ?? 'first' }
}

/** False when the page was paid before it could be closed. */
async function closePage(stripe: Stripe, id: string): Promise<boolean> {
  try {
    await stripe.checkout.sessions.expire(id)
    return true
  } catch (error) {
    const { status } = await stripe.checkout.sessions.retrieve(id)
    if (status === 'complete') return false
    if (status === 'expired') return true
    throw error
  }
}

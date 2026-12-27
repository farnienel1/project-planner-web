import type Stripe from 'stripe'
import { parseOrgBilling, type OrgBilling } from '@/lib/stripe/billing'
import { organizationIdFromStripeObject } from '@/lib/stripe/syncOrgBilling'

/**
 * What the server may ask Stripe for on behalf of a company. Only the server writes `billing`, so its ids are the
 * company's own. The older `subscription` map is not the server's alone: what it names counts only when
 * Stripe says it is this company's (`customerIsOf`), and its subscription only when it belongs to that customer.
 * An error that is not "there is nothing with that id" is thrown: no answer is not a no.
 */
export async function companyStripeBilling(
  stripe: Stripe,
  organization: Record<string, unknown>,
  organizationId: string
): Promise<OrgBilling | null> {
  const billing = parseOrgBilling(organization)
  const servers = Boolean(organization.billing && typeof organization.billing === 'object')
  if (!billing || (servers && billing.stripeCustomerId)) return billing
  if (servers) {
    // Before Stripe's first message the server's own record names no customer, and the one made for the first payment
    // page stands on the older map. Without it a second try made a second customer, with a payment page of its own.
    const made = parseOrgBilling({ subscription: organization.subscription })?.stripeCustomerId
    const customer = made ? await orNothing(stripe.customers.retrieve(made)) : null
    if (!customer || customer.deleted || !customerIsOf(customer, null, organizationId)) return billing
    return { ...billing, stripeCustomerId: customer.id }
  }
  const none = { ...billing, stripeCustomerId: undefined, stripeSubscriptionId: null }
  if (!billing.stripeCustomerId) return none
  const [customer, subscription] = await Promise.all([
    orNothing(stripe.customers.retrieve(billing.stripeCustomerId)),
    billing.stripeSubscriptionId ? orNothing(stripe.subscriptions.retrieve(billing.stripeSubscriptionId)) : null,
  ])
  if (!customer || customer.deleted) return none
  const holder = typeof subscription?.customer === 'string' ? subscription.customer : subscription?.customer.id
  const theirs = subscription && holder === customer.id ? subscription : null
  if (!customerIsOf(customer, theirs, organizationId)) return none
  return { ...billing, stripeSubscriptionId: theirs ? theirs.id : null }
}

/**
 * A customer is labelled with its company when the server makes it. Until 23 Sep 2026 Stripe made it on the payment
 * page and only the subscription was labelled: a customer without any label goes by its own subscription's.
 */
function customerIsOf(customer: Stripe.Customer, subscription: Stripe.Subscription | null, organizationId: string): boolean {
  const label = organizationIdFromStripeObject(customer) || (subscription ? organizationIdFromStripeObject(subscription) : '')
  return label === organizationId
}

async function orNothing<T>(answer: Promise<T>): Promise<T | null> {
  try {
    return await answer
  } catch (error) {
    if ((error as { code?: unknown } | null)?.code === 'resource_missing') return null
    throw error
  }
}

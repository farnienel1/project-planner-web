import type Stripe from 'stripe'
import { getStripe } from '@/lib/stripe/stripe'
import {
  OrganizationChangedError,
  billingFromSubscription,
  billingKeepingStored,
  readOrgForBilling,
  writeOrgBilling,
} from '@/lib/stripe/writeOrgBilling'
import type { OrgBilling } from '@/lib/stripe/billing'

export function organizationIdFromStripeObject(object: {
  client_reference_id?: string | null
  metadata?: Stripe.Metadata | null
}): string {
  return (
    object.metadata?.organizationId ||
    object.metadata?.organization_id ||
    object.client_reference_id ||
    ''
  ).trim()
}

type SyncExtras = {
  organizationId?: string
  stripeCustomerId?: string
  lastStripeEventId?: string
  /** Only what this message says; what is left out stays as stored (`billingKeepingStored`). */
  lastPaymentAt?: Date | null
  lastPaymentFailedAt?: Date | null
  idToken?: string
}

const WRITE_TRIES = 5

/**
 * Null when there is no organisation to write to: none named in Stripe, or its document is not there any more. Two
 * messages handled at the same moment do not undo each other: the second one reads again before it writes.
 */
export async function syncSubscriptionToOrg(
  subscriptionId: string,
  extras: SyncExtras = {}
): Promise<{ organizationId: string; billing: OrgBilling } | null> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await syncOnce(subscriptionId, extras)
    } catch (error) {
      if (!(error instanceof OrganizationChangedError) || attempt >= WRITE_TRIES) throw error
    }
  }
}

async function syncOnce(subscriptionId: string, extras: SyncExtras): Promise<{ organizationId: string; billing: OrgBilling } | null> {
  const stripe = getStripe()
  const subscription = await stripe.subscriptions.retrieve(subscriptionId, {
    expand: ['items.data.price'],
  })
  const organizationId = extras.organizationId || organizationIdFromStripeObject(subscription)
  if (!organizationId) return null
  const organization = await readOrgForBilling(organizationId, extras.idToken)
  const billing = billingKeepingStored(
    billingFromSubscription(subscription, {
      stripeCustomerId: extras.stripeCustomerId,
      lastStripeEventId: extras.lastStripeEventId,
    }),
    extras,
    organization?.data ?? null
  )
  if (!(await writeOrgBilling(organizationId, billing, extras.idToken, organization?.readAt))) return null
  return { organizationId, billing }
}

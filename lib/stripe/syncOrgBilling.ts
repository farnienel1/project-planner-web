import type Stripe from 'stripe'
import { getStripe } from '@/lib/stripe/stripe'
import {
  OrganizationChangedError,
  billingFromSubscription,
  billingKeepingStored,
  readOrgForBilling,
  writeOrgBilling,
} from '@/lib/stripe/writeOrgBilling'
import { parseOrgBilling, subscriptionHasEnded, type OrgBilling } from '@/lib/stripe/billing'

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
 * Null when nothing is written: no organisation is named in Stripe, its document is not there any more, or the message
 * is about an ended subscription of a company that has another one now. Two messages handled at the same moment do not
 * undo each other: the second one reads again before it writes.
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
  const fromStripe = () => getStripe().subscriptions.retrieve(subscriptionId, { expand: ['items.data.price'] })
  const organizationId = extras.organizationId || organizationIdFromStripeObject(await fromStripe())
  if (!organizationId) return null
  // The company first, then Stripe: a message handled in between has changed the company, and the write is refused and
  // done again. The other way round an older answer of Stripe ("past due") could stand over a payment made since.
  const organization = await readOrgForBilling(organizationId, extras.idToken)
  const subscription = await fromStripe()
  // A company that started again keeps its old, ended subscription at Stripe, which goes on writing about it (an old
  // invoice that fails, or is paid after all). That must not take the place of the one it has now.
  const stored = parseOrgBilling(organization?.data)
  const another = Boolean(stored?.stripeSubscriptionId) && stored?.stripeSubscriptionId !== subscription.id
  if (another && subscriptionHasEnded(subscription.status) && !subscriptionHasEnded(stored?.status)) return null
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

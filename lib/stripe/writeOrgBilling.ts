import type Stripe from 'stripe'
import { mrrPenceForInterval } from '@/lib/stripe/plans'
import type { OrgBilling, OrgBillingStatus } from '@/lib/stripe/billing'
import { adminGoogleAccessToken } from '@/lib/owner/identityToolkitAdmin'
import { firestoreGet, firestorePatch, restFieldsToPlain } from '@/lib/owner/firestoreRest'
import { PAYMENT_GRACE_MS, billingAccessFields } from '@/lib/canonical/billingAccess'

function secondsToDate(value?: number | null): Date | null {
  if (!value) return null
  return new Date(value * 1000)
}

function intervalFromSubscription(subscription: Stripe.Subscription): 'month' | 'year' | null {
  const interval = subscription.items.data[0]?.price?.recurring?.interval
  if (interval === 'year') return 'year'
  if (interval === 'month') return 'month'
  return null
}

function periodEndSeconds(subscription: Stripe.Subscription): number | null {
  const fromItem = subscription.items.data[0]?.current_period_end
  if (typeof fromItem === 'number') return fromItem
  const legacy = (subscription as { current_period_end?: number }).current_period_end
  return typeof legacy === 'number' ? legacy : null
}

/** Cancelled in Stripe's own pages: Stripe says so with the flag, or with the day it stops (`cancel_at`). */
function endsWithThisPeriod(subscription: Stripe.Subscription): boolean {
  if (subscription.cancel_at_period_end) return true
  const periodEnd = periodEndSeconds(subscription)
  return Boolean(subscription.cancel_at) && (!periodEnd || Number(subscription.cancel_at) <= periodEnd)
}

export function billingFromSubscription(
  subscription: Stripe.Subscription,
  extras: {
    stripeCustomerId?: string
    lastStripeEventId?: string
    lastPaymentAt?: Date | null
    lastPaymentFailedAt?: Date | null
    trialUsed?: boolean
  } = {}
): OrgBilling {
  const interval = intervalFromSubscription(subscription)
  const priceId = subscription.items.data[0]?.price?.id || null
  const status = (subscription.status || 'none') as OrgBillingStatus
  return {
    stripeCustomerId:
      extras.stripeCustomerId ||
      (typeof subscription.customer === 'string' ? subscription.customer : subscription.customer?.id),
    stripeSubscriptionId: subscription.id,
    stripePriceId: priceId,
    billingInterval: interval,
    status,
    trialStart: secondsToDate(subscription.trial_start),
    trialEnd: secondsToDate(subscription.trial_end),
    currentPeriodEnd: secondsToDate(periodEndSeconds(subscription)),
    cancelAtPeriodEnd: endsWithThisPeriod(subscription),
    canceledAt: secondsToDate(subscription.canceled_at),
    lastPaymentAt: extras.lastPaymentAt ?? null,
    lastPaymentFailedAt: extras.lastPaymentFailedAt ?? null,
    trialUsed: extras.trialUsed ?? Boolean(subscription.trial_start || subscription.trial_end),
    mrrPence: mrrPenceForInterval(interval),
    updatedAt: new Date(),
    lastStripeEventId: extras.lastStripeEventId,
  }
}

/** A stored time in every shape the access rule itself reads (`billingAccess.ts`: a date, text, seconds, milliseconds). */
function storedTime(value: unknown): Date | null {
  const { accessClosesAtMs } = billingAccessFields({ status: 'past_due', lastPaymentFailedAt: value as Date | null })
  return accessClosesAtMs == null ? null : new Date(accessClosesAtMs - PAYMENT_GRACE_MS)
}

/**
 * What a message from Stripe does not say stays as stored: when a payment last failed, when one was last taken, and
 * that the free trial was used. Every message replaces the whole `billing` map, and "payment failed" and "subscription
 * changed" come together in any order, so the failure time was lost and with it the end of the 7 days
 * (`billingAccessFields`, rulebook §19). Only an active subscription or a paid invoice (`lastPaymentFailedAt: null`)
 * clears it.
 */
export function billingKeepingStored(
  billing: OrgBilling,
  said: { lastPaymentAt?: Date | null; lastPaymentFailedAt?: Date | null },
  organization: Record<string, unknown> | null
): OrgBilling {
  const stored = (organization?.billing && typeof organization.billing === 'object' ? organization.billing : {}) as Record<string, unknown>
  const keptFailure = billing.status === 'active' ? null : storedTime(stored.lastPaymentFailedAt)
  return {
    ...billing,
    lastPaymentAt: said.lastPaymentAt ?? storedTime(stored.lastPaymentAt),
    lastPaymentFailedAt: said.lastPaymentFailedAt === undefined ? keptFailure : said.lastPaymentFailedAt,
    trialUsed: billing.trialUsed === true || stored.trialUsed === true,
  }
}

export function firestoreValue(value: unknown): Record<string, unknown> {
  if (value == null) return { nullValue: null }
  if (typeof value === 'boolean') return { booleanValue: value }
  if (typeof value === 'number') {
    return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value }
  }
  if (typeof value === 'string') return { stringValue: value }
  if (value instanceof Date) return { timestampValue: value.toISOString() }
  if (Array.isArray(value)) {
    return { arrayValue: { values: value.map((item) => firestoreValue(item)) } }
  }
  if (typeof value === 'object') {
    return {
      mapValue: {
        fields: Object.fromEntries(
          Object.entries(value as Record<string, unknown>)
            .filter(([, inner]) => inner !== undefined)
            .map(([key, inner]) => [key, firestoreValue(inner)])
        ),
      },
    }
  }
  return { stringValue: String(value) }
}

/** Billing for an organisation whose document is not there: a late Stripe message about an erased company. */
export class OrganizationMissingError extends Error {}

/** The organisation was saved, or erased, between reading its billing and writing it: read again. */
export class OrganizationChangedError extends Error {}

/**
 * Updates the organisation, never creates it: Stripe goes on writing about a yearly subscription for months after its
 * company was erased (rulebook §20), and each write used to bring the company back as a document with billing only.
 */
async function patchOrganizationFields(
  token: string,
  projectId: string,
  organizationId: string,
  fields: Record<string, unknown>,
  fieldPaths: string[],
  readAt?: string
) {
  const path = `projects/${encodeURIComponent(projectId)}/databases/(default)/documents/organizations/${encodeURIComponent(organizationId)}`
  const url = `https://firestore.googleapis.com/v1/${path}?${fieldPaths
    .map((name) => `updateMask.fieldPaths=${encodeURIComponent(name)}`)
    .join('&')}&currentDocument.exists=true`
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
  const response = readAt
    ? // A :commit write, as in `passkeyStore`: the emulator ignores `updateTime` in the address of a PATCH.
      await fetch(`https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents:commit`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          writes: [
            {
              update: { name: `projects/${projectId}/databases/(default)/documents/organizations/${organizationId}`, fields },
              updateMask: { fieldPaths },
              currentDocument: { updateTime: readAt },
            },
          ],
        }),
      })
    : await fetch(url, { method: 'PATCH', headers, body: JSON.stringify({ fields }) })
  if (!response.ok) {
    const text = await response.text()
    // Only Firestore's "no document to update"; any other 404 (a wrong project or database) stays an error.
    if (response.status === 404 && /no (document|entity) to update/i.test(text)) throw new OrganizationMissingError(organizationId)
    if (readAt && /FAILED_PRECONDITION|ABORTED|NOT_FOUND/.test(text)) throw new OrganizationChangedError(organizationId)
    throw new Error(text || 'Could not write organisation billing')
  }
}

export function subscriptionMirrorFromBilling(billing: OrgBilling) {
  return {
    status: billing.status,
    planKey: billing.billingInterval || 'month',
    stripeCustomerId: billing.stripeCustomerId || null,
    stripeSubscriptionId: billing.stripeSubscriptionId || null,
    stripePriceId: billing.stripePriceId || null,
    currentPeriodEnd: billing.currentPeriodEnd || null,
    activatedAt: billing.status === 'active' || billing.status === 'trialing' ? billing.updatedAt || new Date() : null,
  }
}

/** Rulebook 1.13.0 §19: `accessOpen` / `accessClosesAt` for the security rules, from `billingAccessFields`. */
export function withBillingAccessFields(billing: OrgBilling, now = Date.now()): OrgBilling {
  const access = billingAccessFields(billing, now)
  return {
    ...billing,
    accessOpen: access.accessOpen,
    accessClosesAt: access.accessClosesAtMs == null ? null : new Date(access.accessClosesAtMs),
  }
}

export async function writeOrgBillingWithServiceAccount(organizationId: string, billing: OrgBilling, readAt?: string) {
  const { token, projectId } = await adminGoogleAccessToken(['https://www.googleapis.com/auth/datastore'])
  if (!projectId) throw new Error('Firebase project id is missing.')
  await patchOrganizationFields(
    token,
    projectId,
    organizationId,
    {
      billing: firestoreValue(billing),
      subscription: firestoreValue(subscriptionMirrorFromBilling(billing)),
      updatedAt: firestoreValue(new Date()),
    },
    ['billing', 'subscription', 'updatedAt'],
    readAt
  )
}

export async function writeOrgBillingWithUserToken(
  idToken: string,
  organizationId: string,
  billing: OrgBilling
) {
  await firestorePatch(
    idToken,
    `organizations/${organizationId}`,
    {
      billing: firestoreValue(billing),
      subscription: firestoreValue(subscriptionMirrorFromBilling(billing)),
      updatedAt: firestoreValue(new Date()),
    },
    ['billing', 'subscription', 'updatedAt'],
    { mustExist: true }
  )
}

/** The organisation as stored now, and when it was last saved. Null when it is not there. */
export async function readOrgForBilling(organizationId: string, idToken?: string): Promise<{ data: Record<string, unknown>; readAt?: string } | null> {
  const path = `organizations/${organizationId}`
  const found = await adminFirestoreGet(path).catch((error: unknown) => {
    if (!idToken) throw error
    return firestoreGet(idToken, path)
  })
  return found ? { data: restFieldsToPlain(found.fields), readAt: found.updateTime } : null
}

/**
 * False when the organisation's document is not there: nothing is written and nothing is created. With `readAt` (from
 * `readOrgForBilling`) nothing is written either when the document was saved since: `OrganizationChangedError`.
 */
export async function writeOrgBilling(organizationId: string, rawBilling: OrgBilling, idToken?: string, readAt?: string): Promise<boolean> {
  // Every billing write carries the 1.13.0 access fields the security rules read.
  const billing = withBillingAccessFields(rawBilling)
  try {
    await writeOrgBillingWithServiceAccount(organizationId, billing, readAt)
  } catch (error) {
    if (error instanceof OrganizationChangedError) throw error
    if (error instanceof OrganizationMissingError) {
      console.warn('[stripe] billing not written, the organisation is not there (erased?)', organizationId)
      return false
    }
    if (!idToken) throw error
    await writeOrgBillingWithUserToken(idToken, organizationId, billing)
  }
  return true
}

/** One access token for a request that asks the database many times; without it each call gets its own. */
export type AdminFirestoreAccess = { token: string; projectId: string }
export const adminFirestoreAccess = (): Promise<AdminFirestoreAccess> => adminGoogleAccessToken(['https://www.googleapis.com/auth/datastore'])

export async function adminFirestoreGet(path: string, access?: AdminFirestoreAccess): Promise<{ fields?: Record<string, unknown>; updateTime?: string } | null> {
  const { token, projectId } = access ?? (await adminFirestoreAccess())
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/${path}`
  const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` } })
  if (response.status === 404) return null
  if (!response.ok) throw new Error(`Could not read ${path}`)
  return (await response.json()) as { fields?: Record<string, unknown>; updateTime?: string }
}

/** Every document of a collection, with its id: all of them or an error, never a part. */
export async function adminFirestoreList(collectionPath: string, access?: AdminFirestoreAccess): Promise<Array<{ id: string; fields?: Record<string, unknown> }>> {
  const { token, projectId } = access ?? (await adminFirestoreAccess())
  const out: Array<{ id: string; fields?: Record<string, unknown> }> = []
  let pageToken = ''
  do {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/${collectionPath}?pageSize=300${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`
    const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` } })
    if (!response.ok) throw new Error(`Could not read ${collectionPath}`)
    const body = (await response.json()) as { documents?: Array<{ name?: string; fields?: Record<string, unknown> }>; nextPageToken?: string }
    for (const row of body.documents ?? []) {
      const id = decodeURIComponent((row.name ?? '').split('/').pop() ?? '')
      if (id) out.push({ id, fields: row.fields })
    }
    pageToken = body.nextPageToken ?? ''
  } while (pageToken)
  return out
}

export async function adminFirestoreCreateNamed(
  collectionPath: string,
  documentId: string,
  fields: Record<string, unknown>,
  access?: AdminFirestoreAccess
): Promise<'created' | 'exists'> {
  const { token, projectId } = access ?? (await adminFirestoreAccess())
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/${collectionPath}?documentId=${encodeURIComponent(documentId)}`
  const response = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields }),
  })
  if (response.status === 409) return 'exists'
  if (!response.ok) {
    const text = await response.text()
    if (text.includes('ALREADY_EXISTS')) return 'exists'
    throw new Error(text || `Could not create ${collectionPath}/${documentId}`)
  }
  return 'created'
}

export async function adminFirestoreDelete(path: string): Promise<void> {
  const { token, projectId } = await adminGoogleAccessToken(['https://www.googleapis.com/auth/datastore'])
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/${path}`
  const response = await fetch(url, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } })
  if (response.status === 404) return
  if (!response.ok) {
    const text = await response.text()
    throw new Error(text || `Could not delete ${path}`)
  }
}

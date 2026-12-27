import { NextRequest } from 'next/server'
import type Stripe from 'stripe'
import { getAppBaseUrl, getStripe } from '@/lib/stripe/stripe'
import { createBillingPortalSession } from '@/lib/stripe/billingPortal'
import { getResolvedSubscriptionPlan } from '@/lib/stripe/enrichPlansFromStripe'
import {
  PLAN_KEYS,
  TRIAL_DAYS,
  automaticTaxEnabled,
  trialRequiresCard,
} from '@/lib/stripe/plans'
import {
  clientSafeMessage,
  enforceRateLimit,
  isFirebaseUser,
  jsonError,
  readJsonBody,
  requireFirebaseUser,
} from '@/lib/security/apiGuard'
import { clampString, isValidEmail, isValidUuid } from '@/lib/security/validation'
import { bearerToken, firestoreGet, firestorePatch, readString, restFieldsToPlain } from '@/lib/owner/firestoreRest'
import { requireOrgAccessForUser } from '@/lib/security/requireOrgAccess'
import { CHECKOUT_SUBMIT_MESSAGE, checkoutPurchaseEmailKind } from '@/lib/stripe/billing'
import { companyStripeBilling } from '@/lib/stripe/companyStripe'
import { checkoutIntegrationIdentifier, stripeRequestKey } from '@/lib/stripe/requestKey'
import { firestoreValue } from '@/lib/stripe/writeOrgBilling'

export const runtime = 'nodejs'

type CheckoutBody = {
  planKey?: string
  organizationId?: string
  userId?: string
  email?: string
  organizationName?: string
}

export async function POST(request: NextRequest) {
  const limited = enforceRateLimit(request, 'stripe-checkout', 8, 10 * 60 * 1000)
  if (limited) return limited

  const user = await requireFirebaseUser(request)
  if (!isFirebaseUser(user)) return user

  try {
    const body = await readJsonBody<CheckoutBody>(request)
    if (!body.ok) return body.response

    const planKey = clampString(body.value.planKey, 40)
    const organizationId = clampString(body.value.organizationId, 80)
    const userId = clampString(body.value.userId, 128)
    const email = clampString(body.value.email, 254)?.toLowerCase()
    const organizationName = clampString(body.value.organizationName, 160)

    if (!planKey || !organizationId || !userId || !email) {
      return jsonError('planKey, organizationId, userId, and email are required', 400)
    }
    if (!PLAN_KEYS.includes(planKey as (typeof PLAN_KEYS)[number])) {
      return jsonError('Selected plan is not available', 400)
    }
    if (!isValidUuid(organizationId) || !isValidEmail(email)) {
      return jsonError('Invalid checkout details', 400)
    }
    if (userId !== user.uid) {
      return jsonError('Sign in required', 403)
    }
    if (user.email && user.email.toLowerCase() !== email) {
      return jsonError('Checkout email must match the signed-in account', 403)
    }

    const access = await requireOrgAccessForUser(request, user, organizationId, 'admin')
    if (!access.ok) {
      if (access.response.status === 403) return jsonError('Only the organisation admin can start checkout', 403)
      return access.response
    }
    const token = bearerToken(request)
    const orgDoc = await firestoreGet(token, `organizations/${organizationId}`)
    if (!orgDoc) return jsonError('Organisation not found', 404)
    const orgData = restFieldsToPlain(orgDoc.fields)

    const stripe = getStripe()
    const billing = await companyStripeBilling(stripe, orgData, organizationId)
    if (billing?.stripeCustomerId && billing.stripeSubscriptionId) {
      const existing = await stripe.subscriptions
        .retrieve(billing.stripeSubscriptionId)
        .catch(() => null)
      if (existing && (existing.status === 'active' || existing.status === 'trialing')) {
        const portal = await createBillingPortalSession(
          stripe,
          billing.stripeCustomerId,
          `${getAppBaseUrl()}/dashboard/settings/billing`
        )
        return Response.json({ url: portal.url, portal: true })
      }
    }

    const plan = await getResolvedSubscriptionPlan(planKey)
    if (!plan?.priceId) {
      return jsonError('Selected plan is not available', 400)
    }
    const allowedIds = new Set(
      (await Promise.all(PLAN_KEYS.map((key) => getResolvedSubscriptionPlan(key)))).map((row) => row?.priceId).filter(Boolean)
    )
    if (!allowedIds.has(plan.priceId)) {
      return jsonError('Selected plan is not available', 400)
    }

    let customerId = billing?.stripeCustomerId || undefined
    if (!customerId) {
      const newCustomer: Stripe.CustomerCreateParams = {
        email,
        name: organizationName || readString(orgDoc.fields, 'name') || undefined,
        metadata: { organization_id: organizationId, organizationId },
      }
      const customer = await stripe.customers.create(newCustomer, {
        idempotencyKey: stripeRequestKey(`customer-create-${organizationId}`, newCustomer),
      })
      customerId = customer.id
      await firestorePatch(
        token,
        `organizations/${organizationId}`,
        {
          'subscription.stripeCustomerId': { stringValue: customerId },
          updatedAt: firestoreValue(new Date()),
        },
        ['subscription.stripeCustomerId', 'updatedAt'],
        { mustExist: true }
      ).catch(() => undefined)
    }

    const trialUsed = billing?.trialUsed === true
    const requiresCard = trialRequiresCard()
    const baseUrl = getAppBaseUrl()
    const bucket = Math.floor(Date.now() / (15 * 60 * 1000))
    const buyerDoc = await firestoreGet(token, `users/${user.uid}`).catch(() => null)
    const confirmedField = buyerDoc?.fields?.accountConfirmed as { booleanValue?: boolean } | undefined
    const purchaseEmail = checkoutPurchaseEmailKind({
      userFound: Boolean(buyerDoc),
      accountConfirmed: typeof confirmedField?.booleanValue === 'boolean' ? confirmedField.booleanValue : undefined,
    })

    const checkout: Stripe.Checkout.SessionCreateParams = {
      mode: 'subscription',
      customer: customerId,
      client_reference_id: organizationId,
      line_items: [{ price: plan.priceId, quantity: 1 }],
      allow_promotion_codes: false,
      billing_address_collection: 'required',
      tax_id_collection: { enabled: true },
      customer_update: { address: 'auto', name: 'auto' },
      automatic_tax: { enabled: automaticTaxEnabled() },
      payment_method_collection: requiresCard ? 'always' : 'if_required',
      custom_text: {
        submit: { message: CHECKOUT_SUBMIT_MESSAGE },
      },
      metadata: {
        organizationId,
        organization_id: organizationId,
        userId: user.uid,
        planKey,
        purchaseEmail,
      },
      subscription_data: {
        trial_period_days: trialUsed ? undefined : TRIAL_DAYS,
        metadata: {
          organizationId,
          organization_id: organizationId,
          userId: user.uid,
          planKey,
        },
        trial_settings: {
          end_behavior: { missing_payment_method: requiresCard ? 'cancel' : 'pause' },
        },
      },
      success_url: `${baseUrl}/setup/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${baseUrl}/setup?cancelled=1`,
      integration_identifier: checkoutIntegrationIdentifier(organizationId, planKey),
    }
    const session = await stripe.checkout.sessions.create(checkout, {
      idempotencyKey: stripeRequestKey(`checkout-${organizationId}-${planKey}-${bucket}`, checkout),
    })

    if (!session.url) {
      return jsonError('Stripe did not return a checkout URL', 500)
    }

    return Response.json({ url: session.url })
  } catch (error) {
    console.error('[stripe/create-checkout-session]', error)
    return jsonError(clientSafeMessage(error, 'Failed to create checkout session'), 500)
  }
}

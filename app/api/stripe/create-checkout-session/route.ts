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
import { organizationDeletionState } from '@/lib/canonical/organizationDeletion'
import { SUPPORT_EMAIL } from '@/lib/marketing/content'
import {
  CHECKOUT_RESTART_SUBMIT_MESSAGE,
  CHECKOUT_SUBMIT_MESSAGE,
  checkoutPurchaseEmailKind,
  subscriptionHasEnded,
} from '@/lib/stripe/billing'
import { companyStripeBilling } from '@/lib/stripe/companyStripe'
import { checkoutIntegrationIdentifier, stripeRequestKey } from '@/lib/stripe/requestKey'
import { clearWayToStartAgain, customerStillAtStripe, isMissingAtStripe } from '@/lib/stripe/startAgain'
import { syncSubscriptionToOrg } from '@/lib/stripe/syncOrgBilling'
import { firestoreValue } from '@/lib/stripe/writeOrgBilling'

export const runtime = 'nodejs'

type CheckoutBody = {
  planKey?: string
  organizationId?: string
  userId?: string
  email?: string
  organizationName?: string
  /** Settings → Billing → Start subscription: a company whose subscription has ended starts a new one. */
  restart?: boolean
}

export async function POST(request: NextRequest) {
  const limited = enforceRateLimit(request, 'stripe-checkout', 8, 10 * 60 * 1000)
  if (limited) return limited

  const user = await requireFirebaseUser(request)
  if (!isFirebaseUser(user)) return user

  let restart = false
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
    if (organizationDeletionState(orgData).state !== 'active') {
      return jsonError('This organisation has been deleted, so it cannot start a subscription. Restore it first.', 409)
    }

    restart = body.value.restart === true
    const stripe = getStripe()
    const billing = await companyStripeBilling(stripe, orgData, organizationId)
    if (restart && !subscriptionHasEnded(billing?.status)) {
      return jsonError('This subscription has not ended. Use Manage billing.', 409)
    }
    const openPortal = async (customer: string) => {
      const portal = await createBillingPortalSession(stripe, customer, `${getAppBaseUrl()}/dashboard/settings/billing`)
      return Response.json({ url: portal.url, portal: true })
    }
    // Our copy says ended and Stripe says otherwise: a message of Stripe was lost, and the company would stay closed.
    // Saved as that message would have been, for the company Stripe names. Stripe's page opens whether or not it works.
    const catchUp = (subscriptionId: string) =>
      syncSubscriptionToOrg(subscriptionId).catch((error: unknown) => console.error('[stripe/create-checkout-session] catch up', error))
    // At a first sign-up `clearWayToStartAgain` below asks the same, and finds the page it was paid on as well.
    if (restart && billing?.stripeSubscriptionId) {
      const existing = await stripe.subscriptions.retrieve(billing.stripeSubscriptionId).catch((error: unknown) => {
        // Starting again needs Stripe's word that the old one is gone; no answer is not that word.
        if (!isMissingAtStripe(error)) throw error
        return null
      })
      // Never a second subscription beside one that Stripe still holds, whatever our copy says.
      if (existing && !subscriptionHasEnded(existing.status)) {
        await catchUp(billing.stripeSubscriptionId)
        return openPortal(billing.stripeCustomerId || (typeof existing.customer === 'string' ? existing.customer : existing.customer.id))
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
    if (restart && customerId) customerId = (await customerStillAtStripe(stripe, customerId)) ?? undefined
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

    const trialUsed = billing?.trialUsed === true || restart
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
        submit: { message: restart ? CHECKOUT_RESTART_SUBMIT_MESSAGE : CHECKOUT_SUBMIT_MESSAGE },
      },
      metadata: {
        organizationId,
        organization_id: organizationId,
        userId: user.uid,
        planKey,
        purchaseEmail,
      },
      subscription_data: {
        metadata: {
          organizationId,
          organization_id: organizationId,
          userId: user.uid,
          planKey,
        },
        ...(trialUsed
          ? {}
          : {
              trial_period_days: TRIAL_DAYS,
              trial_settings: { end_behavior: { missing_payment_method: requiresCard ? ('cancel' as const) : ('pause' as const) } },
            }),
      },
      // Both pages confirm the payment by this id (`verify-session`), beside the message Stripe sends the server.
      success_url: `${baseUrl}${restart ? '/dashboard/settings/billing' : '/setup/success'}?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: restart ? `${baseUrl}/dashboard/settings/billing` : `${baseUrl}/setup?cancelled=1`,
      integration_identifier: checkoutIntegrationIdentifier(organizationId, planKey),
    }
    const pageRequest = stripeRequestKey('page', checkout)
    checkout.metadata = { ...checkout.metadata, request: pageRequest }
    // The first time too: Back on the payment page, another plan, and the page before it could still be paid as well.
    const way = await clearWayToStartAgain(stripe, customerId, pageRequest)
    // The page after the payment lets in what is paid for (or still being paid); one that is behind is put right at Stripe.
    const paidFor = way.state === 'justPaid' || (way.state === 'running' && ['active', 'trialing', 'incomplete'].includes(way.status))
    if (!restart && paidFor && way.page) {
      // Paid already: the page that follows that payment opens the company, and nothing is paid a second time.
      return Response.json({ url: `${baseUrl}/setup/success?session_id=${way.page}` })
    }
    if (way.state === 'justPaid') {
      return jsonError(
        'This subscription has just been paid for on another payment page. The app opens again by itself, usually within a minute. Please do not pay again.',
        409
      )
    }
    if (way.state === 'running') {
      await catchUp(way.subscriptionId)
      return openPortal(customerId)
    }
    if (way.state === 'open') return Response.json({ url: way.url })
    // One page after the last one: Stripe refuses a second, different one asked for at the same moment.
    const idempotencyKey = `${restart ? 'start-again' : 'checkout'}-${organizationId}-${customerId}-${way.after}-${bucket}`
    const session = await stripe.checkout.sessions.create(checkout, { idempotencyKey })

    if (!session.url) {
      return jsonError('Stripe did not return a checkout URL', 500)
    }

    return Response.json({ url: session.url })
  } catch (error) {
    console.error('[stripe/create-checkout-session]', error)
    if (restart) {
      return jsonError(
        `The payment page could not be opened just now, and no new payment was started. Please try again in a minute. If it happens again, email ${SUPPORT_EMAIL}.`,
        503
      )
    }
    return jsonError(clientSafeMessage(error, 'Failed to create checkout session'), 500)
  }
}

import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { NextRequest } from 'next/server'
import { POST } from '../../app/api/stripe/webhook/route'
import { getStripe } from './stripe'
import { billingFromSubscription, firestoreValue, subscriptionMirrorFromBilling, withBillingAccessFields } from './writeOrgBilling'

/**
 * A late Stripe message must not bring an erased company back (rulebook §20). The real webhook route runs here; only
 * Google and Stripe answer from this file. The stand-in Firestore does what the emulator was seen to do: a PATCH of a
 * missing document creates it, and with `currentDocument.exists=true` it answers 404 "no document to update".
 */
const DOCS = 'https://firestore.googleapis.com/v1/projects/demo-project/databases/(default)/documents/'
const SECRET = 'whsec_test'
const ENV = ['FIREBASE_SERVICE_ACCOUNT_JSON', 'NEXT_PUBLIC_FIREBASE_PROJECT_ID', 'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'STRIPE_MODE', 'FIRESTORE_EMULATOR_HOST']
const previousEnv = Object.fromEntries(ENV.map((name) => [name, process.env[name]]))
const previousFetch = globalThis.fetch
const previousWarn = console.warn
const previousError = console.error

const docs = new Map<string, Record<string, unknown>>()
let missingAnswer: { status: number; message: string } = { status: 404, message: '' }
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const subscription = (organizationId: string, status = 'canceled') => ({
  id: 'sub_1',
  object: 'subscription',
  status,
  customer: 'cus_1',
  cancel_at_period_end: true,
  canceled_at: 1_798_000_000,
  trial_start: null,
  trial_end: null,
  metadata: { organizationId },
  items: { data: [{ current_period_end: 1_800_000_000, price: { id: 'price_1', recurring: { interval: 'year' } } }] },
})

before(() => {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({
    client_email: 'billing-test@demo-project.iam.gserviceaccount.com',
    private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    project_id: 'demo-project',
  })
  process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID = 'demo-project'
  process.env.STRIPE_SECRET_KEY = 'sk_test_dummy'
  process.env.STRIPE_WEBHOOK_SECRET = SECRET
  delete process.env.STRIPE_MODE
  delete process.env.FIRESTORE_EMULATOR_HOST
  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    if (url.hostname === 'oauth2.googleapis.com') return json(200, { access_token: 'ya29.test' })
    if (!url.href.startsWith(DOCS)) throw new Error(`unexpected request: ${url.href}`)
    const path = decodeURIComponent(url.href.slice(DOCS.length).split('?')[0])
    const method = init?.method || 'GET'
    const fields = init?.body ? (JSON.parse(String(init.body)) as { fields: Record<string, unknown> }).fields : {}
    if (method === 'POST') {
      docs.set(`${path}/${url.searchParams.get('documentId')}`, fields)
      return json(200, {})
    }
    if (method === 'DELETE') {
      docs.delete(path)
      return json(200, {})
    }
    const held = docs.get(path)
    if (method === 'GET') return held ? json(200, { fields: held }) : json(404, {})
    if (!held && url.searchParams.get('currentDocument.exists') === 'true') return json(missingAnswer.status, { error: { message: missingAnswer.message } })
    docs.set(path, { ...held, ...fields })
    return json(200, {})
  }
})

after(() => {
  globalThis.fetch = previousFetch
  console.warn = previousWarn
  console.error = previousError
  for (const name of ENV) {
    if (previousEnv[name] === undefined) delete process.env[name]
    else process.env[name] = previousEnv[name]
  }
})

async function deliver(type: string, object: Record<string, unknown>, sub: ReturnType<typeof subscription>) {
  const stripe = getStripe()
  stripe.subscriptions.retrieve = (async () => sub) as unknown as typeof stripe.subscriptions.retrieve
  const payload = JSON.stringify({ id: `evt_${type}`, object: 'event', type, data: { object } })
  const signature = stripe.webhooks.generateTestHeaderString({ payload, secret: SECRET })
  const lines: string[] = []
  console.warn = (...args: unknown[]) => void lines.push(args.map(String).join(' '))
  console.error = (...args: unknown[]) => void lines.push(args.map(String).join(' '))
  const response = await POST(new NextRequest('https://example.test/api/stripe/webhook', { method: 'POST', body: payload, headers: { 'stripe-signature': signature } }))
  return { status: response.status, lines }
}

const MISSING = [
  { status: 404, message: 'No document to update: projects/demo-project/databases/(default)/documents/organizations/GONE' },
  { status: 404, message: 'no entity to update: app: "dev~demo-project"' },
]

test('a late message about an erased company creates nothing, answers 200 and is only logged', async () => {
  for (const answer of MISSING) {
    for (const [type, object] of [
      ['customer.subscription.deleted', { id: 'sub_1' }],
      ['customer.subscription.updated', { id: 'sub_1' }],
      ['invoice.paid', { subscription: 'sub_1' }],
      ['invoice.payment_failed', { subscription: 'sub_1', customer: 'cus_1' }],
    ] as const) {
      docs.clear()
      missingAnswer = answer
      const out = await deliver(type, object, subscription('GONE'))
      assert.equal(out.status, 200, type)
      // Only the note that this message was handled, so Stripe does not send it again.
      assert.deepEqual([...docs.keys()], [`stripeEvents/evt_${type}`], type)
      assert.ok(out.lines.some((line) => line.includes('organisation is not there')), type)
    }
  }
})

test('a company that is there gets exactly the billing it got before, and nothing else of it changes', async () => {
  docs.clear()
  const org = { name: { stringValue: 'Alpha Ltd' }, creatorUserId: { stringValue: 'U1' } }
  docs.set('organizations/ALPHA', { ...org })
  const sub = subscription('ALPHA', 'active')
  assert.equal((await deliver('customer.subscription.updated', { id: 'sub_1' }, sub)).status, 200)
  const stored = docs.get('organizations/ALPHA') as Record<string, unknown>
  assert.deepEqual(Object.keys(stored).sort(), ['billing', 'creatorUserId', 'name', 'subscription', 'updatedAt'])
  assert.deepEqual({ name: stored.name, creatorUserId: stored.creatorUserId }, org)
  const expected = withBillingAccessFields(
    billingFromSubscription(sub as unknown as Parameters<typeof billingFromSubscription>[0], { lastStripeEventId: 'evt_customer.subscription.updated', trialUsed: false })
  )
  const withoutClock = (value: unknown) => JSON.parse(JSON.stringify(value), (key, inner) => (key === 'updatedAt' || key === 'activatedAt' ? undefined : inner))
  assert.deepEqual(withoutClock(stored.billing), withoutClock(firestoreValue(expected)))
  assert.deepEqual(withoutClock(stored.subscription), withoutClock(firestoreValue(subscriptionMirrorFromBilling(expected))))
})

test('any other failure still answers 500 so that Stripe sends the message again', async () => {
  for (const answer of [{ status: 503, message: 'unavailable' }, { status: 404, message: 'The database (default) does not exist' }]) {
    docs.clear()
    missingAnswer = answer
    assert.equal((await deliver('invoice.paid', { subscription: 'sub_1' }, subscription('GONE'))).status, 500)
    assert.equal(docs.size, 0)
  }
})

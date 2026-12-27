import { after, before, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { NextRequest } from 'next/server'
import { POST } from '../../app/api/stripe/create-checkout-session/route'
import { STRIPE_LOOKUP_ANNUAL, STRIPE_LOOKUP_MONTHLY } from './plans'
import { getStripe } from './stripe'
import { checkoutIntegrationIdentifier, stripeRequestKey } from './requestKey'

/**
 * A founder presses Back on the payment page and pays again within the quarter of an hour. The real route runs here;
 * Stripe is a stand-in that treats a repeated key as Stripe documents it: the first answer again for the same
 * contents, an error for other contents.
 */
const ORG = '3f9d5b10-3333-4333-8333-d0d0d0d0d0d0'
const OTHER = '4f9d5b10-3333-4333-8333-d0d0d0d0d0d0'
const ENV = ['NEXT_PUBLIC_FIREBASE_PROJECT_ID', 'NEXT_PUBLIC_FIREBASE_API_KEY', 'STRIPE_SECRET_KEY', 'STRIPE_MODE', 'FIRESTORE_EMULATOR_HOST']
const previousEnv = Object.fromEntries(ENV.map((name) => [name, process.env[name]]))
const previousFetch = globalThis.fetch
const previousNow = Date.now
const previousError = console.error
let now = 1_798_372_800_000
let organizationName = 'New company'

type Asked = { key: string; contents: Record<string, unknown>; answer: Record<string, unknown> }
let asked: Asked[] = []

function answerOnce(kind: string) {
  return async (contents: Record<string, unknown>, options: { idempotencyKey: string }) => {
    const before = asked.find((row) => row.key === options.idempotencyKey)
    if (before) {
      if (JSON.stringify(before.contents) === JSON.stringify(contents)) return before.answer
      throw new Error('Keys for idempotent requests can only be used with the same parameters they were first used with.')
    }
    const id = `${kind}_${asked.length + 1}`
    const answer = { id, url: `https://checkout.stripe.test/${id}` }
    asked.push({ key: options.idempotencyKey, contents, answer })
    return answer
  }
}

before(() => {
  Object.assign(process.env, {
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: 'demo-project',
    NEXT_PUBLIC_FIREBASE_API_KEY: 'demo-api-key',
    STRIPE_SECRET_KEY: 'sk_test_dummy',
  })
  delete process.env.STRIPE_MODE
  delete process.env.FIRESTORE_EMULATOR_HOST
  Date.now = () => now
  const stripe = getStripe()
  Object.assign(stripe.prices, {
    list: async () => ({ data: [STRIPE_LOOKUP_MONTHLY, STRIPE_LOOKUP_ANNUAL].map((lookup_key) => ({ id: `price_${lookup_key}`, lookup_key, unit_amount: 1, currency: 'gbp' })) }),
  })
  Object.assign(stripe.customers, { create: answerOnce('cus') })
  Object.assign(stripe.checkout.sessions, { create: answerOnce('cs') })
  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
    if (url.includes('accounts:lookup')) return json(200, { users: [{ localId: 'uid-ann', email: 'ann@test.com' }] })
    if (init?.method === 'PATCH') return json(200, {})
    if (url.includes('/organizations/')) {
      return json(200, {
        fields: {
          name: { stringValue: organizationName },
          creatorUserId: { stringValue: 'uid-ann' },
          members: { mapValue: { fields: { 'uid-ann': { stringValue: 'admin' } } } },
          billing: { mapValue: { fields: { status: { stringValue: 'pending' } } } },
        },
      })
    }
    return json(404, {})
  }
})

after(() => {
  globalThis.fetch = previousFetch
  Date.now = previousNow
  console.error = previousError
  for (const name of ENV) {
    if (previousEnv[name] === undefined) delete process.env[name]
    else process.env[name] = previousEnv[name]
  }
})

beforeEach(() => {
  asked = []
  organizationName = 'New company'
  // A new quarter of an hour, and none of the limit on tries used up.
  now += 60 * 60 * 1000
})

async function pay(planKey: string, organizationId = ORG) {
  const errors: string[] = []
  console.error = (...args: unknown[]) => void errors.push(args.map(String).join(' '))
  const response = await POST(
    new NextRequest('https://example.test/api/stripe/create-checkout-session', {
      method: 'POST',
      headers: { Authorization: 'Bearer token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ planKey, organizationId, userId: 'uid-ann', email: 'ann@test.com' }),
    })
  )
  console.error = previousError
  const body = (await response.json()) as { url?: string; error?: string }
  assert.equal(response.status, 200, `${body.error} ${errors.join('\n')}`)
  return body.url
}
const checkouts = () => asked.filter((row) => row.key.startsWith('checkout-'))

test('Back and pay again: the same payment page, not an error', async () => {
  const first = await pay('month')
  now += 5 * 60 * 1000
  assert.equal(await pay('month'), first)
  assert.equal(checkouts().length, 1)
})

test('another plan is another request, and going back to the first plan is the first one again', async () => {
  const month = await pay('month')
  const year = await pay('year')
  assert.notEqual(year, month)
  assert.equal(await pay('month'), month)
  const [one, two] = checkouts()
  assert.notEqual(one.key, two.key)
  assert.notEqual(one.contents.integration_identifier, two.contents.integration_identifier)
})

test('a company given another name before the second try can still pay', async () => {
  await pay('month')
  organizationName = 'New company Ltd'
  assert.ok(await pay('month'))
})

test('the letters are fixed for a company and plan, in the form used so far', () => {
  const letters = checkoutIntegrationIdentifier(ORG, 'month')
  assert.match(letters, /^projectplanner_checkout_[a-z]{8}$/)
  assert.equal(checkoutIntegrationIdentifier(ORG, 'month'), letters)
  assert.notEqual(checkoutIntegrationIdentifier(ORG, 'year'), letters)
  assert.notEqual(checkoutIntegrationIdentifier(OTHER, 'month'), letters)
})

test('a request key is the same for the same contents only, and short enough for Stripe', () => {
  const key = stripeRequestKey(`checkout-${ORG}-month-1998192`, { price: 'a' })
  assert.equal(stripeRequestKey(`checkout-${ORG}-month-1998192`, { price: 'a' }), key)
  assert.notEqual(stripeRequestKey(`checkout-${ORG}-month-1998192`, { price: 'b' }), key)
  assert.ok(key.length <= 255)
})

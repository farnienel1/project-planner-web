import { after, before, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { NextRequest } from 'next/server'
import { POST as openPortal } from '../../app/api/stripe/create-portal-session/route'
import { POST as startCheckout } from '../../app/api/stripe/create-checkout-session/route'
import { STRIPE_LOOKUP_ANNUAL, STRIPE_LOOKUP_MONTHLY } from './plans'
import { getStripe } from './stripe'

/**
 * The real billing routes with a stand-in for Stripe. What the older `subscription` map names is
 * used only when Stripe says it is this company's.
 */
const MINE = '3f9d5b10-3333-4333-8333-d0d0d0d0d0d0'
const EMPLOYER = '4f9d5b10-3333-4333-8333-d0d0d0d0d0d0'
const ENV = ['NEXT_PUBLIC_FIREBASE_PROJECT_ID', 'NEXT_PUBLIC_FIREBASE_API_KEY', 'STRIPE_SECRET_KEY', 'STRIPE_MODE', 'FIRESTORE_EMULATOR_HOST']
const previousEnv = Object.fromEntries(ENV.map((name) => [name, process.env[name]]))
const previousFetch = globalThis.fetch
const previousNow = Date.now
const previousError = console.error
let now = 1_798_372_800_000

type Customer = { id: string; deleted?: true; metadata?: Record<string, string> }
const customers: Record<string, Customer> = {
  cus_employer: { id: 'cus_employer', metadata: { organization_id: EMPLOYER, organizationId: EMPLOYER } },
  cus_mine: { id: 'cus_mine', metadata: { organization_id: MINE, organizationId: MINE } },
  cus_mine_older: { id: 'cus_mine_older', metadata: { organization_id: MINE } },
  cus_mine_summer: { id: 'cus_mine_summer', metadata: {} },
  cus_unlabelled: { id: 'cus_unlabelled', metadata: {} },
  cus_deleted: { id: 'cus_deleted', deleted: true },
}
/** What Stripe holds; until September the subscription alone was labelled with its company. */
const subscriptions: Record<string, { customer: string; metadata: Record<string, string> }> = {
  sub_employer: { customer: 'cus_employer', metadata: { organizationId: EMPLOYER } },
  sub_mine: { customer: 'cus_mine', metadata: { organizationId: MINE } },
  sub_mine_summer: { customer: 'cus_mine_summer', metadata: { organizationId: MINE } },
  sub_employer_summer: { customer: 'cus_unlabelled', metadata: { organizationId: EMPLOYER } },
  sub_unlabelled: { customer: 'cus_unlabelled', metadata: {} },
}
let stripeAnswers = true
/** The subscriptions Stripe lists for their customer. */
let listed: string[] = []
/** The older `subscription` map and the server's `billing` of the company that is asked for. */
let stored: { subscription?: Record<string, string>; billing?: Record<string, string> } = {}
let retrieved: string[] = []
let portals: string[] = []
let checkouts: string[] = []
let made: Customer[] = []

const map = (values: Record<string, string>) => ({
  mapValue: { fields: Object.fromEntries(Object.entries(values).map(([key, stringValue]) => [key, { stringValue }])) },
})

before(() => {
  Object.assign(process.env, {
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: 'demo-project',
    NEXT_PUBLIC_FIREBASE_API_KEY: 'demo-api-key',
    STRIPE_SECRET_KEY: 'sk_test_dummy',
  })
  delete process.env.STRIPE_MODE
  delete process.env.FIRESTORE_EMULATOR_HOST
  Date.now = () => now
  console.error = () => undefined
  const stripe = getStripe()
  Object.assign(stripe.prices, {
    list: async () => ({ data: [STRIPE_LOOKUP_MONTHLY, STRIPE_LOOKUP_ANNUAL].map((lookup_key) => ({ id: `price_${lookup_key}`, lookup_key, unit_amount: 1, currency: 'gbp' })) }),
  })
  Object.assign(stripe.customers, {
    retrieve: async (id: string) => {
      retrieved.push(id)
      if (!stripeAnswers) throw new Error('No answer from Stripe')
      if (customers[id]) return customers[id]
      throw Object.assign(new Error('No such customer'), { code: 'resource_missing' })
    },
    create: async (contents: { metadata: Record<string, string> }) => {
      made.push({ id: 'cus_new', metadata: contents.metadata })
      return { id: 'cus_new' }
    },
  })
  Object.assign(stripe.subscriptions, {
    list: async ({ customer }: { customer: string }) => ({
      data: listed.filter((id) => subscriptions[id].customer === customer).map((id) => ({ id, status: 'active', ...subscriptions[id] })),
    }),
    retrieve: async (id: string) => {
      if (!stripeAnswers) throw new Error('No answer from Stripe')
      if (subscriptions[id]) return { id, status: 'active', ...subscriptions[id] }
      throw Object.assign(new Error('No such subscription'), { code: 'resource_missing' })
    },
  })
  Object.assign(stripe.billingPortal.sessions, {
    create: async ({ customer }: { customer: string }) => {
      portals.push(customer)
      return { url: `https://billing.stripe.test/${customer}` }
    },
  })
  Object.assign(stripe.checkout.sessions, {
    list: async () => ({ data: [] }),
    create: async ({ customer }: { customer: string }) => {
      checkouts.push(customer)
      return { id: 'cs_1', url: `https://checkout.stripe.test/${customer}` }
    },
  })
  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
    if (url.includes('accounts:lookup')) return json(200, { users: [{ localId: 'uid-ann', email: 'ann@test.com' }] })
    if (init?.method === 'PATCH') return json(200, {})
    if (url.includes('/organizations/')) {
      return json(200, {
        fields: {
          name: { stringValue: 'My own company' },
          creatorUserId: { stringValue: 'uid-ann' },
          members: map({ 'uid-ann': 'admin' }),
          ...(stored.subscription ? { subscription: map(stored.subscription) } : {}),
          ...(stored.billing ? { billing: map(stored.billing) } : {}),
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
  ;[retrieved, portals, checkouts, made] = [[], [], [], []]
  stripeAnswers = true
  listed = []
  stored = {}
  // None of the limit on tries used up.
  now += 60 * 60 * 1000
})

const ask = (route: (request: NextRequest) => Promise<Response>, path: string, extra = {}) =>
  route(
    new NextRequest(`https://example.test/api/stripe/${path}`, {
      method: 'POST',
      headers: { Authorization: 'Bearer token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ planKey: 'month', organizationId: MINE, userId: 'uid-ann', email: 'ann@test.com', ...extra }),
    })
  )
const portal = () => ask(openPortal, 'create-portal-session')
const checkout = () => ask(startCheckout, 'create-checkout-session')

test("the billing page of another company's customer does not open", async () => {
  for (const stripeCustomerId of ['cus_employer', 'cus_unlabelled', 'cus_deleted', 'cus_nobody']) {
    // Beside it: none, theirs, one without a label, and one of the person's own company.
    for (const stripeSubscriptionId of ['', ...Object.keys(subscriptions), 'sub_nobody']) {
      now += 60 * 60 * 1000
      stored = { subscription: { status: 'active', stripeCustomerId, stripeSubscriptionId } }
      const response = await portal()
      assert.equal(response.status, 400, `${stripeCustomerId} ${stripeSubscriptionId}`)
      assert.match(((await response.json()) as { error: string }).error, /does not have a Stripe customer yet/)
      assert.equal((await checkout()).status, 200)
    }
  }
  assert.deepEqual([portals, [...new Set(checkouts)]], [[], ['cus_new']])
})

test("a payment page is never opened for another company's customer, nor its billing page from there", async () => {
  stored = { subscription: { status: 'active', stripeCustomerId: 'cus_employer', stripeSubscriptionId: 'sub_employer' } }
  const response = await checkout()
  assert.equal(response.status, 200)
  assert.deepEqual([portals, checkouts], [[], ['cus_new']])
  assert.equal(made[0].metadata?.organizationId, MINE)
})

test('a subscription named without its customer opens nothing', async () => {
  stored = { subscription: { status: 'active', stripeSubscriptionId: 'sub_employer' } }
  assert.equal((await portal()).status, 400)
  assert.equal((await checkout()).status, 200)
  assert.deepEqual([portals, checkouts, retrieved], [[], ['cus_new'], []])
})

test("a company's own customer on the older map still works", async () => {
  for (const stripeCustomerId of ['cus_mine', 'cus_mine_older']) {
    now += 60 * 60 * 1000
    stored = { subscription: { status: 'pending', stripeCustomerId } }
    assert.equal((await portal()).status, 200)
    assert.equal((await checkout()).status, 200)
  }
  assert.deepEqual([portals, checkouts, made], [['cus_mine', 'cus_mine_older'], ['cus_mine', 'cus_mine_older'], []])
})

test('a company that paid before customers were labelled opens its billing page and never pays twice', async () => {
  listed = ['sub_mine_summer']
  stored = { subscription: { status: 'active', stripeCustomerId: 'cus_mine_summer', stripeSubscriptionId: 'sub_mine_summer' } }
  assert.equal((await portal()).status, 200)
  assert.equal(((await (await checkout()).json()) as { portal?: boolean }).portal, true)
  assert.deepEqual([portals, checkouts, made], [['cus_mine_summer', 'cus_mine_summer'], [], []])
})

test("another company's subscription beside the company's own customer is left out", async () => {
  stored = { subscription: { status: 'active', stripeCustomerId: 'cus_mine', stripeSubscriptionId: 'sub_employer' } }
  assert.equal((await checkout()).status, 200)
  assert.deepEqual([portals, checkouts], [[], ['cus_mine']])
})

test("the server's own record is used as it is, and Stripe is not asked whose customer it is", async () => {
  listed = ['sub_unlabelled']
  stored = {
    billing: { status: 'active', stripeCustomerId: 'cus_unlabelled', stripeSubscriptionId: 'sub_unlabelled' },
    subscription: { status: 'active', stripeCustomerId: 'cus_employer' },
  }
  assert.equal((await portal()).status, 200)
  assert.equal((await checkout()).status, 200)
  assert.deepEqual([portals, checkouts, retrieved], [['cus_unlabelled', 'cus_unlabelled'], [], []])
})

test('before the first message of Stripe the customer of the first payment page is used again', async () => {
  // `billing` is there from the first day, and names nobody until Stripe writes. Another try made a second customer.
  stored = { billing: { status: 'pending' }, subscription: { status: 'pending', stripeCustomerId: 'cus_mine' } }
  assert.equal((await checkout()).status, 200)
  assert.deepEqual([checkouts, made], [['cus_mine'], []])
  // Never somebody else's, and no answer is not a no.
  stored = { billing: { status: 'pending' }, subscription: { status: 'pending', stripeCustomerId: 'cus_employer' } }
  assert.equal((await checkout()).status, 200)
  assert.deepEqual([checkouts, made.length], [['cus_mine', 'cus_new'], 1])
  stripeAnswers = false
  stored = { billing: { status: 'pending' }, subscription: { status: 'pending', stripeCustomerId: 'cus_mine' } }
  assert.equal((await checkout()).status, 500)
  assert.equal(made.length, 1)
})

test('no answer from Stripe is not a no: nothing opens and no second customer is made', async () => {
  stripeAnswers = false
  stored = { subscription: { status: 'pending', stripeCustomerId: 'cus_mine' } }
  assert.equal((await portal()).status, 500)
  assert.equal((await checkout()).status, 500)
  assert.deepEqual([portals, checkouts, made], [[], [], []])
})

test('starting again never reaches another company, and without an answer nothing was started', async () => {
  const again = () => ask(startCheckout, 'create-checkout-session', { restart: true })
  stripeAnswers = false
  stored = { subscription: { status: 'canceled', stripeCustomerId: 'cus_mine', stripeSubscriptionId: 'sub_mine' } }
  const answer = await again()
  assert.equal(answer.status, 503)
  assert.match(((await answer.json()) as { error: string }).error, /no new payment was started/)
  stripeAnswers = true
  stored = { subscription: { status: 'canceled', stripeCustomerId: 'cus_employer', stripeSubscriptionId: 'sub_employer' } }
  await again()
  stored = { subscription: { status: 'canceled', stripeSubscriptionId: 'sub_employer' } }
  await again()
  assert.deepEqual([portals, checkouts], [[], ['cus_new', 'cus_new']])
})

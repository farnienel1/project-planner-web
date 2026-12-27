import { after, before, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { NextRequest } from 'next/server'
import Stripe from 'stripe'
import { POST } from '../../app/api/stripe/create-checkout-session/route'
import { restFieldsToPlain } from '../owner/firestoreRest'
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
const ENV = ['FIREBASE_SERVICE_ACCOUNT_JSON', 'NEXT_PUBLIC_FIREBASE_PROJECT_ID', 'NEXT_PUBLIC_FIREBASE_API_KEY', 'STRIPE_SECRET_KEY', 'STRIPE_MODE', 'FIRESTORE_EMULATOR_HOST']
const previousEnv = Object.fromEntries(ENV.map((name) => [name, process.env[name]]))
const previousFetch = globalThis.fetch
const previousNow = Date.now
const previousError = console.error
let now = 1_798_372_800_000
let organizationName = 'New company'
let billing: Record<string, string> = { status: 'pending' }
let deletion: string | null = null
/** The subscription our copy names, as Stripe has it; null = Stripe has nothing with that id. */
let subscriptionAtStripe: string | null = null
/** Every subscription of the customer, beside that one (`sub_0`, `sub_1` …). */
let othersAtStripe: string[] = []
/** The company Stripe names on a subscription. */
let companyAtStripe = ORG
/** Billing saved by the server, as `organizations/…: status sub_…`. */
let saved: string[] = []
let googleAnswers = true
let customerAtStripe: 'there' | 'deleted' | 'unknown' = 'there'
type Page = { id: string; url: string | null; status: 'open' | 'complete' | 'expired'; customer: unknown; subscription?: string; metadata: Record<string, string> }
let pages: Page[] = []
/** Runs once, just before Stripe is asked to close a payment page. */
let beforeClosing: ((page: Page) => void) | null = null
/** What Stripe answers to these calls instead of an answer. */
let failing: string[] = []
const refusal = (message: string, code?: string) => new Stripe.errors.StripeInvalidRequestError({ message, code, type: 'invalid_request_error' })
const answering = (call: string) => {
  if (failing.includes(call)) throw new Stripe.errors.StripeConnectionError({ message: 'An error occurred with our connection to Stripe.', type: 'api_error' })
}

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
    asked.push({ key: options.idempotencyKey, contents: structuredClone(contents), answer })
    // The newest first, as Stripe lists them.
    if (kind === 'cs') pages.unshift({ ...answer, status: 'open', customer: contents.customer, metadata: contents.metadata as Record<string, string> })
    return answer
  }
}

before(() => {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  Object.assign(process.env, {
    FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({
      client_email: 'billing-test@demo-project.iam.gserviceaccount.com',
      private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
      project_id: 'demo-project',
    }),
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
  Object.assign(stripe.customers, {
    create: answerOnce('cus'),
    retrieve: async (id: string) => {
      answering('customers.retrieve')
      if (customerAtStripe === 'unknown') throw refusal('No such customer', 'resource_missing')
      return customerAtStripe === 'deleted' ? { id, deleted: true } : { id }
    },
  })
  Object.assign(stripe.subscriptions, {
    retrieve: async (id: string) => {
      answering('subscriptions.retrieve')
      const status = id === 'sub_old' ? subscriptionAtStripe : othersAtStripe[Number(id.slice(4))]
      if (!status) throw refusal('No such subscription', 'resource_missing')
      const items = { data: [{ current_period_end: 1_800_000_000, price: { id: 'price_1', recurring: { interval: 'month' } } }] }
      return { id, status, customer: 'cus_old', metadata: { organizationId: companyAtStripe }, items }
    },
    list: async (query: { customer: string; status: string }) => {
      answering('subscriptions.list')
      assert.equal(query.status, 'all', 'without it Stripe leaves out what has ended and says nothing of the rest')
      const all = othersAtStripe.map((status, at) => ({ id: `sub_${at}`, status }))
      if (subscriptionAtStripe) all.push({ id: 'sub_old', status: subscriptionAtStripe })
      return { data: query.customer === 'cus_old' ? all : [] }
    },
  })
  Object.assign(stripe.billingPortal.sessions, { create: async () => ({ url: 'https://portal.stripe.test/p' }) })
  Object.assign(stripe.checkout.sessions, {
    create: answerOnce('cs'),
    list: async (query: { customer: string }) => {
      answering('checkout.sessions.list')
      return { data: pages.filter((page) => page.customer === query.customer).map((page) => ({ ...page, url: page.status === 'open' ? page.url : null })) }
    },
    expire: async (id: string) => {
      answering('checkout.sessions.expire')
      const page = pages.find((row) => row.id === id)!
      const run = beforeClosing
      beforeClosing = null
      run?.(page)
      if (page.status !== 'open') throw refusal('Only Checkout Sessions with a status in ["open"] can be expired.')
      page.status = 'expired'
      return page
    },
    retrieve: async (id: string) => pages.find((row) => row.id === id),
  })
  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
    if (url.includes('accounts:lookup')) return json(200, { users: [{ localId: 'uid-ann', email: 'ann@test.com' }] })
    if (url.includes('oauth2.googleapis.com')) return googleAnswers ? json(200, { access_token: 'ya29.test' }) : json(503, {})
    if (url.endsWith(':commit')) {
      const { update } = (JSON.parse(String(init?.body)) as { writes: { update: { name: string; fields: Record<string, unknown> } }[] }).writes[0]
      const { billing } = restFieldsToPlain(update.fields) as { billing: { status: string; stripeSubscriptionId: string; accessOpen: boolean } }
      saved.push(`${update.name.split('/documents/')[1]}: ${billing.status} ${billing.stripeSubscriptionId} ${billing.accessOpen ? 'open' : 'closed'}`)
      return json(200, {})
    }
    if (init?.method === 'PATCH') return json(200, {})
    if (url.includes('/organizations/')) {
      return json(200, {
        updateTime: '2026-12-27T10:00:00.000000Z',
        fields: {
          name: { stringValue: organizationName },
          creatorUserId: { stringValue: 'uid-ann' },
          members: { mapValue: { fields: { 'uid-ann': { stringValue: 'admin' } } } },
          billing: { mapValue: { fields: Object.fromEntries(Object.entries(billing).map(([name, value]) => [name, { stringValue: value }])) } },
          ...(deletion ? { deletion: { mapValue: { fields: { status: { stringValue: deletion } } } } } : {}),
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
  billing = { status: 'pending' }
  deletion = null
  subscriptionAtStripe = null
  othersAtStripe = []
  companyAtStripe = ORG
  saved = []
  googleAnswers = true
  customerAtStripe = 'there'
  pages = []
  beforeClosing = null
  failing = []
  // A new quarter of an hour, and none of the limit on tries used up.
  now += 60 * 60 * 1000
})

const HAS_ENDED = { status: 'canceled', stripeCustomerId: 'cus_old', stripeSubscriptionId: 'sub_old' }

let visitors = 0
/** Settings → Billing → Start subscription. Each try from another address: the limit on tries is another rule. */
async function startAgain(planKey = 'month') {
  visitors += 1
  console.error = () => undefined
  const response = await POST(
    new NextRequest('https://example.test/api/stripe/create-checkout-session', {
      method: 'POST',
      headers: { Authorization: 'Bearer token', 'Content-Type': 'application/json', 'x-forwarded-for': `10.0.${visitors >> 8}.${visitors & 255}` },
      body: JSON.stringify({ planKey, organizationId: ORG, userId: 'uid-ann', email: 'ann@test.com', restart: true }),
    })
  )
  console.error = previousError
  return { status: response.status, body: (await response.json()) as { url?: string; portal?: boolean; error?: string } }
}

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

test('Back, then the other plan: the page before it is closed, so only one can ever be paid', async () => {
  const month = await pay('month')
  const year = await pay('year')
  assert.notEqual(year, month)
  assert.deepEqual(open(), [year])
  const [one, two] = checkouts()
  assert.notEqual(one.key, two.key)
  assert.notEqual(one.contents.integration_identifier, two.contents.integration_identifier)
  const monthAgain = await pay('month')
  assert.notEqual(monthAgain, month, 'not the closed page')
  assert.deepEqual(open(), [monthAgain])
})

test('a first sign-up already paid for, and Start trial again: the page after that payment, and no second subscription', async () => {
  // Paid, and the page after it could not confirm the payment: our copy still says pending.
  await pay('month')
  const paid = pages[0]
  Object.assign(paid, { status: 'complete', url: null, subscription: 'sub_0', customer: 'cus_old' })
  billing = { status: 'pending', stripeCustomerId: 'cus_old' }
  othersAtStripe = ['trialing']
  for (const plan of ['month', 'year']) assert.match(String(await pay(plan)), new RegExp(`/setup/success\\?session_id=${paid.id}$`))
  assert.equal(checkouts().length, 1)

  // Our copy knows of it already: the same page, and not Stripe's own.
  billing = { status: 'trialing', stripeCustomerId: 'cus_old', stripeSubscriptionId: 'sub_0' }
  assert.match(String(await pay('month')), new RegExp(`/setup/success\\?session_id=${paid.id}$`))
  billing = { status: 'pending', stripeCustomerId: 'cus_old' }

  // Paid in the other tab at the moment this one closes it.
  othersAtStripe = []
  pages = []
  await pay('month')
  const other = pages[0]
  beforeClosing = (page) => Object.assign(page, { status: 'complete' })
  assert.match(String(await pay('year')), new RegExp(`/setup/success\\?session_id=${other.id}$`))
  assert.deepEqual(open(), [])
})

test('a first sign-up paid for that is behind or paused by now goes to Stripe, not to a page that refuses it for good', async () => {
  await pay('month')
  Object.assign(pages[0], { status: 'complete', url: null, subscription: 'sub_0', customer: 'cus_old' })
  billing = { status: 'pending', stripeCustomerId: 'cus_old' }
  for (const status of ['past_due', 'unpaid', 'paused']) {
    othersAtStripe = [status]
    assert.equal(await pay('month'), 'https://portal.stripe.test/p', status)
  }
  assert.equal(checkouts().length, 1)
})

test('a company given another name before the second try can still pay', async () => {
  await pay('month')
  organizationName = 'New company Ltd'
  assert.ok(await pay('month'))
})

test('a company whose subscription has ended starts a new one, with no second free trial, and comes back to Billing', async () => {
  for (const status of ['canceled', 'incomplete_expired']) {
    asked = []
    pages = []
    billing = { status, stripeCustomerId: 'cus_old', stripeSubscriptionId: 'sub_old' }
    subscriptionAtStripe = status
    const answer = await startAgain('year')
    assert.equal(answer.status, 200, answer.body.error)
    assert.equal(asked.length, 1, 'the customer it has is kept')
    const contents = asked[0].contents as { customer: string; success_url: string; cancel_url: string; subscription_data: Record<string, unknown>; custom_text: { submit: { message: string } } }
    assert.equal(contents.customer, 'cus_old')
    assert.deepEqual(Object.keys(contents.subscription_data), ['metadata'], 'neither a trial nor what happens at the end of one')
    assert.doesNotMatch(contents.custom_text.submit.message, /trial/i)
    assert.match(contents.success_url, /\/dashboard\/settings\/billing\?session_id=\{CHECKOUT_SESSION_ID\}$/)
    assert.match(contents.cancel_url, /\/dashboard\/settings\/billing$/)
  }
})

test('starting again never makes a second subscription beside one that Stripe still holds', async () => {
  // Ours says ended, Stripe says otherwise.
  billing = { status: 'canceled', stripeCustomerId: 'cus_old', stripeSubscriptionId: 'sub_old' }
  for (const status of ['active', 'trialing', 'past_due', 'unpaid', 'paused', 'incomplete']) {
    subscriptionAtStripe = status
    const answer = await startAgain()
    assert.equal(answer.body.portal, true, status)
  }
  // Ours says it is only behind.
  for (const status of ['active', 'past_due', 'unpaid', 'paused', 'pending', 'none']) {
    billing = { status, stripeCustomerId: 'cus_old', stripeSubscriptionId: 'sub_old' }
    assert.equal((await startAgain()).status, 409, status)
  }
  assert.equal(asked.length, 0)
})

test('starting again asks Stripe for every subscription of the company, not only the one our copy names', async () => {
  billing = { ...HAS_ENDED }
  subscriptionAtStripe = 'canceled'
  for (const status of ['active', 'trialing', 'past_due', 'unpaid', 'paused', 'incomplete']) {
    othersAtStripe = ['canceled', status, 'incomplete_expired']
    const answer = await startAgain()
    assert.deepEqual([answer.status, answer.body.portal], [200, true], status)
  }
  assert.equal(asked.length, 0)
  othersAtStripe = ['canceled', 'incomplete_expired']
  assert.match(String((await startAgain()).body.url), /checkout/)
})

const open = () => pages.filter((page) => page.status === 'open').map((page) => page.url)

test('starting again: one payment page at a time, and the one opened can be paid', async () => {
  billing = { ...HAS_ENDED }
  subscriptionAtStripe = 'canceled'
  const month = (await startAgain('month')).body.url
  now += 5 * 60 * 1000
  assert.equal((await startAgain('month')).body.url, month, 'the same plan again: the same page')
  const year = (await startAgain('year')).body.url
  assert.deepEqual(open(), [year], 'another plan: the first page is closed')
  const monthAgain = (await startAgain('month')).body.url
  assert.notEqual(monthAgain, month, 'that one is closed')
  assert.deepEqual(open(), [monthAgain])
  organizationName = 'New name'
  assert.equal((await startAgain('month')).body.url, monthAgain)
  now += 24 * 60 * 60 * 1000
  pages.forEach((page) => (page.status = 'expired'))
  const nextDay = (await startAgain('month')).body.url
  assert.deepEqual(open(), [nextDay])
})

test('two plans asked for at the same moment make one payment page', async () => {
  billing = { ...HAS_ENDED }
  subscriptionAtStripe = 'canceled'
  const answers = await Promise.all([startAgain('month'), startAgain('year')])
  assert.deepEqual(answers.map((answer) => answer.status).sort(), [200, 503])
  assert.equal(open().length, 1)
  assert.equal((await startAgain('year')).status, 200)
  assert.equal(open().length, 1)
})

test('a page that was paid a moment ago is said, and no other one is opened or left open', async () => {
  billing = { ...HAS_ENDED }
  subscriptionAtStripe = 'canceled'
  await startAgain('month')
  // An older page of the set-up, still open beside it.
  pages.push({ id: 'cs_old', url: 'https://checkout.stripe.test/cs_old', status: 'open', customer: 'cus_old', metadata: {} })
  beforeClosing = (page) => (page.status = 'complete')
  const answer = await startAgain('year')
  assert.equal(answer.status, 409)
  assert.match(String(answer.body.error), /just been paid for.*Please do not pay again/)
  assert.deepEqual([asked.length, open()], [1, []])
  // Paid between two tries: Stripe has the new subscription, our copy has not.
  othersAtStripe = ['active']
  pages.unshift({ id: 'cs_new', url: 'https://checkout.stripe.test/cs_new', status: 'open', customer: 'cus_old', metadata: pages[0].metadata })
  assert.equal((await startAgain('month')).body.portal, true)
  assert.deepEqual(open(), [], 'the same page is closed as well')
})

test('starting again goes on only on the word of Stripe that the old subscription is gone', async () => {
  billing = { ...HAS_ENDED }
  subscriptionAtStripe = 'canceled'
  for (const call of ['subscriptions.retrieve', 'customers.retrieve', 'subscriptions.list', 'checkout.sessions.list', 'checkout.sessions.expire']) {
    pages = [{ id: 'cs_old', url: 'https://checkout.stripe.test/cs_old', status: 'open', customer: 'cus_old', metadata: {} }]
    failing = [call]
    const answer = await startAgain()
    assert.deepEqual([answer.status, answer.body.url], [503, undefined], call)
    assert.match(String(answer.body.error), /no new payment was started.*try again in a minute.*info@projectplanner\.us/, call)
    assert.doesNotMatch(String(answer.body.error), /Stripe/)
  }
  assert.equal(asked.length, 0)
  failing = []
  pages = []
  subscriptionAtStripe = null
  assert.match(String((await startAgain()).body.url), /checkout/, 'Stripe has nothing with that id')
})

test('a payment just made on another page, and no further answer from Stripe: nobody reads that nothing was charged', async () => {
  billing = { ...HAS_ENDED }
  subscriptionAtStripe = 'canceled'
  await startAgain('month')
  beforeClosing = (page) => (page.status = 'complete')
  failing = ['subscriptions.list']
  const answer = await startAgain('year')
  assert.equal(answer.status, 503)
  assert.match(String(answer.body.error), /no new payment was started/)
  assert.doesNotMatch(String(answer.body.error), /charged/)
  assert.equal(asked.length, 1)
})

test('Stripe says it is running and our copy says ended: our copy is put right, so the company opens', async () => {
  billing = { ...HAS_ENDED }
  // The one our copy names: a message about it was lost.
  subscriptionAtStripe = 'active'
  assert.equal((await startAgain()).body.portal, true)
  assert.deepEqual(saved, [`organizations/${ORG}: active sub_old open`])
  // Another one, paid for since; of several, the one that opens the company.
  saved = []
  subscriptionAtStripe = 'canceled'
  othersAtStripe = ['incomplete', 'active']
  assert.equal((await startAgain()).body.portal, true)
  assert.deepEqual(saved, [`organizations/${ORG}: active sub_1 open`])
  // It is saved for the company Stripe names, as every message of Stripe is.
  saved = []
  companyAtStripe = OTHER
  assert.equal((await startAgain()).body.portal, true)
  assert.deepEqual(saved, [`organizations/${OTHER}: active sub_1 open`])
  // Nothing could be saved: Stripe's page opens all the same.
  saved = []
  googleAnswers = false
  assert.equal((await startAgain()).body.portal, true)
  subscriptionAtStripe = 'active'
  assert.equal((await startAgain()).body.portal, true)
  assert.deepEqual([saved, asked], [[], []])
})

test('a customer that is not at Stripe any more is made anew, once', async () => {
  billing = { ...HAS_ENDED }
  for (const state of ['deleted', 'unknown'] as const) {
    asked = []
    pages = []
    customerAtStripe = state
    const first = (await startAgain()).body.url
    assert.equal((await startAgain()).body.url, first)
    assert.deepEqual(asked.map((row) => row.key.startsWith('customer-create-')), [true, false], state)
    assert.equal(asked[1].contents.customer, 'cus_1')
  }
})

test('a company scheduled for deletion cannot start a subscription', async () => {
  billing = { ...HAS_ENDED }
  subscriptionAtStripe = 'canceled'
  deletion = 'scheduled'
  const answer = await startAgain()
  assert.equal(answer.status, 409)
  assert.match(String(answer.body.error), /has been deleted.*Restore it first/)
  assert.equal(asked.length, 0)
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

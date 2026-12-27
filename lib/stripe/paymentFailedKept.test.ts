import { after, before, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { NextRequest } from 'next/server'
import { GET as verifySession } from '../../app/api/stripe/verify-session/route'
import { POST } from '../../app/api/stripe/webhook/route'
import { restFieldsToPlain } from '../owner/firestoreRest'
import { PAYMENT_GRACE_MS } from '../canonical/billingAccess'
import { getStripe } from './stripe'
import { firestoreValue } from './writeOrgBilling'

/**
 * A payment fails and Stripe sends "payment failed" and "subscription changed" together, in any order. The time of the
 * failure decides when the 7 days end (rulebook §19), so the other message must not wipe it. The real webhook route
 * runs here; Google and Stripe are stand-ins, and the stand-in Firestore refuses a write that names an older save of
 * the document (`currentDocument.updateTime`), as Firestore does.
 */
const NAME = 'projects/demo-project/databases/(default)/documents'
const DOCS = `https://firestore.googleapis.com/v1/${NAME}/`
const EMAILS = 'https://email.test/send'
const SECRET = 'whsec_test'
const ENV = ['FIREBASE_SERVICE_ACCOUNT_JSON', 'NEXT_PUBLIC_FIREBASE_API_KEY', 'NEXT_PUBLIC_FIREBASE_PROJECT_ID', 'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'STRIPE_MODE', 'FIRESTORE_EMULATOR_HOST', 'EMAIL_FUNCTION_URL', 'EMAIL_SERVER_KEY', 'NEXT_PUBLIC_APP_URL']
const previousEnv = Object.fromEntries(ENV.map((name) => [name, process.env[name]]))
const previousFetch = globalThis.fetch

const docs = new Map<string, { fields: Record<string, unknown>; updateTime: string }>()
let saves = 0
const save = (path: string, fields: Record<string, unknown>) => {
  saves += 1
  docs.set(path, { fields: { ...docs.get(path)?.fields, ...fields }, updateTime: new Date(1_798_000_000_000 + saves).toISOString() })
}
let sent: string[] = []
/** Runs once, just after a message has read the company and before it writes. */
let betweenReadAndWrite: (() => Promise<unknown>) | null = null
/** Runs once, just after Stripe has answered a message about the state of the subscription. */
let afterStripeAnswered: (() => Promise<unknown>) | null = null
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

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
    STRIPE_WEBHOOK_SECRET: SECRET,
    EMAIL_FUNCTION_URL: EMAILS,
    EMAIL_SERVER_KEY: 'test-key',
    NEXT_PUBLIC_APP_URL: 'https://website.test',
  })
  delete process.env.STRIPE_MODE
  delete process.env.FIRESTORE_EMULATOR_HOST
  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    if (url.href.includes('accounts:lookup')) return json(200, { users: [{ localId: 'ann', email: 'ann@test.com' }] })
    if (url.hostname === 'oauth2.googleapis.com') return json(200, { access_token: 'ya29.test' })
    if (url.href.startsWith(EMAILS)) {
      sent.push(String(init?.body))
      return json(200, { success: true })
    }
    if (url.href === `https://firestore.googleapis.com/v1/${NAME}:commit`) {
      const [write] = (JSON.parse(String(init?.body)) as { writes: { update: { name: string; fields: Record<string, unknown> }; updateMask: { fieldPaths: string[] }; currentDocument: { updateTime: string } }[] }).writes
      const path = write.update.name.slice(NAME.length + 1)
      assert.deepEqual(write.updateMask.fieldPaths, Object.keys(write.update.fields))
      // The answer of the emulator, also for a document that is gone.
      if (write.currentDocument.updateTime !== docs.get(path)?.updateTime) {
        return json(400, { error: { code: 400, status: 'FAILED_PRECONDITION', message: 'the stored version does not match the required base version' } })
      }
      save(path, write.update.fields)
      return json(200, {})
    }
    if (!url.href.startsWith(DOCS)) throw new Error(`unexpected request: ${url.href}`)
    const path = decodeURIComponent(url.href.slice(DOCS.length).split('?')[0])
    const method = init?.method || 'GET'
    if (method === 'POST' || method === 'DELETE') return json(200, {})
    const held = docs.get(path)
    if (method === 'GET') {
      if (path === 'organizations/ALPHA' && betweenReadAndWrite) {
        const run = betweenReadAndWrite
        betweenReadAndWrite = null
        const answer = json(200, held)
        await run()
        return answer
      }
      return held ? json(200, held) : json(404, {})
    }
    // PATCH with `currentDocument.exists=true`: updates what is there, creates nothing.
    if (!held) return json(404, { error: { message: `No document to update: ${path}` } })
    save(path, (JSON.parse(String(init?.body)) as { fields: Record<string, unknown> }).fields)
    return json(200, {})
  }
})

after(() => {
  globalThis.fetch = previousFetch
  for (const name of ENV) {
    if (previousEnv[name] === undefined) delete process.env[name]
    else process.env[name] = previousEnv[name]
  }
})

beforeEach(() => {
  docs.clear()
  sent = []
  betweenReadAndWrite = null
  afterStripeAnswered = null
  save('users/ann', { email: { stringValue: 'ann@test.com' } })
})

const company = (billing: Record<string, unknown> | null) =>
  save('organizations/ALPHA', {
    name: { stringValue: 'Alpha Ltd' },
    creatorUserId: { stringValue: 'ann' },
    members: { mapValue: { fields: { ann: { stringValue: 'admin' } } } },
    ...(billing ? { billing: firestoreValue(billing) } : {}),
  })

let messages = 0
/** Each subscription as Stripe has it now. */
const atStripe = new Map<string, unknown>()
async function deliver(type: string, status: string, object: Record<string, unknown> = {}, trial = false, id = 'sub_1') {
  const stripe = getStripe()
  const answer = {
    id, object: 'subscription', status, customer: 'cus_1', cancel_at_period_end: false, canceled_at: null,
    trial_start: trial ? 1_790_000_000 : null, trial_end: trial ? 1_792_000_000 : null, metadata: { organizationId: 'ALPHA' },
    items: { data: [{ current_period_end: 1_800_000_000, price: { id: 'price_1', recurring: { interval: 'month' } } }] },
  }
  atStripe.set(id, answer)
  stripe.subscriptions.retrieve = (async (asked: string) => {
    const now = atStripe.get(asked)
    const run = afterStripeAnswered
    afterStripeAnswered = null
    if (run) await run()
    return now
  }) as unknown as typeof stripe.subscriptions.retrieve
  messages += 1
  const payload = JSON.stringify({ id: `evt_${messages}`, object: 'event', type, data: { object: { id, subscription: id, customer: 'cus_1', ...object } } })
  const signature = stripe.webhooks.generateTestHeaderString({ payload, secret: SECRET })
  const response = await POST(new NextRequest('https://example.test/api/stripe/webhook', { method: 'POST', body: payload, headers: { 'stripe-signature': signature } }))
  assert.equal(response.status, 200, type)
}
const failed = () => deliver('invoice.payment_failed', 'past_due')
const changed = (status = 'past_due') => deliver('customer.subscription.updated', status)

function billing() {
  const plain = restFieldsToPlain(docs.get('organizations/ALPHA')?.fields)
  return plain.billing as { status: string; stripeSubscriptionId: string; lastPaymentFailedAt: Date | null; lastPaymentAt: Date | null; trialUsed: boolean; accessOpen: boolean; accessClosesAt: Date | null }
}
const DAY = 24 * 60 * 60 * 1000

test('the 7 days after a failed payment have the same end, whichever message comes last', async () => {
  for (const order of [[changed, failed], [failed, changed], [failed, changed, changed]]) {
    company({ status: 'active', trialUsed: true, lastPaymentAt: new Date('2026-11-01T09:00:00Z') })
    for (const message of order) await message()
    const now = billing()
    assert.equal(now.status, 'past_due')
    assert.ok(now.lastPaymentFailedAt, 'the time of the failure is kept')
    assert.equal(now.accessClosesAt?.getTime(), now.lastPaymentFailedAt.getTime() + PAYMENT_GRACE_MS)
    assert.equal(now.lastPaymentAt?.toISOString(), '2026-11-01T09:00:00.000Z')
    assert.equal(now.trialUsed, true)
  }
})

test('two messages handled at the same moment do not undo each other', async () => {
  company({ status: 'active', trialUsed: false })
  betweenReadAndWrite = failed
  await changed()
  assert.ok(billing().lastPaymentFailedAt)
  assert.ok(billing().accessClosesAt)
})

test('a payment made while the message of the failed one is still being handled keeps the company open', async () => {
  company({ status: 'active', trialUsed: true })
  afterStripeAnswered = async () => {
    await changed('active')
    await deliver('invoice.paid', 'active', { status_transitions: { paid_at: 1_798_300_000 } })
  }
  await failed()
  assert.equal(billing().status, 'active')
  assert.equal(billing().accessOpen, true)
  assert.equal(billing().accessClosesAt, null)
})

test('a company erased at the same moment does not come back', async () => {
  company({ status: 'active', trialUsed: false })
  betweenReadAndWrite = async () => docs.delete('organizations/ALPHA')
  const { warn } = console
  console.warn = () => undefined
  await changed()
  console.warn = warn
  assert.equal(docs.has('organizations/ALPHA'), false)
})

test('after the 7 days a later message leaves the company closed', async () => {
  company({ status: 'past_due', lastPaymentFailedAt: new Date(Date.now() - 8 * DAY), trialUsed: true })
  await changed()
  assert.equal(billing().accessOpen, false)
})

test('an active subscription or a paid invoice clears the failure; the trial stays used', async () => {
  for (const paid of [() => changed('active'), () => deliver('invoice.paid', 'active', { status_transitions: { paid_at: 1_798_300_000 } })]) {
    company({ status: 'past_due', lastPaymentFailedAt: new Date(Date.now() - 8 * DAY), trialUsed: true })
    await paid()
    assert.equal(billing().lastPaymentFailedAt, null)
    assert.equal(billing().accessClosesAt, null)
    assert.equal(billing().accessOpen, true)
    assert.equal(billing().trialUsed, true)
  }
  assert.equal(billing().lastPaymentAt?.getTime(), 1_798_300_000_000)
  await changed('canceled')
  assert.equal(billing().lastPaymentAt?.getTime(), 1_798_300_000_000)
})

test('older ways of storing the time are read, and a company without billing gets it as before', async () => {
  const at = Date.now() - 2 * DAY
  for (const stored of [new Date(at), new Date(at).toISOString(), at, { seconds: Math.floor(at / 1000) }]) {
    company({ status: 'past_due', lastPaymentFailedAt: stored })
    await changed()
    assert.ok(Math.abs(Number(billing().lastPaymentFailedAt?.getTime()) - at) < 1000, JSON.stringify(stored))
  }
  docs.delete('organizations/ALPHA')
  company(null)
  await deliver('customer.subscription.created', 'trialing', {}, true)
  assert.equal(billing().status, 'trialing')
  assert.equal(billing().lastPaymentFailedAt, null)
  assert.equal(billing().lastPaymentAt, null)
  assert.equal(billing().trialUsed, true)
})

test('the payment-failed email leads to the Billing page of the website, never to an address of Stripe', async () => {
  const stripe = getStripe()
  let made = 0
  Object.assign(stripe.billingPortal.sessions, { create: async () => ({ url: `https://billing.stripe.test/${(made += 1)}` }) })
  Object.assign(stripe.billingPortal.configurations, { list: async () => ({ data: [{ id: 'bpc_1', is_default: true }] }), create: async () => ({ id: 'bpc_1' }) })
  company({ status: 'active' })
  await failed()
  assert.equal(sent.length, 1)
  assert.match(sent[0], /https:\/\/website\.test\/login\?next=%2Fdashboard%2Fsettings%2Fbilling/)
  assert.doesNotMatch(sent[0], /billing\.stripe/)
  assert.equal(made, 0)
})

/** A message about the subscription the company had before it started again. */
const aboutTheOldOne = (type: string, status = 'canceled', object: Record<string, unknown> = {}) => deliver(type, status, object, false, 'sub_old')

test('a company that started again: what Stripe still says of the old, ended subscription changes nothing', async () => {
  for (const status of ['active', 'trialing', 'past_due', 'incomplete']) {
    const failedAt = status === 'past_due' ? new Date(Date.now() - DAY) : null
    company({ status, stripeSubscriptionId: 'sub_1', stripeCustomerId: 'cus_1', lastPaymentFailedAt: failedAt, accessOpen: true })
    const before = JSON.stringify(docs.get('organizations/ALPHA'))
    for (const ended of ['canceled', 'incomplete_expired']) {
      await aboutTheOldOne('customer.subscription.deleted', ended)
      await aboutTheOldOne('customer.subscription.updated', ended)
      await aboutTheOldOne('invoice.payment_failed', ended)
      // Somebody pays an old invoice after all.
      await aboutTheOldOne('invoice.paid', ended, { status_transitions: { paid_at: 1_798_300_000 } })
    }
    assert.equal(JSON.stringify(docs.get('organizations/ALPHA')), before, status)
  }
  assert.deepEqual(sent, [], 'and nobody is told that a payment failed')
})

test('the new subscription and a message about the old one at the same moment: the new one stands', async () => {
  company({ status: 'canceled', stripeSubscriptionId: 'sub_old', stripeCustomerId: 'cus_1' })
  betweenReadAndWrite = () => changed('active')
  await aboutTheOldOne('customer.subscription.deleted')
  assert.deepEqual([billing().status, billing().stripeSubscriptionId, billing().accessOpen], ['active', 'sub_1', true])
})

test('the end of the subscription a company has now closes it, also after it started again', async () => {
  company({ status: 'canceled', stripeSubscriptionId: 'sub_old' })
  await aboutTheOldOne('customer.subscription.updated')
  assert.deepEqual([billing().status, billing().stripeSubscriptionId], ['canceled', 'sub_old'])
  await changed('active')
  assert.deepEqual([billing().status, billing().stripeSubscriptionId, billing().accessOpen], ['active', 'sub_1', true])
  await deliver('customer.subscription.deleted', 'canceled')
  assert.deepEqual([billing().status, billing().stripeSubscriptionId, billing().accessOpen], ['canceled', 'sub_1', false])
})

test('the email after the payment speaks of a free trial only when there is one', async () => {
  const paid = (trial: boolean) =>
    deliver('checkout.session.completed', trial ? 'trialing' : 'active', { metadata: { organizationId: 'ALPHA', userId: 'ann', planKey: 'year', purchaseEmail: 'billing' } }, trial)
  company({ status: 'canceled', stripeSubscriptionId: 'sub_old', trialUsed: true })
  await paid(false)
  company({ status: 'pending' })
  await paid(true)
  assert.equal(sent.length, 2)
  const [again, first] = sent
  assert.match(again, /There is no free trial this time: the first payment is taken today\. This renews automatically/)
  assert.match(again, /You chose £1,490 a year\./)
  assert.doesNotMatch(again, /30-day|after the/i)
  assert.match(first, /After the 30-day free trial this renews automatically/)
  assert.doesNotMatch(first, /no free trial/)
})

test('Billing asks about the page that was paid: the app opens without the message from Stripe', async () => {
  const stripe = getStripe()
  const ask = async (status: string) => {
    const subscription = { id: 'sub_1', status, customer: 'cus_1', metadata: { organizationId: 'ALPHA' }, items: { data: [{ current_period_end: 1_800_000_000, price: { id: 'price_1', recurring: { interval: 'month' } } }] } }
    Object.assign(stripe.subscriptions, { retrieve: async () => subscription })
    Object.assign(stripe.checkout.sessions, { retrieve: async () => ({ id: 'cs_test_a1', status: 'complete', payment_status: 'paid', customer: 'cus_1', subscription, metadata: { organizationId: 'ALPHA', userId: 'ann', planKey: 'month' } }) })
    return (await verifySession(new NextRequest('https://example.test/api/stripe/verify-session?session_id=cs_test_a1', { headers: { Authorization: 'Bearer token' } }))).status
  }
  company({ status: 'canceled', stripeSubscriptionId: 'sub_old' })
  // Twice: the page is loaded again.
  for (let visit = 0; visit < 2; visit += 1) {
    assert.equal(await ask('active'), 200)
    assert.deepEqual([billing().status, billing().accessOpen], ['active', true])
  }
  // The same address opened months later, when that subscription is over too.
  company({ status: 'canceled', stripeSubscriptionId: 'sub_1' })
  assert.equal(await ask('canceled'), 400)
  assert.equal(billing().status, 'canceled')
  // The bank is still at work: not refused (`paidPageRefused`), and nothing is opened yet.
  assert.equal(await ask('incomplete'), 409)
  // Paid once and behind since: there is no payment of that page to wait for.
  for (const status of ['past_due', 'unpaid', 'paused', 'incomplete_expired']) assert.equal(await ask(status), 400, status)
  assert.equal(billing().accessOpen ?? false, false)
})

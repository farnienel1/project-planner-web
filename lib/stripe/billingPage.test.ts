/** Settings → Billing of a company whose app is closed (rulebook §19): one message, and a true one. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { afterEach, test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { BillingPanel } from '@/components/settings/panels/BillingPanel'
import { LapsedBillingOnly } from '@/components/billing/SubscriptionLapsedScreen'
import { SUBSCRIPTION_LAPSED_MESSAGE } from '@/lib/canonical'
import { useAuthStore } from '@/lib/stores/authStore'
import { paidPageRefused } from './confirmPayment'
import { billingFromSubscription } from './writeOrgBilling'

const realFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = realFetch
  Reflect.deleteProperty(globalThis, 'window')
})

function page(billing: Record<string, unknown>, address = '') {
  // A page made on the server shows the store's first state.
  Object.assign(useAuthStore.getInitialState(), { user: { id: 'ann', email: 'ann@test.com' }, organization: { id: 'ALPHA', name: 'Alpha Ltd', billing } })
  Object.assign(globalThis, { window: { location: { search: address } } })
  const html = renderToStaticMarkup(createElement(LapsedBillingOnly, null, createElement(BillingPanel, { onBack: () => undefined })))
  Reflect.deleteProperty(globalThis, 'window')
  return html
}
const banners = (html: string) => html.match(/class="banner"/g)?.length ?? 0
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

test('an ended subscription: what happened, then the terms, then the buttons', () => {
  for (const status of ['canceled', 'incomplete_expired']) {
    const html = page({ status, billingInterval: 'month' })
    const words = text(html)
    assert.equal(banners(html), 1)
    assert.match(words, /The subscription has ended, so the app is closed for everyone in this organisation\. Nothing has been deleted\./)
    const terms = words.indexOf('There is no free trial this time: the first payment is taken today. This renews automatically at that price until you cancel.')
    const tick = words.indexOf('I understand this subscription renews automatically until I cancel from Settings → Billing.')
    assert.ok(terms > 0 && terms < tick && tick < words.indexOf('Start subscription, £149 a month'), 'the terms, the tick, the button')
    assert.doesNotMatch(html, /type="checkbox"[^>]* checked/)
    assert.ok(words.includes('Start subscription, £1,490 a year'))
    assert.doesNotMatch(words, /read-only|view and export|Next charge|contact your system administrator/)
  }
})

test('without the tick no payment page is asked for', () => {
  const panel = readFileSync('components/settings/panels/BillingPanel.tsx', 'utf8')
  const start = panel.slice(panel.indexOf('async function startSubscription'), panel.indexOf('async function openPortal'))
  // As at set-up: the buttons wait for the tick.
  assert.equal(panel.match(/disabled=\{busy \|\| !user \|\| !renewConsent\} onClick=\{\(\) => void startSubscription\('(month|year)'\)\}/g)?.length, 2)
  assert.match(start, /if \(!renewConsent\) \{\s+setError\(RENEWAL_CONSENT_MISSING\)\s+return\s+\}/)
  assert.ok(start.indexOf('if (!renewConsent)') < start.indexOf('fetch('))
})

test('closed for another reason: Manage billing, and no word of a new subscription', () => {
  const html = page({ status: 'unpaid', billingInterval: 'month' })
  assert.equal(banners(html), 1)
  assert.match(text(html), /The app is closed for everyone .* Use Manage billing below/)
  assert.doesNotMatch(text(html), /read-only|view and export|Start subscription|has ended/)
})

test('an open company has no message, also with the address of the payment page', () => {
  assert.equal(banners(page({ status: 'active', billingInterval: 'month' }, '?session_id=cs_test_a1')), 0)
})

test('an open company: the next charge, a cancelled subscription, and a payment that failed each say what is true', () => {
  const end = new Date('2027-01-26T20:00:00Z')
  const words = (billing: Record<string, unknown>) => text(page({ billingInterval: 'year', currentPeriodEnd: end, ...billing }))
  assert.match(words({ status: 'active' }), /Next charge £1,490 a year on 26\/01\/2027\. VAT is not charged\. This renews automatically until you cancel\./)

  const cancelled = words({ status: 'active', cancelAtPeriodEnd: true })
  assert.match(cancelled, /Cancels on 26\/01\/2027 .* Nothing more will be charged, and the app stays open for everyone until 26\/01\/2027\. .* Manage billing before then to keep it\./)
  assert.doesNotMatch(cancelled, /Next charge|renews automatically/)
  assert.doesNotMatch(words({ status: 'trialing', cancelAtPeriodEnd: true, trialStart: new Date('2026-12-27T20:00:00Z') }), /Next charge|renews automatically|won't be charged until/)

  const failed = words({ status: 'past_due', lastPaymentFailedAt: new Date(Date.now() - 86_400_000) })
  assert.match(failed, /The last payment did not go through \(£1,490 a year, VAT is not charged\)\. Use Manage billing to check the card and pay\. The app stays open for 7 days after a failed payment\./)
  assert.doesNotMatch(failed, /Next charge|renews automatically/)
  for (const closed of [{ status: 'unpaid' }, { status: 'past_due', lastPaymentFailedAt: new Date(Date.now() - 8 * 86_400_000) }]) {
    assert.match(words(closed), /The app is closed for everyone .* did not go through .* The app opens again for everyone once it is paid\./)
  }
})

test('Billing names a next charge only where there is one', () => {
  const words = (billing: Record<string, unknown>) => text(page({ billingInterval: 'month', ...billing }))
  const says: [Record<string, unknown>, RegExp][] = [
    [{ status: 'incomplete' }, /The first payment has not gone through yet\. Use Manage billing/],
    [{ status: 'paused' }, /The subscription is paused, so nothing is charged\. Use Manage billing/],
    [{ status: 'pending' }, /Nothing is charged\. The payment step of the set-up has not been finished: open Switch organisation and press Continue setup\. If you have just paid, this changes by itself within a few minutes\./],
    [{ status: 'none' }, /There is no subscription for this organisation, so nothing is charged\./],
    // Without the day of the failure the seven days have no start.
    [{ status: 'past_due' }, /If it stays unpaid, the app closes for everyone until it is paid\./],
  ]
  for (const [billing, line] of says) {
    const shown = words(billing)
    assert.match(shown, line)
    assert.doesNotMatch(shown, /Next charge|renews automatically|Access continues|free trial|for 7 days/, String(billing.status))
  }
  // A day that is not known is not said, nor pointed at.
  assert.match(words({ status: 'active' }), /Next charge £149 a month\. VAT is not charged\. .* Access continues until the period you paid for ends\./)
  const trial = words({ status: 'trialing', trialEnd: new Date('2027-01-26T20:00:00Z') })
  assert.match(trial, /You are on the 30-day free trial\. You won(&#x27;|')t be charged until 26\/01\/2027\./)
  assert.doesNotMatch(trial, /starts today|started on/)
})

test('a cancellation in Stripe\'s own pages is known by its flag or by its last day', () => {
  const cancels = (extra: Record<string, unknown>) =>
    billingFromSubscription({ id: 'sub_1', status: 'active', customer: 'cus_1', items: { data: [{ current_period_end: 1_800_000_000, price: { id: 'p', recurring: { interval: 'month' } } }] }, ...extra } as never).cancelAtPeriodEnd
  assert.equal(cancels({ cancel_at_period_end: true, cancel_at: 1_800_000_000 }), true)
  assert.equal(cancels({ cancel_at_period_end: false, cancel_at: 1_800_000_000 }), true)
  // It stops later on: the next charge still comes.
  assert.equal(cancels({ cancel_at_period_end: false, cancel_at: 1_900_000_000 }), false)
  assert.equal(cancels({ cancel_at_period_end: false, cancel_at: null }), false)
})

test('during the trial Billing says when it started, not that it starts today', () => {
  const words = text(page({ status: 'trialing', billingInterval: 'month', trialStart: new Date('2026-12-27T20:00:00Z'), currentPeriodEnd: new Date('2027-01-26T20:00:00Z') }))
  assert.match(words, /Your 30-day free trial started on 27\/12\/2026\. You won(&#x27;|')t be charged until 26\/01\/2027\. Cancel any time before then\./)
  assert.doesNotMatch(words, /starts today/)
})

test('back from the payment page, and after a reload: wait, and whom to email when it takes too long', () => {
  // `incomplete`: the bank is still working on the payment.
  const [html, atTheBank] = ['canceled', 'incomplete'].map((status) => page({ status, billingInterval: 'month' }, '?session_id=cs_test_a1'))
  assert.equal(text(atTheBank), text(html))
  assert.equal(banners(html), 1)
  assert.match(text(html), /Your payment is being confirmed\..* still closed after 10 minutes, email info@projectplanner\.us .* Please do not pay again\./)
  assert.match(html, /href="mailto:info@projectplanner\.us"/)
  assert.doesNotMatch(text(html), /Start subscription|Next charge|has ended|Cancelled|contact your system administrator/)
})

test('only an answer that says so ends the wait: no connection, too many tries or a fault do not', async () => {
  let asked = ''
  const answer = (status: number | null) => {
    globalThis.fetch = async (input, init) => {
      asked = `${String(input)} ${new Headers(init?.headers).get('Authorization')}`
      if (status === null) throw new TypeError('Failed to fetch')
      return new Response('{}', { status })
    }
    return paidPageRefused('cs_test_a1', async () => ({ Authorization: 'Bearer token' }))
  }
  for (const [status, refused] of [[200, false], [400, true], [403, true], [401, false], [409, false], [429, false], [500, false], [null, false]] as const) {
    assert.equal(await answer(status), refused, String(status))
  }
  assert.equal(asked, '/api/stripe/verify-session?session_id=cs_test_a1 Bearer token')
  const panel = readFileSync('components/settings/panels/BillingPanel.tsx', 'utf8')
  assert.match(panel, /const confirming = !open && Boolean\(paidPage\) && !refused\s+useEffect\(\(\) => \{\s+if \(!confirming \|\| !paidPage\) return[\s\S]{0,80}paidPageRefused\(paidPage\)\.then/)
})

test('the message everybody else reads stays on the page they see', () => {
  const source = readFileSync('components/billing/SubscriptionLapsedScreen.tsx', 'utf8')
  assert.ok(SUBSCRIPTION_LAPSED_MESSAGE && source.slice(0, source.indexOf('function LapsedBillingOnly')).includes('{SUBSCRIPTION_LAPSED_MESSAGE}'))
})

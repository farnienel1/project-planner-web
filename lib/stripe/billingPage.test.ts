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

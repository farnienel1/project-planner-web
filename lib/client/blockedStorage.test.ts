/** A browser that blocks site data throws as soon as its storage is asked for; a full one throws on every save. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { afterEach, test } from 'node:test'
import { loadWithFakeFirestore, resetFirestore, store, writes } from '../testing/firestoreFake.ts'
import { homeCountStorage } from '../home/homeLoadDisplay.ts'
import { saveQuickActionOrder } from '../home/quickActions.ts'
import { saveOverviewMetrics } from '../home/overviewMetrics.ts'
import { readRememberedInvoicing, rememberInvoicingSettings } from '../weekly-report/invoicingRead.ts'
import { clearWebActiveOrg, readWebActiveOrg, writeWebActiveOrg } from '../orgMembership/webActiveOrg.ts'

const { loadNotificationPreferencesFromFirestore, loadUserNotificationPreferences, saveNotificationPreferences, saveUserNotificationPreferences } =
  loadWithFakeFirestore<typeof import('../settings/notificationPreferences.ts')>('../settings/notificationPreferences.ts')

const NAMES = ['localStorage', 'sessionStorage', 'window'] as const
const before = NAMES.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const)
afterEach(() => {
  for (const [name, was] of before) {
    if (was) Object.defineProperty(globalThis, name, was)
    else delete (globalThis as Record<string, unknown>)[name]
  }
  resetFirestore()
})

function blocked() {
  const refuse = {
    configurable: true,
    get() {
      throw new Error("Failed to read the 'sessionStorage' property from 'Window': Access is denied for this document.")
    },
  }
  Object.defineProperty(globalThis, 'window', { configurable: true, value: Object.defineProperty({}, 'localStorage', refuse) })
  Object.defineProperty(globalThis, 'localStorage', refuse)
  Object.defineProperty(globalThis, 'sessionStorage', refuse)
}

function full() {
  const localStorage = {
    getItem: () => null,
    setItem: () => {
      throw Object.assign(new Error('exceeded the quota'), { name: 'QuotaExceededError' })
    },
  }
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage } })
}

test('Home and the open company work in a browser that blocks site data', () => {
  blocked()
  assert.equal(homeCountStorage(), null)
  assert.equal(readWebActiveOrg('sam'), null)
  writeWebActiveOrg('sam', 'ORG-A')
  clearWebActiveOrg('sam')
  assert.equal(readRememberedInvoicing('ORG-A'), null)
  const settings = { paymentRunMode: 'date_ranges' } as Parameters<typeof rememberInvoicingSettings>[1]
  rememberInvoicingSettings('ORG-A', settings)
  assert.equal(readRememberedInvoicing('ORG-A'), settings)
  assert.doesNotMatch(readFileSync('components/home/HomeScreen.tsx', 'utf8'), /typeof sessionStorage|\bsessionStorage\./)
})

for (const [name, browser] of [['blocked', blocked], ['full', full]] as const) {
  test(`a choice made on Home does not fail when storage is ${name}`, () => {
    browser()
    saveQuickActionOrder('sam', ['timesheets'])
    saveOverviewMetrics('sam', [])
  })

  test(`notification choices are read from and saved to the account when storage is ${name}`, async () => {
    browser()
    store.set('users/sam', { notificationPreferences: { clientCreated: false, materialCutOffHour: 11 } })
    // Before: the copy for this browser threw, and the page showed the standard choices instead of the person's own.
    const mine = await loadUserNotificationPreferences('sam')
    assert.equal(mine.clientCreated, false)
    assert.equal((await loadNotificationPreferencesFromFirestore('sam'))?.materialCutOffHour, 11)
    await saveUserNotificationPreferences('sam', { ...mine, clientCreated: true }, mine)
    await saveNotificationPreferences('sam', { materialOrderCutOff: true, materialCutOffHour: 15, materialCutOffMinute: 0, materialCutOffOnSaturday: false, materialCutOffOnSunday: false })
    assert.equal(writes.length, 2)
  })
}

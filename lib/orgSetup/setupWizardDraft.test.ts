/** The new-company wizard keeps the founder's details in the tab only until the company is made or somebody signs out. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { beforeEach, test } from 'node:test'
import { createDefaultOrgSetupSettings } from './orgSetupSettings.ts'
import { clearSetupWizardDraft, readSetupWizardDraft, restoredOrgSetupSettings, saveSetupWizardDraft, setupSettingsToKeep } from './setupWizardDraft.ts'

const kept = new Map<string, string>()
beforeEach(() => {
  kept.clear()
  const sessionStorage = {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
  }
  ;(globalThis as Record<string, unknown>).window = { sessionStorage }
})

test('the details come back after a reload, and are gone once cleared', () => {
  const draft = { step: 'plan', firstName: 'Ann', surname: 'Lee', mobileNumber: '0700', email: 'ann@x.test', organizationName: 'Lee Ltd', planKey: 'month' as const }
  saveSetupWizardDraft(draft)
  assert.deepEqual(readSetupWizardDraft(), draft)
  clearSetupWizardDraft()
  assert.equal(readSetupWizardDraft(), null)
  assert.equal(kept.size, 0)
})

test('cleared when the company is made (both ways) and at sign-out, and not written again by the wizard after that', () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
  const wizard = read('../../components/setup/OrgSetupWizard.tsx')
  assert.match(wizard, /companyMade\.current = true\s+clearSetupWizardDraft\(\)\s+if \(!created\.needsEmailConfirmation\)/)
  assert.match(wizard, /if \(!draftReady \|\| companyMade\.current\) return\s+saveSetupWizardDraft\(/)
  assert.match(read('../../app/setup/success/SetupSuccessClient.tsx'), /await activateOrganizationSubscription\([\s\S]*?\}\)\s+clearSetupWizardDraft\(\)/)
  const auth = read('../stores/authStore.ts')
  const signOut = auth.slice(auth.indexOf('signOut: async (opts) => {'))
  assert.ok(signOut.indexOf('clearSetupWizardDraft()') > 0 && signOut.indexOf('clearSetupWizardDraft()') < signOut.indexOf('await firebaseSignOut('))
})

const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')

test('the answers of the set-up steps come back too, and a step nobody touched stays untouched', () => {
  const untouched = createDefaultOrgSetupSettings()
  assert.deepEqual(setupSettingsToKeep(untouched, untouched), {})

  const answers = {
    identity: { ...untouched.identity, officeAddress: { ...untouched.identity.officeAddress, town: 'London' }, logoFile: { name: 'logo.png' } as File },
    features: { ...untouched.features, payePayday: 25 },
  }
  saveSetupWizardDraft({ settings: setupSettingsToKeep(answers, untouched) })
  const next = createDefaultOrgSetupSettings()
  const restored = restoredOrgSetupSettings(readSetupWizardDraft()!.settings!, next)
  // Everything the tab can hold: a chosen logo is a file, and the first try has saved it already.
  assert.deepEqual(restored, { identity: { ...answers.identity, logoFile: null }, features: answers.features })

  // `setupAnswersGiven` compares with the untouched parts themselves.
  saveSetupWizardDraft({ settings: setupSettingsToKeep({ ...untouched, features: answers.features }, untouched) })
  const half = restoredOrgSetupSettings(readSetupWizardDraft()!.settings!, next)
  assert.equal(half.identity, next.identity)
  assert.notEqual(half.features, next.features)
})

test('the set-up page stays in place while "Start trial" makes the login, and a try given up on opens no payment page later', () => {
  const guard = source('../../components/setup/SetupAuthGuard.tsx')
  assert.match(guard, /if \(!loading && !opened\) setOpened\(true\)/)
  assert.match(guard, /if \(\(loading && !opened\) \|\| sendToCheckEmail\)/)
  const wizard = source('../../components/setup/OrgSetupWizard.tsx')
  assert.match(wizard, /if \(activationRunRef\.current === runId\) window\.location\.href = checkoutData\.url/)
  const [, checkout, claims] = [wizard, wizard.match(/CHECKOUT_OVERALL_MS = (\d+)/)?.[1], source('../auth/authClaimsRefresh.ts').match(/timeoutMs = (\d+)/)?.[1]]
  assert.ok(Number(checkout) >= Number(claims) + 20000, 'it outlasts the wait for the new login to be let into its company')
})

test('a payment that could not be confirmed is asked for again; the set-up page would lead to a second one', () => {
  const page = source('../../app/setup/success/SetupSuccessClient.tsx')
  assert.match(page, /\{sessionId \? \([\s\S]{0,300}window\.location\.reload\(\)[\s\S]{0,300}Check again/)
  assert.match(page, /href=\{`mailto:\$\{SUPPORT_EMAIL\}`\}/)
})

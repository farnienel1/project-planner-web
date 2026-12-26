/** The new-company wizard keeps the founder's details in the tab only until the company is made or somebody signs out. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { beforeEach, test } from 'node:test'
import { clearSetupWizardDraft, readSetupWizardDraft, saveSetupWizardDraft } from './setupWizardDraft.ts'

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

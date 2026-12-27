/** The new-company wizard keeps the founder's details in the tab only until the company is made or somebody signs out. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { beforeEach, test } from 'node:test'
import { createDefaultOrgSetupSettings } from './orgSetupSettings.ts'
import { clearSetupWizardDraft, readSetupWizardDraft, restoredOrgSetupSettings, saveSetupWizardDraft, setupDraftFor, setupNotices, setupSettingsToKeep } from './setupWizardDraft.ts'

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

test('cleared when the company is made and has its first details (both ways) and at sign-out, and not written again by the wizard after that', () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
  const wizard = read('../../components/setup/OrgSetupWizard.tsx')
  assert.match(wizard, /companyMade\.current = true\s+clearSetupWizardDraft\(\)\s+if \(!created\.needsEmailConfirmation\)/)
  assert.match(wizard, /if \(!draftReady \|\| companyMade\.current\) return\s+saveSetupWizardDraft\(/)
  const paid = read('../../app/setup/success/SetupSuccessClient.tsx')
  // Kept while the page after payment is open, so a reload can save them; gone on every way out, or the next company set
  // up in this tab would be answered with this one.
  assert.equal(paid.split('clearSetupWizardDraft').length, 5, 'the import, once the details are saved, and both ways out')
  assert.match(paid, /const open = \(\) => \{[^}]*clearSetupWizardDraft\(\)\s+next\(\)/)
  assert.match(paid, /clearSetupWizardDraft\(\)\s+window\.location\.href = '\/dashboard'/)
  assert.match(paid, /persistGuidedSetupDraftIfNeeded\(data\.organizationId, adminUserId, typedHere\?\.guided\)\.then\(clearSetupWizardDraft\)/)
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

test('the kept answers are only for the person and the company they were typed for', () => {
  const draft = { personId: 'ANN', companyId: 'ALPHA', step: 'plan', firstName: 'Ann', email: 'ann@x.test', organizationName: 'Alpha Ltd', settings: setupSettingsToKeep(createDefaultOrgSetupSettings(), { ...createDefaultOrgSetupSettings() }) }
  assert.equal(setupDraftFor(draft, { personId: 'ANN', resuming: '' }), draft)
  assert.equal(setupDraftFor(draft, { personId: 'ANN', resuming: 'ALPHA' }), draft)
  // Typed before "Start trial" made the login.
  const before = { ...draft, personId: undefined }
  assert.equal(setupDraftFor(before, { personId: 'ANN', resuming: '' }), before)
  // Somebody else, or nobody any more.
  for (const personId of ['BOB', '']) assert.equal(setupDraftFor(draft, { personId, resuming: '' }), null)
  assert.equal(setupDraftFor(null, { personId: 'ANN', resuming: '' }), null)
  // "Continue setup" of another company: none of Alpha's answers, its name included, are saved over it.
  for (const companyId of ['ALPHA', undefined]) {
    assert.deepEqual(setupDraftFor({ ...draft, companyId }, { personId: 'ANN', resuming: 'BETA' }), { personId: 'ANN', firstName: 'Ann', surname: undefined, mobileNumber: undefined, email: 'ann@x.test' })
  }
  const guard = source('../../components/setup/SetupAuthGuard.tsx')
  assert.match(guard, /if \(person\.uid !== uid\) setPerson\(\{ uid, page: person\.uid \? person\.page \+ 1 : person\.page \}\)/)
  assert.match(guard, /<Fragment key=\{person\.page\}>\{children\}<\/Fragment>/)
})

test('the wizard keeps and brings back every answer, only what was touched, and starts anew after the Back button', () => {
  const wizard = source('../../components/setup/OrgSetupWizard.tsx')
  assert.match(wizard, /setupDraftFor\(readSetupWizardDraft<WizardStep>\(\), openedFor\)/)
  assert.match(wizard, /if \(draft\.settings\) setOrgSetupSettings\(\(empty\) => restoredOrgSetupSettings\(draft\.settings!, empty\)\)/)
  assert.match(wizard, /if \(draft\.guided\) setGuidedData\(\(empty\) => \(\{ \.\.\.empty, \.\.\.draft\.guided \}\)\)/)
  assert.match(wizard, /orgSetupSettings === emptyOrgSetup \? \{\} : \{ settings: setupSettingsToKeep\(orgSetupSettings, emptyOrgSetup\) \}/)
  assert.match(wizard, /guidedData === emptyGuidedData \? \{\} : \{ guided: guidedData \}/)
  assert.match(wizard, /if \(!reusedPendingOrganization \|\| guidedData !== emptyGuidedData\)/)
  assert.match(wizard, /if \(event\.persisted\) window\.location\.reload\(\)\s+\}\s+window\.addEventListener\('pageshow', cameBack\)/)
  // Signed out while on the payment page: the first step, never a last step with every row empty.
  assert.match(wizard, /setPaymentCancelled\(true\)[^}]*if \(!openedFor\.personId\) return\s+setStep\('review'\)/)
  // The company an earlier try made goes with the next one.
  assert.match(wizard, /companyId \? \{ madeOrganizationId: companyId \} : \{\}/)
  assert.match(wizard, /setCompanyId\(record\.organizationId\)/)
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

const typed = (site: string) => ({
  project: { jobNumber: site ? 'P-1' : '', siteName: site, jobType: 'CAT A', startDate: '2026-07-06', endDate: '2026-08-31', clientName: 'Big Client' },
  client: { name: '', email: '', phone: '' },
  subcontractor: { name: '', tradeType: '', website: '', address: '', contactName: '', contactEmail: '', contactNumber: '' },
  wholesaler: { name: '', trade: '', address: '', accountNumber: '', contactName: '', contactEmail: '' },
  qualification: { name: '', hasEndDate: false },
  jobType: { name: '' },
})

test('the page after payment names what did not arrive, and nothing else', () => {
  const LOGO = 'Your company logo did not upload. Add it in the app under Settings → Organisation → Company details.'
  const DETAILS = 'Some of the first project, client and list details you typed are not saved yet. Look for them in the app, and add what is missing.'
  assert.deepEqual(setupNotices(null, true), [])
  assert.deepEqual(setupNotices({ guided: typed('Tower One') }, true), [])
  assert.deepEqual(setupNotices({ guided: typed('Tower One'), logoNotUploaded: true }, true), [LOGO])
  assert.deepEqual(setupNotices({ guided: typed('Tower One'), logoNotUploaded: true }, false), [LOGO, DETAILS])
  // Nothing typed, nothing known, or answers of another shape: nothing false is said, and the sign-up goes on.
  for (const draft of [null, {}, { guided: typed('') }, { guided: {} as never }]) assert.deepEqual(setupNotices(draft, false), [])
})

test('the page after payment uses only what this person typed for this company, goes on whatever happens, and asks for the founder\'s staff entry', () => {
  const page = source('../../app/setup/success/SetupSuccessClient.tsx')
  assert.match(page, /setupDraftFor\(readSetupWizardDraft\(\), \{ personId: adminUserId, resuming: data\.organizationId \}\)/)
  assert.match(page, /await withTimeout\(\s+persistGuidedSetupDraftIfNeeded\([\s\S]{0,200}?\} catch \(saveError\) \{/)
  assert.match(page, /void askForStaffEntries\(data\.organizationId\)/)
  assert.ok(page.indexOf('void askForStaffEntries(') > page.indexOf('await activateOrganizationSubscription('))
  const wizard = source('../../components/setup/OrgSetupWizard.tsx')
  assert.match(wizard, /if \(record\.logoUploaded !== undefined\) setLogoNotUploaded\(!record\.logoUploaded\)/)
  assert.match(wizard, /if \(draft\.logoNotUploaded\) setLogoNotUploaded\(true\)/)
  assert.match(wizard, /logoNotUploaded \? \{ logoNotUploaded \} : \{\}/)
})

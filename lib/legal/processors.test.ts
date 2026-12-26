import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  PROCESSOR_INVENTORY,
  PROCESSORS_NOT_USED,
  PROCESSORS_PATH,
  PROCESSORS_PUBLIC_URL,
} from './processors.ts'

test('processor inventory is the published set only', () => {
  assert.deepEqual(
    PROCESSOR_INVENTORY.map((row) => row.id),
    [
      'firebase',
      'functions',
      'push',
      'crashlytics',
      'app-check',
      'maps-google',
      'stripe',
      'netlify',
      'resend',
      'apple-on-device',
      'osm',
      'bank-holidays',
      'whatsapp',
    ]
  )
  assert.equal(PROCESSOR_INVENTORY.some((row) => /sentry|openai|analytics sdk/i.test(row.name)), false)
  assert.match(PROCESSORS_NOT_USED, /Sentry/)
  assert.doesNotMatch(PROCESSORS_NOT_USED, /Crashlytics/)
})

test('Cloud Functions region is us-central1 United States, and Resend sends the emails', () => {
  const functions = PROCESSOR_INVENTORY.find((row) => row.id === 'functions')
  assert.equal(functions?.region?.confidence, 'Certain')
  assert.match(functions?.region?.label || '', /us-central1/)
  assert.match(functions?.purpose || '', /email/)
  const resend = PROCESSOR_INVENTORY.find((row) => row.id === 'resend')
  assert.match(resend?.purpose || '', /Sends the emails of the product/)
  assert.doesNotMatch(`${resend?.purpose} ${resend?.surfaces}`, /DEBUG/)
  // What the row says is what the code does.
  const source = readFileSync(new URL('../../functions/index.js', import.meta.url), 'utf8')
  assert.match(source, /sendMessage: resendSender\(/)
})

test('Android is named on every row it uses, and not on map or postcode services', () => {
  const android = PROCESSOR_INVENTORY.filter((row) => /Android/.test(row.surfaces)).map((row) => row.id)
  assert.deepEqual(android, ['firebase', 'push', 'crashlytics', 'app-check', 'netlify', 'resend', 'bank-holidays', 'whatsapp'])
  assert.match(PROCESSOR_INVENTORY.find((row) => row.id === 'app-check')?.name || '', /Play Integrity/)
  assert.match(PROCESSOR_INVENTORY.find((row) => row.id === 'app-check')?.surfaces || '', /iOS \(App Attest\)/)
})

test('the server of the website also serves the apps, and Firebase sends the reset email when ours cannot be sent', () => {
  const row = (id: string) => PROCESSOR_INVENTORY.find((entry) => entry.id === id)
  assert.match(row('netlify')?.purpose || '', /mobile apps use the same server to delete an account and, on iOS, .* shared company documents/)
  assert.equal(row('netlify')?.surfaces, 'Web, iOS and Android')
  assert.match(row('firebase')?.purpose || '', /on the web when our own email cannot be sent/)
  // What the row says is what the code does.
  const source = readFileSync(new URL('../auth/requestPasswordReset.ts', import.meta.url), 'utf8')
  assert.match(source, /fallback === 'firebase'\) \{\s+await sendPasswordResetEmail\(/)
})

test('which place lookups the iPhone uses, and that Apple is sent the address', () => {
  const row = (id: string) => PROCESSOR_INVENTORY.find((entry) => entry.id === id)
  assert.match(row('osm')?.surfaces || '', /iOS uses OpenStreetMap tiles and postcodes\.io only/)
  assert.match(row('apple-on-device')?.purpose || '', /sent to Apple/)
  assert.equal(row('maps-google')?.surfaces, 'Web')
})

test('public processors URL is www-canonical', () => {
  assert.equal(PROCESSORS_PATH, '/processors')
  assert.equal(PROCESSORS_PUBLIC_URL, 'https://www.projectplanner.us/processors')
})

test('register-interest FAQ does not claim UK/EU Google Cloud', () => {
  const source = readFileSync(new URL('../../app/register-interest/page.tsx', import.meta.url), 'utf8')
  assert.equal(source.includes('UK/EU'), false)
  assert.match(source, /us-central1/)
})

test('login, setup and register-interest expose /privacy and /terms', () => {
  const links = readFileSync(new URL('../../components/legal/LegalLinks.tsx', import.meta.url), 'utf8')
  const login = readFileSync(new URL('../../components/auth/LoginBrandScreen.tsx', import.meta.url), 'utf8')
  const setup = readFileSync(new URL('../../components/setup/OrgSetupWizard.tsx', import.meta.url), 'utf8')
  const inviteSetup = readFileSync(new URL('../../app/setup-password/SetupPasswordClient.tsx', import.meta.url), 'utf8')
  const form = readFileSync(new URL('../../components/marketing/RegisterInterestForm.tsx', import.meta.url), 'utf8')
  const interest = readFileSync(new URL('../../app/register-interest/page.tsx', import.meta.url), 'utf8')
  assert.match(links, /PRIVACY_PATH/)
  assert.match(links, /TERMS_PATH/)
  assert.match(login, /LegalLinks/)
  assert.match(setup, /LegalLinks/)
  assert.match(inviteSetup, /LegalLinks/)
  assert.match(form, /\/privacy/)
  assert.match(form, /\/terms/)
  assert.match(interest, /\/privacy/)
  assert.match(interest, /\/terms/)
  const footer = readFileSync(new URL('../../components/marketing/MarketingShell.tsx', import.meta.url), 'utf8')
  assert.match(footer, /\/privacy/)
  assert.match(footer, /\/terms/)
  assert.match(footer, /\/processors/)
  assert.match(footer, /Cookie settings/)
})

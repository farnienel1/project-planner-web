/**
 * A founder whose first try at making a company did not reach the end (they pressed Back on the payment page, or the
 * first save was slow and landed late) makes the same company again. The security rules refuse every update in which
 * `billing` differs from what is stored, so a second try sends the name, settings and set-up answers only
 * (`unfinishedOrganizationUpdateFields`).
 *
 * The real `createPendingOrganization` runs here against the real rules on the Firestore emulator, with the real
 * Firebase login library. Only the login server is a stand-in: it answers on a local port with unsigned tokens that
 * carry the marks (`authClaimsForPerson`) the Cloud Function would set from the emulator's data.
 *
 *   npx tsx --test tests/orgSetupSecondTry.rules.test.ts   (Firestore emulator on port 8080, or RULES_PORT)
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { collection, deleteField, doc, getDoc, getDocs, setDoc, terminate, updateDoc, type Firestore } from 'firebase/firestore'
import { authClaimsFromEmulator } from './authClaimsContext.ts'
import { assertLogicalDeny as refused, assertSucceedsWithinBudget as allowed } from './rulesAssert.ts'

type Data = Record<string, unknown>
const rules = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'firestore.rules'), 'utf8')
const PORT = Number(process.env.RULES_PORT ?? 8080)
const PROJECT = `demo-second-try-${Date.now()}`
const PASSWORD = 'a-long-password-1'

let env: RulesTestEnvironment
/** Whether the Cloud Function has set the marks yet; a new login starts without them. */
let marksSet = true
const uidOf = (email: string) => `uid-${email.split('@')[0]}`
const emailOf = (uid: string) => `${uid.replace(/^uid-/, '')}@test.com`

async function unsignedToken(uid: string): Promise<string> {
  const now = Math.floor(Date.now() / 1000)
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')
  return `${part({ alg: 'none', typ: 'JWT' })}.${part({
    iss: `https://securetoken.google.com/${PROJECT}`,
    aud: PROJECT,
    sub: uid,
    user_id: uid,
    auth_time: now,
    iat: now,
    exp: now + 3600,
    email: emailOf(uid),
    email_verified: false,
    firebase: { sign_in_provider: 'password', identities: {} },
    ...(marksSet ? await authClaimsFromEmulator(env, uid) : {}),
  })}.`
}

const logins = new Set<string>()
const loginServer = createServer((request, response) => {
  let raw = ''
  request.on('data', (chunk) => (raw += chunk))
  request.on('end', async () => {
    const url = String(request.url)
    const answer = (status: number, body: unknown) => {
      response.writeHead(status, { 'Content-Type': 'application/json' })
      response.end(JSON.stringify(body))
    }
    if (url.includes('/token')) {
      const uid = String(new URLSearchParams(raw).get('refresh_token'))
      const token = await unsignedToken(uid)
      return answer(200, { access_token: token, id_token: token, refresh_token: uid, expires_in: '3600', user_id: uid })
    }
    const body = JSON.parse(raw || '{}') as Data
    if (url.includes('accounts:lookup')) {
      const uid = String(JSON.parse(Buffer.from(String(body.idToken).split('.')[1], 'base64url').toString()).sub)
      return answer(200, { users: [{ localId: uid, email: emailOf(uid), emailVerified: false, providerUserInfo: [] }] })
    }
    const email = String(body.email)
    if (url.includes('accounts:signInWithPassword') && !logins.has(email)) {
      return answer(400, { error: { code: 400, message: 'INVALID_LOGIN_CREDENTIALS' } })
    }
    logins.add(email)
    const uid = uidOf(email)
    return answer(200, { localId: uid, email, idToken: await unsignedToken(uid), refreshToken: uid, expiresIn: '3600' })
  })
})

type App = {
  create: typeof import('../lib/orgSetup/createOrganization.ts').createPendingOrganization
  second: typeof import('../lib/orgSetup/pendingOrganizationReuse.ts').unfinishedOrganizationUpdateFields
  created: typeof import('../lib/canonical/createDocuments.ts').organizationCreateFields
  defaults: typeof import('../lib/orgSetup/orgSetupSettings.ts').createDefaultOrgSetupSettings
  db: Firestore
  signOut: () => Promise<void>
}
let app: App

test.before(async () => {
  env = await initializeTestEnvironment({ projectId: PROJECT, firestore: { rules, host: '127.0.0.1', port: PORT } })
  await new Promise<void>((resolve) => loginServer.listen(0, '127.0.0.1', resolve))
  Object.assign(process.env, {
    NEXT_PUBLIC_FIREBASE_API_KEY: 'demo-api-key-for-the-emulator',
    NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: 'localhost',
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: PROJECT,
    NEXT_PUBLIC_FIREBASE_APP_ID: 'demo',
    NEXT_PUBLIC_USE_EMULATORS: '1',
    NEXT_PUBLIC_AUTH_EMULATOR_URL: `http://127.0.0.1:${(loginServer.address() as AddressInfo).port}`,
    NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST: `127.0.0.1:${PORT}`,
  })
  const [{ createPendingOrganization }, reuse, documents, settings, { getFirebaseAuth, getFirebaseDb }, { signOut }] = await Promise.all([
    import('../lib/orgSetup/createOrganization.ts'),
    import('../lib/orgSetup/pendingOrganizationReuse.ts'),
    import('../lib/canonical/createDocuments.ts'),
    import('../lib/orgSetup/orgSetupSettings.ts'),
    import('../lib/firebase/ensureFirebase.ts'),
    import('firebase/auth'),
  ])
  app = {
    create: createPendingOrganization,
    second: reuse.unfinishedOrganizationUpdateFields,
    created: documents.organizationCreateFields,
    defaults: settings.createDefaultOrgSetupSettings,
    db: getFirebaseDb(),
    signOut: () => signOut(getFirebaseAuth()),
  }
  // The emulator reads the rules at the first request, and the website gives up on a save after 6 seconds: on a busy
  // machine the first company would fail for that alone. So one is made, and tried a second time, before the tests.
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const twice = async () => {
      await app.create(founder(`warm${attempt}`))
      await app.create(founder(`warm${attempt}`))
    }
    if (await twice().then(() => true, () => false)) break
    await app.signOut()
  }
})

test.beforeEach(async () => {
  await app.signOut()
})

test.after(async () => {
  await app.signOut()
  // The starter list is filled in the background, as on the website.
  await new Promise((resolve) => setTimeout(resolve, 1500))
  await terminate(app.db)
  await env.cleanup()
  loginServer.closeAllConnections()
  loginServer.close()
})

/** What the founder fills in on the first visit. */
function answers() {
  const settings = app.defaults()
  settings.identity.currency = 'EUR'
  settings.identity.officeAddress = { addressLine1: 'Unit 4', addressLine2: '12 High Street', town: 'Leeds', county: 'West Yorkshire', postcode: 'LS1 1AA' }
  settings.features.payrollTimePolicy = { ...settings.features.payrollTimePolicy, standardDayStart: '07:15' }
  settings.features.annualLeaveDefaults = { ...settings.features.annualLeaveDefaults, daysPerYear: 31 }
  settings.features.payePayday = 25
  return settings
}

const founder = (name: string, more: Partial<Parameters<App['create']>[0]> = {}): Parameters<App['create']>[0] => ({
  email: `${name}@test.com`,
  password: PASSWORD,
  firstName: 'Fay',
  surname: 'Founder',
  organizationName: `Company of ${name}`,
  planKey: 'month',
  orgSetupSettings: answers(),
  // No logo, dashboard or starter materials: they take long on a cold emulator and are not what is tested.
  skipOptionalAssets: true,
  ...more,
})

async function stored(...segments: string[]): Promise<Data> {
  let data: Data | undefined
  await env.withSecurityRulesDisabled(async (ctx) => {
    data = (await getDoc(doc(ctx.firestore() as unknown as Firestore, segments.join('/')))).data() as Data | undefined
  })
  assert.ok(data, segments.join('/'))
  return data
}

async function companiesOf(uid: string): Promise<string[]> {
  const ids: string[] = []
  await env.withSecurityRulesDisabled(async (ctx) => {
    const snap = await getDocs(collection(ctx.firestore() as unknown as Firestore, 'organizations'))
    snap.forEach((entry) => entry.data().creatorUserId === uid && ids.push(entry.id))
  })
  return ids
}

const WRITTEN_ONCE = ['billing', 'subscription', 'members', 'creatorUserId', 'createdAt', 'teamOnboarding']
const once = (org: Data) => Object.fromEntries(WRITTEN_ONCE.map((field) => [field, org[field]]))
type Invoicing = { payePayday?: number }

test('first try, then a second try with the same name after coming back from the payment page', async () => {
  const first = await app.create(founder('ann'))
  assert.equal(first.reusedPendingOrganization, false)
  const before = await stored('organizations', first.organizationId)
  assert.equal((before.invoicing as Invoicing).payePayday, 25)

  // Back on the page: the forms are empty again, and nobody touched them.
  const second = await app.create(
    founder('ann', { orgSetupSettings: app.defaults(), setupAnswersGiven: { companyDetails: false, features: false } })
  )
  assert.equal(second.reusedPendingOrganization, true)
  assert.equal(second.organizationId, first.organizationId)
  const after = await stored('organizations', first.organizationId)
  assert.deepEqual(once(after), once(before))
  for (const field of ['name', 'currency', 'currencyCode', 'officeAddressLine1', 'officeAddressLine2', 'officeCity', 'payrollTimePolicy', 'annualLeaveDefaults', 'invoicing', 'warningDetection', 'settings']) {
    assert.deepEqual(after[field], before[field], field)
  }
  assert.equal((await stored('users', first.userId)).annualLeaveDaysPerYear, 31)
  assert.deepEqual(await companiesOf(first.userId), [first.organizationId])
})

test('a second try with another plan and other answers saves the answers, and never the billing', async () => {
  const first = await app.create(founder('bob'))
  const before = await stored('organizations', first.organizationId)
  const changed = answers()
  changed.identity.currency = 'USD'
  changed.identity.officeAddress = { addressLine1: '99 Low Road', addressLine2: '', town: 'York', county: '', postcode: 'YO1 1AA' }
  changed.features.payrollTimePolicy = { ...changed.features.payrollTimePolicy, standardDayStart: '09:00' }
  changed.features.payePayday = null
  const second = await app.create(founder('bob', { planKey: 'year', organizationName: 'COMPANY OF BOB', orgSetupSettings: changed }))
  assert.equal(second.organizationId, first.organizationId)
  const after = await stored('organizations', first.organizationId)
  assert.deepEqual(once(after), once(before))
  assert.equal(after.name, 'COMPANY OF BOB')
  assert.equal(after.currencyCode, 'USD')
  assert.equal((after.settings as Data).currencyCode, 'USD')
  assert.equal((after.payrollTimePolicy as Data).standardDayStart, '09:00')
  assert.equal('payePayday' in (after.invoicing as Invoicing), false)
  assert.equal(after.officeAddressLine1, '99 Low Road')
  assert.equal('officeAddressLine2' in after, false, 'the old second line is not kept under the new address')
})

for (const landed of [true, false]) {
  test(`a second try after a first save that gave up waiting (${landed ? 'it landed late' : 'it is still on its way'})`, async () => {
    const name = landed ? 'cat' : 'dan'
    const uid = uidOf(`${name}@test.com`)
    // The login exists; the company's own save outlived its 6 seconds, so none of the later steps ran.
    marksSet = false
    const { createUserWithEmailAndPassword } = await import('firebase/auth')
    const { getFirebaseAuth } = await import('../lib/firebase/ensureFirebase.ts')
    await createUserWithEmailAndPassword(getFirebaseAuth(), `${name}@test.com`, PASSWORD)
    const id = crypto.randomUUID()
    const now = new Date()
    const late = setDoc(doc(app.db, 'organizations', id), app.created({ name: `Company of ${name}`, creatorUserId: uid, planKey: 'month', createdAt: now, updatedAt: now })!)
    if (landed) await late
    marksSet = true
    const second = await app.create(founder(name))
    await late
    assert.equal(second.organizationId, id)
    assert.equal(second.reusedPendingOrganization, true)
    const org = await stored('organizations', id)
    assert.equal(org.currencyCode, 'EUR')
    assert.deepEqual(org.members, { [uid]: 'admin' })
    assert.equal((org.billing as Data).status, 'pending')
    assert.equal((await stored('users', uid)).organizationId, id)
    assert.deepEqual(await companiesOf(uid), [id])
  })
}

test('somebody with a company already: a second try at another company', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore() as unknown as Firestore
    await setDoc(doc(db, 'organizations', '0a11aaaa-1111-4111-8111-aaaaaaaaaaaa'), {
      name: 'Running company', creatorUserId: 'uid-eve', members: { 'uid-eve': 'admin' },
      subscription: { status: 'active' }, billing: { status: 'active', accessOpen: true },
    })
    await setDoc(doc(db, 'users', 'uid-eve'), {
      organizationId: '0a11aaaa-1111-4111-8111-aaaaaaaaaaaa', email: 'eve@test.com', firstName: 'Eve', surname: 'Two', role: 'admin',
      adminAccess: true, isSuperAdmin: true, isActive: true, passwordSet: true, accountConfirmed: true,
    })
  })
  const first = await app.create(founder('eve', { allowAdditionalOrganization: true }))
  // "Continue setup" names the company, and may name it differently.
  const second = await app.create(
    founder('eve', { allowAdditionalOrganization: true, resumeOrganizationId: first.organizationId, organizationName: 'Second company' })
  )
  assert.equal(second.organizationId, first.organizationId)
  assert.equal((await stored('organizations', first.organizationId)).name, 'Second company')
  assert.equal((await stored('users', 'uid-eve')).organizationId, '0a11aaaa-1111-4111-8111-aaaaaaaaaaaa')
})

test('the founder still cannot change the billing, whole or in part, nor give the company to somebody else', async () => {
  const { organizationId, userId } = await app.create(founder('fred'))
  const ref = doc(app.db, 'organizations', organizationId)
  const { billing } = await stored('organizations', organizationId)
  const now = new Date()
  // What a second try used to send: the whole shape of a new company, with the time of now in `billing`.
  await refused(setDoc(ref, app.created({ name: 'Company of fred', creatorUserId: userId, planKey: 'month', createdAt: now, updatedAt: now })!, { merge: true }))
  await refused(updateDoc(ref, { billing: { ...(billing as Data), status: 'active' } }))
  for (const change of [{ 'billing.status': 'active' }, { 'billing.trialUsed': true }, { 'billing.accessOpen': true }, { billing: deleteField() }]) {
    await refused(updateDoc(ref, change))
  }
  await refused(updateDoc(ref, { creatorUserId: 'uid-ann' }))
  // The second try's own fields hold none of them, whatever the answers are.
  const { set, remove } = app.second(
    app.created({ name: 'Company of fred', creatorUserId: userId, planKey: 'year', createdAt: now, updatedAt: now, settings: { currencyCode: 'GBP' }, setupFields: { currency: 'GBP' } })!,
    { companyDetails: true, features: true }
  )
  assert.deepEqual(Object.keys(set).sort(), ['currency', 'name', 'settings.currencyCode', 'updatedAt'])
  assert.deepEqual(remove, [])
  await allowed(updateDoc(ref, set))
})

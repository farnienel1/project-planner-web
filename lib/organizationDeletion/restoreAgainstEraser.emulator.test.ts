import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { NextRequest } from 'next/server'
import { PLATFORM_OWNER_EMAIL } from '../canonical/passwordPolicy.ts'
import { encodeMfaOk } from '../auth/mfa/mfaCookies.ts'
import { mfaCookieName, shouldSecureMfaCookies } from '../auth/mfa/mfaCookiePolicy.ts'
import { POST as ownerRestore } from '../../app/api/owner/restore-organisation/route.ts'
import { POST as superAdminRestore } from '../../app/api/organization/restore/route.ts'

/**
 * A restore and the daily eraser at the same time (rulebook §20): at every moment the restore either wins whole or is
 * refused. The real routes, the real eraser with its real Firestore access and this repo's security rules, against the
 * Firestore emulator. Skipped without one, so in `npm test` and CI. It needs firebase-admin (functions/node_modules):
 *
 *   NODE_PATH=functions/node_modules FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 npx tsx --test lib/organizationDeletion/restoreAgainstEraser.emulator.test.ts
 *
 * Each case stops the restore before its j-th request and the eraser before its k-th step, lets the restore finish
 * first, then the eraser. All pairs are tried, then the two at full speed with random pauses.
 */
const HOST = process.env.FIRESTORE_EMULATOR_HOST
const PROJECT = 'demo-restore-eraser'
const ORG = '3F2504E0-4F89-41D3-9A0C-0305E82C3301'
const DAY = 86400000
const options = { skip: !HOST && 'FIRESTORE_EMULATOR_HOST is not set', timeout: 900_000 }
const load = createRequire(import.meta.url)
const ENV = ['NEXT_PUBLIC_FIREBASE_API_KEY', 'NEXT_PUBLIC_FIREBASE_PROJECT_ID', 'FIREBASE_SERVICE_ACCOUNT_JSON', 'GOOGLE_APPLICATION_CREDENTIALS'] as const
const realEnv = Object.fromEntries(ENV.map((name) => [name, process.env[name]]))
const realFetch = globalThis.fetch
const realError = console.error

let db: any
let eraser: any
let canonical: any
/** Called before every Firestore request of the restore. */
let beforeRequest: () => Promise<void> = async () => {}

function gate(stopAt: number) {
  let count = 0
  let open = () => {}
  let arrived = () => {}
  const opened = new Promise<void>((resolve) => (open = resolve))
  const reached = new Promise<void>((resolve) => (arrived = resolve))
  return {
    pass: async () => {
      count += 1
      if (count !== stopAt) return
      arrived()
      await opened
    },
    reached,
    open: () => open(),
    count: () => count,
  }
}

const PEOPLE = {
  'super admin': { uid: 'CREATOR', email: 'creator@x.com' },
  'platform owner': { uid: 'OWNER-UID', email: PLATFORM_OWNER_EMAIL },
} as const
type Who = keyof typeof PEOPLE

/** The unsigned token the emulator accepts; the security rules read it like a real one. */
function tokenOf(who: Who) {
  const { uid, email } = PEOPLE[who]
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const now = Math.floor(Date.now() / 1000)
  return `${part({ alg: 'none', typ: 'JWT' })}.${part({ iss: `https://securetoken.google.com/${PROJECT}`, aud: PROJECT, sub: uid, user_id: uid, email, email_verified: true, auth_time: now, iat: now, exp: now + 3600, firebase: { sign_in_provider: 'password', identities: {} } })}.`
}

before(async () => {
  if (!HOST) return
  console.error = () => {}
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  process.env.NEXT_PUBLIC_FIREBASE_API_KEY = 'test-key'
  process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID = PROJECT
  process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({
    client_email: 'restore-test@demo.iam.gserviceaccount.com',
    private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    project_id: PROJECT,
  })
  delete process.env.GOOGLE_APPLICATION_CREDENTIALS
  const rules = readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8')
  const loaded = await realFetch(`http://${HOST}/emulator/v1/projects/${PROJECT}:securityRules`, { method: 'PUT', body: JSON.stringify({ rules: { files: [{ name: 'firestore.rules', content: rules }] } }) })
  assert.ok(loaded.ok, await loaded.text())
  const { initializeApp } = load('firebase-admin/app')
  const { getFirestore } = load('firebase-admin/firestore')
  db = getFirestore(initializeApp({ projectId: PROJECT }, `restore-${Date.now()}`))
  eraser = load('../../functions/organizationEraser.js')
  canonical = load('../../functions/loadCanonical.js')
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (url.startsWith('https://oauth2.googleapis.com/token')) return new Response(JSON.stringify({ access_token: 'owner' }))
    if (url.includes('accounts:lookup')) {
      const { idToken } = JSON.parse(String(init?.body)) as { idToken: string }
      const claims = JSON.parse(Buffer.from(idToken.split('.')[1], 'base64url').toString()) as { sub: string; email: string }
      return new Response(JSON.stringify({ users: [{ localId: claims.sub, email: claims.email, emailVerified: true }] }))
    }
    await beforeRequest()
    // "owner" is the server's token here: the emulator lets it past the rules, as Google does with the real one.
    return realFetch(url.replace('https://firestore.googleapis.com', `http://${HOST}`), init)
  }) as typeof fetch
})

after(async () => {
  globalThis.fetch = realFetch
  console.error = realError
  for (const name of ENV) {
    if (realEnv[name] === undefined) delete process.env[name]
    else process.env[name] = realEnv[name]
  }
  if (db) await db.terminate()
})

async function seed(restoreBy: 'super_admin' | 'platform_owner') {
  await realFetch(`http://${HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' })
  const batch = db.batch()
  const now = Date.now()
  for (const [path, data] of Object.entries({
    'platformConfig/app': { organizationErasureEnabled: true },
    [`organizations/${ORG}`]: { name: 'Due Ltd', creatorUserId: 'CREATOR', members: { CREATOR: 'admin', MATE: 'operative' }, deletion: { status: 'scheduled', requestedAt: new Date(now - 31 * DAY), requestedBy: 'CREATOR', eraseAfter: new Date(now - DAY), restoreBy } },
    [`organizations/${ORG}/bookings/b1`]: { operativeId: 'MATE' },
    'users/CREATOR': { email: 'creator@x.com', organizationId: ORG, isSuperAdmin: true },
    [`users/CREATOR/orgMemberships/${ORG}`]: { organizationId: ORG },
    'users/MATE': { email: 'mate@x.com', organizationId: ORG },
    'invitations/i1': { organizationId: ORG },
    'webauthnCredentials/c1': { uid: 'CREATOR' },
  })) batch.set(db.doc(path), data)
  await batch.commit()
  return { logins: new Set(['CREATOR', 'MATE']), files: new Set(['logo.png']) }
}

async function everything(world: { logins: Set<string>; files: Set<string> }) {
  const docs: Record<string, any> = {}
  for (const name of ['organizations', 'users', 'invitations', 'webauthnCredentials', 'erasedOrganizations']) {
    for (const row of (await db.collection(name).get()).docs) docs[row.ref.path] = row.data()
  }
  for (const path of [`organizations/${ORG}/bookings`, `users/CREATOR/orgMemberships`]) {
    for (const row of (await db.collection(path).get()).docs) docs[row.ref.path] = row.data()
  }
  return { docs, logins: [...world.logins].sort(), files: [...world.files] }
}

function runEraser(world: { logins: Set<string>; files: Set<string> }, step: () => Promise<void> = async () => {}) {
  const store = eraser.createAdminEraserStore(db)
  for (const name of Object.keys(store)) {
    const real = store[name].bind(store)
    store[name] = async (...args: unknown[]) => {
      await step()
      return real(...args)
    }
  }
  return eraser.eraseDueOrganizations({
    canonical,
    store,
    deleteStoragePrefix: async () => {
      await step()
      world.files.clear()
    },
    deleteAuthUser: async (uid: string) => {
      await step()
      world.logins.delete(uid)
    },
    authEmail: async (uid: string) => {
      await step()
      return `${uid.toLowerCase()}@x.com`
    },
  })
}

let ip = 0
async function restore(who: Who): Promise<number> {
  const owner = who === 'platform owner'
  const text = JSON.stringify(owner ? { orgId: ORG } : { organizationId: ORG })
  ip += 1
  const request = new NextRequest('http://localhost/api/restore', {
    method: 'POST',
    headers: { authorization: `Bearer ${tokenOf(who)}`, 'content-type': 'application/json', 'content-length': String(text.length), 'x-forwarded-for': `198.51.${100 + Math.floor(ip / 250)}.${ip % 250}` },
    body: text,
  })
  if (owner) request.cookies.set(mfaCookieName('ok', shouldSecureMfaCookies(request)), encodeMfaOk(PEOPLE[who].uid, Date.now() + 3600_000, Date.now()))
  return (await (owner ? ownerRestore(request) : superAdminRestore(request))).status
}

/** An app that goes round the website: the super admin's own token straight to Firestore, as the security rules allow. */
async function restoreDirectly(): Promise<number> {
  const path = `projects/${PROJECT}/databases/(default)/documents`
  await beforeRequest()
  const response = await realFetch(`http://${HOST}/v1/${path}:commit`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${tokenOf('super admin')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ writes: [{ update: { name: `${path}/organizations/${ORG}`, fields: { updatedBy: { stringValue: 'CREATOR' } } }, updateMask: { fieldPaths: ['deletion', 'updatedBy'] }, currentDocument: { exists: true } }] }),
  })
  return response.status
}

/** Whole or refused: every document, login and file as it was, or nothing left but the record. True = restored. */
async function wholeOrRefused(world: Awaited<ReturnType<typeof seed>>, start: Awaited<ReturnType<typeof everything>>, status: number, where: string) {
  const end = await everything(world)
  if (status === 200) {
    const { deletion, ...org } = start.docs[`organizations/${ORG}`]
    assert.ok(deletion)
    const { updatedAt, updatedBy, updatedFrom, ...now } = end.docs[`organizations/${ORG}`] || {}
    assert.deepEqual(now, org, `${where}: the company as it was`)
    assert.deepEqual({ ...end, docs: { ...end.docs, [`organizations/${ORG}`]: null } }, { ...start, docs: { ...start.docs, [`organizations/${ORG}`]: null } }, `${where}: nothing of it gone, and no record`)
    return true
  }
  assert.deepEqual(Object.keys(end.docs), [`erasedOrganizations/${ORG}`], `${where}: refused (${status}), so erased whole and not created again`)
  assert.equal(end.docs[`erasedOrganizations/${ORG}`].status, 'erased', where)
  assert.deepEqual([end.logins, end.files], [[], []], where)
  return false
}

const WAYS: [string, 'super_admin' | 'platform_owner', () => Promise<number>][] = [
  ['the super admin on the website', 'super_admin', () => restore('super admin')],
  ['the platform owner, company deleted by its super admin', 'super_admin', () => restore('platform owner')],
  ['the platform owner, company deleted with its last account', 'platform_owner', () => restore('platform owner')],
  ['the super admin past the website', 'super_admin', restoreDirectly],
]

for (const [name, restoreBy, go] of WAYS) {
  test(`${name}: stopped at every request, against the eraser stopped at every step`, options, async () => {
    // How long each is when nothing gets in its way.
    let world = await seed(restoreBy)
    const requests = gate(0)
    beforeRequest = requests.pass
    assert.equal(await go(), 200)
    world = await seed(restoreBy)
    const steps = gate(0)
    await runEraser(world, steps.pass)
    assert.ok(steps.count() > 15)
    const seen = { restored: 0, refused: 0 }
    for (let j = 1; j <= requests.count(); j += 1) {
      for (let k = 1; k <= steps.count(); k += 1) {
        world = await seed(restoreBy)
        const start = await everything(world)
        const restoring = gate(j)
        const erasing = gate(k)
        beforeRequest = restoring.pass
        const answer = go()
        await Promise.race([restoring.reached, answer])
        const erased = runEraser(world, erasing.pass)
        await Promise.race([erasing.reached, erased])
        restoring.open()
        const status = await answer
        erasing.open()
        await erased
        seen[(await wholeOrRefused(world, start, status, `request ${j}, step ${k}`)) ? 'restored' : 'refused'] += 1
      }
    }
    // Both ends are really reached, or the test proves nothing.
    assert.ok(seen.restored > 0 && seen.refused > 0, JSON.stringify(seen))
    console.log(`# ${name}: ${requests.count()} requests x ${steps.count()} steps, ${JSON.stringify(seen)}`)
  })
}

test('all ways at full speed with random pauses', options, async () => {
  const seen = { restored: 0, refused: 0 }
  const pause = (max: number) => new Promise((resolve) => setTimeout(resolve, Math.random() * max))
  const slowly = async () => void (await pause(3))
  // The restore starts anywhere in the time an erasure takes here, so that each of them comes first now and then.
  const unhindered = await seed('super_admin')
  const began = Date.now()
  await runEraser(unhindered, slowly)
  const length = Date.now() - began
  for (let round = 0; round < 200; round += 1) {
    const [name, restoreBy, go] = WAYS[round % WAYS.length]
    const world = await seed(restoreBy)
    const start = await everything(world)
    beforeRequest = async () => void (await pause(4))
    const [status] = await Promise.all([pause(length).then(go), pause(20).then(() => runEraser(world, slowly))])
    // The eraser may have lost the race for its turn (it is not due then) or finished; a second run settles nothing new.
    await runEraser(world)
    seen[(await wholeOrRefused(world, start, status, `${name}, round ${round}`)) ? 'restored' : 'refused'] += 1
  }
  assert.ok(seen.restored > 0 && seen.refused > 0, JSON.stringify(seen))
  console.log(`# at full speed: ${JSON.stringify(seen)}`)
})

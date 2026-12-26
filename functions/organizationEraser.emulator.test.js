'use strict'

/**
 * The organisation eraser against the Firestore emulator (rulebook 1.15.0 §20). Not part of CI or `npm test`: it
 * needs a running emulator.
 *
 * Run:
 *   firebase emulators:start --only firestore          # or: java -jar cloud-firestore-emulator-*.jar --port 8080
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node --test functions/organizationEraser.emulator.test.js
 *
 * Storage and Auth are stubbed (recorded calls). The admin SDK store (`createAdminEraserStore`) is the real one, so
 * the queries, the collection-group membership query and `recursiveDelete` run against the emulator.
 */

const test = require('node:test')
const assert = require('node:assert/strict')
const { initializeApp } = require('firebase-admin/app')
const { getFirestore, Timestamp } = require('firebase-admin/firestore')
const canonical = require('./loadCanonical')
const { createAdminEraserStore, eraseDueOrganizations } = require('./organizationEraser')

const HOST = process.env.FIRESTORE_EMULATOR_HOST
const PROJECT = 'demo-eraser-115'
const DAY = 86400000

test('eraser on the emulator: switch off changes nothing; on erases only org A; a second run does nothing', { skip: !HOST && 'FIRESTORE_EMULATOR_HOST is not set' }, async () => {
  const app = initializeApp({ projectId: PROJECT }, `eraser-${Date.now()}`)
  const db = getFirestore(app)
  await fetch(`http://${HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' })

  const now = Date.now()
  const seed = {
    'organizations/ORG-A': {
      name: 'Alpha Ltd',
      creatorUserId: 'ONLY-A',
      members: { 'ONLY-A': 'admin', BOTH: 'manager' },
      deletion: { status: 'scheduled', requestedAt: Timestamp.fromMillis(now - 61 * DAY), requestedBy: 'ONLY-A', eraseAfter: Timestamp.fromMillis(now - DAY), restoreBy: 'super_admin' },
    },
    'organizations/ORG-A/clients/c1': { name: 'A client' },
    'organizations/ORG-A/bookings/b1': { operativeId: 'ONLY-A' },
    'organizations/ORG-A/userEmails/only-a@x.com': { userId: 'ONLY-A' },
    'organizations/ORG-A/userEmails/both@x.com': { userId: 'BOTH' },
    'organizations/ORG-B': { name: 'Beta Ltd', creatorUserId: 'ONLY-B', members: { 'ONLY-B': 'admin', BOTH: 'operative', 'LISTED-B': 'operative' } },
    'organizations/ORG-B/clients/c1': { name: 'B client' },
    'organizations/ORG-B/userEmails/both@x.com': { userId: 'BOTH' },
    'users/ONLY-A': { email: 'only-a@x.com', organizationId: 'ORG-A' },
    'users/ONLY-A/private/taxIds': { utrNumber: '123' },
    'users/ONLY-A/orgMemberships/ORG-A': { organizationId: 'ORG-A', role: 'admin' },
    'users/BOTH': { email: 'both@x.com', organizationId: 'ORG-A' },
    'users/BOTH/orgMemberships/ORG-A': { organizationId: 'ORG-A', role: 'manager' },
    'users/BOTH/orgMemberships/ORG-B': { organizationId: 'ORG-B', role: 'operative' },
    'users/ONLY-B': { email: 'only-b@x.com', organizationId: 'ORG-B' },
    'users/ONLY-B/orgMemberships/ORG-B': { organizationId: 'ORG-B', role: 'admin' },
    // 1.54.1: name ORG-A, no membership documents, but belong to ORG-C as its creator / on ORG-B's members map.
    'organizations/ORG-C': { name: 'Gamma Ltd', creatorUserId: 'FOUNDER-C', members: {} },
    'users/FOUNDER-C': { email: 'founder-c@x.com', organizationId: 'ORG-A' },
    'users/LISTED-B': { email: 'listed-b@x.com', organizationId: 'ORG-A' },
    'invitations/inv-a': { organizationId: 'ORG-A', email: 'new-a@x.com' },
    'invitations/inv-b': { organizationId: 'ORG-B', email: 'new-b@x.com' },
    'complianceShareLinks/link-a': { organizationId: 'ORG-A' },
    'complianceShareLinks/link-b': { organizationId: 'ORG-B' },
    'complianceAudit/log-a': { organizationId: 'ORG-A' },
    'accountConfirmations/confirm-a': { organizationId: 'ORG-A', email: 'only-a@x.com' },
    'accountConfirmations/confirm-b': { organizationId: 'ORG-B', email: 'only-b@x.com' },
    'supportRequests/request-a': { orgId: 'ORG-A', suggestedEmail: 'both@x.com' },
    'supportRequests/request-b': { orgId: 'ORG-B', suggestedEmail: 'only-b@x.com' },
    'webauthnCredentials/c_only-a': { uid: 'ONLY-A' },
    'webauthnCredentials/c_both': { uid: 'BOTH' },
  }
  for (const [path, data] of Object.entries(seed)) await db.doc(path).set(data)

  async function snapshot() {
    const out = {}
    for (const path of [...Object.keys(seed), 'erasedOrganizations/ORG-A']) {
      const doc = await db.doc(path).get()
      if (doc.exists) out[path] = JSON.stringify(doc.data())
    }
    return out
  }
  const storageCalls = []
  const authCalls = []
  const deps = {
    canonical,
    store: createAdminEraserStore(db),
    deleteStoragePrefix: async (prefix) => {
      storageCalls.push(prefix)
    },
    deleteAuthUser: async (uid) => {
      authCalls.push(uid)
    },
    authEmail: async (uid) => `${uid.toLowerCase()}@x.com`,
    logger: { info() {}, warn() {} },
  }

  // Switch missing, then explicitly false: a dry run that reports org A only and changes nothing.
  const before = await snapshot()
  for (const value of [undefined, false]) {
    if (value !== undefined) await db.doc('platformConfig/app').set({ organizationErasureEnabled: value })
    const report = await eraseDueOrganizations(deps)
    assert.deepEqual(report.map((row) => [row.orgId, row.dryRun]), [['ORG-A', true]])
    assert.deepEqual(report[0].counts, { usersDeleted: 1, usersKept: 3, memberships: 2, invitations: 1, otherRecords: 3, passkeys: 1, loginsPending: 0 })
    assert.deepEqual(await snapshot(), before)
    assert.deepEqual(storageCalls, [])
    assert.deepEqual(authCalls, [])
  }

  // Switch on: org A goes, org B and the shared person's B side stay.
  await db.doc('platformConfig/app').set({ organizationErasureEnabled: true })
  const report = await eraseDueOrganizations(deps)
  assert.deepEqual(report.map((row) => [row.orgId, row.dryRun]), [['ORG-A', false]])
  const after = await snapshot()
  const gone = Object.keys(before).filter((path) => !(path in after))
  assert.deepEqual(gone.sort(), [
    'accountConfirmations/confirm-a',
    'complianceShareLinks/link-a',
    'invitations/inv-a',
    'organizations/ORG-A',
    'organizations/ORG-A/bookings/b1',
    'organizations/ORG-A/clients/c1',
    'organizations/ORG-A/userEmails/both@x.com',
    'organizations/ORG-A/userEmails/only-a@x.com',
    'supportRequests/request-a',
    'users/BOTH/orgMemberships/ORG-A',
    'users/ONLY-A',
    'users/ONLY-A/orgMemberships/ORG-A',
    'users/ONLY-A/private/taxIds',
    'webauthnCredentials/c_only-a',
  ])
  for (const path of Object.keys(before)) {
    if (path in after) assert.equal(after[path], before[path], `${path} untouched`)
  }
  const audit = (await db.doc('erasedOrganizations/ORG-A').get()).data()
  assert.equal(audit.name, 'Alpha Ltd')
  assert.equal(audit.status, 'erased')
  assert.deepEqual(Object.keys(audit).sort(), ['erasedAt', 'name', 'status'])
  assert.deepEqual(storageCalls, ['organizations/ORG-A/'])
  assert.deepEqual(authCalls, ['ONLY-A'])

  // A second run finds nothing due and changes nothing.
  const settled = await snapshot()
  assert.deepEqual(await eraseDueOrganizations(deps), [])
  assert.deepEqual(await snapshot(), settled)
  assert.equal(authCalls.length, 1)
})

test('eraser on the emulator: a half finished erase and a login that would not go are taken up the next day; a restored company is not', { skip: !HOST && 'FIRESTORE_EMULATOR_HOST is not set' }, async () => {
  const app = initializeApp({ projectId: PROJECT }, `eraser-resume-${Date.now()}`)
  const db = getFirestore(app)
  await fetch(`http://${HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' })
  const now = Date.now()
  const seed = {
    'platformConfig/app': { organizationErasureEnabled: true },
    'organizations/ORG-A': { name: 'Alpha Ltd', creatorUserId: 'ONLY-A', deletion: { status: 'scheduled', eraseAfter: Timestamp.fromMillis(now - DAY) } },
    'organizations/ORG-A/bookings/b1': { operativeId: 'ONLY-A' },
    'users/ONLY-A': { email: 'only-a@x.com', organizationId: 'ORG-A' },
    // Kept when their own company was erased, because of ORG-A; one is only just setting a company up; one is the platform owner.
    'erasedOrganizations/OLD': { name: 'Old Ltd', erasedAt: Timestamp.fromMillis(now - 40 * DAY), status: 'erased' },
    'users/HOMELESS': { email: 'homeless@x.com', organizationId: 'organizations/OLD' },
    'users/HOMELESS/orgMemberships/ORG-A': { organizationId: 'ORG-A' },
    'users/FRESH': { email: 'fresh@x.com', organizationId: 'NEW' },
    'users/FRESH/orgMemberships/ORG-A': { organizationId: 'ORG-A' },
    'users/PLATFORM': { organizationId: 'ORG-A' },
    // Its document is gone, one below it is not: what a partly failed `recursiveDelete` leaves.
    'organizations/HALF/bookings/b1': { operativeId: 'X' },
    'erasedOrganizations/HALF': { name: 'Half Ltd', erasedAt: Timestamp.fromMillis(now - DAY), status: 'erasing' },
    'organizations/RESTORED': { name: 'Restored Ltd', creatorUserId: 'BACK' },
    'organizations/RESTORED/bookings/b1': { operativeId: 'BACK' },
    'users/BACK': { email: 'back@x.com', organizationId: 'RESTORED' },
    'erasedOrganizations/RESTORED': { name: 'Restored Ltd', erasedAt: Timestamp.fromMillis(now - DAY), status: 'erasing', pendingLogins: ['BACK', 'GONE'] },
  }
  for (const [path, data] of Object.entries(seed)) await db.doc(path).set(data)
  const exists = async (path) => (await db.doc(path).get()).exists
  const row = async (id) => (await db.doc(`erasedOrganizations/${id}`).get()).data()

  let authWorks = false
  const authCalls = []
  const deps = {
    canonical,
    store: createAdminEraserStore(db),
    deleteStoragePrefix: async () => {},
    deleteAuthUser: async (uid) => {
      authCalls.push(uid)
      if (!authWorks) throw Object.assign(new Error('try later'), { code: 'auth/internal-error' })
    },
    authEmail: async (uid) => (uid === 'PLATFORM' ? 'info@projectplanner.us' : `${uid.toLowerCase()}@x.com`),
    logger: { info() {}, warn() {}, error() {} },
  }
  const first = await eraseDueOrganizations(deps)
  assert.deepEqual(first.map((r) => [r.orgId, r.finished]), [['ORG-A', false], ['HALF', true]])
  assert.deepEqual([(await row('ORG-A')).status, (await row('ORG-A')).pendingLogins.sort()], ['erasing', ['HOMELESS', 'ONLY-A']])
  for (const path of ['organizations/ORG-A', 'organizations/ORG-A/bookings/b1', 'users/ONLY-A', 'users/HOMELESS', 'organizations/HALF/bookings/b1']) assert.equal(await exists(path), false, path)
  assert.deepEqual(Object.keys(await row('HALF')).sort(), ['erasedAt', 'name', 'status'])
  assert.equal((await row('HALF')).status, 'erased')

  authWorks = true
  assert.deepEqual((await eraseDueOrganizations(deps)).map((r) => [r.orgId, r.finished]), [['ORG-A', true]])
  assert.deepEqual(Object.keys(await row('ORG-A')).sort(), ['erasedAt', 'name', 'status'])
  assert.equal((await row('ORG-A')).name, 'Alpha Ltd')
  assert.deepEqual(await eraseDueOrganizations(deps), [])
  assert.deepEqual(authCalls.sort(), ['HOMELESS', 'HOMELESS', 'ONLY-A', 'ONLY-A'])
  // Its old row is taken back, or its next restore would be refused; nothing else of it is touched.
  assert.deepEqual(await row('RESTORED'), { ...seed['erasedOrganizations/RESTORED'], status: 'restored' })
  for (const path of ['users/FRESH', 'users/PLATFORM', 'organizations/RESTORED', 'organizations/RESTORED/bookings/b1', 'users/BACK']) assert.deepEqual((await db.doc(path).get()).data(), seed[path], path)
})

test('eraser on the emulator: a company that is still being charged is left whole, also when that is written while the run reads; cancelled, it goes', { skip: !HOST && 'FIRESTORE_EMULATOR_HOST is not set' }, async () => {
  const app = initializeApp({ projectId: PROJECT }, `eraser-renewing-${Date.now()}`)
  const db = getFirestore(app)
  await fetch(`http://${HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' })
  const org = { name: 'Alpha Ltd', creatorUserId: 'ONLY-A', billing: { status: 'past_due' }, deletion: { status: 'scheduled', eraseAfter: Timestamp.fromMillis(Date.now() - DAY), restoreBy: 'super_admin' } }
  await db.doc('platformConfig/app').set({ organizationErasureEnabled: true })
  await db.doc('organizations/ORG-A').set(org)
  await db.doc('organizations/ORG-A/bookings/b1').set({ operativeId: 'ONLY-A' })
  await db.doc('users/ONLY-A').set({ email: 'only-a@x.com', organizationId: 'ORG-A' })
  const store = createAdminEraserStore(db)
  const logins = new Set(['ONLY-A'])
  const deps = {
    canonical,
    store,
    deleteStoragePrefix: async () => {},
    deleteAuthUser: async (uid) => {
      logins.delete(uid)
    },
    authEmail: async (uid) => `${uid.toLowerCase()}@x.com`,
    logger: { info() {}, warn() {}, error() {} },
  }
  const whole = async (expected) => {
    assert.deepEqual((await db.doc('organizations/ORG-A').get()).data(), expected)
    for (const path of ['organizations/ORG-A/bookings/b1', 'users/ONLY-A']) assert.equal((await db.doc(path).get()).exists, true, path)
    assert.equal((await db.doc('erasedOrganizations/ORG-A').get()).exists, false)
    assert.ok(logins.has('ONLY-A'))
  }
  assert.deepEqual(await eraseDueOrganizations(deps), [{ orgId: 'ORG-A', dryRun: false, stillRenewing: true }])
  await whole(org)

  // Ended when the run looks, charged again before it marks the company: the transaction reads it once more.
  await db.doc('organizations/ORG-A').update({ billing: { status: 'canceled' } })
  const read = store.recordsOfOrganization
  store.recordsOfOrganization = async (orgId) => {
    await db.doc('organizations/ORG-A').update({ billing: { status: 'active' } })
    return read(orgId)
  }
  assert.deepEqual(await eraseDueOrganizations(deps), [])
  store.recordsOfOrganization = read
  await whole({ ...org, billing: { status: 'active' } })

  await db.doc('organizations/ORG-A').update({ 'billing.cancelAtPeriodEnd': true })
  assert.deepEqual((await eraseDueOrganizations(deps)).map((row) => [row.orgId, row.finished]), [['ORG-A', true]])
  for (const path of ['organizations/ORG-A', 'organizations/ORG-A/bookings/b1', 'users/ONLY-A']) assert.equal((await db.doc(path).get()).exists, false, path)
  assert.equal(logins.size, 0)
})

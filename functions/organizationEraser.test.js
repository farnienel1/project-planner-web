'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const canonical = require('./loadCanonical')
const { ORGANIZATION_RECORD_COLLECTIONS, erasureSummary, eraseDueOrganizations } = require('./organizationEraser')

const DAY = 86400000
const NOW = Date.UTC(2027, 0, 10)

function fakeWorld() {
  const docs = new Map([
    ['organizations/DUE', { name: 'Due Ltd', members: { SOLE: 'admin', BOTH: 'manager' }, deletion: { status: 'scheduled', requestedAt: new Date(NOW - 61 * DAY), eraseAfter: new Date(NOW - DAY), restoreBy: 'super_admin' } }],
    ['organizations/DUE/clients/c1', { name: 'Client' }],
    ['organizations/DUE/userEmails/sole@x.com', { userId: 'SOLE' }],
    ['organizations/LATER', { name: 'Later Ltd', deletion: { status: 'scheduled', requestedAt: new Date(NOW - 10 * DAY), eraseAfter: new Date(NOW + 50 * DAY) } }],
    ['organizations/LIVE', { name: 'Live Ltd' }],
    ['users/SOLE', { email: 'sole@x.com', organizationId: 'DUE' }],
    ['users/SOLE/private/taxIds', { utrNumber: '1' }],
    ['users/SOLE/orgMemberships/DUE', { organizationId: 'DUE' }],
    ['users/BOTH', { email: 'both@x.com', organizationId: 'DUE' }],
    ['users/BOTH/orgMemberships/DUE', { organizationId: 'DUE' }],
    ['users/BOTH/orgMemberships/LIVE', { organizationId: 'LIVE' }],
    ['users/OWNER', { email: 'info@projectplanner.us', organizationId: 'DUE' }],
    ['invitations/inv1', { organizationId: 'DUE', email: 'new@x.com' }],
    ['invitations/inv2', { organizationId: 'LIVE', email: 'other@x.com' }],
    ['complianceShareLinks/l1', { organizationId: 'DUE' }],
    ['complianceShareLinks/l2', { organizationId: 'LIVE' }],
    ['complianceAudit/a1', { organizationId: 'DUE' }],
    ['accountConfirmations/t1', { organizationId: 'DUE', email: 'sole@x.com' }],
    ['accountConfirmations/t2', { organizationId: 'LIVE', email: 'other@x.com' }],
    ['supportRequests/r1', { orgId: 'DUE', suggestedEmail: 'both@x.com' }],
    ['supportRequests/r2', { orgId: 'LIVE', suggestedEmail: 'other@x.com' }],
    ['webauthnCredentials/c_sole', { uid: 'SOLE' }],
    ['webauthnCredentials/c_both', { uid: 'BOTH' }],
    ['webauthnCredentials/c_owner', { uid: 'OWNER' }],
  ])
  const storage = new Set(['organizations/DUE/branding/logo.png', 'organizations/LIVE/branding/logo.png'])
  const authDeleted = []
  const under = (path) => [...docs.keys()].filter((key) => key === path || key.startsWith(`${path}/`))
  const store = {
    switchOn: true,
    async erasureEnabled() {
      return this.switchOn
    },
    async scheduledOrganizations() {
      return [...docs.entries()]
        .filter(([key, data]) => /^organizations\/[^/]+$/.test(key) && data.deletion && data.deletion.status === 'scheduled')
        .map(([key, data]) => ({ id: key.split('/')[1], data: { id: key.split('/')[1], ...data } }))
    },
    async usersOfOrganization(orgId) {
      return [...docs.entries()]
        .filter(([key, data]) => /^users\/[^/]+$/.test(key) && data.organizationId === orgId)
        .map(([key, data]) => ({ id: key.split('/')[1], data }))
    },
    async membershipsOfOrganization(orgId) {
      return [...docs.entries()]
        .filter(([key, data]) => /^users\/[^/]+\/orgMemberships\/[^/]+$/.test(key) && data.organizationId === orgId)
        .map(([key]) => ({ uid: key.split('/')[1], path: key }))
    },
    async membershipOrgIds(uid) {
      return [...docs.keys()].filter((key) => key.startsWith(`users/${uid}/orgMemberships/`)).map((key) => key.split('/')[3])
    },
    async listingOrgIds(uid) {
      return [...docs.entries()]
        .filter(([key, data]) => /^organizations\/[^/]+$/.test(key) && ((data.members && uid in data.members) || data.creatorUserId === uid))
        .map(([key]) => key.split('/')[1])
    },
    async invitationsOfOrganization(orgId) {
      return [...docs.entries()].filter(([key, data]) => key.startsWith('invitations/') && data.organizationId === orgId).map(([key]) => key)
    },
    async recordsOfOrganization(orgId) {
      return ORGANIZATION_RECORD_COLLECTIONS.flatMap(({ collection, field }) =>
        [...docs.entries()].filter(([key, data]) => key.startsWith(`${collection}/`) && data[field] === orgId).map(([key]) => key)
      )
    },
    async passkeysOfUser(uid) {
      return [...docs.entries()].filter(([key, data]) => key.startsWith('webauthnCredentials/') && data.uid === uid).map(([key]) => key)
    },
    async deleteDocument(path) {
      docs.delete(path)
    },
    async deleteRecursive(path) {
      for (const key of under(path)) docs.delete(key)
    },
    async setDocument(path, fields) {
      docs.set(path, { ...(docs.get(path) || {}), ...fields })
    },
    async organization(orgId) {
      const data = docs.get(`organizations/${orgId}`)
      return data ? { id: orgId, ...data } : null
    },
    // What the real one does in one transaction (organizationEraser.emulator.test.js).
    async claimOrganization(orgId, path, audit, mayErase) {
      const org = docs.get(`organizations/${orgId}`)
      if (!org || !mayErase({ id: orgId, ...org })) return false
      docs.set(path, { ...(docs.get(path) || {}), ...audit })
      docs.set(`organizations/${orgId}`, { ...org, deletion: { ...org.deletion, restoreBy: 'platform_owner', erasingAt: new Date(NOW) } })
      return true
    },
    async erasedOrganization(orgId) {
      return docs.get(`erasedOrganizations/${orgId}`) || null
    },
    async user(uid) {
      return docs.get(`users/${uid}`) || null
    },
    async erasingOrganizations() {
      return [...docs.entries()].filter(([key, data]) => key.startsWith('erasedOrganizations/') && data.status === 'erasing').map(([key, data]) => ({ id: key.split('/')[1], data }))
    },
    async pendingLogins(path) {
      return [...((docs.get(path) || {}).pendingLogins || [])]
    },
    async listPendingLogin(path, uid) {
      const row = docs.get(path)
      docs.set(path, { ...row, pendingLogins: [...new Set([...(row.pendingLogins || []), uid])] })
    },
    async unlistPendingLogin(path, uid) {
      const row = docs.get(path)
      docs.set(path, { ...row, pendingLogins: (row.pendingLogins || []).filter((id) => id !== uid) })
    },
    async finishErased(path) {
      const { pendingLogins, ...row } = docs.get(path)
      docs.set(path, { ...row, status: 'erased' })
    },
  }
  const deps = {
    canonical,
    store,
    now: NOW,
    deleteStoragePrefix: async (prefix) => {
      for (const file of [...storage]) if (file.startsWith(prefix)) storage.delete(file)
    },
    deleteAuthUser: async (uid) => {
      authDeleted.push(uid)
    },
    authEmail: async (uid) => `${uid.toLowerCase()}@x.com`,
  }
  return { docs, storage, authDeleted, deps }
}

test('eraser: a dry run lists the work and changes nothing', async () => {
  const world = fakeWorld()
  const before = JSON.stringify([...world.docs.entries()])
  const report = await eraseDueOrganizations({ ...world.deps, dryRun: true })
  assert.deepEqual(report.map((row) => row.orgId), ['DUE'])
  assert.ok(report[0].actions.includes('delete organizations/DUE (recursive)'))
  assert.ok(report[0].actions.includes('delete auth SOLE'))
  assert.ok(!report[0].actions.includes('delete auth OWNER'))
  assert.ok(!report[0].actions.some((row) => row.includes('users/BOTH ')))
  assert.equal(JSON.stringify([...world.docs.entries()]), before)
  assert.equal(world.authDeleted.length, 0)
})

test('eraser: erases only the due organisation, keeps people who belong elsewhere, writes the audit row; idempotent', async () => {
  const world = fakeWorld()
  await eraseDueOrganizations(world.deps)
  const keys = [...world.docs.keys()]
  assert.ok(!keys.some((key) => key.startsWith('organizations/DUE')))
  assert.ok(keys.includes('organizations/LATER'))
  assert.ok(keys.includes('organizations/LIVE'))
  assert.ok(!keys.includes('users/SOLE'))
  assert.ok(!keys.includes('users/SOLE/private/taxIds'))
  assert.ok(keys.includes('users/BOTH'))
  assert.ok(!keys.includes('users/BOTH/orgMemberships/DUE'))
  assert.ok(keys.includes('users/BOTH/orgMemberships/LIVE'))
  assert.ok(!keys.includes('invitations/inv1'))
  assert.ok(keys.includes('invitations/inv2'))
  // The other top-level records of the company go, and the passkeys of a person whose account goes; nobody else's.
  for (const path of ['complianceShareLinks/l1', 'accountConfirmations/t1', 'supportRequests/r1', 'webauthnCredentials/c_sole']) assert.ok(!keys.includes(path), path)
  for (const path of ['complianceShareLinks/l2', 'complianceAudit/a1', 'accountConfirmations/t2', 'supportRequests/r2', 'webauthnCredentials/c_both', 'webauthnCredentials/c_owner']) assert.ok(keys.includes(path), path)
  assert.deepEqual([...world.storage], ['organizations/LIVE/branding/logo.png'])
  assert.deepEqual(world.authDeleted, ['SOLE'])
  const audit = world.docs.get('erasedOrganizations/DUE')
  assert.equal(audit.name, 'Due Ltd')
  assert.equal(audit.status, 'erased')
  assert.deepEqual(Object.keys(audit).sort(), ['erasedAt', 'name', 'status'])
  // A second run finds nothing due and changes nothing.
  const again = await eraseDueOrganizations(world.deps)
  assert.deepEqual(again, [])
})

test('eraser: with the kill switch off (or unreadable) every run is a dry run that only reports', async () => {
  for (const setSwitch of [(store) => { store.switchOn = false }, (store) => { store.erasureEnabled = async () => { throw new Error('denied') } }, (store) => { delete store.erasureEnabled }]) {
    const world = fakeWorld()
    setSwitch(world.deps.store)
    const before = JSON.stringify([...world.docs.entries()])
    const logs = []
    const report = await eraseDueOrganizations({ ...world.deps, logger: { info: (...args) => logs.push(args), warn() {} } })
    assert.equal(report.length, 1)
    assert.equal(report[0].dryRun, true)
    assert.deepEqual(report[0].counts, { usersDeleted: 1, usersKept: 2, memberships: 2, invitations: 1, otherRecords: 3, passkeys: 1, loginsPending: 0 })
    assert.equal(JSON.stringify([...world.docs.entries()]), before)
    assert.equal(world.authDeleted.length, 0)
    assert.equal(world.storage.size, 2)
    assert.ok(logs.some(([message, meta]) => /dry run/.test(message) && meta.orgId === 'DUE'))
    assert.ok(!JSON.stringify(logs).includes('Due Ltd'), 'the id only')
  }
})

test('1.54.1 eraser: a person who belongs elsewhere only through a members map entry or as its creator keeps their account', async () => {
  const world = fakeWorld()
  // Their users document names DUE and no membership document exists anywhere (an older founder, or a timed-out write).
  world.docs.set('users/FOUNDER', { email: 'founder@x.com', organizationId: 'DUE' })
  world.docs.set('users/LISTED', { email: 'listed@x.com', organizationId: 'DUE' })
  world.docs.set('organizations/NEWCO', { name: 'New Co', creatorUserId: 'FOUNDER', members: {} })
  world.docs.get('organizations/LIVE').members = { LISTED: 'operative' }
  await eraseDueOrganizations(world.deps)
  const keys = [...world.docs.keys()]
  assert.ok(keys.includes('users/FOUNDER'))
  assert.ok(keys.includes('users/LISTED'))
  assert.ok(!keys.includes('users/SOLE'))
  assert.deepEqual(world.authDeleted, ['SOLE'])
  // Being listed only on the organisation being erased never keeps anyone.
  assert.ok(!world.authDeleted.includes('FOUNDER') && !world.authDeleted.includes('LISTED'))
})

test('1.54.1 eraser: a store without listingOrgIds still works (memberships only)', async () => {
  const world = fakeWorld()
  delete world.deps.store.listingOrgIds
  delete world.deps.store.recordsOfOrganization
  delete world.deps.store.passkeysOfUser
  await eraseDueOrganizations(world.deps)
  assert.deepEqual(world.authDeleted, ['SOLE'])
})

/**
 * DUE beside everything that must never go: a company restored within its 30 days (its row still says `erasing`, the
 * worst case), one still inside them, a live company, and a second company of the person who created DUE.
 */
function neighbours() {
  const world = fakeWorld()
  world.docs.get('organizations/DUE').creatorUserId = 'FOUNDER'
  world.docs.set('users/FOUNDER', { email: 'founder@x.com', organizationId: 'DUE' })
  world.docs.set('webauthnCredentials/c_founder', { uid: 'FOUNDER' })
  world.docs.set('organizations/SISTER', { name: 'Sister Ltd', creatorUserId: 'FOUNDER', members: {} })
  world.docs.set('organizations/SISTER/bookings/b1', { operativeId: 'FOUNDER' })
  world.docs.set('organizations/RESTORED', { name: 'Restored Ltd', creatorUserId: 'BACK' })
  world.docs.set('organizations/RESTORED/bookings/b1', { operativeId: 'BACK' })
  world.docs.set('users/BACK', { email: 'back@x.com', organizationId: 'RESTORED' })
  world.docs.set('invitations/inv3', { organizationId: 'RESTORED', email: 'x@x.com' })
  world.docs.set('erasedOrganizations/RESTORED', { name: 'Restored Ltd', erasedAt: new Date(NOW - DAY), status: 'erasing', pendingLogins: ['BACK', 'GONE'] })
  world.docs.set('users/LATER-1', { email: 'later@x.com', organizationId: 'LATER' })
  // Below DUE, and more of SOLE, so that there is something to leave half done.
  world.docs.set('organizations/DUE/bookings/b1', { operativeId: 'SOLE' })
  world.docs.set('users/SOLE/private/authClaims', { v: 1 })
  world.storage.add('organizations/RESTORED/branding/logo.png')
  const logins = new Set(['SOLE', 'BOTH', 'OWNER', 'FOUNDER', 'BACK', 'GONE', 'LATER-1'])
  world.deps.deleteAuthUser = async (uid) => {
    if (!logins.has(uid)) throw Object.assign(new Error('no such user'), { code: 'auth/user-not-found' })
    logins.delete(uid)
  }
  return { ...world, logins }
}

const state = (world) => ({
  docs: Object.fromEntries([...world.docs.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, value]) => [key, JSON.stringify(value)])),
  storage: [...world.storage].sort(),
  logins: [...world.logins].sort(),
})

test('never erased: a restored company, one inside its 30 days, a live one, a second company of the same creator, and people who belong elsewhere', async () => {
  const world = neighbours()
  const before = state(world)
  await eraseDueOrganizations(world.deps)
  const after = state(world)
  const gone = Object.keys(before.docs).filter((path) => !(path in after.docs))
  assert.deepEqual(gone, [
    'accountConfirmations/t1',
    'complianceShareLinks/l1',
    'invitations/inv1',
    'organizations/DUE',
    'organizations/DUE/bookings/b1',
    'organizations/DUE/clients/c1',
    'organizations/DUE/userEmails/sole@x.com',
    'supportRequests/r1',
    'users/BOTH/orgMemberships/DUE',
    'users/SOLE',
    'users/SOLE/orgMemberships/DUE',
    'users/SOLE/private/authClaims',
    'users/SOLE/private/taxIds',
    'webauthnCredentials/c_sole',
  ])
  // The one thing written: the old row of the restored company is taken back, or its next restore would be refused.
  assert.deepEqual(JSON.parse(after.docs['erasedOrganizations/RESTORED']), { ...JSON.parse(before.docs['erasedOrganizations/RESTORED']), status: 'restored' })
  for (const path of Object.keys(before.docs)) if (path in after.docs && path !== 'erasedOrganizations/RESTORED') assert.equal(after.docs[path], before.docs[path], `${path} untouched`)
  assert.deepEqual(after.logins, before.logins.filter((uid) => uid !== 'SOLE'))
  assert.deepEqual(after.storage, before.storage.filter((path) => !path.startsWith('organizations/DUE/')))
})

test('a company restored after the run listed it is left alone', async () => {
  const world = neighbours()
  const listed = await world.deps.store.scheduledOrganizations()
  world.deps.store.scheduledOrganizations = async () => listed
  delete world.docs.get('organizations/DUE').deletion
  world.docs.delete('erasedOrganizations/RESTORED')
  const before = state(world)
  for (const switchOn of [false, true]) {
    world.deps.store.switchOn = switchOn
    assert.deepEqual(await eraseDueOrganizations(world.deps), [])
    assert.deepEqual(state(world), before)
  }
})

test('a run that dies at any step is taken up by the next one, with the end result of a run that did not', async () => {
  const clean = neighbours()
  await eraseDueOrganizations(clean.deps)
  const expected = state(clean)
  const writes = ['claimOrganization', 'deleteDocument', 'deleteRecursive', 'setDocument', 'listPendingLogin', 'unlistPendingLogin', 'finishErased']
  let steps = 0
  for (let diesAt = 1; ; diesAt += 1) {
    const world = neighbours()
    let count = 0
    let armed = true
    const guard = (fn) => async (...args) => {
      if (armed && (count += 1) >= diesAt) throw Object.assign(new Error('killed'), { code: 14 })
      return fn(...args)
    }
    for (const name of writes) world.deps.store[name] = guard(world.deps.store[name].bind(world.deps.store))
    world.deps.deleteAuthUser = guard(world.deps.deleteAuthUser)
    world.deps.deleteStoragePrefix = guard(world.deps.deleteStoragePrefix)
    await eraseDueOrganizations(world.deps)
    if (count < diesAt) {
      steps = count
      break
    }
    // Never more gone than a clean run takes, however far it came.
    const half = state(world)
    for (const path of Object.keys(expected.docs)) if (!path.startsWith('erasedOrganizations/')) assert.equal(half.docs[path], expected.docs[path], `died at ${diesAt}: ${path}`)
    for (const uid of expected.logins) assert.ok(half.logins.includes(uid), `died at ${diesAt}: login ${uid}`)
    armed = false
    await eraseDueOrganizations(world.deps)
    assert.deepEqual(state(world), expected, `died at step ${diesAt}`)
    assert.deepEqual(await eraseDueOrganizations(world.deps), [], `settled after step ${diesAt}`)
  }
  assert.ok(steps > 15, `every step was tried (${steps})`)
})

test('a company document that went before everything below it: the rest is deleted the next day, and nobody is looked up', async () => {
  const world = neighbours()
  const clean = neighbours()
  await eraseDueOrganizations(clean.deps)
  const whole = world.deps.store.deleteRecursive
  world.deps.store.deleteRecursive = async (path) => {
    if (path !== 'organizations/DUE') return whole(path)
    // What the Firestore library does when one document below fails.
    world.docs.delete('organizations/DUE')
    world.docs.delete('organizations/DUE/clients/c1')
    throw Object.assign(new Error('1 delete failed'), { code: 14 })
  }
  const lines = []
  world.deps.logger = { info() {}, warn() {}, error: (...args) => lines.push(args) }
  assert.deepEqual(await eraseDueOrganizations(world.deps), [{ orgId: 'DUE', dryRun: false, failed: true }])
  assert.deepEqual(lines, [['organisation erasure stopped before it was finished; it is tried again tomorrow', { orgId: 'DUE', code: '14' }]])
  assert.ok(world.docs.has('organizations/DUE/bookings/b1'))
  assert.equal(world.docs.get('erasedOrganizations/DUE').status, 'erasing')

  world.deps.store.deleteRecursive = whole
  // Meanwhile BOTH left the other company. Their profile still names DUE, but they were not due that day: they stay.
  world.docs.delete('users/BOTH/orgMemberships/LIVE')
  clean.docs.delete('users/BOTH/orgMemberships/LIVE')
  world.deps.store.switchOn = false
  const waiting = state(world)
  assert.deepEqual((await eraseDueOrganizations(world.deps)).map((row) => [row.orgId, row.dryRun]), [['DUE', true]])
  assert.deepEqual(state(world), waiting, 'switch off: only reported')
  world.deps.store.switchOn = true
  const report = await eraseDueOrganizations(world.deps)
  assert.deepEqual(report.map((row) => [row.orgId, row.finished]), [['DUE', true]])
  assert.equal(world.docs.get('erasedOrganizations/DUE').name, 'Due Ltd')
  assert.deepEqual(state(world), state(clean))
})

test('a login that could not be deleted is tried again every day until it is gone, and only then is the company erased', async () => {
  const world = neighbours()
  const clean = neighbours()
  await eraseDueOrganizations(clean.deps)
  const works = world.deps.deleteAuthUser
  for (const code of ['auth/internal-error', 'auth/insufficient-permission', 'auth/project-not-found']) {
    world.deps.deleteAuthUser = async () => { throw Object.assign(new Error('refused for SOLE'), { code }) }
    const lines = []
    world.deps.logger = { info: (...args) => lines.push(args), warn: (...args) => lines.push(args), error: (...args) => lines.push(args) }
    const [row] = await eraseDueOrganizations(world.deps)
    assert.deepEqual([row.orgId, row.finished, row.counts.loginsPending], ['DUE', false, 1], code)
    assert.ok(world.logins.has('SOLE'))
    // The company's data is gone all the same; only the login is waited for. No account id in the log.
    assert.ok(![...world.docs.keys()].some((key) => key.startsWith('organizations/DUE') || key.startsWith('users/SOLE')))
    assert.deepEqual([world.docs.get('erasedOrganizations/DUE').status, world.docs.get('erasedOrganizations/DUE').pendingLogins], ['erasing', ['SOLE']])
    assert.ok(!JSON.stringify(lines).includes('SOLE'))
  }
  world.deps.deleteAuthUser = works
  assert.equal((await eraseDueOrganizations(world.deps))[0].finished, true)
  assert.deepEqual(state(world), state(clean))
  assert.deepEqual(await eraseDueOrganizations(world.deps), [])
})

test('a login on the list whose person has started again, or is in another company by now, is kept', async () => {
  for (const [path, data] of [
    ['users/SOLE', { email: 'sole@x.com', organizationId: 'NEWCO' }],
    ['organizations/NEWCO', { name: 'New Co', creatorUserId: 'SOLE' }],
    ['users/SOLE/orgMemberships/LIVE', { organizationId: 'LIVE' }],
  ]) {
    const world = neighbours()
    const works = world.deps.deleteAuthUser
    world.deps.deleteAuthUser = async () => { throw Object.assign(new Error('x'), { code: 'auth/internal-error' }) }
    await eraseDueOrganizations(world.deps)
    world.deps.deleteAuthUser = works
    world.docs.set(path, data)
    assert.equal((await eraseDueOrganizations(world.deps))[0].finished, true, path)
    assert.ok(world.logins.has('SOLE'), path)
    assert.deepEqual(world.docs.get(path), data)
    assert.deepEqual(Object.keys(world.docs.get('erasedOrganizations/DUE')).sort(), ['erasedAt', 'name', 'status'])
  }
})

test('nobody can restore once the first delete is near: the claim comes first and takes the right away', async () => {
  const world = neighbours()
  const seen = []
  for (const name of ['deleteDocument', 'deleteRecursive']) {
    const real = world.deps.store[name].bind(world.deps.store)
    world.deps.store[name] = async (path) => {
      const org = world.docs.get('organizations/DUE')
      seen.push([world.docs.get('erasedOrganizations/DUE').status, org.deletion.restoreBy, org.deletion.erasingAt instanceof Date])
      // The security rules refuse the super admin the same way (`restoreBy`).
      assert.equal(canonical.canRestoreOrganization({ org: { id: 'DUE', ...org }, viewer: { id: 'FOUNDER' }, now: NOW }), false)
      return real(path)
    }
  }
  assert.equal(canonical.canRestoreOrganization({ org: { id: 'DUE', ...world.docs.get('organizations/DUE') }, viewer: { id: 'FOUNDER' }, now: NOW }), true)
  await eraseDueOrganizations(world.deps)
  assert.ok(seen.length > 5)
  assert.ok(seen.every((row) => JSON.stringify(row) === JSON.stringify(['erasing', 'platform_owner', true])))
})

test('a person kept for this company when their own was erased goes with this one; nobody with a live company, a membership or a fresh profile does', async () => {
  const world = neighbours()
  world.docs.set('erasedOrganizations/OLD', { name: 'Old Ltd', erasedAt: new Date(NOW - 40 * DAY), status: 'erased' })
  world.docs.get('organizations/DUE').members['BY-MAP'] = 'operative'
  const person = (uid, organizationId, memberships = ['DUE']) => {
    world.docs.set(`users/${uid}`, { email: `${uid.toLowerCase()}@x.com`, organizationId })
    world.docs.set(`users/${uid}/private/taxIds`, { utrNumber: '1' })
    world.docs.set(`webauthnCredentials/c_${uid}`, { uid })
    for (const id of memberships) world.docs.set(`users/${uid}/orgMemberships/${id}`, { organizationId: id })
    world.logins.add(uid)
  }
  const goes = ['BY-MEMBERSHIP', 'BY-PATH', 'BY-MAP']
  person('BY-MEMBERSHIP', 'OLD')
  person('BY-PATH', 'organizations/OLD')
  person('BY-MAP', 'OLD', [])
  const stays = ['LIVE-HOME', 'RESTORED-HOME', 'OTHER-MEMBER', 'OTHER-CREATOR', 'OTHER-LISTED', 'FRESH', 'BLANK', 'NOT-A-MEMBER']
  person('LIVE-HOME', 'LIVE')
  // Their company was restored; its old record is still there.
  person('RESTORED-HOME', 'RESTORED')
  person('OTHER-MEMBER', 'OLD', ['DUE', 'LIVE'])
  person('OTHER-CREATOR', 'OLD')
  world.docs.set('organizations/THEIRS', { name: 'Theirs', creatorUserId: 'OTHER-CREATOR' })
  person('OTHER-LISTED', 'OLD')
  world.docs.get('organizations/LIVE').members = { 'OTHER-LISTED': 'operative' }
  // Setting a company up just now: the profile names it, its document is not there yet, and it was never erased.
  person('FRESH', 'BEING-SET-UP')
  person('BLANK', '')
  person('NOT-A-MEMBER', 'OLD', [])
  const before = state(world)
  await eraseDueOrganizations(world.deps)
  for (const uid of goes) {
    assert.deepEqual([...world.docs.keys()].filter((key) => key.startsWith(`users/${uid}`) || key === `webauthnCredentials/c_${uid}`), [], uid)
    assert.ok(!world.logins.has(uid), uid)
  }
  for (const uid of stays) {
    assert.ok(world.logins.has(uid), uid)
    for (const path of [`users/${uid}`, `users/${uid}/private/taxIds`, `webauthnCredentials/c_${uid}`]) assert.equal(JSON.stringify(world.docs.get(path)), before.docs[path], path)
  }
})

test('the platform owner keeps login, profile and passkeys, known by the login even when the profile has another email or none', async () => {
  for (const [profileEmail, loginEmail] of [['info@projectplanner.us', 'old@x.com'], ['old@x.com', 'Info@ProjectPlanner.us'], [undefined, 'info@projectplanner.us']]) {
    const world = neighbours()
    world.docs.set('users/OWNER', { email: profileEmail, organizationId: 'DUE' })
    world.docs.set('users/OWNER/private/taxIds', { utrNumber: '1' })
    world.deps.authEmail = async (uid) => (uid === 'OWNER' ? loginEmail : `${uid.toLowerCase()}@x.com`)
    await eraseDueOrganizations(world.deps)
    assert.ok(world.logins.has('OWNER'), String(loginEmail))
    for (const path of ['users/OWNER', 'users/OWNER/private/taxIds', 'webauthnCredentials/c_owner']) assert.ok(world.docs.has(path), path)
    assert.equal(world.docs.get('erasedOrganizations/DUE').status, 'erased')
  }
  // On the list of logins to delete by mistake: taken off it, never deleted.
  const world = neighbours()
  world.docs.delete('organizations/DUE')
  world.docs.delete('users/OWNER')
  world.docs.set('erasedOrganizations/DUE', { name: 'Due Ltd', erasedAt: new Date(NOW - DAY), status: 'erasing', pendingLogins: ['OWNER', 'SOLE'] })
  world.docs.delete('users/SOLE')
  world.docs.delete('users/SOLE/orgMemberships/DUE')
  world.deps.authEmail = async (uid) => (uid === 'OWNER' ? 'info@projectplanner.us' : `${uid.toLowerCase()}@x.com`)
  assert.equal((await eraseDueOrganizations(world.deps))[0].finished, true)
  assert.deepEqual([world.logins.has('OWNER'), world.logins.has('SOLE')], [true, false])
})

test('a login whose email cannot be read is not deleted: the company waits for tomorrow; a person without a login is no obstacle', async () => {
  const world = neighbours()
  const works = world.deps.authEmail
  world.deps.authEmail = async () => { throw Object.assign(new Error('try later'), { code: 'auth/internal-error' }) }
  assert.deepEqual((await eraseDueOrganizations(world.deps)).map((row) => [row.orgId, row.failed]), [['DUE', true]])
  assert.ok(world.logins.has('SOLE') && world.docs.has('users/SOLE') && world.docs.has('organizations/DUE'))
  world.logins.delete('SOLE')
  world.deps.authEmail = async (uid) => {
    if (!world.logins.has(uid)) throw Object.assign(new Error('none'), { code: 'auth/user-not-found' })
    return works(uid)
  }
  assert.equal((await eraseDueOrganizations(world.deps))[0].finished, true)
  assert.ok(!world.docs.has('users/SOLE'))
})

test('a company that is still being charged is not erased and not marked: the run says so every day until it is cancelled in Stripe', async () => {
  for (const billing of [{ status: 'active' }, { status: 'trialing', cancelAtPeriodEnd: false }, { status: 'past_due' }]) {
    const world = neighbours()
    world.docs.delete('erasedOrganizations/RESTORED')
    world.docs.get('organizations/DUE').billing = billing
    const before = state(world)
    for (const switchOn of [false, true, true]) {
      world.deps.store.switchOn = switchOn
      const lines = []
      world.deps.logger = { info: (...args) => lines.push(args), warn: (...args) => lines.push(args), error: (...args) => lines.push(args) }
      const report = await eraseDueOrganizations(world.deps)
      assert.deepEqual(report, [{ orgId: 'DUE', dryRun: !switchOn, stillRenewing: true }])
      assert.deepEqual(lines, [['organisation not erased: its subscription is still renewing; cancel it in Stripe first', { orgId: 'DUE', stillRenewing: true, dryRun: !switchOn }]])
      assert.deepEqual(erasureSummary(report), { erased: [], unfinished: [], dryRunWouldErase: [], stillRenewing: ['DUE'] })
      assert.deepEqual(state(world), before)
    }
    // Cancelled in Stripe, now or at the end of the period: the next run erases it.
    world.docs.get('organizations/DUE').billing = billing.status === 'active' ? { status: 'canceled' } : { ...billing, cancelAtPeriodEnd: true }
    assert.deepEqual(erasureSummary(await eraseDueOrganizations(world.deps)), { erased: ['DUE'], unfinished: [], dryRunWouldErase: [], stillRenewing: [] })
    assert.ok(!world.docs.has('organizations/DUE'))
  }
})

test('one that is still being charged does not hold up the others, and one that is charged again or restored while it is read is not marked', async () => {
  const world = neighbours()
  const clean = neighbours()
  await eraseDueOrganizations(clean.deps)
  const charged = { name: 'Charged Ltd', deletion: { status: 'scheduled', eraseAfter: new Date(NOW - DAY) }, billing: { status: 'active' } }
  for (const { docs } of [world, clean]) docs.set('organizations/AAA', charged)
  // First in the list.
  world.deps.store.scheduledOrganizations = async () => ['AAA', 'DUE'].map((id) => ({ id, data: { id, ...world.docs.get(`organizations/${id}`) } })).filter((row) => row.data.deletion)
  assert.deepEqual(erasureSummary(await eraseDueOrganizations(world.deps)), { erased: ['DUE'], unfinished: [], dryRunWouldErase: [], stillRenewing: ['AAA'] })
  assert.deepEqual(state(world), state(clean))

  for (const change of [(org) => { org.billing = { status: 'active' } }, (org) => { delete org.deletion }]) {
    const late = neighbours()
    const expected = neighbours()
    for (const { docs } of [late, expected]) docs.delete('erasedOrganizations/RESTORED')
    change(expected.docs.get('organizations/DUE'))
    const invitations = late.deps.store.invitationsOfOrganization
    late.deps.store.invitationsOfOrganization = async (orgId) => {
      change(late.docs.get('organizations/DUE'))
      return invitations(orgId)
    }
    assert.deepEqual(await eraseDueOrganizations(late.deps), [])
    assert.deepEqual(state(late), state(expected))
  }
})

test('whatever cannot be read, the company is as it was: not marked, still restorable, tried again the next day', async () => {
  const reads = ['organization', 'membershipsOfOrganization', 'usersOfOrganization', 'user', 'erasedOrganization', 'membershipOrgIds', 'listingOrgIds', 'passkeysOfUser', 'pendingLogins', 'invitationsOfOrganization', 'recordsOfOrganization', 'authEmail']
  for (const name of reads) {
    const world = neighbours()
    const clean = neighbours()
    for (const { docs, logins } of [world, clean]) {
      docs.delete('erasedOrganizations/RESTORED')
      // A member whose own company is gone, so that the two reads about that are made too.
      docs.set('users/KEPT', { email: 'kept@x.com', organizationId: 'OLD' })
      docs.set('users/KEPT/orgMemberships/DUE', { organizationId: 'DUE' })
      docs.set('erasedOrganizations/OLD', { name: 'Old Ltd', erasedAt: new Date(NOW - 40 * DAY), status: 'erased' })
      logins.add('KEPT')
    }
    await eraseDueOrganizations(clean.deps)
    const holder = name === 'authEmail' ? world.deps : world.deps.store
    const works = holder[name]
    let asked = 0
    holder[name] = async () => { asked += 1; throw Object.assign(new Error('unavailable'), { code: 14 }) }
    const before = state(world)
    for (let day = 0; day < 2; day += 1) {
      assert.deepEqual(await eraseDueOrganizations(world.deps), [{ orgId: 'DUE', dryRun: false, failed: true }], name)
      assert.deepEqual(state(world), before, name)
      assert.equal(canonical.canRestoreOrganization({ org: { id: 'DUE', ...world.docs.get('organizations/DUE') }, viewer: { id: 'FOUNDER' }, now: NOW }), true, name)
    }
    assert.ok(asked >= 2, `${name} was asked`)
    holder[name] = works
    await eraseDueOrganizations(world.deps)
    assert.deepEqual(state(world), state(clean), name)
  }
})

test('somebody who joins another company while the run is busy keeps their account', async () => {
  const world = neighbours()
  const claim = world.deps.store.claimOrganization
  world.deps.store.claimOrganization = async (...args) => {
    world.docs.set('users/SOLE/orgMemberships/LIVE', { organizationId: 'LIVE' })
    return claim(...args)
  }
  const [row] = await eraseDueOrganizations(world.deps)
  assert.deepEqual([row.finished, row.counts.usersDeleted], [true, 0])
  for (const path of ['users/SOLE', 'users/SOLE/private/taxIds', 'users/SOLE/orgMemberships/LIVE', 'webauthnCredentials/c_sole']) assert.ok(world.docs.has(path), path)
  assert.ok(world.logins.has('SOLE'))
  assert.ok(!world.docs.has('organizations/DUE'))
})

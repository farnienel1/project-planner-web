/**
 * Rulebook 1.191.0 (points 89, 90 and 97): the writes that change only the open company are allowed by the rules as they
 * are, and the accounts they leave alone could not be written from here. No rule was changed for them.
 */
import { readFileSync } from 'node:fs'
import { after, before, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { deleteField, doc, getDoc, serverTimestamp, setDoc, updateDoc, writeBatch, type Firestore, type WriteBatch } from 'firebase/firestore'
import { accountTypeChangeWrites, authClaimsForPerson, staffRowsActiveWrites, superAdminTransferWrites, userActiveWrites } from '../lib/canonical/index'

type Data = Record<string, unknown>
const person = (id: string, organizationId: string | null, over: Data = {}): Data => ({
  email: `${id}@x.test`, firstName: id, surname: 'Lee', role: 'admin', adminAccess: true, manager: true, isSuperAdmin: false,
  permissions: { adminAccess: true }, isActive: true, passwordSet: true, ...(organizationId ? { organizationId } : {}), ...over,
})
const orgs: Record<string, Data> = {
  A: { name: 'A', creatorUserId: 'boss', members: { boss: 'admin', sam: 'operative' } },
  B: { name: 'B', creatorUserId: 'sam', members: { sam: 'admin', ann: 'admin', kim: 'manager', nia: 'operative' } },
}
const users: Record<string, Data> = {
  // An operative in his own company A; he made company B.
  sam: person('sam', 'A', { role: 'operative', adminAccess: false, manager: false, operativeMode: true, permissions: { operativeMode: true } }),
  ann: person('ann', 'B'),
  kim: person('kim', 'B', { role: 'manager', adminAccess: false, operatives: true, permissions: { manager: true, operatives: true } }),
  // An account that names no company.
  nia: person('nia', null),
}
const SAM_IN_B: Data = { organizationId: 'B', role: 'admin', isSuperAdmin: true, accountActive: true, permissions: { adminAccess: true } }
const roster = Object.keys(users).map((id) => ({ id, ...users[id] }))

let env: RulesTestEnvironment
before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-one-company-only', firestore: { rules: readFileSync('firestore.rules', 'utf8') } })
})
after(async () => env?.cleanup())
beforeEach(async () => {
  await env.clearFirestore()
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore() as unknown as Firestore
    for (const [id, data] of Object.entries(orgs)) await setDoc(doc(db, 'organizations', id), data)
    for (const [id, data] of Object.entries(users)) await setDoc(doc(db, 'users', id), data)
    await setDoc(doc(db, 'users/sam/orgMemberships/B'), SAM_IN_B)
  })
})
const as = (id: string) => {
  const { claims } = authClaimsForPerson({ uid: id, user: users[id], organizations: orgs, memberships: id === 'sam' ? { B: SAM_IN_B } : {} })
  return env.authenticatedContext(id, { email: `${id}@x.test`, email_verified: true, ...claims }).firestore() as unknown as Firestore
}
const stored = async (path: string) => {
  let data: Data | undefined
  await env.withSecurityRulesDisabled(async (context) => {
    data = (await getDoc(doc(context.firestore() as unknown as Firestore, path))).data() as Data | undefined
  })
  return data
}
type Write = { path: string; kind: string; fields?: Data; role?: string; permissions?: Data }
/** The batch the website writes for a plan of the rulebook, with `more` of the same save. */
const commit = (db: Firestore, writes: ReadonlyArray<Write>, uid: string, more?: (batch: WriteBatch) => void) => {
  const batch = writeBatch(db)
  for (const write of writes) {
    const ref = doc(db, write.path)
    if (write.kind === 'membership') {
      const permissions: Data = { ...write.permissions }
      const flat: Data = write.role ? { role: write.role } : {}
      for (const [key, value] of Object.entries(write.fields ?? {})) key.startsWith('permissions.') ? (permissions[key.slice(12)] = value) : (flat[key] = value)
      batch.set(ref, { organizationId: 'B', ...flat, permissions, updatedAt: serverTimestamp() }, { merge: true })
    } else batch.update(ref, { ...write.fields, ...(write.kind === 'userProfile' ? { updatedBy: uid, updatedFrom: 'web', updatedAt: serverTimestamp() } : {}) })
  }
  more?.(batch)
  return batch.commit()
}

test('89: Sam passes company B on; his account, which belongs to company A, stays as it was', async () => {
  const input = { organizationId: 'B', fromUserId: 'sam', toUserId: 'ann', previousCreatorUserId: 'sam' }
  const writes = superAdminTransferWrites({ ...input, roster: roster as never })!
  assert.equal(writes.some((write) => write.path === 'users/sam'), false)
  // With his account in the batch, as before, the whole change is refused: he may not make himself an admin in A.
  await assertFails(commit(as('sam'), [...writes, { path: 'users/sam', kind: 'userProfile', fields: { isSuperAdmin: false, role: 'admin', adminAccess: true } }] as Write[], 'sam'))
  assert.equal((await stored('organizations/B'))?.creatorUserId, 'sam')
  await assertSucceeds(commit(as('sam'), writes as Write[], 'sam'))
  assert.deepEqual(await stored('users/sam'), users.sam)
  assert.deepEqual([(await stored('organizations/B'))?.creatorUserId, (await stored('users/ann'))?.isSuperAdmin, (await stored('users/sam/orgMemberships/B'))?.isSuperAdmin], ['ann', true, false])
})

test('90: an admin of B reads and changes the status there, a manager may not read it, and the account is not theirs', async () => {
  const path = 'users/sam/orgMemberships/B'
  assert.equal(((await assertSucceeds(getDoc(doc(as('ann'), path)))) as { data(): Data }).data().accountActive, true)
  await assertFails(getDoc(doc(as('kim'), path)))
  const writes = userActiveWrites({ organizationId: 'B', person: { id: 'sam', email: 'sam@x.test', organizationId: 'A' }, isActive: false }) as Write[]
  assert.deepEqual(writes.map((write) => write.path), [path])
  await assertSucceeds(updateDoc(doc(as('ann'), path), { ...writes[0].fields, updatedAt: serverTimestamp() }))
  await assertFails(updateDoc(doc(as('ann'), 'users/sam'), { isActive: false }))
  // Their entries here follow (`staffRowsActiveWrites`), which a manager may read.
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore() as unknown as Firestore
    for (const name of ['operatives', 'managers']) await setDoc(doc(db, 'organizations/B', name, 'sam'), { email: 'sam@x.test', name: 'Sam', userId: 'sam', isActive: true })
  })
  for (const name of ['operatives', 'managers']) {
    await assertSucceeds(updateDoc(doc(as('ann'), 'organizations/B', name, 'sam'), { isActive: false, updatedAt: serverTimestamp(), updatedBy: 'ann', updatedFrom: 'web' }))
    assert.equal(((await assertSucceeds(getDoc(doc(as('kim'), 'organizations/B', name, 'sam')))) as { data(): Data }).data().isActive, false)
  }
})

test('90: an admin of B writes the entries and the note of which ones were turned off in one batch; nobody else writes the note', async () => {
  const path = 'users/max/orgMemberships/B'
  const max = person('max', 'A', { role: 'manager', adminAccess: false, permissions: { manager: true } })
  const membership: Data = { organizationId: 'B', role: 'manager', accountActive: true, permissions: { manager: true } }
  const entries = { 'managers/max': { email: 'max@x.test', name: 'Max', userId: 'max', isActive: true }, 'operatives/op': { email: 'max@x.test', name: 'Max', isActive: true } }
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore() as unknown as Firestore
    await setDoc(doc(db, 'users/max'), max)
    await setDoc(doc(db, path), membership)
    await setDoc(doc(db, 'organizations/B'), { ...orgs.B, members: { ...(orgs.B.members as Data), max: 'manager' } })
    for (const [key, data] of Object.entries(entries)) await setDoc(doc(db, `organizations/B/${key}`), data)
  })
  const save = async (id: string, isActive: boolean, note = true) => {
    const rows = await Promise.all(Object.keys(entries).map(async (key) => {
      const [collection, entryId] = key.split('/')
      return { collection: collection as 'managers', id: entryId, data: (await stored(`organizations/B/${key}`))! }
    }))
    const plan = staffRowsActiveWrites({ organizationId: 'B', homeOrganizationId: 'A', user: { id: 'max', data: { ...max, id: 'max' } }, rows, membership: await stored(path), isActive, level: 'manager' })
    const db = as(id)
    const batch = writeBatch(db)
    for (const write of plan.entries) batch.update(doc(db, 'organizations/B', write.collection, write.id), { isActive: write.isActive, updatedAt: serverTimestamp(), updatedBy: id, updatedFrom: 'web' })
    const removed = Object.fromEntries(plan.membership.remove.map((key) => [key, deleteField()]))
    if (note) batch.update(doc(db, path), { ...plan.membership.set, ...removed, updatedAt: serverTimestamp() })
    return { plan, commit: batch.commit() }
  }
  const on = async () => Promise.all(Object.keys(entries).map(async (key) => (await stored(`organizations/B/${key}`))?.isActive))
  await assertFails((await save('kim', false)).commit)
  assert.deepEqual(await on(), [true, true], 'all or nothing')
  await assertSucceeds((await save('ann', false)).commit)
  assert.deepEqual([await on(), (await stored(path))?.entriesTurnedOff], [[false, false], ['managers/max', 'operatives/op']])
  await assertSucceeds((await save('ann', true)).commit)
  assert.deepEqual([await on(), 'entriesTurnedOff' in (await stored(path))!, (await stored(path))?.role], [[true, true], false, 'manager'])
  const { claims } = authClaimsForPerson({ uid: 'max', user: max, organizations: orgs, memberships: { B: membership } })
  const own = env.authenticatedContext('max', { email: 'max@x.test', email_verified: true, ...claims }).firestore() as unknown as Firestore
  await assertSucceeds(getDoc(doc(own, path)))
  await assertFails(updateDoc(doc(own, path), { entriesTurnedOff: ['operatives/op'] }))
})

test('97: the level of an account that names no company is saved on the list of B, never on the account', async () => {
  const plan = accountTypeChangeWrites({ person: { ...users.nia, id: 'nia' }, kind: 'manager', organizationId: 'B', members: orgs.B.members as Data, creatorUserId: 'sam', roster: roster as never })
  assert.ok(plan.ok)
  await assertSucceeds(commit(as('ann'), plan.writes as unknown as Write[], 'ann'))
  assert.deepEqual([((await stored('organizations/B'))?.members as Data).nia, (await stored('users/nia/orgMemberships/B'))?.role], ['manager', 'manager'])
  assert.deepEqual(await stored('users/nia'), users.nia)
  await assertFails(updateDoc(doc(as('ann'), 'users/nia'), { mobileNumber: '07700 900123' }))
  // With the rest of the save in one batch: this company's name for them goes with it, a refused account takes all back.
  const back = accountTypeChangeWrites({ person: { ...users.nia, id: 'nia' }, kind: 'operative', organizationId: 'B', members: orgs.B.members as Data, creatorUserId: 'sam', roster: roster as never })
  assert.ok(back.ok)
  const db = as('ann')
  const name = (batch: WriteBatch) => batch.set(doc(db, 'organizations/B/memberNames/nia'), { firstName: 'Nina', surname: 'Lee', updatedBy: 'ann', updatedFrom: 'web', updatedAt: serverTimestamp() })
  await assertFails(commit(db, back.writes as unknown as Write[], 'ann', (batch) => void name(batch).update(doc(db, 'users/nia'), { mobileNumber: '07700 900123' })))
  assert.deepEqual([((await stored('organizations/B'))?.members as Data).nia, await stored('organizations/B/memberNames/nia')], ['manager', undefined])
  await assertSucceeds(commit(db, back.writes as unknown as Write[], 'ann', (batch) => void name(batch)))
  assert.deepEqual([((await stored('organizations/B'))?.members as Data).nia, (await stored('organizations/B/memberNames/nia'))?.firstName], ['operative', 'Nina'])
  await assertFails(commit(as('kim'), plan.writes as unknown as Write[], 'kim'))
})

/**
 * Rulebook 1.200.0 (§11, §16): an admin of the open company deletes a person whose own company it is, also when the
 * admin's own company is another one. The same limits hold for everybody: never the company's owner or a Super Admin,
 * an admin only by the Super Admin, and nobody whose own company is another one. The writes are the ones both apps
 * send (`userDeleteWrites`), for accounts with every field. Emulator only (own project id).
 *
 *   npm run test:rules
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { deleteDoc, deleteField, doc, getDoc, serverTimestamp, updateDoc, writeBatch, Timestamp, type Firestore } from 'firebase/firestore'
import { formerPersonRecordFields, userDeleteWrites } from '../lib/canonical/index.ts'
import { claimsContext } from './authClaimsContext.ts'
import { fullAccount, permissionFlags, type Data, type Level } from './fullAccount.ts'
import { assertLogicalDeny as refused, assertSucceedsWithinBudget as allowed } from './rulesAssert.ts'

const rules = readFileSync(process.env.RULES_FILE || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'firestore.rules'), 'utf8')
const PORT = Number(process.env.RULES_PORT || process.env.FIRESTORE_EMULATOR_PORT || 8080)
const A = '0a11aaaa-1111-4111-8111-aaaaaaaaaaaa'
const B = 'B0B0B0B0-2222-4222-8222-BBBBBBBBBBBB'
const C = '0c33cccc-3333-4333-8333-cccccccccccc'
const DAY = Timestamp.fromMillis(Date.parse('2026-12-01T00:00:00Z'))
const LATER = Timestamp.fromMillis(Date.parse('2099-06-01T00:00:00Z'))

type Person = { home: string; own: Level; account?: Data; here?: string; membership?: Data }
/** Who deletes: 'people' = operatives and managers, 'admins' = admins of B too, 'nobody'. */
const ACTORS: Record<string, Person & { may: 'people' | 'admins' | 'nobody' }> = {
  // The own company is A.
  opAAdmB: { home: A, own: 'operative', here: 'admin', may: 'people' },
  superAAdmB: { home: A, own: 'admin', account: { isSuperAdmin: true }, here: 'admin', may: 'people' },
  ownerB: { home: A, own: 'admin', account: { isSuperAdmin: true }, here: 'admin', may: 'admins' },
  superAManB: { home: A, own: 'admin', account: { isSuperAdmin: true }, here: 'manager', may: 'nobody' },
  superAOpB: { home: A, own: 'admin', account: { isSuperAdmin: true }, here: 'operative', may: 'nobody' },
  superANotB: { home: A, own: 'admin', account: { isSuperAdmin: true }, may: 'nobody' },
  admAOffB: { home: A, own: 'admin', here: 'admin', membership: { accountActive: false }, may: 'nobody' },
  // The own company is B: as before.
  superB: { home: B, own: 'admin', account: { isSuperAdmin: true }, here: 'admin', may: 'admins' },
  admB: { home: B, own: 'admin', here: 'admin', may: 'people' },
  bothB: { home: B, own: 'operative', account: { adminAccess: true }, here: 'admin', may: 'people' },
  listedB: { home: B, own: 'operative', here: 'admin', may: 'nobody' },
  offB: { home: B, own: 'admin', account: { isActive: false }, here: 'admin', may: 'nobody' },
}
const PEOPLE: Record<string, Person> = {
  oli: { home: B, own: 'operative', here: 'operative' },
  mia: { home: B, own: 'manager', here: 'manager' },
  ada: { home: B, own: 'admin', here: 'admin' },
  sue: { home: B, own: 'admin', account: { isSuperAdmin: true }, here: 'admin' },
  vic: { home: C, own: 'operative', here: 'operative' },
}

let env: RulesTestEnvironment
test.before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-project-planner-admin-deletes', firestore: { rules, host: '127.0.0.1', port: PORT } })
})
test.after(async () => env?.cleanup())
const raw = (work: (db: Firestore) => Promise<unknown>) => env.withSecurityRulesDisabled(async (ctx) => void (await work(ctx.firestore() as unknown as Firestore)))
const as = async (id: string) => (await claimsContext(env, id, { email: `${id}@ro.test`, email_verified: true })).firestore() as unknown as Firestore
const account = (id: string, row: Person) => fullAccount(id, row.home, row.own, row.account)

/** A person of B with all that B holds of them; written anew before every question. */
const put = (id: string) => raw(async (db) => {
  const row = PEOPLE[id]
  const batch = writeBatch(db)
  batch.set(doc(db, 'users', id), account(id, row))
  batch.set(doc(db, 'users', id, 'private', 'taxIds'), { utrNumber: '1234567890', vatNumber: '', updatedByUserId: id, updatedAt: DAY })
  batch.set(doc(db, 'users', id, 'orgMemberships', B), { organizationId: B, role: row.here, status: 'active', accountActive: true, permissions: permissionFlags(row.own) })
  const here = (...rest: string[]) => doc(db, 'organizations', B, ...rest)
  batch.set(here('userEmails', `${id}@ro.test`), { userId: id })
  batch.set(here('memberNames', id), { firstName: id, surname: 'Here' })
  batch.set(here('memberDetails', id), { mobileNumber: '07700 900002' })
  batch.set(here('memberLineManagers', id), { assignedManagerUserIds: ['superB'], assignedManagerUserId: 'superB', hasNoLineManager: false })
  for (const list of ['operatives', 'managers']) batch.set(here(list, `${list}-${id}`), { email: `${id}@ro.test`, linkedUserId: id, firstName: id, surname: 'Longname', isActive: true })
  batch.set(here('bookings', `b-${id}`), { operativeId: id, date: LATER, projectId: 'j1' })
  batch.set(here('managerSiteBookings', `s-${id}`), { userId: id, date: LATER, locationType: 'office' })
  batch.set(doc(db, 'invitations', `inv-${id}`), { organizationId: B, email: `${id}@ro.test`, role: row.own, isUsed: false, invitedBy: 'superB' })
  for (const kept of [id, `operatives-${id}`, `managers-${id}`]) batch.delete(here('deletedPeople', kept))
  for (const booking of [`b-${id}`, `s-${id}`]) batch.delete(here('deletedBookings', booking))
  batch.update(doc(db, 'organizations', B), { [`members.${id}`]: row.here })
  await batch.commit()
})

async function seed(organization: Data = {}) {
  await env.clearFirestore()
  await raw(async (db) => {
    const batch = writeBatch(db)
    batch.set(doc(db, 'platformConfig', 'app'), { privatePayOrganizationIds: [A, B], enforcedReadsOrganizationIds: [A, B] })
    const members: Record<string, Data> = { [A]: {}, [B]: {} }
    for (const [id, row] of Object.entries(ACTORS)) {
      batch.set(doc(db, 'users', id), account(id, row))
      members[row.home][id] = row.home === A ? row.own : row.here
      if (row.here) {
        members[B][id] = row.here
        batch.set(doc(db, 'users', id, 'orgMemberships', B), { organizationId: B, role: row.here, status: 'active', accountActive: true, permissions: permissionFlags(row.here as Level), ...row.membership })
      }
    }
    const billing = { accessOpen: true, status: 'active' }
    batch.set(doc(db, 'organizations', A), { name: 'A', creatorUserId: 'superAAdmB', members: members[A], billing })
    batch.set(doc(db, 'organizations', B), { name: 'B', creatorUserId: 'ownerB', members: members[B], billing, ...organization })
    await batch.commit()
  })
  for (const id of Object.keys(PEOPLE)) await put(id)
}

/** The steps of Delete on Edit user, as an app sends them. */
function steps(me: string, id: string) {
  const row = account(id, PEOPLE[id])
  const names = { firstName: String(row.firstName), surname: String(row.surname), lastName: String(row.lastName) }
  const record = (recordId: string, linkedIds: string[]) => formerPersonRecordFields({ person: { id: recordId, ...names, email: String(row.email), linkedIds }, deletedBy: me })!
  const rosterRow = (list: string) => [{ id: `${list}-${id}`, email: String(row.email), userId: id }]
  return userDeleteWrites({
    orgId: B, actorUserId: me, platform: 'web', nowIso: new Date().toISOString(), user: { id, email: String(row.email), role: { isAdmin: false } as never },
    bookings: [{ id: `b-${id}`, operativeId: id, dateMs: LATER.toMillis() }], managerSiteBookings: [{ id: `s-${id}`, userId: id, dateMs: LATER.toMillis() }],
    operativeRows: rosterRow('operatives'), managerRows: rosterRow('managers'), invitations: [{ id: `inv-${id}`, email: String(row.email) }],
    formerPerson: record(id, []), formerRows: { [`operatives/operatives-${id}`]: record(`operatives-${id}`, [id]), [`managers/managers-${id}`]: record(`managers-${id}`, [id]) },
  })
}
type Step = ReturnType<typeof steps>[number]
function send(db: Firestore, step: Step) {
  const batch = writeBatch(db)
  for (const write of step.writes) {
    const ref = doc(db, write.path)
    if (write.op === 'delete') batch.delete(ref)
    else if (write.op === 'update') batch.update(ref, Object.fromEntries(write.deleteFields.map((field) => [field, deleteField()])))
    else batch.set(ref, { ...write.fields, ...Object.fromEntries(write.serverTimestampFields.map((field) => [field, serverTimestamp()])) })
  }
  return batch.commit()
}
const accountStep = (me: string, id: string) => steps(me, id).find((step) => step.writes.some((write) => write.path === `users/${id}`))!
const TARGETS = { people: ['oli', 'mia'], admins: ['ada'] }

test('an admin of the open company deletes its people with all that goes with them, whichever company is their own', async () => {
  await seed()
  for (const [me, { may }] of Object.entries(ACTORS)) {
    const db = await as(me)
    const mine = may === 'nobody' ? [] : may === 'admins' ? [...TARGETS.people, ...TARGETS.admins] : TARGETS.people
    for (const id of mine) {
      for (const [at, step] of steps(me, id).entries()) await allowed(send(db, step)).catch((error) => assert.fail(`${me} deletes ${id}, step ${at} (${step.step}): ${(error as Error).message}`))
      await put(id)
    }
    for (const id of [...TARGETS.people, ...TARGETS.admins].filter((id) => !mine.includes(id))) {
      await refused(send(db, accountStep(me, id))).catch((error) => assert.fail(`${me} deletes ${id}: ${(error as Error).message}`))
      await refused(deleteDoc(doc(db, 'users', id))).catch((error) => assert.fail(`${me} deletes the account of ${id}: ${(error as Error).message}`))
    }
  }
})

test('nobody of B deletes its owner, somebody whose own company is another one, or (own company elsewhere) a Super Admin', async () => {
  await seed()
  await raw((db) => updateDoc(doc(db, 'organizations', B), { creatorUserId: 'mia' }))
  for (const me of Object.keys(ACTORS)) {
    const db = await as(me)
    await refused(deleteDoc(doc(db, 'users', 'vic'))).catch((error) => assert.fail(`${me} deletes vic: ${(error as Error).message}`))
    // As before, both apps refuse the owner to a plain admin of the own company; the server does so for everybody else.
    if (!['admB', 'bothB'].includes(me)) await refused(deleteDoc(doc(db, 'users', 'mia'))).catch((error) => assert.fail(`${me} deletes the owner: ${(error as Error).message}`))
    if (me !== 'superB') await refused(deleteDoc(doc(db, 'users', 'sue'))).catch((error) => assert.fail(`${me} deletes the Super Admin: ${(error as Error).message}`))
  }
})

test('the tax numbers of a person go only together with the person when the admin has another own company', async () => {
  await seed()
  for (const me of ['opAAdmB', 'ownerB', 'superAManB', 'admAOffB', 'listedB']) await refused(deleteDoc(doc(await as(me), 'users', 'oli', 'private', 'taxIds')))
  for (const me of ['opAAdmB', 'ownerB']) await refused(getDoc(doc(await as(me), 'users', 'oli', 'private', 'taxIds')))
  await allowed(deleteDoc(doc(await as('admB'), 'users', 'oli', 'private', 'taxIds')))
})

test('Operatives and Managers entries: every admin here removes them, nobody else but a manager with Operatives of the own company', async () => {
  await seed()
  for (const [me, { may }] of Object.entries(ACTORS)) {
    const db = await as(me)
    for (const list of ['operatives', 'managers']) {
      await (may === 'nobody' ? refused : allowed)(deleteDoc(doc(db, 'organizations', B, list, `${list}-oli`))).catch((error) => assert.fail(`${me}, ${list}: ${(error as Error).message}`))
      await put('oli')
    }
  }
})

test('a closed company, and a login without its company marks: an admin whose own company is another one deletes nobody', async () => {
  await seed({ billing: { accessOpen: false, status: 'canceled' } })
  await refused(deleteDoc(doc(await as('opAAdmB'), 'users', 'oli')))
  await seed()
  for (const me of ['opAAdmB', 'ownerB']) {
    const db = env.authenticatedContext(me, { email: `${me}@ro.test`, email_verified: true }).firestore() as unknown as Firestore
    await refused(deleteDoc(doc(db, 'users', 'oli')))
    await refused(deleteDoc(doc(db, 'organizations', B, 'operatives', 'operatives-oli')))
  }
})

test('an admin or Super Admin marked only in the permissions, or by 1, is not deleted by an admin', async () => {
  await seed()
  const marks: Array<[string, Data]> = [
    ['an admin by the permissions', { adminAccess: deleteField(), 'permissions.adminAccess': true }],
    ['an admin by 1', { adminAccess: 1 }],
    ['a Super Admin by the permissions', { isSuperAdmin: deleteField(), 'permissions.isSuperAdmin': true }],
    ['a Super Admin by 1', { isSuperAdmin: deleteField(), 'permissions.isSuperAdmin': 1 }],
  ]
  for (const [name, fields] of marks) {
    await put('oli')
    await raw((db) => updateDoc(doc(db, 'users', 'oli'), fields))
    for (const me of ['opAAdmB', 'superAAdmB', 'admB', 'bothB']) await refused(deleteDoc(doc(await as(me), 'users', 'oli'))).catch((error) => assert.fail(`${me} deletes ${name}: ${(error as Error).message}`))
    const owner = deleteDoc(doc(await as('ownerB'), 'users', 'oli'))
    await (name.startsWith('a Super') ? refused : allowed)(owner).catch((error) => assert.fail(`ownerB, ${name}: ${(error as Error).message}`))
  }
  // The mark on the person itself is read first (`storedPermissionFlag`): taken off there, an old one in the permissions
  // no longer counts, so a former Super Admin or admin is deleted as anybody else.
  for (const key of ['isSuperAdmin', 'adminAccess']) for (const me of ['opAAdmB', 'admB', 'ownerB']) {
    await put('oli')
    await raw((db) => updateDoc(doc(db, 'users', 'oli'), { [key]: false, [`permissions.${key}`]: true }))
    await allowed(deleteDoc(doc(await as(me), 'users', 'oli'))).catch((error) => assert.fail(`${me}, former ${key}: ${(error as Error).message}`))
  }
  // Admin of B by its member list alone: refused to an admin whose own company is another one, as before for B's own.
  await put('oli')
  await raw((db) => updateDoc(doc(db, 'organizations', B), { 'members.oli': 'admin' }))
  await refused(deleteDoc(doc(await as('opAAdmB'), 'users', 'oli')))
  await allowed(deleteDoc(doc(await as('ownerB'), 'users', 'oli')))
})

test('an admin with another own company who was just taken off, or is no longer admin here, deletes nobody with an old login mark', async () => {
  for (const now of [deleteField(), 'manager']) {
    await seed()
    const db = await as('opAAdmB')
    await raw((all) => updateDoc(doc(all, 'organizations', B), { 'members.opAAdmB': now }))
    await refused(deleteDoc(doc(db, 'users', 'oli')))
    await refused(send(db, accountStep('opAAdmB', 'mia')))
  }
})

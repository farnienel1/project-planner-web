/**
 * Rulebook 1.196.1 (§16): the logins from before that an account lists (`users/{uid}.formerUserIds`, `sameEmailUserIds`).
 * An admin adds an id to them when it is a login from before:
 *   - it has no account document, or an anonymised one, or one with the same email that nobody has signed up with;
 *   - what is in the lists already stays, whatever else is saved;
 *   - accepting an invitation, Add user, Data health and a second record on one email work as before.
 * Emulator only (own project id).
 *
 *   npm run test:rules
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { arrayRemove, arrayUnion, deleteDoc, doc, runTransaction, serverTimestamp, setDoc, Timestamp, updateDoc, writeBatch, type Firestore } from 'firebase/firestore'
import { formerPersonLinkWriteFields, inviteMembershipWrites } from '../lib/canonical/index.ts'
import { claimsContext } from './authClaimsContext.ts'
import { assertLogicalDeny as refused, assertSucceedsWithinBudget as allowed } from './rulesAssert.ts'

type Data = Record<string, unknown>
const rules = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'firestore.rules'), 'utf8')
const PORT = Number(process.env.RULES_PORT || process.env.FIRESTORE_EMULATOR_PORT || 8080)
const A = '0a11aaaa-1111-4111-8111-aaaaaaaaaaaa'
const C = 'C0C0C0C0-2222-4222-8222-CCCCCCCCCCCC'
const OP: Data = { role: 'operative', operativeMode: true, permissions: { operativeMode: true } }
const MANAGER: Data = { role: 'manager', manager: true, operatives: true, permissions: { manager: true, operatives: true } }
const ADMIN: Data = { role: 'admin', adminAccess: true, permissions: { adminAccess: true } }
const PLACE: Data = { ...OP, passwordSet: false, isActive: true }

const PEOPLE: Record<string, Data> = {
  ann: { organizationId: C, ...ADMIN, isSuperAdmin: true }, mia: { organizationId: C, ...MANAGER }, hal: { organizationId: C, ...OP },
  hop: { organizationId: C, ...OP, formerUserIds: ['hop-old', 'mia'], sameEmailUserIds: ['hop-two'] },
  // An admin of C whose own company is A, and somebody of A alone.
  ivy: { organizationId: A, ...OP }, far: { organizationId: A, ...OP },
  // Not a person of their own: anonymised, nothing in it, a second record on one email, an invitation not accepted yet, no login.
  gone: { organizationId: C, email: '', firstName: 'Deleted', surname: 'user', isActive: false, passwordSet: true }, bare: { organizationId: C, firstName: 'Deleted' },
  twin: { organizationId: C, email: 'Hop@LI.test', ...PLACE }, pend: { organizationId: C, ...PLACE }, noone: { organizationId: C, email: '', ghost: true, ...OP, passwordSet: false },
  neda: { organizationId: C, ...PLACE },
}

let env: RulesTestEnvironment
test.before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-project-planner-linked-ids', firestore: { rules, host: '127.0.0.1', port: PORT } })
})
test.after(async () => env?.cleanup())
const raw = (work: (db: Firestore) => Promise<unknown>) => env.withSecurityRulesDisabled(async (ctx) => void (await work(ctx.firestore() as unknown as Firestore)))
const as = async (id: string, email = `${id}@li.test`) => (await claimsContext(env, id, { email, email_verified: true })).firestore() as unknown as Firestore
const user = (db: Firestore, id: string) => doc(db, 'users', id)
const signed = (by: string, fields: Data): Data => ({ ...fields, updatedAt: serverTimestamp(), updatedBy: by, updatedFrom: 'web' })
const LISTS = ['formerUserIds', 'sameEmailUserIds']

async function seed() {
  await env.clearFirestore()
  await raw(async (db) => {
    const batch = writeBatch(db)
    batch.set(doc(db, 'organizations', A), { name: 'A', creatorUserId: 'far', members: { ivy: 'operative', far: 'operative' } })
    batch.set(doc(db, 'organizations', C), { name: 'C', creatorUserId: 'ann', members: { ann: 'admin', mia: 'manager', hop: 'operative', hal: 'operative', ivy: 'admin' } })
    for (const [id, data] of Object.entries(PEOPLE)) batch.set(user(db, id), { email: `${id}@li.test`, isActive: true, passwordSet: true, firstName: id, surname: 'X', ...data })
    batch.update(user(db, 'bare'), { email: null })
    batch.set(doc(db, 'users', 'ivy', 'orgMemberships', C), { organizationId: C, role: 'admin', status: 'active', accountActive: true })
    await batch.commit()
  })
}
test.beforeEach(seed)

test('the id of somebody who has an account is not added to the lists of somebody else', async () => {
  for (const by of ['ann', 'ivy']) {
    const db = await as(by)
    for (const list of LISTS) for (const id of ['mia', 'far', by, 'pend', 'noone', 'neda']) {
      await refused(updateDoc(user(db, 'hal'), signed(by, { [list]: arrayUnion(id) })))
      await refused(updateDoc(user(db, 'hal'), { [list]: [id] }))
    }
    // Among others, wherever it stands.
    for (const ids of [['x1', 'mia'], ['mia', 'x1'], ['x1', 'x2', 'x3', 'x4', 'x5', 'mia'], ['gone', 'mia', 'bare']]) await refused(updateDoc(user(db, 'hal'), { formerUserIds: ids }))
    await refused(updateDoc(user(db, 'hal'), { formerUserIds: ['x1'], sameEmailUserIds: ['mia'] }))
    // Not a list.
    for (const value of [{ mia: true }, 'mia', { x1: true }]) await refused(updateDoc(user(db, 'hal'), { formerUserIds: value }))
    // To somebody who has some already, and to somebody not here yet.
    await refused(updateDoc(user(db, 'hop'), { formerUserIds: arrayUnion('hal') }))
    for (const list of LISTS) await refused(setDoc(user(db, `new-${by}`), { email: 'new@li.test', organizationId: C, ...PLACE, [list]: ['mia'] }))
    await refused(setDoc(user(db, `new-${by}`), { email: 'new@li.test', organizationId: C, ...PLACE, formerUserIds: { mia: true } }))
  }
})

test('an account somebody signed up with is not added, whichever email the two have', async () => {
  // A colleague, somebody of another company, and an account from before `passwordSet` was written.
  await raw((db) => setDoc(user(db, 'early'), { email: 'early@li.test', organizationId: C, isActive: true, firstName: 'early', surname: 'X', ...OP }))
  for (const by of ['ann', 'ivy']) {
    const db = await as(by)
    for (const list of LISTS) for (const id of ['mia', 'far', 'early']) {
      const email = `${id}@li.test`
      // The email in the same save, on its own or among logins from before.
      for (const ids of [[id], ['x1', id], ['x1', 'x2', 'x3', 'x4', id]]) await refused(updateDoc(user(db, 'hal'), signed(by, { email, [list]: arrayUnion(...ids) })))
      await refused(updateDoc(user(db, 'hal'), { email: email.toUpperCase(), [list]: [id] }))
      // The email first, the id after.
      await allowed(updateDoc(user(db, 'hal'), signed(by, { email })))
      await refused(updateDoc(user(db, 'hal'), signed(by, { [list]: arrayUnion(id) })))
      await refused(updateDoc(user(db, 'hal'), signed(by, { email: 'hal@li.test', [list]: arrayUnion(id) })))
      // The email back alone, and a login from before with it.
      await allowed(updateDoc(user(db, 'hal'), signed(by, { email: 'hal@li.test', [list]: arrayUnion('x1') })))
    }
  }
})

test('nobody but an admin of the company changes the lists of somebody else', async () => {
  for (const by of ['mia', 'hal', 'far']) for (const id of ['x1', 'gone', 'hal']) await refused(updateDoc(user(await as(by), 'hop'), { formerUserIds: arrayUnion(id) }))
  // Nor their own.
  for (const by of ['hal', 'mia', 'ann']) for (const list of LISTS) await refused(updateDoc(user(await as(by), by), { [list]: ['x1'] }))
})

test('a login from before is added: no account document, an anonymised one, a second record on the same email', async () => {
  for (const by of ['ann', 'ivy']) {
    const db = await as(by)
    for (const list of LISTS) for (const id of ['x1', 'gone', 'bare']) await allowed(updateDoc(user(db, 'hal'), signed(by, { [list]: arrayUnion(id) })))
    await allowed(updateDoc(user(db, 'hop'), signed(by, { formerUserIds: arrayUnion('twin') })))
    await allowed(updateDoc(user(db, 'hop'), signed(by, { sameEmailUserIds: arrayUnion('twin') })))
    await seed()
  }
})

test('Data health links one id in a transaction', async () => {
  const db = await as('ann')
  await allowed(runTransaction(db, async (tx) => {
    await tx.get(user(db, 'hop'))
    tx.update(user(db, 'hop'), signed('ann', { formerUserIds: arrayUnion('older') }))
  }))
})

test('Add user links the records of a former person, up to six ids at once, from the website and both phones', async () => {
  const send = async (by: string, ids: string[], platform: 'web' | 'ios' | 'android') => {
    const write = formerPersonLinkWriteFields({ person: { id: 'fresh' }, formerPeople: [{ id: ids[0], displayName: 'Old', email: 'fresh@li.test', personIds: ids }], roster: [], operatives: [], actorUserId: by, platform })!
    assert.deepEqual(write.arrayUnion.formerUserIds, ids)
    return updateDoc(user(await as(by), 'fresh'), { ...write.set, updatedAt: serverTimestamp(), formerUserIds: arrayUnion(...write.arrayUnion.formerUserIds) })
  }
  const add = async (by: string) => {
    await seed()
    await raw(async (db) => { for (const id of ['g1', 'g2', 'g3', 'g4', 'g5', 'g6']) await setDoc(user(db, id), PEOPLE.gone) })
    // The person first, in a save of its own, with the email claim and the invitation.
    const db = await as(by)
    await allowed(setDoc(user(db, 'fresh'), signed(by, { email: 'fresh@li.test', organizationId: C, ...PLACE, assignedManagerUserIds: ['ann'] })))
    await allowed(setDoc(doc(db, 'organizations', C, 'userEmails', 'fresh@li.test'), { userId: 'fresh' }))
    await allowed(setDoc(doc(db, 'invitations', 'i7'), { organizationId: C, email: 'fresh@li.test', role: 'operative', isUsed: false, invitedBy: by }))
  }
  // The anonymised account of the former person, ids whose account document is gone, and all of them anonymised.
  const former = [['gone'], ['x1'], ['gone', 'x1', 'x2', 'x3', 'x4'], ['x1', 'x2', 'x3', 'x4', 'gone', 'bare'], ['g1', 'g2', 'g3', 'g4', 'g5', 'g6']]
  for (const by of ['ann', 'ivy']) for (const platform of ['web', 'ios', 'android'] as const) for (const ids of former) {
    await add(by)
    await allowed(send(by, ids, platform)).catch((error) => assert.fail(`${by} ${platform} ${ids}: ${(error as Error).message}`))
    // Sent once more: nothing is added.
    await allowed(send(by, ids, platform))
    await refused(send(by, ['mia'], platform))
  }
  await add('ann')
  await refused(send('ann', ['x1', 'x2', 'x3', 'x4', 'x5', 'x6', 'x7'], 'android'))
})

test('what is in the lists stays, whatever else is saved, and may be taken out', async () => {
  const db = await as('ann')
  await allowed(updateDoc(user(db, 'hop'), signed('ann', { firstName: 'Z', role: 'manager', manager: true, operativeMode: false, permissions: { manager: true } })))
  await allowed(updateDoc(user(db, 'hop'), signed('ann', { firstName: 'Y', formerUserIds: ['hop-old', 'mia'], sameEmailUserIds: ['hop-two'] })))
  await allowed(updateDoc(user(db, 'hop'), { formerUserIds: ['mia', 'x1', 'hop-old'] }))
  await allowed(updateDoc(user(db, 'hop'), { formerUserIds: ['hop-old'], sameEmailUserIds: ['hop-two', 'mia'] }))
  await seed()
  await allowed(updateDoc(user(db, 'hop'), { formerUserIds: arrayRemove('mia') }))
  await refused(updateDoc(user(db, 'hop'), { formerUserIds: arrayUnion('mia') }))
  await allowed(updateDoc(user(await as('mia'), 'hop'), { firstName: 'Q' }))
  await allowed(updateDoc(user(await as('hop'), 'hop'), { mobileNumber: '2' }))
  // Lists that are stored as nothing.
  await raw((all) => updateDoc(user(all, 'hal'), { formerUserIds: null, sameEmailUserIds: null }))
  await allowed(updateDoc(user(db, 'hal'), { firstName: 'Q' }))
  await allowed(updateDoc(user(db, 'hal'), { formerUserIds: arrayUnion('x1') }))
})

test('accepting an invitation keeps the list of the placeholder and adds the placeholder, in either order of writes', async () => {
  const now = new Date()
  const raws: Data = { organizationId: C, email: 'neda@li.test', role: 'operative', isUsed: false, invitedBy: 'ann', permissions: { operativeMode: true } }
  const age = { ageConfirmed: true, ageConfirmedYears: 18, ageConfirmedAt: Timestamp.now() }
  const accept = async (lists: Data, turned: boolean) => {
    const db = await as('neda-login', 'neda@li.test')
    const joined = inviteMembershipWrites({ invitation: raws, invitationId: 'i1', authUid: 'neda-login', now, homeAccount: true } as never) as unknown as { organizationId: string; membership: Data }
    const batch = writeBatch(db)
    const writes = [
      () => batch.set(user(db, 'neda-login'), { email: 'neda@li.test', firstName: 'neda', surname: 'X', organizationId: C, ...PLACE, passwordSet: true, accountConfirmed: true, ...age, ...lists, invitationId: 'i1' }),
      () => batch.set(doc(db, 'users', 'neda-login', 'orgMemberships', joined.organizationId), joined.membership),
      () => batch.update(doc(db, 'invitations', 'i1'), { isUsed: true, usedAt: Timestamp.now() }),
    ]
    for (const write of turned ? writes.reverse() : writes) write()
    return batch.commit()
  }
  for (const turned of [false, true]) {
    await seed()
    await raw(async (db) => {
      await setDoc(doc(db, 'invitations', 'i1'), raws)
      await setDoc(doc(db, 'organizations', C, 'userEmails', 'neda@li.test'), { userId: 'neda' })
      await updateDoc(user(db, 'neda'), { formerUserIds: ['x1', 'gone'] })
    })
    await refused(accept({ formerUserIds: ['x1', 'gone', 'neda', 'mia'] }, turned))
    await refused(accept({ formerUserIds: ['x1', 'gone', 'neda'], sameEmailUserIds: ['mia'] }, turned))
    await allowed(accept({ formerUserIds: ['x1', 'gone', 'neda'] }, turned))
    // The placeholder is still there: linked again, saved again, then away.
    const admin = await as('ann')
    await allowed(updateDoc(user(admin, 'neda-login'), signed('ann', { formerUserIds: ['x1', 'gone'] })))
    await allowed(updateDoc(user(admin, 'neda-login'), signed('ann', { formerUserIds: arrayUnion('neda') })))
    await allowed(deleteDoc(user(await as('neda-login', 'neda@li.test'), 'neda')))
  }
})

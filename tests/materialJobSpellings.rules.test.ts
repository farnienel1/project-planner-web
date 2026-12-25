/**
 * Rulebook 1.179.0 §1 "Job keys": the website asks for a job's material lines and orders as `projectId in
 * jobIdQueryValues([id])`. The rules answer it as they answered `projectId ==`: lines for every member, orders for
 * managers and admins only. No rule changes. Emulator only (own project id).
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { collection, deleteDoc, doc, getDocs, onSnapshot, query, setDoc, updateDoc, where, type Firestore, type Query } from 'firebase/firestore'
import { jobIdQueryValues } from '../lib/canonical/index.ts'
import { claimsContext } from './authClaimsContext.ts'
import { assertLogicalDeny, assertSucceedsWithinBudget } from './rulesAssert.ts'

const rules = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'firestore.rules'), 'utf8')
const ORG = 'mjs-a'
const OTHER_ORG = 'mjs-b'
const JOB = 'b7f0c2d4-1111-4222-8333-444455556666'
const people = { 'mjs-admin': 'admin', 'mjs-manager': 'manager', 'mjs-operative': 'operative' } as const
let env: RulesTestEnvironment

const as = async (uid: string) => (await claimsContext(env, uid, { email: `${uid}@test.com` })).firestore() as unknown as Firestore
const ofJob = (d: Firestore, name: string) => query(collection(d, 'organizations', ORG, name), where('projectId', 'in', jobIdQueryValues([JOB])))
const ids = async (asked: Query) => ((await assertSucceedsWithinBudget(getDocs(asked))) as { docs: Array<{ id: string }> }).docs.map((row) => row.id).sort()
const live = (asked: Query) => new Promise<string[]>((done, failed) => {
  const stop = onSnapshot(asked, (snap) => { stop(); done(snap.docs.map((row) => row.id).sort()) }, failed)
})

test.before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-project-planner-material-job-spellings',
    firestore: { rules, host: '127.0.0.1', port: Number(process.env.RULES_PORT || process.env.FIRESTORE_EMULATOR_PORT || 8080) },
  })
  await env.clearFirestore()
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore()
    // With the enforced reads on, as the strictest company has them.
    await setDoc(doc(d, 'platformConfig', 'app'), { enforcedReads: true })
    for (const [uid, role] of Object.entries(people))
      await setDoc(doc(d, 'users', uid), { email: `${uid}@test.com`, organizationId: ORG, passwordSet: true, isActive: true, role, manager: role === 'manager', operativeMode: role === 'operative', permissions: { adminAccess: role === 'admin', manager: role === 'manager', operativeMode: role === 'operative' } })
    await setDoc(doc(d, 'users', 'mjs-out'), { email: 'mjs-out@test.com', organizationId: OTHER_ORG, passwordSet: true, isActive: true, role: 'admin', permissions: { adminAccess: true } })
    await setDoc(doc(d, 'organizations', ORG), { name: ORG, creatorUserId: 'mjs-boss', members: people })
    await setDoc(doc(d, 'organizations', OTHER_ORG), { name: OTHER_ORG, creatorUserId: 'mjs-out', members: { 'mjs-out': 'admin' } })
    await setDoc(doc(d, 'organizations', ORG, 'projects', JOB), { siteName: 'S', jobNumber: 'J', managerUserIds: ['mjs-manager'] })
    for (const [id, projectId] of [['OWN', JOB], ['CAPITALS', JOB.toUpperCase()], ['OTHER', 'another-job']] as const) {
      await setDoc(doc(d, 'organizations', ORG, 'materials', id), { projectId, material: 'Cable', quantity: 1, unit: 'Number', status: 'draft', addedByUserId: 'mjs-operative' })
      await setDoc(doc(d, 'organizations', ORG, 'materialSendRecords', id), { projectId, requestType: 'Order', recipients: [], lines: [] })
    }
  })
})
test.after(async () => {
  await env?.cleanup()
})

for (const uid of Object.keys(people)) {
  test(`${uid}: the job’s lines in both spellings, read once and live`, async () => {
    const d = await as(uid)
    assert.deepEqual(await ids(ofJob(d, 'materials')), ['CAPITALS', 'OWN'])
    assert.deepEqual(await live(ofJob(d, 'materials')), ['CAPITALS', 'OWN'])
  })
}

test('the job’s orders: a manager and an admin, not an operative, as before', async () => {
  for (const uid of ['mjs-admin', 'mjs-manager']) {
    const d = await as(uid)
    assert.deepEqual(await ids(ofJob(d, 'materialSendRecords')), ['CAPITALS', 'OWN'])
    assert.deepEqual(await live(ofJob(d, 'materialSendRecords')), ['CAPITALS', 'OWN'])
  }
  await assertLogicalDeny(getDocs(ofJob(await as('mjs-operative'), 'materialSendRecords')))
})

test('nobody of another company', async () => {
  const d = await as('mjs-out')
  await assertLogicalDeny(getDocs(ofJob(d, 'materials')))
  await assertLogicalDeny(getDocs(ofJob(d, 'materialSendRecords')))
})

test('a line stored in capitals can be changed and deleted like the job’s other lines', async () => {
  for (const uid of ['mjs-operative', 'mjs-admin', 'mjs-manager']) {
    const d = await as(uid)
    await assertSucceedsWithinBudget(updateDoc(doc(d, 'organizations', ORG, 'materials', 'CAPITALS'), { quantity: 5 }))
  }
  await assertSucceedsWithinBudget(deleteDoc(doc(await as('mjs-operative'), 'organizations', ORG, 'materials', 'CAPITALS')))
})

/**
 * Rulebook 1.198.0 (§1, §16): the Health & Safety record of a job (`settings/healthSafety_…`) is kept: everybody at work
 * on the job goes on signing and saving in it, and nobody removes it. A signature picture of its own
 * (`healthSafety_…_signature_…`) is taken away by staff, when a talk is taken back. Emulator only (own project id).
 *
 *   npm run test:rules
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { deleteDoc, doc, getDoc, serverTimestamp, setDoc, Timestamp, updateDoc, writeBatch, type Firestore } from 'firebase/firestore'
import { claimsContext } from './authClaimsContext.ts'
import { fullAccount, permissionFlags, type Level } from './fullAccount.ts'
import { assertLogicalDeny as refused, assertSucceedsWithinBudget as allowed } from './rulesAssert.ts'

const rules = readFileSync(process.env.RULES_FILE || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'firestore.rules'), 'utf8')
const PORT = Number(process.env.RULES_PORT || process.env.FIRESTORE_EMULATOR_PORT || 8080)
const A = '0a11aaaa-1111-4111-8111-aaaaaaaaaaaa'
const B = 'B0B0B0B0-2222-4222-8222-BBBBBBBBBBBB'
const DAY = Timestamp.fromMillis(Date.parse('2026-12-01T00:00:00Z'))
/** Own company, role there, role in B. */
const PEOPLE: Record<string, [string, Level, Level | null]> = {
  admB: [B, 'admin', 'admin'], manB: [B, 'manager', 'manager'], opB: [B, 'operative', 'operative'],
  opAManB: [A, 'operative', 'manager'], manAOpB: [A, 'manager', 'operative'], admA: [A, 'admin', null],
}
const STAFF = ['admB', 'manB', 'opAManB']
const RECORDS = ['healthSafety_projects_J1', 'healthSafety_smallWorks_j2']
const PICTURE = `${RECORDS[0]}_signature_i1__opB`

let env: RulesTestEnvironment
test.before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-project-planner-hs-record', firestore: { rules, host: '127.0.0.1', port: PORT } })
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore() as unknown as Firestore
    const batch = writeBatch(db)
    const members: Record<string, Record<string, string>> = { [A]: {}, [B]: {} }
    for (const [id, [home, own, here]] of Object.entries(PEOPLE)) {
      batch.set(doc(db, 'users', id), fullAccount(id, home, own))
      members[home][id] = own
      if (!here) continue
      members[B][id] = here
      batch.set(doc(db, 'users', id, 'orgMemberships', B), { organizationId: B, role: here, status: 'active', accountActive: true, permissions: permissionFlags(here) })
    }
    for (const org of [A, B]) batch.set(doc(db, 'organizations', org), { name: org, creatorUserId: 'boss', members: members[org], billing: { accessOpen: true, status: 'active' } })
    for (const id of RECORDS) batch.set(doc(db, 'organizations', B, 'settings', id), { issues: [{ id: 'i1' }], signatures: [], signatureRecords: {}, updatedAt: DAY })
    await batch.commit()
  })
})
test.after(async () => env?.cleanup())
const as = async (id: string) => (await claimsContext(env, id, { email: `${id}@ro.test`, email_verified: true })).firestore() as unknown as Firestore
const setting = (db: Firestore, id: string) => doc(db, 'organizations', B, 'settings', id)

test('nobody removes the record of a job; who works in the company reads it, signs and saves in it', async () => {
  for (const id of Object.keys(PEOPLE)) {
    const db = await as(id)
    for (const record of RECORDS) {
      await refused(deleteDoc(setting(db, record))).catch((error) => assert.fail(`${id} removes ${record}: ${(error as Error).message}`))
      const expected = id === 'admA' ? refused : allowed
      await expected(getDoc(setting(db, record)))
      await expected(updateDoc(setting(db, record), { [`signatureRecords.i1__${id}`]: { issueId: 'i1', userId: id, status: 'signed', signedAt: serverTimestamp() }, updatedAt: serverTimestamp() }))
    }
  }
})

test('a signature picture: whoever signs saves it, staff of the company take it away, also with the record in one save', async () => {
  for (const id of Object.keys(PEOPLE)) {
    const db = await as(id)
    await (id === 'admA' ? refused : allowed)(setDoc(setting(db, PICTURE), { issueId: 'i1', signerUserId: id, signatureImageBase64: 'x', updatedAt: serverTimestamp() }))
    const batch = writeBatch(db)
    batch.update(setting(db, RECORDS[0]), { issues: [], updatedAt: serverTimestamp() })
    batch.delete(setting(db, PICTURE))
    await (STAFF.includes(id) ? allowed : refused)(batch.commit()).catch((error) => assert.fail(`${id}: ${(error as Error).message}`))
  }
})

test('the older copy under the job itself is kept too', async () => {
  const older = ['projects', 'smallWorks'].map((kind) => ['organizations', B, kind, 'J1', 'healthSafety', 'main'] as const)
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore() as unknown as Firestore
    for (const at of older) await setDoc(doc(db, ...at), { issues: [], updatedAt: DAY })
  })
  for (const id of Object.keys(PEOPLE)) {
    const db = await as(id)
    for (const at of older) await refused(deleteDoc(doc(db, ...at))).catch((error) => assert.fail(`${id} removes ${at.join('/')}: ${(error as Error).message}`))
  }
})

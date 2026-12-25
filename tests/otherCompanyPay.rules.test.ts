/**
 * 1.179.0 (P796, §8, §11): with private pay on, an admin of company B saves the rate of somebody whose own company is A.
 * The pay goes to B's own records only: their account belongs to A, so B's admin may not write it, not even the save
 * stamps. Somebody of B is saved as before. The website's own save (`userStore.prepareSaveUser`) runs against the
 * security rules. Emulator only (own project id).
 *
 *   npm run test:rules
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { connectFirestoreEmulator, disableNetwork, doc, getDoc, setDoc, updateDoc, type Firestore } from 'firebase/firestore'
import type { User } from '../types/index.ts'
import { authClaimsFromEmulator } from './authClaimsContext.ts'
import { assertLogicalDeny, assertSucceedsWithinBudget } from './rulesAssert.ts'

const rules = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'firestore.rules'), 'utf8')
const PORT = Number(process.env.RULES_PORT || process.env.FIRESTORE_EMULATOR_PORT || 8080)
const PROJECT = 'demo-project-planner-other-company-pay'
const [A, B] = ['ocp-a', 'ocp-b']
const [ANN, SAM, BEA] = ['ocp-ann', 'ocp-sam', 'ocp-bea']

let env: RulesTestEnvironment
let db: Firestore
let useUserStore: typeof import('../lib/stores/userStore.ts').useUserStore
let setSwitches: typeof import('../lib/access/securitySwitches.ts').setSecuritySwitchConfigForTests

const stored = async (...at: [string, ...string[]]) => {
  let data: Record<string, unknown> | undefined
  await env.withSecurityRulesDisabled(async (ctx) => {
    data = (await getDoc(doc(ctx.firestore(), ...at))).data()
  })
  return data
}

async function seed(privatePay: boolean) {
  setSwitches({ privatePay })
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore()
    const person = (id: string, organizationId: string, firstName: string, more: Record<string, unknown> = {}) =>
      setDoc(doc(d, 'users', id), {
        email: `${id}@test.com`, firstName, surname: 'Lee', organizationId, passwordSet: true, isActive: true, role: 'operative', operativeMode: true,
        permissions: { operativeMode: true }, ...more,
      })
    await setDoc(doc(d, 'platformConfig', 'app'), { privatePay })
    await person(ANN, B, 'Ann', { role: 'admin', operativeMode: false, adminAccess: true, isSuperAdmin: true, permissions: { adminAccess: true } })
    await person(SAM, A, 'Sam')
    await person(BEA, B, 'Bea')
    await setDoc(doc(d, 'users', SAM, 'orgMemberships', B), { organizationId: B, role: 'operative', accountActive: true, permissions: { operativeMode: true } })
    await setDoc(doc(d, 'organizations', A), { name: A, creatorUserId: 'ocp-boss', members: { 'ocp-boss': 'admin', [SAM]: 'operative' } })
    await setDoc(doc(d, 'organizations', B), { name: B, creatorUserId: ANN, members: { [ANN]: 'admin', [SAM]: 'operative', [BEA]: 'operative' } })
  })
}

test.before(async () => {
  // The website's own Firebase app must be the first one (`lib/firebase/config.ts` takes the first there is).
  process.env.NEXT_PUBLIC_FIREBASE_API_KEY = 'emulator-only-key'
  process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID = PROJECT
  const config = await import('../lib/firebase/config.ts')
  db = config.db
  env = await initializeTestEnvironment({ projectId: PROJECT, firestore: { rules, host: '127.0.0.1', port: PORT } })
  setSwitches = (await import('../lib/access/securitySwitches.ts')).setSecuritySwitchConfigForTests
  useUserStore = (await import('../lib/stores/userStore.ts')).useUserStore
  await env.clearFirestore()
  await seed(true)
  // Ann, Super Admin of B, is signed in to the website.
  const token = { sub: ANN, user_id: ANN, email: `${ANN}@test.com`, email_verified: true, ...(await authClaimsFromEmulator(env, ANN)) }
  connectFirestoreEmulator(db, '127.0.0.1', PORT, { mockUserToken: token as never })
  ;(config.auth as unknown as { currentUser: unknown }).currentUser = { uid: ANN, email: `${ANN}@test.com` }
  const { useAuthStore } = await import('../lib/stores/authStore.ts')
  useAuthStore.setState({ user: (await useUserStore.getState().getUser(ANN)) as User })
})
test.after(async () => {
  setSwitches?.(null)
  if (db) await disableNetwork(db)
  await env?.cleanup()
})

async function saveRate(id: string) {
  const opened = (await useUserStore.getState().getUser(id)) as User
  await assertSucceedsWithinBudget(useUserStore.getState().saveUser({ ...opened, payBasis: 'day', dayRate: 250 }, B, undefined, { baseline: opened }))
}

test('private pay on: Sam’s rate in B is saved in B, and his account in A is not touched', async () => {
  await env.clearFirestore()
  await seed(true)
  const before = await stored('users', SAM)
  await saveRate(SAM)
  assert.equal((await stored('organizations', B, 'payProfiles', SAM))?.dayRate, 250)
  assert.deepEqual(await stored('users', SAM), before)
  // Why the stamps alone must stay out of the batch: they are a write of A's account.
  await assertLogicalDeny(updateDoc(doc(db, 'users', SAM), { updatedBy: ANN, updatedFrom: 'web' }))
})

test('somebody of B itself is saved as before: private pay in B’s records and the stamps on the account; else on the account', async () => {
  for (const privatePay of [true, false]) {
    await env.clearFirestore()
    await seed(privatePay)
    await saveRate(BEA)
    const account = await stored('users', BEA)
    assert.equal((await stored('organizations', B, 'payProfiles', BEA))?.dayRate, 250)
    assert.deepEqual([account?.dayRate, account?.updatedBy, account?.updatedFrom], [privatePay ? undefined : 250, ANN, 'web'])
  }
})

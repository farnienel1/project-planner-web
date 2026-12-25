/**
 * Rulebook 1.180.0: creating and changing a person's pay record (`payProfiles`) are one rule. Who may create one may
 * change it, and nobody else may do either; the values and keys are checked the same way. (Somebody accepting an
 * invitation copies their own invited pay once, on create only: covered with the invitations.) Emulator only.
 *
 *   npm run test:rules
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { doc, serverTimestamp, setDoc, type Firestore } from 'firebase/firestore'
import { claimsContext } from './authClaimsContext.ts'
import { assertLogicalDeny, assertSucceedsWithinBudget } from './rulesAssert.ts'

const rules = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'firestore.rules'), 'utf8')
const ORG = 'ppw-a'
const OTHER = 'ppw-b'
const [BOSS, LINE, PLAIN, SAM, LEE, GONE, OUT] = ['ppw-boss', 'ppw-line', 'ppw-plain', 'ppw-sam', 'ppw-lee', 'ppw-gone', 'ppw-out']
/** An Operatives row with no account. */
const ROW = 'ppw-row'
let env: RulesTestEnvironment

async function seed(privatePay: boolean, stored: string[]) {
  await env.clearFirestore()
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore()
    const user = (id: string, organizationId: string, more: Record<string, unknown> = {}) =>
      setDoc(doc(d, 'users', id), { email: `${id}@test.com`, organizationId, passwordSet: true, isActive: true, role: 'operative', operativeMode: true, permissions: { operativeMode: true }, ...more })
    const manager = (operatives: boolean) => ({ role: 'manager', operativeMode: false, manager: true, operatives, permissions: { manager: true, operatives } })
    await setDoc(doc(d, 'platformConfig', 'app'), { privatePay })
    await user(BOSS, ORG, { role: 'admin', operativeMode: false, adminAccess: true, permissions: { adminAccess: true } })
    await user(LINE, ORG, manager(true))
    await user(PLAIN, ORG, manager(false))
    await user(SAM, ORG, { assignedManagerUserId: LINE, assignedManagerUserIds: [LINE] })
    await user(LEE, ORG)
    await user(GONE, ORG, { isActive: false })
    await user(OUT, OTHER, { role: 'admin', operativeMode: false, adminAccess: true, permissions: { adminAccess: true } })
    await setDoc(doc(d, 'organizations', ORG), { name: ORG, creatorUserId: BOSS, members: { [BOSS]: 'admin', [LINE]: 'manager', [PLAIN]: 'manager', [SAM]: 'operative', [LEE]: 'operative', [GONE]: 'operative' } })
    await setDoc(doc(d, 'organizations', OTHER), { name: OTHER, creatorUserId: OUT, members: { [OUT]: 'admin' } })
    await setDoc(doc(d, 'organizations', ORG, 'operatives', ROW), { firstName: 'R', lastName: 'W', email: 'ppw-row@test.com', isActive: true })
    for (const id of stored) await setDoc(doc(d, 'organizations', ORG, 'payProfiles', id), { userId: id, payBasis: 'day', dayRate: 200 })
  })
}

test.before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-project-planner-pay-profile-writes',
    firestore: { rules, host: '127.0.0.1', port: Number(process.env.RULES_PORT || process.env.FIRESTORE_EMULATOR_PORT || 8080) },
  })
})
test.after(async () => {
  await env?.cleanup()
})

const SUBJECTS = [SAM, LEE, ROW]
/** Whose pay each person may write, create and change alike. */
const MAY: Record<string, string[]> = { [BOSS]: [SAM, LEE, ROW], [LINE]: [SAM, LEE, ROW], [PLAIN]: [], [SAM]: [], [LEE]: [], [GONE]: [], [OUT]: [] }

for (const privatePay of [true, false])
  test(`private pay ${privatePay ? 'on' : 'off'}: who creates a pay record is who changes it`, async () => {
    for (const stored of [[], SUBJECTS]) {
      for (const [person, may] of Object.entries(MAY)) {
        await seed(privatePay, stored)
        const d = (await claimsContext(env, person, { email: `${person}@test.com`, email_verified: true })).firestore() as unknown as Firestore
        const write = (subject: string, more: Record<string, unknown> = {}) =>
          setDoc(doc(d, 'organizations', ORG, 'payProfiles', subject), { userId: subject, payBasis: 'day', dayRate: 230, updatedAt: serverTimestamp(), updatedBy: person, updatedFrom: 'web', ...more })
        for (const subject of SUBJECTS) {
          // Another person's id in the record, a key that is no pay field, somebody else named as the writer.
          for (const wrong of [{ userId: 'ppw-else' }, { role: 'admin' }, { updatedBy: 'ppw-else' }]) await assertLogicalDeny(write(subject, wrong))
          if (may.includes(subject)) await assertSucceedsWithinBudget(write(subject))
          else await assertLogicalDeny(write(subject))
        }
      }
    }
    const nobody = env.unauthenticatedContext().firestore() as unknown as Firestore
    await assertLogicalDeny(setDoc(doc(nobody, 'organizations', ORG, 'payProfiles', SAM), { userId: SAM, payBasis: 'day', dayRate: 1 }))
  })

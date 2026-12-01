/**
 * Rulebook 1.99.0 §8, §16 (owner decisions 1 Dec, A and B): the pay-change marker (`payChangeMarker`) on a timesheet is
 * written by the server only (Cloud Functions, Admin SDK). No app — the person, their line manager or an admin — writes,
 * changes or removes it; their ordinary saves of a marked sheet still work. Emulator only (own project id).
 *
 *   RULES_PORT=8080 npx tsx --test tests/timesheetPayChangeMarker.rules.test.ts   (with the Firestore emulator running)
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { assertFails } from './rulesAssert.ts'
import { claimsContext } from './authClaimsContext.ts'
import { deleteField, doc, serverTimestamp, setDoc, Timestamp, updateDoc, type Firestore } from 'firebase/firestore'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const rules = readFileSync(path.join(root, 'firestore.rules'), 'utf8')

const ORG = 'org-pcm'
const ADMIN = 'pcm-admin'
const LM = 'pcm-lm'
const OP = 'pcm-op'
const SHEET = `timesheet_${OP}_1762300800`
const DAY = Timestamp.fromMillis(Date.parse('2026-11-16T00:00:00Z'))
const SIGNED = Timestamp.fromMillis(Date.parse('2026-11-17T09:00:00Z'))
const MARKER = { forSignedAtMs: SIGNED.toMillis(), forManagerSignedAtMs: 0, waitingFor: 'person', dayKeys: ['2026-11-16'], source: 'payRate', sourceId: 'r1' }

let env: RulesTestEnvironment

async function db(uid: string): Promise<Firestore> {
  return (await claimsContext(env, uid, { email: `${uid}@test.com` })).firestore()
}

async function seed(sheetExtra: Record<string, unknown> = {}) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore()
    await setDoc(doc(d, 'organizations', ORG), { name: 'Marker Co', creatorUserId: ADMIN, members: { [ADMIN]: 'admin', [LM]: 'manager', [OP]: 'operative' } })
    const user = (id: string, fields: Record<string, unknown>) =>
      setDoc(doc(d, 'users', id), { email: `${id}@test.com`, organizationId: ORG, passwordSet: true, isActive: true, ...fields })
    await user(ADMIN, { role: 'admin', adminAccess: true, isSuperAdmin: true })
    await user(LM, { role: 'manager', manager: true, assignedManagerUserIds: [ADMIN] })
    await user(OP, { role: 'operative', operativeMode: true, assignedManagerUserIds: [LM] })
    await setDoc(doc(d, 'organizations', ORG, 'settings', SHEET), {
      userId: OP, weekStart: DAY, weekStartKey: '2026-11-16', weekEnd: DAY, weekEndKey: '2026-11-30',
      operativeSignedAt: SIGNED, operativeSignedByName: 'Op', managerNote: '', expenseEntries: [], priceWorkEntries: [],
      ...sheetExtra,
    })
  })
}

test.before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-project-planner-pay-marker',
    firestore: { rules, host: '127.0.0.1', port: Number(process.env.RULES_PORT || 8080) },
  })
})
test.beforeEach(async () => {
  await env.clearFirestore()
  await seed()
})
test.after(async () => {
  await env?.cleanup()
})

const meta = (uid: string) => ({ updatedAt: serverTimestamp(), updatedBy: uid, updatedFrom: 'web' })

test('no app writes the marker: the person, their line manager or an admin', async () => {
  for (const uid of [OP, LM, ADMIN]) {
    await assertFails(updateDoc(doc(await db(uid), 'organizations', ORG, 'settings', SHEET), { payChangeMarker: MARKER, ...meta(uid) }))
  }
})

test('nobody changes or removes a stored marker; ordinary saves of a marked sheet still work', async () => {
  await env.clearFirestore()
  await seed({ payChangeMarker: MARKER })
  for (const uid of [OP, LM, ADMIN]) {
    const ref = doc(await db(uid), 'organizations', ORG, 'settings', SHEET)
    await assertFails(updateDoc(ref, { payChangeMarker: deleteField(), ...meta(uid) }))
    await assertFails(updateDoc(ref, { 'payChangeMarker.waitingFor': 'lineManager', ...meta(uid) }))
  }
  await assertSucceeds(updateDoc(doc(await db(OP), 'organizations', ORG, 'settings', SHEET), { managerNote: 'Please check', ...meta(OP) }))
  await assertSucceeds(
    updateDoc(doc(await db(LM), 'organizations', ORG, 'settings', SHEET), { managerSignedAt: Timestamp.now(), managerSignedByName: 'LM', ...meta(LM) })
  )
})

test('a new sheet is never created carrying a marker', async () => {
  const id = `timesheet_${OP}_1763510400`
  const d = await db(OP)
  await assertFails(setDoc(doc(d, 'organizations', ORG, 'settings', id), { userId: OP, weekStartKey: '2026-12-01', payChangeMarker: MARKER }))
  await assertSucceeds(setDoc(doc(d, 'organizations', ORG, 'settings', id), { userId: OP, weekStartKey: '2026-12-01' }))
})

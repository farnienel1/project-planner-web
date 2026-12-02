/**
 * Rulebook 1.101.0 (owner decision 2 Dec): a new labour booking is filed under the person's login account id where it
 * used to be filed under their Operatives row id (`bookingPersonIdForWrite`). The live rules decide booking writes by
 * the job (`canWriteBooking`), never by the person id, so the same people may write either shape and nobody else may.
 * No rules change in 1.101.0. Emulator only (own project id).
 *
 *   RULES_PORT=8080 npx tsx --test tests/bookingPersonId.rules.test.ts   (with the Firestore emulator running)
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { assertFails } from './rulesAssert.ts'
import { claimsContext } from './authClaimsContext.ts'
import { doc, setDoc, Timestamp, updateDoc } from 'firebase/firestore'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const rules = readFileSync(path.join(root, 'firestore.rules'), 'utf8')

const ORG = 'org-bp'
const ADMIN = 'bp-admin'
const MGR = 'bp-mgr'
const OTHER = 'bp-other'
const OP = 'bp-op'
const ROW = 'bp-row'
const DAY = Timestamp.fromMillis(Date.parse('2026-12-07T00:00:00Z'))

let env: RulesTestEnvironment

function labour(id: string, operativeId: string) {
  return {
    id, operativeId, projectId: 'job1', jobCollection: 'projects', date: DAY,
    timeSlot: 'CUSTOM_HOURS', workStartTime: '07:30', workEndTime: '16:00', isBreakRemoved: false,
    status: 'Confirmed', bookedBy: 'Ada', notes: '', organizationId: ORG,
    createdAt: Timestamp.now(), updatedAt: Timestamp.now(),
  }
}

test.before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-project-planner-booking-person',
    firestore: { rules, host: '127.0.0.1', port: Number(process.env.RULES_PORT || 8080) },
  })
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore()
    await setDoc(doc(d, 'organizations', ORG), {
      name: 'Person Co',
      creatorUserId: ADMIN,
      members: { [ADMIN]: 'admin', [MGR]: 'manager', [OTHER]: 'manager', [OP]: 'operative' },
    })
    const user = (id: string, fields: Record<string, unknown>) =>
      setDoc(doc(d, 'users', id), { email: `${id}@test.com`, organizationId: ORG, passwordSet: true, isActive: true, ...fields })
    await user(ADMIN, { role: 'admin', adminAccess: true, isSuperAdmin: true })
    await user(MGR, { role: 'manager', manager: true, assignedManagerUserIds: [ADMIN] })
    await user(OTHER, { role: 'manager', manager: true, assignedManagerUserIds: [ADMIN] })
    await user(OP, { role: 'operative', operativeMode: true, assignedManagerUserIds: [ADMIN] })
    await setDoc(doc(d, 'organizations', ORG, 'operatives', ROW), { email: `${OP}@test.com`, linkedUserId: OP, isActive: true })
    await setDoc(doc(d, 'organizations', ORG, 'projects', 'job1'), { name: 'Riverside', managerUserIds: [MGR], managerIds: [MGR] })
    await setDoc(doc(d, 'organizations', ORG, 'bookings', 'ROWB'), labour('ROWB', ROW))
  })
})

test.after(async () => {
  await env?.cleanup()
})

const db = async (uid: string) => (await claimsContext(env, uid, { email: `${uid}@test.com` })).firestore()

test('the job manager and an admin create a booking under the account id as under the row id', async () => {
  for (const [uid, suffix] of [[MGR, 'm'], [ADMIN, 'a']] as const) {
    const d = await db(uid)
    await assertSucceeds(setDoc(doc(d, 'organizations', ORG, 'bookings', `ACCT-${suffix}`), labour(`ACCT-${suffix}`, OP)))
    await assertSucceeds(setDoc(doc(d, 'organizations', ORG, 'bookings', `ROW-${suffix}`), labour(`ROW-${suffix}`, ROW)))
  }
})

test('a manager of another job and the operative may write neither shape', async () => {
  for (const uid of [OTHER, OP]) {
    const d = await db(uid)
    await assertFails(setDoc(doc(d, 'organizations', ORG, 'bookings', `X-${uid}-acct`), labour(`X-${uid}-acct`, OP)))
    await assertFails(setDoc(doc(d, 'organizations', ORG, 'bookings', `X-${uid}-row`), labour(`X-${uid}-row`, ROW)))
  }
})

test('an edit that keeps the row id writes only its changed fields and is allowed', async () => {
  const d = await db(MGR)
  await assertSucceeds(updateDoc(doc(d, 'organizations', ORG, 'bookings', 'ROWB'), { workEndTime: '17:00', updatedAt: Timestamp.now() }))
})

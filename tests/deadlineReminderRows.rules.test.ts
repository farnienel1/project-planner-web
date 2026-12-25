/**
 * Android P679: who may write and remove a deadline's inbox rows (`deadlineReminderRowPlan`). Anybody who may save a
 * deadline may write them, for any member; only an admin may remove one. An operative no longer saves a deadline
 * (fault 17, owner 24 Dec); the rule for the rows themselves is unchanged.
 *
 *   firebase emulators:exec --only firestore --project demo-project-planner-rules "tsx --test tests/deadlineReminderRows.rules.test.ts"
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { deleteDoc, doc, setDoc, Timestamp } from 'firebase/firestore'
import { claimsContext } from './authClaimsContext.ts'
import { deadlineReminderRowPlan } from '../lib/canonical/index.ts'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const rules = readFileSync(path.join(root, 'firestore.rules'), 'utf8')
const ORG = 'DR-ORG-1'
const PEOPLE = {
  'dr-super': { role: 'admin', isSuperAdmin: true, adminAccess: true },
  'dr-admin': { role: 'admin', adminAccess: true },
  'dr-manager': { role: 'manager', manager: true },
  'dr-operative': { role: 'operative', operativeMode: true },
} as const
const MAY_REMOVE = ['dr-super', 'dr-admin']
const MAY_SAVE = ['dr-super', 'dr-admin', 'dr-manager']
const email = (uid: string) => `${uid}@test.com`
const roster = [...Object.keys(PEOPLE), 'dr-stranger'].map((id) => ({ id, email: email(id), isActive: true, passwordSet: true })) as never
let env: RulesTestEnvironment

test.before(async () => {
  env = await initializeTestEnvironment({
    projectId: `demo-deadline-rows-${Date.now()}`,
    firestore: { rules, host: '127.0.0.1', port: Number(process.env.RULES_PORT ?? 8080) },
  })
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore()
    await setDoc(doc(db, 'organizations', ORG), {
      name: 'Deadline rows', creatorUserId: 'dr-super', billing: { status: 'active', accessOpen: true },
      members: Object.fromEntries(Object.entries(PEOPLE).map(([uid, person]) => [uid, person.role])),
    })
    for (const [uid, person] of Object.entries(PEOPLE)) {
      await setDoc(doc(db, 'users', uid), { isActive: true, passwordSet: true, organizationId: ORG, email: email(uid), ...person })
    }
  })
})

test.after(async () => {
  await env.cleanup()
})

const rowsFor = (id: string, assigneeUserIds: string[]) =>
  deadlineReminderRowPlan({
    organizationId: ORG,
    deadline: { id, title: 'First fix', status: 'notStarted', dueDayKey: '2026-12-18', reminderDaysBefore: 1, assigneeUserIds },
    jobName: 'Station Rd',
    timeZone: 'Europe/London',
    roster,
  })

for (const uid of Object.keys(PEOPLE)) {
  test(`${uid} ${MAY_SAVE.includes(uid) ? 'saves a deadline and writes' : 'cannot save a deadline; the rule still takes'} its rows for everybody on it; removing is an admin's`, async () => {
    const db = (await claimsContext(env, uid, { email: email(uid), email_verified: true })).firestore()
    await (MAY_SAVE.includes(uid) ? assertSucceeds : assertFails)(
      setDoc(doc(db, 'organizations', ORG, 'settings', `deadlines_projects_DR-JOB-${uid}`), {
        items: [{ id: `DR-${uid}`, title: 'First fix' }], updatedAt: Timestamp.now(), projectId: 'DR-JOB',
      })
    )
    const rows = rowsFor(`DR-${uid}`, Object.keys(PEOPLE))
    assert.equal(rows.length, 8)
    for (const row of rows) await assertSucceeds(setDoc(doc(db, row.path), { ...row.set, createdAt: Timestamp.fromMillis(Number(row.set.createdAt)) }))
    const mine = rows.find((row) => row.set.userId === uid)!
    const theirs = rows.find((row) => row.set.userId !== uid)!
    for (const row of [mine, theirs]) await (MAY_REMOVE.includes(uid) ? assertSucceeds : assertFails)(deleteDoc(doc(db, row.path)))
  })
}

test('a row for somebody outside the company is refused', async () => {
  const db = (await claimsContext(env, 'dr-manager', { email: email('dr-manager'), email_verified: true })).firestore()
  const [row] = rowsFor('DR-X', ['dr-stranger'])
  await assertFails(setDoc(doc(db, row.path), { ...row.set, createdAt: Timestamp.fromMillis(Number(row.set.createdAt)) }))
})

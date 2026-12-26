/**
 * Owner report 25 Nov: a deadline with an attached file must save like one without (the settings document
 * `deadlines_{projects|smallWorks}_{KEY}`). Who may save one (fault 17, owner 24 Dec): everybody who has the button, which is
 * `canManageDeadlines` on all three apps — nobody at operative level. The same people here, no fewer.
 *
 *   firebase emulators:exec --only firestore --project demo-project-planner-rules "tsx --test tests/deadlineSave.rules.test.ts"
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { deleteDoc, doc, getDoc, runTransaction, serverTimestamp, setDoc, Timestamp } from 'firebase/firestore'
import { claimsContext } from './authClaimsContext.ts'
import { assertLogicalDeny } from './rulesAssert.ts'
import { canManageDeadlines, deadlineListSavePlan } from '../lib/canonical/index.ts'
import { deadlineForSave, deadlineRowWithTimestamps, serializeDeadline } from '../lib/deadlines/codec.ts'
import { applyCreatedHistory, withFileAttached } from '../lib/deadlines/logic.ts'
import type { Deadline } from '../lib/deadlines/types.ts'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const rules = readFileSync(path.join(root, 'firestore.rules'), 'utf8')
const ORG = 'DL-ORG-1'
const MGR = 'dl-manager'
const OP = 'dl-operative'
const JOB = 'DL-JOB-1'
const EMAILS: Record<string, string> = { [MGR]: 'dl-mgr@test.com', [OP]: 'dl-op@test.com' }
const ELSEWHERE = 'DL-ORG-2'
/** Everybody else a save can come from: who they are here, and whether they have the button (`canManageDeadlines`). */
const OTHERS: Record<string, { user: Record<string, unknown>; member?: string; saves: boolean }> = {
  'dl-super': { user: { role: 'admin', isSuperAdmin: true, adminAccess: true }, member: 'admin', saves: true },
  'dl-admin': { user: { role: 'admin', adminAccess: true }, member: 'admin', saves: true },
  'dl-manager-all-off': { user: { role: 'manager', manager: true, permissions: { manager: true, projects: false, smallWorks: false } }, member: 'manager', saves: true },
  'dl-line-manager': { user: { role: 'manager', manager: true, operatives: false }, member: 'manager', saves: true },
  'dl-no-user-type': { user: {}, member: 'member', saves: true },
  'dl-operative-listed-manager': { user: { role: 'manager', operativeMode: true }, member: 'operative', saves: false },
  'dl-visiting-manager': { user: { role: 'operative', operativeMode: true, organizationId: ELSEWHERE }, member: 'manager', saves: true },
  'dl-visiting-operative': { user: { role: 'manager', manager: true, organizationId: ELSEWHERE }, member: 'operative', saves: false },
  'dl-left': { user: { role: 'manager', manager: true, isActive: false }, member: 'manager', saves: false },
  'dl-stranger': { user: { role: 'admin', adminAccess: true, organizationId: ELSEWHERE }, saves: false },
}
let env: RulesTestEnvironment

function draft(id: string): Deadline {
  const due = new Date('2026-12-01T00:00:00Z')
  return applyCreatedHistory(
    {
      id, title: 'First fix', location: null, trade: 'General', detail: null, start: null, due, completedAt: null,
      assignees: [], assigneeUserIds: [], company: null, status: 'notStarted', progress: 0, isCritical: false,
      dependsOn: [], blockedReason: null, reminderDaysBefore: 2, originalDue: null, history: [], contextKind: 'Project',
      projectId: JOB, createdByUserId: MGR, fileURL: null, fileName: 'plan.pdf', siteAuditId: null, siteAuditTitle: null,
    },
    'Mgr',
    new Date()
  )
}

test.before(async () => {
  env = await initializeTestEnvironment({
    projectId: `demo-deadline-save-${Date.now()}`,
    firestore: { rules, host: '127.0.0.1', port: Number(process.env.RULES_PORT ?? 8080) },
  })
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore()
    await setDoc(doc(db, 'organizations', ORG), {
      name: 'Deadlines', creatorUserId: 'dl-owner',
      members: { [MGR]: 'manager', [OP]: 'operative', ...Object.fromEntries(Object.entries(OTHERS).flatMap(([uid, o]) => (o.member ? [[uid, o.member]] : []))) },
      billing: { status: 'active', accessOpen: true },
    })
    const base = { isActive: true, passwordSet: true, organizationId: ORG }
    await setDoc(doc(db, 'users', MGR), { ...base, email: EMAILS[MGR], role: 'manager', manager: true })
    await setDoc(doc(db, 'users', OP), { ...base, email: EMAILS[OP], role: 'operative', operativeMode: true })
    await setDoc(doc(db, 'organizations', ELSEWHERE), { name: 'Elsewhere', creatorUserId: 'dl-other-owner', members: {}, billing: { status: 'active', accessOpen: true } })
    for (const [uid, o] of Object.entries(OTHERS)) {
      await setDoc(doc(db, 'users', uid), { ...base, email: `${uid}@test.com`, ...o.user })
      if (o.member && o.user.organizationId) await setDoc(doc(db, 'users', uid, 'orgMemberships', ORG), { organizationId: ORG, role: o.member, status: 'active' })
    }
  })
})

test.after(async () => {
  await env.cleanup()
})

for (const uid of [MGR]) {
  test(`a deadline with an attached file saves like one without (${uid})`, async () => {
    const db = (await claimsContext(env, uid, { email: EMAILS[uid], email_verified: true })).firestore()
    const ref = doc(db, 'organizations', ORG, 'settings', `deadlines_projects_${JOB}-${uid}`)
    const plain = draft(`plain-${uid}`)
    await setDoc(ref, { items: [serializeDeadline(plain)], updatedAt: Timestamp.now(), projectId: JOB }, { merge: true })
    const withFile = withFileAttached(
      draft(`file-${uid}`),
      'plan.pdf',
      `https://firebasestorage.googleapis.com/v0/b/demo/o/organizations%2F${ORG}%2FhealthSafety%2F${JOB}%2Fdeadlines%2Fx.pdf?alt=media&token=abc`,
      'Mgr',
      new Date()
    )
    await setDoc(
      ref,
      { items: [serializeDeadline(withFile), serializeDeadline(plain)], updatedAt: Timestamp.now(), projectId: JOB },
      { merge: true }
    )
    const snap = await getDoc(ref)
    assert.equal((snap.data()?.items as unknown[]).length, 2)
  })
}

// Owner 20 Dec, row 18 (P241): the save is a transaction over the list as stored now (`deadlineListSavePlan`), with the
// server's time as `updatedAt`. The same write `lib/stores/deadlineStore.ts` makes.
for (const uid of [MGR]) {
  test(`a deadline saved in a transaction with the server time is accepted, on a new and on a stored list (${uid})`, async () => {
    const db = (await claimsContext(env, uid, { email: EMAILS[uid], email_verified: true })).firestore()
    const ref = doc(db, 'organizations', ORG, 'settings', `deadlines_projects_${JOB}-TX-${uid}`)
    const save = (next: Deadline, opened: Deadline | null) =>
      runTransaction(db as never, async (transaction) => {
        const data = (await transaction.get(ref as never)).data() as Record<string, unknown> | undefined
        const stored = Array.isArray(data?.items) ? (data.items as unknown[]) : []
        const plan = deadlineListSavePlan({ projectId: JOB, stored, base: opened ? [deadlineForSave(opened)] : [], next: [deadlineForSave(next)] })
        const items = plan.rows.map((row) => (row.source === 'stored' ? stored[row.index] : deadlineRowWithTimestamps(row)))
        if (plan.changed) transaction.set(ref as never, { items, ...plan.set, updatedAt: serverTimestamp() } as never, { merge: true })
        return plan.message
      })
    const first = draft(`tx-${uid}`)
    const second = draft(`tx2-${uid}`)
    assert.equal(await save(first, null), null)
    assert.equal(await save(second, null), null)
    assert.equal(await save({ ...first, title: 'Second fix' }, first), null)
    // The same edit again from the copy opened before it: the stored one is newer, so it is not saved over.
    assert.match(String(await save({ ...first, title: 'Third fix' }, first)), /^Not saved — changed or deleted on another device: Third fix\./)
    const stored = (await getDoc(ref)).data()
    assert.deepEqual((stored?.items as { title: string }[]).map((row) => row.title), ['Second fix', 'First fix'])
    assert.ok(stored?.updatedAt instanceof Timestamp)
  })
}

// Fault 17 (owner 24 Dec): the server lets the same people save a deadline as the screens do.
const settingsOf = (db: ReturnType<Awaited<ReturnType<typeof claimsContext>>['firestore']>, id: string) => doc(db, 'organizations', ORG, 'settings', id)
const DEADLINE_IDS = [`deadlines_projects_${JOB}-WHO`, 'deadlines_smallWorks_DL-SW', `deadlines_${JOB}`, 'deadlineAssignments']

test('fault 17: who saves a deadline on the server is who has the button', async () => {
  const people = {
    [MGR]: { user: { role: 'manager', manager: true }, saves: true },
    [OP]: { user: { role: 'operative', operativeMode: true }, saves: false },
    ...OTHERS,
  }
  for (const [uid, person] of Object.entries(people)) {
    // At home the button reads the same people document; a visitor's level is this company's (their `members` word).
    if (!person.user.organizationId && uid !== 'dl-left') assert.equal(canManageDeadlines(person.user as never), person.saves, uid)
    const db = (await claimsContext(env, uid, { email: EMAILS[uid] ?? `${uid}@test.com`, email_verified: true })).firestore()
    for (const id of DEADLINE_IDS) {
      const write = setDoc(settingsOf(db, id), { items: [{ id: uid }], updatedAt: serverTimestamp(), projectId: JOB }, { merge: true })
      await (person.saves ? write : assertLogicalDeny(write)).catch((error) => assert.fail(`${uid} ${id}: ${error}`))
    }
  }
})

test('fault 17: an operative cannot add, change or remove a deadline; still reads them, and still saves health and safety', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore() as never
    for (const id of DEADLINE_IDS) await setDoc(settingsOf(d, id), { items: [{ id: 'kept' }], projectId: JOB })
  })
  const db = (await claimsContext(env, OP, { email: EMAILS[OP], email_verified: true })).firestore()
  for (const id of DEADLINE_IDS) {
    await assertLogicalDeny(setDoc(settingsOf(db, id), { items: [] }, { merge: true }))
    await assertLogicalDeny(setDoc(settingsOf(db, id), { items: [] }))
    await assertLogicalDeny(deleteDoc(settingsOf(db, id)))
    assert.deepEqual((await getDoc(settingsOf(db, id))).data()?.items, [{ id: 'kept' }])
  }
  await assertLogicalDeny(setDoc(settingsOf(db, 'deadlines_projects_DL-NEW'), { items: [] }))
  await setDoc(settingsOf(db, `healthSafety_projects_${JOB}`), { talks: [] }, { merge: true })
  // 1.198.0: the record of a job is kept (`healthSafetyRecord.rules.test.ts`).
  await assertLogicalDeny(deleteDoc(settingsOf(db, `healthSafety_projects_${JOB}`)))
  // A manager removes a list, as before.
  const manager = (await claimsContext(env, MGR, { email: EMAILS[MGR], email_verified: true })).firestore()
  await deleteDoc(settingsOf(manager, `deadlines_${JOB}`))
})

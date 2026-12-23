/**
 * Rulebook §8 / §16 (Android P493): clearing a timesheet's signatures when the stored sheet still holds a line manager's
 * sign-off (`managerSignedAt`, or only the older `approvedAt`). What today's live rules let each person do with it.
 *
 *   npm run test:rules
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'
import { assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { assertFails } from './rulesAssert.ts'
import { claimsContext } from './authClaimsContext.ts'
import { deleteField, doc, getDoc, setDoc, serverTimestamp, Timestamp, updateDoc } from 'firebase/firestore'
import {
  TIMESHEET_LINE_MANAGER_SIGNATURE_FIELDS,
  timesheetOwnerCanAddLateExtras,
  timesheetOwnerSignNext,
  timesheetSavePlan,
  type TimesheetSavePlanInput,
} from '../lib/canonical/index.ts'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const rules = readFileSync(path.join(root, 'firestore.rules'), 'utf8')
type Row = Record<string, unknown>

const ORG = 'org1'
const PERSON = 'u1'
const MANAGER = 'm1'
const ADMIN = 'owner1'
const SHEET = `timesheet_${PERSON}_1796083200`
const AT = Timestamp.fromMillis(Date.UTC(2026, 10, 30, 18))

let env: RulesTestEnvironment
const ref = async (uid: string) =>
  doc((await claimsContext(env, uid, { email: `${uid}@test.com` })).firestore(), 'organizations', ORG, 'settings', SHEET)

const stored = (over: Row = {}): Row => ({
  userId: PERSON, weekStartKey: '2026-12-01', weekEndKey: '2026-12-15',
  operativeSignedAt: AT, operativeSignedByName: 'Sam Lee',
  managerSignedAt: AT, managerSignedByName: 'Pat Lee', managerSignedByUserId: MANAGER, managerSignatureImageBase64: 'bWdy',
  approvedAt: AT, approvedByName: 'Pat Lee',
  priceWorkEntries: [{ id: 'PW-1', title: 'Boxing in', details: '', jobNumber: 'J-1', amount: 100 }],
  expenseEntries: [],
  ...over,
})
/** The person's sheet with only the older `approvedAt`: signed off before `managerSignedAt` was written. */
const OLDER = { managerSignedAt: null, managerSignedByName: '', managerSignedByUserId: '', managerSignatureImageBase64: '' }

async function reset(selfSigned: boolean, sheet: Row) {
  await env.clearFirestore()
  await env.withSecurityRulesDisabled(async (ctx) => {
    const fs = ctx.firestore()
    await setDoc(doc(fs, 'organizations', ORG), {
      name: 'Plans Ltd', creatorUserId: ADMIN,
      members: { [ADMIN]: 'admin', [PERSON]: selfSigned ? 'admin' : 'operative', [MANAGER]: 'manager' },
    })
    const base = { organizationId: ORG, passwordSet: true, employmentType: 'self_employed' }
    await setDoc(doc(fs, 'users', ADMIN), { ...base, email: `${ADMIN}@test.com`, role: 'admin', adminAccess: true })
    await setDoc(doc(fs, 'users', MANAGER), { ...base, email: `${MANAGER}@test.com`, role: 'manager', manager: true })
    await setDoc(doc(fs, 'users', PERSON), selfSigned
      ? { ...base, email: `${PERSON}@test.com`, role: 'admin', adminAccess: true, timesheetSelfSign: true, assignedManagerUserIds: [MANAGER] }
      : { ...base, email: `${PERSON}@test.com`, role: 'operative', operativeMode: true, assignedManagerUserIds: [MANAGER] })
    await setDoc(doc(fs, 'organizations', ORG, 'settings', SHEET), sheet)
  })
}

const meta = (uid: string) => ({ updatedAt: serverTimestamp(), updatedBy: uid, updatedFrom: 'web' })
const CLEARED_MANAGER = {
  managerSignedAt: null, managerSignedByName: '', managerSignedByUserId: '', managerSignatureImageBase64: '', approvedAt: null, approvedByName: '',
}
const CLEARED_PERSON = { operativeSignedAt: null, operativeSignedByName: '', operativeSignatureImageBase64: '' }

test.before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-project-planner-rules', firestore: { rules, host: '127.0.0.1', port: 8080 } })
})
test.after(async () => env.cleanup())

for (const [name, over] of [['both fields', {}], ['only approvedAt', OLDER]] as const) {
  test(`${name}: a self-signed person clears every signature, the line manager's and approvedAt included, edits and signs again`, async () => {
    await reset(true, stored(over))
    await assertSucceeds(updateDoc(await ref(PERSON), { ...CLEARED_PERSON, ...CLEARED_MANAGER, weeklyReportOverride: null, ...meta(PERSON) }))
    const saved = (await getDoc(await ref(PERSON))).data()!
    assert.equal(saved.approvedAt, null)
    assert.equal(saved.managerSignedAt, null)
    await assertSucceeds(updateDoc(await ref(PERSON), { priceWorkEntries: [{ id: 'PW-2', title: 'New', amount: 50 }], ...meta(PERSON) }))
    await assertSucceeds(updateDoc(await ref(PERSON), { operativeSignedAt: Timestamp.now(), operativeSignedByName: 'Sam Lee', ...meta(PERSON) }))
  })

  test(`${name}: a person with a line manager can clear neither field, nor change the entries under them; they can sign again`, async () => {
    await reset(false, stored(over))
    await assertFails(updateDoc(await ref(PERSON), { approvedAt: null, approvedByName: '', ...meta(PERSON) }))
    await assertFails(updateDoc(await ref(PERSON), { ...CLEARED_PERSON, ...CLEARED_MANAGER, ...meta(PERSON) }))
    await assertFails(updateDoc(await ref(PERSON), { priceWorkEntries: [], ...meta(PERSON) }))
    await assertSucceeds(updateDoc(await ref(PERSON), { ...CLEARED_PERSON, ...meta(PERSON) }))
    await assertFails(updateDoc(await ref(PERSON), { priceWorkEntries: [], ...meta(PERSON) }))
    await assertSucceeds(updateDoc(await ref(PERSON), { operativeSignedAt: Timestamp.now(), operativeSignedByName: 'Sam Lee', ...meta(PERSON) }))
  })

  test(`${name}: the line manager and an admin clear every signature and approvedAt; nobody does once it is exported`, async () => {
    for (const uid of [MANAGER, ADMIN]) {
      await reset(false, stored(over))
      await assertSucceeds(updateDoc(await ref(uid), { ...CLEARED_PERSON, ...CLEARED_MANAGER, weeklyReportOverride: null, payrollLineReviews: {}, ...meta(uid) }))
      // The person may edit again once the stored sheet holds no line manager's signature.
      await assertSucceeds(updateDoc(await ref(PERSON), { priceWorkEntries: [], ...meta(PERSON) }))
      await reset(false, stored({ ...over, exportedAt: AT }))
      await assertFails(updateDoc(await ref(uid), { ...CLEARED_MANAGER, ...meta(uid) }))
    }
    await reset(true, stored({ ...over, exportedAt: AT }))
    await assertFails(updateDoc(await ref(PERSON), { ...CLEARED_PERSON, ...CLEARED_MANAGER, ...meta(PERSON) }))
  })
}

// MARK: - The write the app really makes: `timesheetSavePlan`, in one update

const plain = (value: unknown): unknown =>
  value instanceof Timestamp ? value.toMillis()
  : Array.isArray(value) ? value.map(plain)
  : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, plain(entry)]))
  : value

/** `change` made to the stored sheet, saved by its person as an app applies the plan. */
async function save(selfSigned: boolean, uid: string, change: (sheet: Row) => Row, held?: (sheet: Row) => Row) {
  const target = await ref(uid)
  const sheet = plain((await getDoc(target)).data()) as Row
  const loaded = held ? held(sheet) : sheet
  const plan = timesheetSavePlan({
    stored: sheet, loaded, next: change(loaded), writerUserId: uid, writerIsReviewer: false, subjectHasLineManager: !selfSigned,
    organizationId: ORG, userId: uid, documentId: SHEET, timeZone: 'Europe/London', period: { startDayKey: '2026-12-01', endDayKey: '2026-12-15' }, nowMs: Date.now(),
  } as TimesheetSavePlanInput)
  assert.equal(plan.action, 'update')
  const fields: Row = structuredClone(plan.update)
  for (const field of plan.timestampFields) {
    const keys = field.split('.')
    const last = keys.pop()!
    const parent = keys.reduce<Row>((row, key) => row[key] as Row, fields)
    parent[last] = Timestamp.fromMillis(parent[last] as number)
  }
  for (const key of plan.deleteKeys) fields[key] = deleteField()
  for (const key of plan.serverTimestampFields) fields[key] = serverTimestamp()
  return { plan, write: () => updateDoc(target, { ...fields, updatedBy: uid, updatedFrom: 'web' }) }
}
const NEW_WORK = { id: 'PW-9', title: 'Second fix', details: '', jobNumber: 'J-2', agreedManagerName: 'Pat', startDate: Date.UTC(2026, 11, 2), endDate: null, amount: 50, evidence: [], managerDecision: 'approved', managerRevisedAmount: null }
const adds = (sheet: Row): Row => ({ ...sheet, priceWorkEntries: [...(sheet.priceWorkEntries as Row[]), NEW_WORK] })
const signsAgain = (sheet: Row): Row =>
  timesheetOwnerSignNext({ sheet, signedAtMs: Date.now(), signedByName: 'Sam Lee', signatureImageBase64: 'bmV3', liveLines: [], selfSigned: true })
const COPY = { approvedAt: AT, approvedByUserId: MANAGER, approvedByName: 'Pat Lee', lines: [], priceWork: [], expenses: [] }

for (const [name, over] of [['both fields', {}], ['only approvedAt', OLDER]] as const) {
  test(`${name}: a self-signed person's price work change clears the old sign-off and the signed copy in one write, and they sign again`, async () => {
    // As stored, and as web shows it (the old line manager's signature already left off).
    for (const held of [undefined, (sheet: Row): Row => ({ ...sheet, ...CLEARED_MANAGER })]) {
      await reset(true, stored({ ...over, weeklyReportOverride: COPY, extraEntryReviews: { 'PW-1': { decision: 'approved', reviewedAmount: 100 } }, payrollLineReviews: { l1: { decision: 'approved' } } }))
      await assertSucceeds((await save(true, PERSON, adds, held)).write())
      const saved = (await getDoc(await ref(PERSON))).data()!
      assert.equal((saved.priceWorkEntries as Row[]).length, 2)
      for (const key of ['operativeSignedAt', 'managerSignedAt', 'approvedAt', 'weeklyReportOverride', 'exportedAt']) assert.equal(saved[key] ?? null, null, key)
      for (const key of ['managerSignedByName', 'managerSignedByUserId', 'managerSignatureImageBase64', 'approvedByName']) assert.equal(saved[key] || '', '', key)
      assert.deepEqual(Object.keys(saved.extraEntryReviews as Row), ['PW-1'])
      await assertSucceeds((await save(true, PERSON, signsAgain)).write())
      assert.ok((await getDoc(await ref(PERSON))).data()!.operativeSignedAt)
    }
  })

  test(`${name}: the rules refuse that write from a person with a line manager, and from anyone once it is exported`, async () => {
    await reset(true, stored({ ...over, weeklyReportOverride: COPY }))
    const { write } = await save(true, PERSON, adds)
    await reset(false, stored({ ...over, weeklyReportOverride: COPY }))
    await assertFails(write())
    await reset(true, stored({ ...over, weeklyReportOverride: COPY, exportedAt: AT }))
    await assertFails(write())
  })
}

test('a person with a line manager who has not signed yet: the change takes only their own signature off, and they sign again', async () => {
  const waiting = stored({ ...OLDER, approvedAt: null, approvedByName: '', operativeSignedBookings: [], operativeSignedBookingsAt: AT, operativeSignedBookingsSignedAt: AT })
  for (const selfSigned of [false, true]) {
    await reset(selfSigned, waiting)
    for (const change of [adds, (sheet: Row): Row => ({ ...sheet, priceWorkEntries: [] })]) {
      await assertSucceeds((await save(selfSigned, PERSON, change)).write())
      assert.equal((await getDoc(await ref(PERSON))).data()!.operativeSignedAt ?? null, null)
      await assertSucceeds((await save(selfSigned, PERSON, signsAgain)).write())
    }
  }
})

// MARK: - Signing over a line manager's sign-off that is still stored: what the sheet holds afterwards

const signsAs = (selfSigned: boolean) => (sheet: Row): Row =>
  timesheetOwnerSignNext({ sheet, signedAtMs: Date.now(), signedByName: 'Sam Lee', signatureImageBase64: 'bmV3', liveLines: [], selfSigned })
const signOff = (sheet: Row) => TIMESHEET_LINE_MANAGER_SIGNATURE_FIELDS.map((key) => sheet[key] || null)

for (const [name, over] of [['both fields', {}], ['only approvedAt', OLDER]] as const) {
  test(`${name}: a person with a line manager signs again: the old sign-off and signed copy stay stored, exactly as they were, for the line manager to replace`, async () => {
    await reset(false, stored({ ...over, weeklyReportOverride: COPY }))
    const before = (await getDoc(await ref(PERSON))).data()!
    const { plan, write } = await save(false, PERSON, signsAs(false))
    assert.deepEqual([...Object.keys(plan.update), ...plan.deleteKeys].filter((key) => [...TIMESHEET_LINE_MANAGER_SIGNATURE_FIELDS, 'weeklyReportOverride'].includes(key)), [])
    await assertSucceeds(write())
    const saved = (await getDoc(await ref(PERSON))).data()!
    assert.ok((saved.operativeSignedAt as Timestamp).toMillis() > AT.toMillis())
    assert.deepEqual(plain(signOff(saved)), plain(signOff(before)))
    assert.deepEqual(plain(saved.weeklyReportOverride), plain(COPY))
    // The line manager's next signature replaces both.
    await assertSucceeds(updateDoc(await ref(MANAGER), { managerSignedAt: Timestamp.now(), managerSignedByName: 'Pat Lee', managerSignedByUserId: MANAGER, managerSignatureImageBase64: 'bmV3', approvedAt: Timestamp.now(), approvedByName: 'Pat Lee', weeklyReportOverride: { ...COPY, approvedAt: Timestamp.now() }, ...meta(MANAGER) }))
  })

  test(`${name}: a self-signed person signs over it: the old sign-off goes in that same write, with an entry they changed in it too`, async () => {
    for (const [entries, change] of [[1, signsAs(true)], [2, (sheet: Row): Row => signsAs(true)(adds(sheet))]] as const) {
      await reset(true, stored(over))
      await assertSucceeds((await save(true, PERSON, change)).write())
      const saved = (await getDoc(await ref(PERSON))).data()!
      assert.ok((saved.operativeSignedAt as Timestamp).toMillis() > AT.toMillis())
      assert.deepEqual(signOff(saved), TIMESHEET_LINE_MANAGER_SIGNATURE_FIELDS.map(() => null))
      assert.equal((saved.priceWorkEntries as Row[]).length, entries)
    }
  })
}

// MARK: - An `exportedAt` an older web build left with a generated invoice (within a minute): not an export (1.54.1)

const LEFT = { exportedAt: AT, invoiceGeneratedAt: Timestamp.fromMillis(AT.toMillis() - 20_000) }

test('a left-over export time: a self-signed person\'s change saves and every signature goes; the stamp is not touched', async () => {
  for (const over of [LEFT, { ...LEFT, ...OLDER, approvedAt: null, approvedByName: '' }]) {
    await reset(true, stored(over))
    const { plan, write } = await save(true, PERSON, adds)
    assert.equal(plan.signatureRemoved, true)
    await assertSucceeds(write())
    const saved = (await getDoc(await ref(PERSON))).data()!
    assert.equal((saved.priceWorkEntries as Row[]).length, 2)
    assert.equal(saved.operativeSignedAt ?? null, null)
    assert.deepEqual(signOff(saved), TIMESHEET_LINE_MANAGER_SIGNATURE_FIELDS.map(() => null))
    assert.equal((saved.exportedAt as Timestamp).toMillis(), AT.toMillis())
  }
})

test('a left-over export time: the rules take a late extra from a person with a line manager, and refuse it once really exported', async () => {
  const late = [{ ...NEW_WORK, kind: 'priceWork', managerDecision: 'pending' }]
  for (const [over, open] of [[LEFT, true], [{ ...LEFT, invoiceGeneratedAt: Timestamp.fromMillis(AT.toMillis() - 120_000) }, false]] as const) {
    const sheet = stored(over)
    await reset(false, sheet)
    // The rules would take it with a left-over time, but the apps offer it only when no export time is stored at all.
    assert.equal(timesheetOwnerCanAddLateExtras(plain(sheet) as Row, { selfSigned: false }).allowed, false)
    const { write } = await save(false, PERSON, (held) => ({ ...held, lateExtras: late }))
    await (open ? assertSucceeds(write()) : assertFails(write()))
  }
})

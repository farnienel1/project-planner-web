/**
 * Rulebook 1.139.0 §8 / §16 (Android launch P234): every write the shared timesheet functions plan is one the live
 * security rules accept, built the way Android builds it — the stored sheet read as JSON, the plan's answer turned into
 * SDK values — and an exported sheet refuses them all. The sheets are the shared samples
 * (`lib/canonical/timesheet-save-samples.json`).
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
import { deleteDoc, deleteField, doc, getDoc, serverTimestamp, setDoc, Timestamp, updateDoc } from 'firebase/firestore'
import {
  timesheetExportWriteFields,
  timesheetLoadedSheet,
  timesheetRevisionCreateFields,
  timesheetSavePlan,
  timesheetSignOffWriteFields,
  type TimesheetSavePlanInput,
} from '../lib/canonical/index.ts'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const rules = readFileSync(path.join(root, 'firestore.rules'), 'utf8')
type Row = Record<string, unknown>
type Sample = { name: string; sheet: string; documentId: string; input: TimesheetSavePlanInput }
const samples = JSON.parse(readFileSync(path.join(root, 'lib/canonical/timesheet-save-samples.json'), 'utf8')) as Sample[]
const sample = (name: string) => samples.find((entry) => entry.name === name)!

const ORG = 'org1'
const PERSON = 'u1'
const MANAGER = 'm1'
const STRANGER = 'm2'

let env: RulesTestEnvironment
const db = async (uid: string) => (await claimsContext(env, uid, { email: `${uid}@test.com` })).firestore()

/** The JSON sheet with SDK Timestamps, as it is stored. */
function revive(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(revive)
  if (!value || typeof value !== 'object') return value
  const row = value as Row
  if (Object.keys(row).sort().join() === 'nanoseconds,seconds') return new Timestamp(row.seconds as number, row.nanoseconds as number)
  return Object.fromEntries(Object.entries(row).map(([key, entry]) => [key, revive(entry)]))
}

/** What an app does with an answer: SDK Timestamps at `timestampFields`, server time, deletes, write metadata. */
function toSdk(answer: { fields: Row; timestampFields: string[]; serverTimestampFields: string[]; deleteKeys?: string[] }, writer: string): Row {
  const place = (value: unknown, at: string): unknown => {
    if (at === '') {
      const row = value as { seconds: number; nanoseconds: number }
      return typeof value === 'number' ? Timestamp.fromMillis(value) : new Timestamp(row.seconds, row.nanoseconds)
    }
    const row = value as Row
    const key = Object.keys(row).find((candidate) => at === candidate || at.startsWith(`${candidate}.`))!
    row[key] = place(row[key], at.slice(key.length + 1))
    return row
  }
  const out = structuredClone(answer.fields)
  for (const at of answer.timestampFields) place(out, at)
  for (const key of answer.serverTimestampFields) out[key] = serverTimestamp()
  for (const key of answer.deleteKeys ?? []) out[key] = deleteField()
  return { ...out, updatedBy: writer, updatedFrom: 'android' }
}

async function reset(selfSigned = false, sheets: Record<string, Row | null> = {}) {
  await env.clearFirestore()
  await env.withSecurityRulesDisabled(async (ctx) => {
    const fs = ctx.firestore()
    await setDoc(doc(fs, 'organizations', ORG), {
      name: 'Plans Ltd',
      creatorUserId: 'owner1',
      members: { owner1: 'admin', [PERSON]: selfSigned ? 'admin' : 'operative', [MANAGER]: 'manager', [STRANGER]: 'manager' },
    })
    const base = { organizationId: ORG, passwordSet: true, employmentType: 'self_employed' }
    await setDoc(doc(fs, 'users', PERSON), selfSigned
      ? { ...base, email: `${PERSON}@test.com`, role: 'admin', adminAccess: true, timesheetSelfSign: true }
      : { ...base, email: `${PERSON}@test.com`, role: 'operative', operativeMode: true, assignedManagerUserIds: [MANAGER], assignedManagerUserId: MANAGER })
    for (const uid of [MANAGER, STRANGER]) await setDoc(doc(fs, 'users', uid), { ...base, email: `${uid}@test.com`, role: 'manager', manager: true })
    for (const [id, data] of Object.entries(sheets)) if (data) await setDoc(doc(fs, 'organizations', ORG, 'settings', id), data)
  })
}
const sheetRef = async (uid: string, id: string) => doc(await db(uid), 'organizations', ORG, 'settings', id)

async function send(entry: Sample, uid = entry.input.writerUserId) {
  const plan = timesheetSavePlan(JSON.parse(JSON.stringify(entry.input)) as TimesheetSavePlanInput)
  assert.ok(plan.action === 'create' || plan.action === 'update', `${entry.name}: ${plan.action}`)
  const data = toSdk({ fields: plan.update, ...plan }, uid)
  const ref = await sheetRef(uid, entry.documentId)
  return plan.action === 'create' ? setDoc(ref, data, { merge: true }) : updateDoc(ref, data)
}

test.before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-timesheet-save-plan',
    firestore: { rules, host: '127.0.0.1', port: Number(process.env.FIRESTORE_EMULATOR_PORT || 8080) },
  })
})
test.after(async () => {
  await env?.cleanup()
})

for (const name of [
  "owner's first save",
  "owner's first signature",
  "owner's save after signing",
  'owner signs a stored sheet',
  "reviewer's save with decisions",
  "reviewer's decisions while making changes",
  'reviewer counter-signs',
  "owner's save after the line manager signed: late extras only",
  'late extras keep the rows the reader skipped',
  'self-signed',
  'a revision, signed',
  'a draft revision, reviewer',
  'stored times in every shape, nothing loaded',
  'an old sheet without the newer fields',
]) {
  test(`the rules accept the plan: ${name}`, async () => {
    const entry = sample(name)
    await reset(name === 'self-signed', { [entry.documentId]: revive(entry.input.stored) as Row | null })
    await assertSucceeds(send(entry))
    const saved = (await getDoc(await sheetRef(entry.input.writerUserId, entry.documentId))).data()!
    assert.ok(saved.updatedAt instanceof Timestamp)
    if (saved.weekStart != null) assert.ok(saved.weekStart instanceof Timestamp, 'weekStart is a Timestamp')
    // An entry's day stays a Timestamp, never the plan's epoch number (one stored as text stays as it was).
    for (const row of (saved.expenseEntries ?? []) as Row[]) assert.notEqual(typeof row.date, 'number')
  })
}

for (const subjectHasLineManager of [false, true]) test(`1.167.0: the rules accept a signature that also puts a changed declined entry at 0 (${subjectHasLineManager ? 'with a line manager' : 'self-signed'})`, async () => {
  const entry = structuredClone(sample('self-signed'))
  entry.input.subjectHasLineManager = subjectHasLineManager
  const stored = { ...entry.input.stored } as Row
  for (const key of ['operativeSignedAt', 'operativeSignedByName', 'operativeSignatureImageBase64', 'managerSignedAt', 'approvedAt', 'weeklyReportOverride']) delete stored[key]
  const [first] = stored.expenseEntries as Row[]
  stored.extraEntryReviews = { [first.id as string]: { decision: 'declined', revisedAmount: null, reviewedAmount: Number(first.amount) + 1, reviewedByUserId: 'owner1', reviewedAtMs: entry.input.nowMs } }
  const loaded = JSON.parse(JSON.stringify(timesheetLoadedSheet(stored, { documentId: entry.documentId, timeZone: entry.input.timeZone, nowMs: entry.input.nowMs })))
  const next = { ...loaded, operativeSignedAt: entry.input.nowMs, operativeSignedByName: 'Sam Lee', operativeSignatureImageBase64: 'c2ln' }
  await reset(!subjectHasLineManager, { [entry.documentId]: revive(stored) as Row })
  await assertSucceeds(send({ ...entry, input: { ...entry.input, stored, loaded, next } }))
  const saved = (await getDoc(await sheetRef(PERSON, entry.documentId))).data()!
  assert.deepEqual([saved.expenseEntries[0].managerDecision, saved.expenseEntries[0].managerRevisedAmount], ['pending', 0])
  assert.ok(saved.operativeSignedAt instanceof Timestamp)
})

test('the rules refuse the plan of someone who does not sign this person off, and any plan on an exported sheet', async () => {
  const decisions = sample("reviewer's save with decisions")
  await reset(false, { [decisions.documentId]: revive(decisions.input.stored) as Row })
  await assertFails(send(decisions, STRANGER))
  const exported = sample('an exported sheet, reviewer (the security rules refuse this write)')
  await reset(false, { [exported.documentId]: revive(exported.input.stored) as Row })
  await assertFails(send(exported))
})

test('sign-off, export and revise with the builders’ own fields', async () => {
  const entry = sample('reviewer counter-signs')
  const nowMs = Date.parse('2026-12-01T10:15:30.125Z')
  await reset(false, { [entry.documentId]: revive(entry.input.stored) as Row })
  const ref = await sheetRef(MANAGER, entry.documentId)
  const signed = timesheetSignOffWriteFields({ role: 'manager', signedAtMs: nowMs, signedByName: 'Pat Lee', signedByUserId: MANAGER, signatureImageBase64: 'bWdy' })
  await assertSucceeds(updateDoc(ref, toSdk({ ...signed, fields: signed.set }, MANAGER)))
  const stamp = timesheetExportWriteFields(nowMs)
  await assertSucceeds(updateDoc(ref, toSdk({ ...stamp, fields: stamp.set }, MANAGER)))
  const stored = (await getDoc(ref)).data()!
  assert.equal((stored.exportedAt as Timestamp).toMillis(), nowMs)
  await assertFails(updateDoc(ref, toSdk({ ...stamp, fields: { managerNote: 'late' }, timestampFields: [] }, MANAGER)))

  // The exported sheet read as JSON: every copied field must come back exactly as stored for the rules to accept it.
  const asJson = (value: unknown): unknown =>
    value instanceof Timestamp ? { seconds: value.seconds, nanoseconds: value.nanoseconds }
    : Array.isArray(value) ? value.map(asJson)
    : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, asJson(item)])) : value
  const previous = { documentId: entry.documentId, data: asJson(stored) as Row }
  for (const [uid, options] of [[PERSON, { writerIsSubject: true }], [MANAGER, { writerIsSubject: false, draft: true }]] as const) {
    const made = timesheetRevisionCreateFields({ previous, writerUserId: uid, liveLines: [], ...options })!
    await env.withSecurityRulesDisabled(async (ctx) => deleteDoc(doc(ctx.firestore(), 'organizations', ORG, 'settings', made.documentId)))
    const target = await sheetRef(uid, made.documentId)
    await assertFails(setDoc(target, { ...toSdk(made, uid), revisionCreatedAt: Timestamp.fromMillis(nowMs) }))
    await assertSucceeds(setDoc(target, toSdk(made, uid)))
  }
})

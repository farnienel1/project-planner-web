/**
 * Rulebook 1.113.0 §11, §16 (owner decision 7 Dec: the phone on the card and the profile match): every write
 * `linkedRosterRowProfileFields` builds for the person's own `operatives` row is accepted by the security rules —
 * an Operatives manager and an admin saving as staff (private pay on and off, rate switches, phone removal, email
 * change, deactivation) and the person saving their own profile (`self`, the own-row allowlist). Each write is the
 * exact update `userStore.syncLinkedOperative` sends: the rulebook's `{ set, remove }`, `updatedAt` and write metadata.
 * Raced against a timeout as `profileSave.rules.test.ts`, so a rules crash fails as `hang`.
 *
 *   npm run test:rules
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { deleteField, doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore'
import { claimsContext } from './authClaimsContext.ts'
import { isExpressionLimitDenial } from './rulesAssert.ts'
import { linkedRosterRowProfileFields, type LinkedRosterRowActor } from '../lib/canonical/linkedRosterRow.ts'
import { writeMetadataFields } from '../lib/canonical/writeMetadata.ts'
import { applyOperativeRowsTidy, askOperativeRowsTidy } from '../lib/dataHealth/tidyDuplicateOperativeRows.ts'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const rules = readFileSync(path.join(root, 'firestore.rules'), 'utf8')

const ORG = 'LR-ORG-1'
const SA = 'lr-super-admin'
const ADMIN = 'lr-admin'
const OPM = 'lr-ops-manager'
const OP = 'lr-operative'
const ROW = 'lr-operative-row'
const WAIT_MS = 8000
const EMAILS: Record<string, string> = {
  [SA]: 'lr-sa@test.com',
  [ADMIN]: 'lr-admin@test.com',
  [OPM]: 'lr-opm@test.com',
  [OP]: 'lr-op@test.com',
}

let env: RulesTestEnvironment
type Outcome = 'allowed' | 'denied' | 'budget' | 'hang' | `error:${string}`

async function outcome(write: Promise<unknown>): Promise<Outcome> {
  let timer: NodeJS.Timeout | undefined
  const timeout = new Promise<Outcome>((resolve) => {
    timer = setTimeout(() => resolve('hang'), WAIT_MS)
  })
  const settled = write.then(
    () => 'allowed' as Outcome,
    (error: { code?: string }) => {
      if (isExpressionLimitDenial(error)) return 'budget' as Outcome
      return error?.code === 'permission-denied' ? ('denied' as Outcome) : (`error:${String(error?.code)}` as Outcome)
    }
  )
  try {
    return await Promise.race([settled, timeout])
  } finally {
    clearTimeout(timer)
  }
}

function storedRow(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: ROW,
    organizationId: ORG,
    firstName: 'Op',
    lastName: 'One',
    name: 'Op One',
    email: EMAILS[OP],
    phone: '0111',
    linkedUserId: OP,
    isActive: true,
    payBasis: 'day',
    dayRate: 200,
    tradeTypePreset: 'Electrician',
    skills: [],
    qualifications: [],
    qualificationExpiryDates: {},
    qualificationCertificateURLs: {},
    ...extra,
  }
}

function opProfile(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    firstName: 'Op',
    surname: 'One',
    email: EMAILS[OP],
    mobileNumber: '0222',
    isActive: true,
    organizationId: ORG,
    passwordSet: true,
    tradeTypePreset: 'Electrician',
    payBasis: 'day',
    dayRate: 200,
    ...extra,
  }
}

async function setPrivatePay(on: boolean) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'platformConfig', 'app'), { privatePayOrganizationIds: on ? [ORG] : [] })
  })
}

async function resetRow(row: Record<string, unknown>) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'organizations', ORG, 'operatives', ROW), row)
  })
}

async function storedRowNow(): Promise<Record<string, unknown>> {
  let data: Record<string, unknown> = {}
  await env.withSecurityRulesDisabled(async (ctx) => {
    data = (await getDoc(doc(ctx.firestore(), 'organizations', ORG, 'operatives', ROW))).data() ?? {}
  })
  return data
}

/** The update `syncLinkedOperative` sends, as `uid`. */
async function copy(
  uid: string,
  actor: LinkedRosterRowActor,
  profile: Record<string, unknown>,
  privatePay: boolean,
  row: Record<string, unknown> = storedRow()
) {
  await setPrivatePay(privatePay)
  await resetRow(row)
  const write = linkedRosterRowProfileFields({ user: profile, row, actor, privatePay })
  const update: Record<string, unknown> = { ...write.set }
  for (const key of write.remove) update[key] = deleteField()
  const db = (await claimsContext(env, uid, { email: EMAILS[uid], email_verified: true })).firestore()
  const result = await outcome(
    updateDoc(doc(db, 'organizations', ORG, 'operatives', ROW), {
      ...update,
      updatedAt: serverTimestamp(),
      ...(writeMetadataFields(uid, 'web') ?? {}),
    })
  )
  return { result, write }
}

test.before(async () => {
  env = await initializeTestEnvironment({
    projectId: `demo-linked-row-${Date.now()}`,
    firestore: { rules, host: '127.0.0.1', port: Number(process.env.RULES_PORT ?? 8080) },
  })
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore()
    await setDoc(doc(db, 'organizations', ORG), {
      name: 'Linked row',
      creatorUserId: SA,
      members: { [SA]: 'admin', [ADMIN]: 'admin', [OPM]: 'manager', [OP]: 'operative' },
      billing: { status: 'active', accessOpen: true },
    })
    const base = { isActive: true, passwordSet: true, organizationId: ORG }
    await setDoc(doc(db, 'users', SA), { ...base, email: EMAILS[SA], role: 'admin', isSuperAdmin: true, adminAccess: true })
    await setDoc(doc(db, 'users', ADMIN), { ...base, email: EMAILS[ADMIN], role: 'admin', adminAccess: true, assignedManagerUserIds: [SA] })
    await setDoc(doc(db, 'users', OPM), {
      ...base, email: EMAILS[OPM], role: 'manager', manager: true, operatives: true, assignedManagerUserIds: [ADMIN],
      permissions: { manager: true, operatives: true },
    })
    await setDoc(doc(db, 'users', OP), {
      ...base, ...opProfile(), role: 'operative', operativeMode: true, assignedManagerUserIds: [OPM],
      employmentType: 'self_employed', permissions: { operativeMode: true },
    })
    await setDoc(doc(db, 'organizations', ORG, 'userEmails', EMAILS[OP]), { userId: OP })
  })
})

test.after(async () => {
  await env.cleanup()
})

const PAY = ['payBasis', 'dayRate', 'hourlyRate']

test('an Operatives manager (staff) copies a changed phone; private pay on', async () => {
  const r = await copy(OPM, 'staff', opProfile(), true)
  assert.deepEqual(r.write.set, { phone: '0222' })
  assert.equal(r.result, 'allowed')
  assert.equal((await storedRowNow()).phone, '0222')
})

test('an Operatives manager: phone and a rate change with private pay on — no pay reaches the row', async () => {
  const r = await copy(OPM, 'staff', opProfile({ dayRate: 250 }), true)
  for (const key of PAY) assert.equal(key in r.write.set || r.write.remove.includes(key), false, key)
  assert.equal(r.result, 'allowed')
  assert.equal((await storedRowNow()).dayRate, 200)
})

test('an Operatives manager: a rate change with private pay off is copied', async () => {
  const r = await copy(OPM, 'staff', opProfile({ dayRate: 250 }), false)
  assert.equal(r.write.set.dayRate, 250)
  assert.equal(r.result, 'allowed')
})

test('an Operatives manager: switching to hourly with private pay off removes the day rate', async () => {
  const r = await copy(OPM, 'staff', opProfile({ payBasis: 'hourly', hourlyRate: 25, dayRate: undefined }), false)
  assert.deepEqual(r.write.remove, ['dayRate'])
  assert.equal(r.result, 'allowed')
  const stored = await storedRowNow()
  assert.equal(stored.payBasis, 'hourly')
  assert.equal('dayRate' in stored, false)
})

test('an Operatives manager: no rate with private pay off removes the row pay', async () => {
  const r = await copy(OPM, 'staff', opProfile({ payBasis: undefined, dayRate: undefined }), false)
  assert.deepEqual(r.write.remove.sort(), ['dayRate', 'payBasis'])
  assert.equal(r.result, 'allowed')
})

test('an Operatives manager: an empty phone removes the row phone', async () => {
  const r = await copy(OPM, 'staff', opProfile({ mobileNumber: '' }), true)
  assert.deepEqual(r.write.remove, ['phone'])
  assert.equal(r.result, 'allowed')
  assert.equal('phone' in (await storedRowNow()), false)
})

test('an Operatives manager: an email change is copied', async () => {
  const r = await copy(OPM, 'staff', opProfile({ email: 'lr-op2@test.com' }), true)
  assert.equal(r.write.set.email, 'lr-op2@test.com')
  assert.equal(r.result, 'allowed')
})

test('an Operatives manager: deactivating copies isActive false (the Schedule wizard stops offering the row)', async () => {
  const r = await copy(OPM, 'staff', opProfile({ isActive: false }), true)
  assert.equal(r.write.set.isActive, false)
  assert.equal(r.result, 'allowed')
  assert.equal((await storedRowNow()).isActive, false)
})

for (const privatePay of [true, false]) {
  test(`an admin: a rate change with private pay ${privatePay ? 'on' : 'off'}`, async () => {
    const r = await copy(ADMIN, 'staff', opProfile({ dayRate: 260 }), privatePay)
    assert.equal('dayRate' in r.write.set, !privatePay)
    assert.equal(r.result, 'allowed')
  })
}

test('the person (self) copies their changed phone onto their own row', async () => {
  const r = await copy(OP, 'self', opProfile(), true)
  assert.deepEqual(r.write.set, { phone: '0222' })
  assert.equal(r.result, 'allowed')
})

test('the person (self) removes the row phone with an empty phone', async () => {
  const r = await copy(OP, 'self', opProfile({ mobileNumber: '' }), false)
  assert.deepEqual(r.write.remove, ['phone'])
  assert.equal(r.result, 'allowed')
})

test('the person (self) copies a name and trade change, and nothing outside the own-row list', async () => {
  const r = await copy(OP, 'self', opProfile({ firstName: 'Opal', tradeTypePreset: 'Plumber', tradeTypeCustom: 'Gas', dayRate: 999 }), true)
  assert.equal(r.write.set.firstName, 'Opal')
  assert.equal('dayRate' in r.write.set, false)
  assert.equal(r.result, 'allowed')
})

test('the person (self): a row email stored in another letter case is still their own row', async () => {
  const r = await copy(OP, 'self', opProfile(), false, storedRow({ email: 'LR-OP@test.com' }))
  assert.equal(r.result, 'allowed')
})

test('the person (self): a row that still holds a legacy privilege key accepts the copy', async () => {
  const r = await copy(OP, 'self', opProfile(), false, storedRow({ operativeMode: true }))
  assert.equal(r.result, 'allowed')
})

test('the person (self) cannot write another person row (the rules hold the own-email test)', async () => {
  const r = await copy(OP, 'self', opProfile(), false, storedRow({ email: 'someone-else@test.com', linkedUserId: 'x' }))
  assert.equal(r.result, 'denied')
})

/* 1.161.0 (§11, owner 23 Dec): Data health "Keep one row" — the page's own question and transaction, against the rules. */

const SECOND_ROW = 'lr-operative-row-2'
const QUALIFICATION = { id: 'qual-ipaf', name: 'IPAF' }

async function seedTwoRows() {
  await setPrivatePay(true)
  await resetRow(
    storedRow({
      qualifications: [{ id: 'qual-cscs', name: 'CSCS' }],
      qualificationCertificateURLs: { 'qual-cscs': 'https://example.test/cscs.pdf' },
    })
  )
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore()
    await setDoc(doc(db, 'organizations', ORG, 'operatives', SECOND_ROW), {
      ...storedRow({ phone: '0999', dayRate: 180, notes: 'Has van' }),
      qualifications: [QUALIFICATION],
      qualificationCertificateURLs: { 'qual-ipaf': 'https://example.test/ipaf.pdf' },
      updatedAt: new Date('2020-01-01T00:00:00Z'),
    })
    await setDoc(doc(db, 'organizations', ORG, 'operatives', ROW), { updatedAt: new Date('2026-01-01T00:00:00Z') }, { merge: true })
  })
}

async function bothRows() {
  let second: Record<string, unknown> = {}
  await env.withSecurityRulesDisabled(async (ctx) => {
    second = (await getDoc(doc(ctx.firestore(), 'organizations', ORG, 'operatives', SECOND_ROW))).data() ?? {}
  })
  return { first: await storedRowNow(), second }
}

const tidyScope = () => ({
  organizationId: ORG,
  rowIds: [ROW, SECOND_ROW],
  users: [{ id: OP, data: { ...opProfile(), role: 'operative' } }],
  timeZone: 'Europe/London',
  currency: 'GBP',
})

test('1.161.0: an admin keeps one row — the kept row gains what only the other had, the other is inactive, no pay moves', async () => {
  await seedTwoRows()
  const db = (await claimsContext(env, ADMIN, { email: EMAILS[ADMIN], email_verified: true })).firestore() as never
  const question = await askOperativeRowsTidy(db, tidyScope())
  assert.ok('plan' in question, JSON.stringify(question))
  assert.equal(question.plan.keepRowId, ROW)
  const saved = applyOperativeRowsTidy(db, { ...tidyScope(), question, actorUserId: ADMIN })
  assert.equal(await outcome(saved), 'allowed')
  assert.ok('plan' in (await saved))
  const { first, second } = await bothRows()
  assert.equal(first.isActive, true)
  assert.equal(second.isActive, false)
  assert.deepEqual((first.qualifications as { id: string }[]).map((q) => q.id), ['qual-cscs', 'qual-ipaf'])
  assert.equal(first.notes, 'Has van')
  assert.equal(first.dayRate, 200)
  assert.equal(second.dayRate, 180)
  assert.equal(second.updatedBy, ADMIN)
  assert.equal(second.phone, '0999')
})

test('1.161.0: a row changed after the question refuses the whole save', async () => {
  await seedTwoRows()
  const db = (await claimsContext(env, ADMIN, { email: EMAILS[ADMIN], email_verified: true })).firestore() as never
  const question = await askOperativeRowsTidy(db, tidyScope())
  assert.ok('plan' in question)
  await env.withSecurityRulesDisabled(async (ctx) => {
    await updateDoc(doc(ctx.firestore(), 'organizations', ORG, 'operatives', SECOND_ROW), { notes: 'Changed' })
  })
  const result = await applyOperativeRowsTidy(db, { ...tidyScope(), question, actorUserId: ADMIN })
  assert.ok('refused' in result)
  const { first, second } = await bothRows()
  assert.equal(second.isActive, true)
  assert.equal(first.notes, undefined)
})

test('1.161.0: an operative cannot switch a row off (the rules), nor run the save', async () => {
  await seedTwoRows()
  const admin = (await claimsContext(env, ADMIN, { email: EMAILS[ADMIN], email_verified: true })).firestore() as never
  const question = await askOperativeRowsTidy(admin, tidyScope())
  assert.ok('plan' in question)
  const db = (await claimsContext(env, OP, { email: EMAILS[OP], email_verified: true })).firestore() as never
  assert.equal(await outcome(applyOperativeRowsTidy(db, { ...tidyScope(), question, actorUserId: OP })), 'denied')
  const { first, second } = await bothRows()
  assert.equal(first.isActive, true)
  assert.equal(second.isActive, true)
})

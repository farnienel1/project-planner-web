/**
 * Rulebook 1.194.0 (owner 26 Dec): `organizations/{orgId}/memberDetails/{uid}`, what a company keeps of a person whose own
 * company is another one (`memberDetailsWrites`): mobile number, photo, trade, start of employment, annual leave, Timesheets.
 *   - every active member of that company reads it (the general match), nobody else;
 *   - its admins write and delete it; the person writes their own mobile number and photo there, and never deletes it;
 *   - only the known fields, each of its own type and size, signed by the writer.
 * Emulator only (own project id).
 *
 *   npm run test:rules
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { collection, collectionGroup, deleteDoc, deleteField, doc, getDoc, getDocs, serverTimestamp, setDoc, Timestamp, updateDoc, writeBatch, type Firestore } from 'firebase/firestore'
import { userDeleteWrites } from '../lib/canonical/index.ts'
import { claimsContext } from './authClaimsContext.ts'
import { assertLogicalDeny as refused, assertSucceedsWithinBudget as allowed } from './rulesAssert.ts'

type Data = Record<string, unknown>
const rules = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'firestore.rules'), 'utf8')
const PORT = Number(process.env.RULES_PORT || process.env.FIRESTORE_EMULATOR_PORT || 8080)
const A = 'md-a'
const B = 'md-b'
/** B as well, its access closed. */
const SHUT = 'md-shut'
const OP: Data = { role: 'operative', operativeMode: true }
const MANAGER: Data = { role: 'manager', manager: true, operatives: true, permissions: { manager: true, operatives: true } }
const ADMIN: Data = { role: 'admin', adminAccess: true, permissions: { adminAccess: true } }

/** Who they are: the company of their account, what they are there, and what they are in B (and in SHUT). */
const PEOPLE: Record<string, { home: string; at?: Data; inB?: string; member?: Data }> = {
  sam: { home: A, at: { ...OP, formerUserIds: ['samold'] }, inB: 'operative' },
  zoe: { home: A, at: MANAGER, inB: 'manager' },
  ivy: { home: A, at: OP, inB: 'admin' },
  ann: { home: B, at: ADMIN, inB: 'admin' },
  kim: { home: B, at: MANAGER, inB: 'manager' },
  lin: { home: B, at: { role: 'manager', manager: true, permissions: { manager: true } }, inB: 'manager' },
  lee: { home: B, at: OP, inB: 'operative' },
  aad: { home: A, at: ADMIN },
  out: { home: 'md-c', at: ADMIN },
  // Deactivated in B, an admin there before.
  dea: { home: A, at: OP, inB: 'admin', member: { accountActive: false } },
  // Deactivated in their own company, which is B.
  off: { home: B, at: { ...ADMIN, isActive: false }, inB: 'admin' },
  // Taken off B: its record of them is still there.
  gone: { home: A, at: ADMIN },
}
/** No account, their record in B is still there. `samold` is the login Sam had before. */
const NO_ACCOUNT = ['deleted', 'samold']

const FULL: Data = {
  mobileNumber: '07700 900001', profilePhotoURL: 'https://x.test/o/organizations%2Fmd-b%2FuserProfiles%2Fsam%2Fprofile.jpg?alt=media&token=1',
  profilePhotoUpdatedAt: Timestamp.fromMillis(1_790_000_000_000), tradeTypePreset: 'Electrician', tradeTypeCustom: 'Fire alarms & CCTV',
  employmentStartDate: '2026-09-01', annualLeaveEnabled: true, annualLeaveDaysPerYear: 27.5, annualLeaveYearStartMonth: 4, annualLeaveYearEndMonth: 3,
  annualLeaveCarriesOver: false, annualLeaveYearAllowance: 30.5, annualLeaveYearAllowanceKey: '2026', timesheetsEnabled: true,
}
const OWN = ['mobileNumber', 'profilePhotoURL', 'profilePhotoUpdatedAt']
const signed = (by: string, fields: Data): Data => ({ ...fields, updatedAt: serverTimestamp(), updatedBy: by, updatedFrom: 'web' })

let env: RulesTestEnvironment
test.before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-project-planner-member-details', firestore: { rules, host: '127.0.0.1', port: PORT } })
})
test.after(async () => env?.cleanup())

const raw = (work: (db: Firestore) => Promise<unknown>) => env.withSecurityRulesDisabled(async (ctx) => void (await work(ctx.firestore() as unknown as Firestore)))
const at = (db: Firestore, person: string, org = B) => doc(db, 'organizations', org, 'memberDetails', person)
const stored = async (person: string, org = B): Promise<Data | undefined> => {
  let data: Data | undefined
  await raw(async (db) => void (data = (await getDoc(at(db, person, org))).data()))
  return data
}
const put = (person: string, data: Data | null, org = B) => raw((db) => (data ? setDoc(at(db, person, org), data) : deleteDoc(at(db, person, org))))
const as = async (id: string) => (await claimsContext(env, id, { email: `${id}@md.test`, email_verified: true })).firestore() as unknown as Firestore
const nobody = () => env.unauthenticatedContext().firestore() as unknown as Firestore

test.beforeEach(async () => {
  await env.clearFirestore()
  await raw(async (db) => {
    const batch = writeBatch(db)
    const inB = Object.fromEntries(Object.entries(PEOPLE).flatMap(([id, p]) => (p.inB ? [[id, p.inB]] : [])))
    batch.set(doc(db, 'organizations', A), { name: 'A', creatorUserId: 'aad', members: Object.fromEntries(Object.entries(PEOPLE).flatMap(([id, p]) => (p.home === A ? [[id, String(p.at?.role)]] : []))) })
    batch.set(doc(db, 'organizations', B), { name: 'B', creatorUserId: 'ivy', members: inB })
    batch.set(doc(db, 'organizations', SHUT), { name: 'Shut', creatorUserId: 'ivy', members: inB, billing: { status: 'canceled', accessOpen: false } })
    for (const [id, p] of Object.entries(PEOPLE)) {
      batch.set(doc(db, 'users', id), { email: `${id}@md.test`, organizationId: p.home, isActive: true, passwordSet: true, mobileNumber: '07700 900000', ...p.at })
      if (p.inB && p.home !== B) for (const org of [B, SHUT]) {
        batch.set(doc(db, 'users', id, 'orgMemberships', org), { organizationId: org, role: p.inB, accountActive: true, permissions: { adminAccess: p.inB === 'admin', operatives: p.inB === 'manager' }, ...p.member })
      }
    }
    for (const org of [B, SHUT]) batch.set(doc(db, 'organizations', org, 'memberLineManagers', 'sam'), { assignedManagerUserIds: ['lin'] })
    for (const id of [...Object.keys(PEOPLE), ...NO_ACCOUNT]) for (const org of [B, SHUT]) batch.set(at(db, id, org), { ...FULL, updatedBy: id })
    await batch.commit()
  })
})

test('an admin of the company makes, changes and deletes the record, whichever company is their own', async () => {
  for (const admin of ['ann', 'ivy']) {
    const db = await as(admin)
    await allowed(deleteDoc(at(db, 'sam')))
    await allowed(setDoc(at(db, 'sam'), signed(admin, FULL), { merge: true }))
    const { updatedAt, updatedBy, updatedFrom, ...rest } = (await stored('sam'))!
    assert.deepEqual([rest, updatedAt instanceof Timestamp, updatedBy, updatedFrom], [FULL, true, admin, 'web'])
    for (const [field, value] of Object.entries(FULL)) {
      await allowed(setDoc(at(db, 'sam'), signed(admin, { [field]: deleteField() }), { merge: true }))
      assert.equal(field in (await stored('sam'))!, false, field)
      await allowed(setDoc(at(db, 'sam'), signed(admin, { [field]: value }), { merge: true }))
    }
    // The one field of a first change makes the record.
    await put('sam', null)
    await allowed(setDoc(at(db, 'sam'), signed(admin, { tradeTypePreset: 'Plumber' }), { merge: true }))
  }
})

test('Delete user: the record goes in the one batch of an admin, whether there is one or not', async () => {
  const batchOf = (db: Firestore, by: string, person: string) => {
    const [account] = userDeleteWrites({ orgId: B, user: { id: person, email: `${person}@md.test`, organizationId: B } as never, actorUserId: by, platform: 'web', nowIso: '2026-12-26T09:00:00Z', tz: 'Europe/London' })
    const batch = writeBatch(db)
    const record = `organizations/${B}/memberDetails/${person}`
    for (const write of account.writes) {
      if (write.op === 'delete') batch.delete(doc(db, write.path))
      if (write.op === 'update') batch.update(doc(db, write.path), Object.fromEntries(write.deleteFields.map((field) => [field, deleteField()])))
    }
    if (!account.writes.some((write) => write.path === record)) batch.delete(doc(db, record))
    return batch
  }
  // Nobody but an admin takes a record away with it.
  await refused(batchOf(await as('kim'), 'kim', 'lee').commit())
  assert.equal((await stored('lee'))?.tradeTypePreset, 'Electrician')
  await allowed(batchOf(await as('ann'), 'ann', 'lee').commit())
  assert.equal(await stored('lee'), undefined)
  await put('lin', null)
  await allowed(batchOf(await as('ann'), 'ann', 'lin').commit())
})

test('an admin takes a visiting person off: the record goes with the membership, and later too', async () => {
  for (const [admin, person] of [['ann', 'sam'], ['ivy', 'zoe']]) {
    const db = await as(admin)
    const batch = writeBatch(db)
    batch.delete(doc(db, 'users', person, 'orgMemberships', B)).delete(doc(db, 'organizations', B, 'memberNames', person))
    batch.delete(doc(db, 'organizations', B, 'memberLineManagers', person)).delete(at(db, person))
    batch.update(doc(db, 'organizations', B), { [`members.${person}`]: deleteField() })
    await allowed(batch.commit())
    assert.equal(await stored(person), undefined)
  }
  const db = await as('ann')
  // An account that is gone: nothing new is kept of it, what is left can be deleted, also twice.
  for (const person of NO_ACCOUNT) {
    await refused(setDoc(at(db, person), signed('ann', { mobileNumber: '07700 900002' }), { merge: true }))
    await allowed(deleteDoc(at(db, person)))
    await allowed(deleteDoc(at(db, person)))
    await refused(setDoc(at(db, person), signed('ann', FULL)))
  }
})

test('the person writes their own mobile number and photo here, with or without a record', async () => {
  const db = await as('sam')
  const mine: Data = { mobileNumber: '07700 900003', profilePhotoURL: 'https://x.test/new.jpg', profilePhotoUpdatedAt: serverTimestamp() }
  for (const before of [{ ...FULL, updatedBy: 'ann', updatedFrom: 'ios', updatedAt: Timestamp.now() }, null] as Array<Data | null>) {
    for (const field of OWN) {
      await put('sam', before)
      await allowed(setDoc(at(db, 'sam'), signed('sam', { [field]: mine[field] }), { merge: true }))
      const now = (await stored('sam'))!
      for (const other of Object.keys(FULL)) if (other !== field) assert.deepEqual(now[other], before?.[other], `${field}: ${other}`)
      assert.equal(now.updatedBy, 'sam')
      await allowed(setDoc(at(db, 'sam'), signed('sam', { [field]: deleteField() }), { merge: true }))
    }
  }
})

test('the person changes nothing else of it, and does not delete it', async () => {
  const db = await as('sam')
  const other: Data = {
    tradeTypePreset: 'Plumber', tradeTypeCustom: 'Boilers', employmentStartDate: '2020-01-01', annualLeaveEnabled: false, annualLeaveDaysPerYear: 60,
    annualLeaveYearStartMonth: 1, annualLeaveYearEndMonth: 12, annualLeaveCarriesOver: true, annualLeaveYearAllowance: 60, annualLeaveYearAllowanceKey: '2027', timesheetsEnabled: false,
  }
  assert.deepEqual([...OWN, ...Object.keys(other)].sort(), Object.keys(FULL).sort())
  for (const before of [{ ...FULL, updatedBy: 'ann' }, null] as Array<Data | null>) {
    await put('sam', before)
    for (const [field, value] of Object.entries(other)) {
      await refused(setDoc(at(db, 'sam'), signed('sam', { [field]: value }), { merge: true }))
      await refused(setDoc(at(db, 'sam'), signed('sam', { mobileNumber: '07700 900003', [field]: value }), { merge: true }))
      if (before) await refused(updateDoc(at(db, 'sam'), signed('sam', { [field]: deleteField() })))
    }
  }
  await put('sam', { ...FULL, updatedBy: 'ann' })
  // Replacing the record would take the company's own part away.
  await refused(setDoc(at(db, 'sam'), signed('sam', { mobileNumber: '07700 900003' })))
  await refused(deleteDoc(at(db, 'sam')))
  const batch = writeBatch(db)
  batch.delete(at(db, 'sam')).set(at(db, 'sam'), signed('sam', { mobileNumber: '07700 900003' }))
  await refused(batch.commit())
  assert.equal((await stored('sam'))?.tradeTypePreset, 'Electrician')
})

test('nobody else of the company writes or deletes it; every active member reads it', async () => {
  for (const id of ['kim', 'lin', 'lee', 'zoe', 'sam']) {
    const db = await as(id)
    for (const person of ['sam', 'zoe', 'ivy', 'lee'].filter((other) => other !== id)) {
      await refused(setDoc(at(db, person), signed(id, { mobileNumber: '07700 900004' }), { merge: true }))
      await refused(setDoc(at(db, person), signed(person, { mobileNumber: '07700 900004' }), { merge: true }))
      await refused(updateDoc(at(db, person), signed(id, { profilePhotoURL: deleteField() })))
      await refused(deleteDoc(at(db, person)))
      await allowed(getDoc(at(db, person)))
    }
    assert.equal(((await allowed(getDocs(collection(db, 'organizations', B, 'memberDetails')))) as { size: number }).size, Object.keys(PEOPLE).length + NO_ACCOUNT.length)
  }
  // A new one of somebody else, likewise.
  await put('sam', null)
  for (const id of ['kim', 'lin', 'lee', 'zoe']) await refused(setDoc(at(await as(id), 'sam'), signed(id, { mobileNumber: '07700 900004' })))
})

/** Neither reads nor writes one record of `org`, their own neither. */
async function shutOut(db: Firestore, id: string, org = B) {
  for (const person of new Set(['sam', PEOPLE[id] || NO_ACCOUNT.includes(id) ? id : 'sam'])) {
    await refused(getDoc(at(db, person, org)))
    for (const fields of [{ mobileNumber: '07700 900005' }, FULL]) {
      await refused(setDoc(at(db, person, org), signed(id, fields), { merge: true }))
      await refused(setDoc(at(db, person, org), signed(id, fields)))
    }
    await refused(updateDoc(at(db, person, org), signed(id, { mobileNumber: deleteField() })))
    await refused(deleteDoc(at(db, person, org)))
  }
  await refused(getDoc(at(db, 'nobody', org)))
  await refused(getDocs(collection(db, 'organizations', org, 'memberDetails')))
  await refused(getDocs(collectionGroup(db, 'memberDetails')))
}

test('another company neither reads nor writes it: not the admins of the person\'s own company, not an outsider', async () => {
  for (const id of ['aad', 'out']) await shutOut(await as(id), id)
  // The other way round, an admin of B in the person's own company.
  const db = await as('ann')
  await put('sam', FULL, A)
  await refused(getDoc(at(db, 'sam', A)))
  await refused(setDoc(at(db, 'sam', A), signed('ann', FULL), { merge: true }))
  await refused(deleteDoc(at(db, 'sam', A)))
  // Nor through a company nobody made.
  await refused(setDoc(at(db, 'sam', 'md-none'), signed('ann', FULL)))
})

test('somebody deactivated, taken off, deleted, signed in with a login from before or not signed in: nothing', async () => {
  for (const id of ['dea', 'off', 'gone', 'deleted', 'samold']) await shutOut(await as(id), id)
  await shutOut(nobody(), 'sam')
  // Sam deactivated in B; his own company still has him.
  await raw((db) => updateDoc(doc(db, 'users', 'sam', 'orgMemberships', B), { accountActive: false }))
  await shutOut(await as('sam'), 'sam')
})

test('the login the person had before is not theirs here', async () => {
  const db = await as('sam')
  await refused(setDoc(at(db, 'samold'), signed('sam', { mobileNumber: '07700 900006' }), { merge: true }))
  await refused(deleteDoc(at(db, 'samold')))
})

test('a company whose access is closed: nothing, for its admins and the person too', async () => {
  for (const id of ['ann', 'ivy', 'kim', 'sam']) await shutOut(await as(id), id, SHUT)
})

test('only the known fields, whoever writes', async () => {
  const db = await as('ann')
  const mine = await as('sam')
  const more = ['role', 'permissions', 'isActive', 'dayRate', 'hourlyRate', 'payBasis', 'email', 'firstName', 'organizationId', 'assignedManagerUserIds', 'isSuperAdmin',
    'notificationPreferences', 'formerUserIds', 'note', 'mobile', 'photoURL', 'createdAt', '']
  for (const key of more.filter(Boolean)) {
    for (const before of [FULL, null] as Array<Data | null>) {
      await put('sam', before)
      await refused(setDoc(at(db, 'sam'), signed('ann', { ...FULL, [key]: 'x' }), { merge: true }))
      await refused(setDoc(at(mine, 'sam'), signed('sam', { mobileNumber: '07700 900003', [key]: 'x' }), { merge: true }))
    }
  }
  // Nor anything below the record.
  for (const [who, id] of [[db, 'ann'], [mine, 'sam']] as const) await refused(setDoc(doc(who, 'organizations', B, 'memberDetails', 'sam', 'more', 'x'), signed(id, { mobileNumber: '1' })))
})

test('each field of its own type and size, whoever writes', async () => {
  const long = (n: number) => 'x'.repeat(n)
  const text = [7, true, null, ['x'], { a: 1 }, Timestamp.now(), long(401), 'two\nlines']
  const flag = ['true', 1, 0, null, [], {}]
  const month = [0, 13, 1.5, -1, '4', null, true, NaN]
  const bad: Record<string, unknown[]> = {
    mobileNumber: text, tradeTypePreset: text, tradeTypeCustom: text, annualLeaveYearAllowanceKey: text,
    profilePhotoURL: [...text, 'http://x.test/a.jpg', 'javascript:alert(1)', 'data:image/png;base64,AA', ' https://x.test/a.jpg', `https://${long(1001)}`],
    profilePhotoUpdatedAt: ['2026-09-01', 1_790_000_000_000, null, true, {}],
    employmentStartDate: [20260901, null, '01/09/2026', '2026-9-1', '2026-09-01T00:00', 'x2026-09-01', Timestamp.now()],
    annualLeaveEnabled: flag, annualLeaveCarriesOver: flag, timesheetsEnabled: flag,
    annualLeaveDaysPerYear: [-1, 367, 1e9, NaN, Infinity, '25', null, true, [25]],
    annualLeaveYearAllowance: [1000, -1000, NaN, Infinity, '25', null, true, {}],
    annualLeaveYearStartMonth: month, annualLeaveYearEndMonth: month,
  }
  assert.deepEqual(Object.keys(bad).sort(), Object.keys(FULL).sort())
  const db = await as('ann')
  const mine = await as('sam')
  for (const before of [FULL, null] as Array<Data | null>) {
    await put('sam', before)
    for (const [field, values] of Object.entries(bad)) for (const value of values) {
      await refused(setDoc(at(db, 'sam'), signed('ann', { [field]: value }), { merge: true }))
      if (OWN.includes(field)) await refused(setDoc(at(mine, 'sam'), signed('sam', { [field]: value }), { merge: true }))
    }
  }
  const good: Record<string, unknown[]> = {
    mobileNumber: ['', '+44 (0)7700 900001', '٠٧٧٠٠'], tradeTypeCustom: ['', 'Électricien – 2'], profilePhotoURL: ['', `https://${long(1000)}`], employmentStartDate: ['', '1999-12-31'],
    annualLeaveDaysPerYear: [0, 0.5, 365], annualLeaveYearAllowance: [0, 999], annualLeaveYearStartMonth: [1, 12], annualLeaveYearEndMonth: [1, 12],
  }
  for (const [field, values] of Object.entries(good)) for (const value of values) await allowed(setDoc(at(db, 'sam'), signed('ann', { [field]: value }), { merge: true }))
})

test('a change is signed by the one who makes it', async () => {
  const db = await as('ann')
  const mine = await as('sam')
  const own = { mobileNumber: '07700 900007' }
  await put('sam', { ...FULL, updatedBy: 'ann' })
  for (const [who, id, other] of [[db, 'ann', 'sam'], [mine, 'sam', 'ann']] as const) {
    for (const wrong of [{ updatedBy: other }, { updatedBy: null }, { updatedBy: '' }, { updatedFrom: 'x' }, { updatedFrom: null }, { updatedAt: 'now' }, { updatedAt: null }]) {
      await refused(setDoc(at(who, 'sam'), { ...signed(id, own), ...wrong }, { merge: true }))
    }
  }
  // Not left standing as another's either.
  await refused(setDoc(at(mine, 'sam'), own, { merge: true }))
  for (const updatedFrom of ['web', 'ios', 'android']) await allowed(setDoc(at(mine, 'sam'), { ...signed('sam', own), updatedFrom }, { merge: true }))
})

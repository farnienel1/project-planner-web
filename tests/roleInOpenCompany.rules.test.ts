/**
 * Rulebook 1.198.0 (§14, §16): rights follow the role in the open company. A person has one account and may work for
 * several companies with another role in each. Whoever decides leave, reviews timesheets, overtime and claims, or reads
 * pay as a line manager is judged by their role in the company that is open, never by the one in their own company.
 * Every account carries all the fields a real one has, and private pay is on. Emulator only (own project id).
 *
 *   npm run test:rules
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { deleteDoc, doc, getDoc, serverTimestamp, setDoc, Timestamp, updateDoc, writeBatch, type Firestore } from 'firebase/firestore'
import { claimsContext } from './authClaimsContext.ts'
import { fullAccount as full, permissionFlags as flags, type Data, type Level } from './fullAccount.ts'
import { assertLogicalDeny as refused, assertSucceedsWithinBudget as allowed } from './rulesAssert.ts'

const rules = readFileSync(process.env.RULES_FILE || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'firestore.rules'), 'utf8')
const PORT = Number(process.env.RULES_PORT || process.env.FIRESTORE_EMULATOR_PORT || 8080)
const A = '0a11aaaa-1111-4111-8111-aaaaaaaaaaaa'
const B = 'B0B0B0B0-2222-4222-8222-BBBBBBBBBBBB'
const DAY = Timestamp.fromMillis(Date.parse('2026-12-01T00:00:00Z'))
const YEAR = new Date().getUTCFullYear()

/** Who works where: the own company with the account, the role in B, and whether they may decide in B. */
type Person = { home: string; account: Data; here: Level; may: boolean; admin?: boolean; membership?: Data }
const person = (id: string, home: string, own: Level, here: Level, may: boolean, more: { account?: Data; membership?: Data } = {}): Person =>
  ({ home, account: full(id, home, own, more.account), here, may, admin: may && here === 'admin', membership: more.membership })
/** Every one of them is named as the line manager of both people below. */
const LISTED: Record<string, Person> = {
  // The own company is A.
  opAManB: person('opAManB', A, 'operative', 'manager', true),
  opAAdmB: person('opAAdmB', A, 'operative', 'admin', true),
  manAManB: person('manAManB', A, 'manager', 'manager', true),
  bothAManB: person('bothAManB', A, 'operative', 'manager', true, { account: { adminAccess: true } }),
  offAManB: person('offAManB', A, 'manager', 'manager', true, { account: { isActive: false } }),
  manAOpB: person('manAOpB', A, 'manager', 'operative', false),
  superAOpB: person('superAOpB', A, 'admin', 'operative', false, { account: { isSuperAdmin: true } }),
  bothAOpB: person('bothAOpB', A, 'operative', 'operative', false, { account: { adminAccess: true } }),
  manAOffB: person('manAOffB', A, 'manager', 'manager', false, { membership: { accountActive: false } }),
  admAOffB: person('admAOffB', A, 'admin', 'admin', false, { membership: { accountActive: false } }),
  // The own company is B.
  manB: person('manB', B, 'manager', 'manager', true),
  opB: person('opB', B, 'operative', 'operative', false),
  bothB: person('bothB', B, 'operative', 'admin', true, { account: { adminAccess: true } }),
  offB: person('offB', B, 'manager', 'manager', false, { account: { isActive: false } }),
}
const names = Object.keys(LISTED)
const line = { assignedManagerUserIds: names, assignedManagerUserId: names[0], hasNoLineManager: false }
/** Two operatives of B: Wes, whose own company it is, and Vic, whose own company is A. */
const PEOPLE: Record<string, Data> = { wes: full('wes', B, 'operative', line), vic: full('vic', A, 'operative') }
/** Two operatives nobody above is the line manager of: Ned of A works for B as well, Pat's own company is B. */
const OTHERS: Record<string, Data> = { ned: full('ned', A, 'operative'), pat: full('pat', B, 'operative') }
const STAFF: Record<string, Data> = { boss: full('boss', B, 'admin', { isSuperAdmin: true }), bossA: full('bossA', A, 'admin', { isSuperAdmin: true }) }

let env: RulesTestEnvironment
test.before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-project-planner-role-open-company', firestore: { rules, host: '127.0.0.1', port: PORT } })
})
test.after(async () => env?.cleanup())
const raw = (work: (db: Firestore) => Promise<unknown>) => env.withSecurityRulesDisabled(async (ctx) => void (await work(ctx.firestore() as unknown as Firestore)))
const as = async (id: string) => (await claimsContext(env, id, { email: `${id}@ro.test`, email_verified: true })).firestore() as unknown as Firestore
const at = (db: Firestore, org: string, ...rest: string[]) => doc(db, 'organizations', org, ...rest)
const sheetId = (id: string) => `timesheet_${id}_1764547200`

const leave = (id: string, status = 'pending'): Data => ({ userId: id, status, startDate: DAY, endDate: DAY, timeSlot: 'FULL DAY', createdAt: DAY, updatedAt: DAY })
const claim = (id: string): Data => ({ userId: id, personUserId: id, title: 'Boards', startDate: '2026-12-01', endDate: '2026-12-01', approvedByUserId: 'boss', amount: 50, evidence: [], createdBy: id, createdAt: DAY })
/** What B (and, for the pay, A) holds of a person; written anew before every question. */
const records = (id: string, org = B): Array<[string[], Data]> => [
  [['holidayBookings', `l-${id}`], leave(id)],
  [['settings', sheetId(id)], { userId: id, weekStart: DAY, weekStartKey: '2026-12-01', weekEndKey: '2026-12-15', payrollLineReviews: {}, priceWorkEntries: [], expenseEntries: [] }],
  [['overtimeRequests', `o-${id}`], { userId: id, status: 'pending', rangeStart: '2026-12-01', rangeEnd: '2026-12-15', lines: [{ bookingId: 'b1' }], createdAt: DAY }],
  [['priceWorkItems', `p-${id}`], claim(id)],
  [['expenseItems', `e-${id}`], { ...claim(id), date: '2026-12-01' }],
  [['payProfiles', id], { userId: id, payBasis: 'day_rate', dayRate: org === A ? 200 : 250, employmentType: 'paye', updatedAt: DAY }],
  [['operativeProfiles', id], { userId: id, updatedAt: DAY }],
  [['operativeDayRateHistory', `h-${id}`], { userId: id, dayRate: 240, effectiveAt: DAY }],
]
const put = (id: string, org = B) => raw(async (db) => {
  const batch = writeBatch(db)
  for (const [where, data] of records(id, org)) batch.set(at(db, org, ...where), data)
  for (const [where] of [[['payeClaimReviews', `priceWork_p-${id}`]], [['overtimeReviews', `${id}_b1`]], [['annualLeaveAdjustments', `adj-${id}`]], [['holidayBookings', `new-${id}`]]] as string[][][]) batch.delete(at(db, org, ...where))
  await batch.commit()
})

async function seed() {
  await env.clearFirestore()
  await raw(async (db) => {
    const batch = writeBatch(db)
    const all = [A, B]
    batch.set(doc(db, 'platformConfig', 'app'), { privatePayOrganizationIds: all, enforcedReadsOrganizationIds: all, operativeOwnLeaveOrganizationIds: all })
    const members: Record<string, Data> = {
      [A]: { bossA: 'admin', vic: 'operative', ned: 'operative' },
      [B]: { boss: 'admin', wes: 'operative', vic: 'operative', ned: 'operative', pat: 'operative' },
    }
    const membership = (id: string, role: Level, more: Data = {}) =>
      batch.set(doc(db, 'users', id, 'orgMemberships', B), { organizationId: B, role, status: 'active', accountActive: true, isSuperAdmin: false, permissions: flags(role), ...more })
    for (const [id, row] of Object.entries(LISTED)) {
      batch.set(doc(db, 'users', id), row.account)
      if (row.home === A) members[A][id] = (row.account.adminAccess ? 'admin' : row.account.role) as string
      members[B][id] = row.here
      membership(id, row.here, row.membership)
    }
    for (const [id, data] of Object.entries({ ...PEOPLE, ...OTHERS, ...STAFF })) batch.set(doc(db, 'users', id), data)
    for (const id of ['vic', 'ned']) membership(id, 'operative')
    batch.set(at(db, B, 'memberLineManagers', 'vic'), line)
    batch.set(doc(db, 'organizations', A), { name: 'A', creatorUserId: 'bossA', members: members[A], billing: { accessOpen: true, status: 'active' } })
    batch.set(doc(db, 'organizations', B), { name: 'B', creatorUserId: 'boss', members: members[B], billing: { accessOpen: true, status: 'active' } })
    await batch.commit()
  })
  for (const id of ['wes', 'vic', 'ned', 'pat']) await put(id)
  for (const id of ['vic', 'ned']) await put(id, A)
}

const stamp = (by: string): Data => ({ updatedAt: serverTimestamp(), updatedBy: by, updatedFrom: 'web' })
type Question = (db: Firestore, me: string, id: string) => Promise<unknown>
/** Everything a line manager or an admin of B does with a person there. */
const QUESTIONS: Record<string, Record<string, Question>> = {
  leave: {
    'approve leave': (db, me, id) => updateDoc(at(db, B, 'holidayBookings', `l-${id}`), { status: 'approved', approvedByUserId: me, approvedAt: serverTimestamp(), ...stamp(me) }),
    'decline leave': (db, me, id) => updateDoc(at(db, B, 'holidayBookings', `l-${id}`), { status: 'rejected', approvedByUserId: me, approvedAt: serverTimestamp(), decisionNote: 'Busy week', ...stamp(me) }),
    'book leave for them': (db, me, id) => setDoc(at(db, B, 'holidayBookings', `new-${id}`), { ...leave(id, 'approved'), approvedByUserId: me }),
    'take leave away': (db, _me, id) => deleteDoc(at(db, B, 'holidayBookings', `l-${id}`)),
    'give a day': (db, me, id) => setDoc(at(db, B, 'annualLeaveAdjustments', `adj-${id}`), { userId: id, days: 1, reason: 'Worked a Sunday', yearKey: `${YEAR}-01-01`, createdBy: me, createdAt: serverTimestamp(), ...stamp(me) }),
  },
  timesheets: {
    'open the timesheet': (db, _me, id) => getDoc(at(db, B, 'settings', sheetId(id))),
    'sign the timesheet': (db, me, id) => updateDoc(at(db, B, 'settings', sheetId(id)), { managerSignedAt: serverTimestamp(), managerSignedByName: 'Name', managerSignedByUserId: me, payrollLineReviews: { l1: { decision: 'approved', reviewedBy: me } }, ...stamp(me) }),
  },
  'overtime and claims': {
    'open an overtime request': (db, _me, id) => getDoc(at(db, B, 'overtimeRequests', `o-${id}`)),
    'decide an overtime request': (db, me, id) => updateDoc(at(db, B, 'overtimeRequests', `o-${id}`), { status: 'approved', decidedBy: me, decidedAt: serverTimestamp(), decisions: { b1: 'approved' }, ...stamp(me) }),
    'note an overtime decision': (db, me, id) => setDoc(at(db, B, 'overtimeReviews', `${id}_b1`), { userId: id, bookingId: 'b1', collection: 'bookings', decision: 'approved', fingerprint: 'f', reviewedBy: me, reviewedAt: serverTimestamp(), ...stamp(me) }),
    'open price work': (db, _me, id) => getDoc(at(db, B, 'priceWorkItems', `p-${id}`)),
    'open an expense': (db, _me, id) => getDoc(at(db, B, 'expenseItems', `e-${id}`)),
    'decide price work': (db, me, id) => setDoc(at(db, B, 'payeClaimReviews', `priceWork_p-${id}`), { userId: id, personUserId: id, itemId: `p-${id}`, kind: 'priceWork', decision: 'approved', fingerprint: 'f', reviewedBy: me, reviewedAt: serverTimestamp(), ...stamp(me) }),
  },
  pay: {
    'read the pay': (db, _me, id) => getDoc(at(db, B, 'payProfiles', id)),
    'read the pay row of the timesheet': (db, _me, id) => getDoc(at(db, B, 'operativeProfiles', id)),
    'read the earlier rates': (db, _me, id) => getDoc(at(db, B, 'operativeDayRateHistory', `h-${id}`)),
  },
}

for (const [place, questions] of Object.entries(QUESTIONS)) {
  test(`${place}: the role in the open company decides, for people of that company and of another one`, async () => {
    await seed()
    for (const [me, row] of Object.entries(LISTED)) {
      const db = await as(me)
      for (const id of Object.keys(PEOPLE)) for (const [name, ask] of Object.entries(questions)) {
        await (row.may ? allowed(ask(db, me, id)) : refused(ask(db, me, id))).catch((error) => assert.fail(`${me}: ${name} (${id}): ${(error as Error).message}`))
        await put(id)
      }
    }
  })
  test(`${place}: somebody who is not their line manager decides only as an admin here`, async () => {
    await seed()
    await raw(async (db) => {
      await updateDoc(doc(db, 'users', 'wes'), { assignedManagerUserIds: ['boss'], assignedManagerUserId: 'boss' })
      await deleteDoc(at(db, B, 'memberLineManagers', 'vic'))
    })
    for (const me of ['opAAdmB', 'bothB', 'opAManB', 'manAManB', 'superAOpB', 'admAOffB']) {
      const db = await as(me)
      for (const id of Object.keys(PEOPLE)) for (const [name, ask] of Object.entries(questions)) {
        await (LISTED[me].admin ? allowed(ask(db, me, id)) : refused(ask(db, me, id))).catch((error) => assert.fail(`${me}: ${name} (${id}): ${(error as Error).message}`))
        await put(id)
      }
    }
  })
}

test('pay: a manager with Operatives reads the pay of operatives in the own company, and by that right in no other', async () => {
  await seed()
  const inOwn = await as('manAOpB')
  for (const id of ['vic', 'ned']) for (const where of [['payProfiles', id], ['operativeProfiles', id], ['operativeDayRateHistory', `h-${id}`], ['settings', sheetId(id)]]) {
    await allowed(getDoc(at(inOwn, A, ...where)))
    await refused(getDoc(at(inOwn, B, ...where)))
  }
  // Manager in both companies, but nobody's line manager of Ned in B.
  await refused(getDoc(at(await as('manAManB'), B, 'payProfiles', 'ned')))
  // The own company is B: as before, their operatives there; not somebody whose own company is another one.
  await allowed(getDoc(at(await as('manB'), B, 'payProfiles', 'pat')))
  await refused(getDoc(at(await as('manB'), B, 'payProfiles', 'ned')))
  for (const id of ['ned', 'pat']) await allowed(getDoc(at(await as(id), B, 'payProfiles', id)))
})

test('a listed admin whose account in this company is an operative one decides no leave, as before', async () => {
  await seed()
  await raw((db) => updateDoc(doc(db, 'organizations', B), { 'members.opB': 'admin' }))
  const db = await as('opB')
  for (const name of ['approve leave', 'decline leave', 'take leave away', 'book leave for them']) await refused(QUESTIONS.leave[name](db, 'opB', 'wes'))
})

test('nobody decides their own leave, a login without its company marks decides nothing, the platform owner does', async () => {
  await seed()
  await raw(async (db) => {
    const batch = writeBatch(db)
    for (const id of ['opAAdmB', 'opAManB']) {
      batch.set(at(db, B, 'memberLineManagers', id), { ...line, assignedManagerUserIds: [id], assignedManagerUserId: id })
      for (const [where, data] of records(id)) batch.set(at(db, B, ...where), data)
      // Without Annual Leave Management, which lets a person book their own.
      batch.update(doc(db, 'users', id, 'orgMemberships', B), { 'permissions.annualLeaveSelfBook': false })
    }
    await batch.commit()
  })
  for (const id of ['opAAdmB', 'opAManB']) {
    const db = await as(id)
    for (const name of ['approve leave', 'decline leave']) await refused(QUESTIONS.leave[name](db, id, id))
  }
  for (const id of ['opAManB', 'opAAdmB', 'manB']) {
    const db = env.authenticatedContext(id, { email: `${id}@ro.test`, email_verified: true }).firestore() as unknown as Firestore
    for (const questions of Object.values(QUESTIONS)) for (const ask of Object.values(questions)) await refused(ask(db, id, 'wes'))
  }
  const owner = env.authenticatedContext('owner', { email: 'info@projectplanner.us', email_verified: true }).firestore() as unknown as Firestore
  for (const id of Object.keys(PEOPLE)) for (const name of ['approve leave', 'decline leave']) {
    await allowed(QUESTIONS.leave[name](owner, 'owner', id))
    await put(id)
  }
  await allowed(getDoc(at(owner, B, 'payProfiles', 'wes')))
})

test('a line manager listed under a login from before reviews the timesheet in the own company, as before', async () => {
  await seed()
  await raw(async (db) => {
    await updateDoc(doc(db, 'users', 'wes'), { assignedManagerUserIds: ['manB-old-1', 'opB-old-1', 'manAManB-old-1'], assignedManagerUserId: 'manB-old-1' })
  })
  await allowed(QUESTIONS.timesheets['sign the timesheet'](await as('manB'), 'manB', 'wes'))
  await put('wes')
  for (const me of ['opB', 'manAManB']) await refused(QUESTIONS.timesheets['sign the timesheet'](await as(me), me, 'wes'))
})

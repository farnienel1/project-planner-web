/**
 * Rulebook 1.194.0 (points 23 and 93, owner 26 Dec): a person reads their OWN old timesheets and bookings that stand
 * under a login they had before and that no longer exists.
 *   - at home: the login is on the `formerUserIds` of their account, which only the company writes (never the person);
 *   - in another company: also that company's own record, its invitation of both logins to the same email address.
 * Reading only: who writes what is unchanged. A login somebody goes by, a colleague's, and another company's stay refused. Emulator only (own project id).
 *
 *   npm run test:rules
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { assertFails as assertAnyDeny, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { collection, connectFirestoreEmulator, deleteDoc, disableNetwork, doc, getDoc, getDocs, query, setDoc, Timestamp, updateDoc, where, type Firestore } from 'firebase/firestore'
import { bookingQueryPlan, formerLoginReadIds, ownReadIdsForAccount } from '../lib/canonical/index.ts'
import { authClaimsFromEmulator, claimsContext } from './authClaimsContext.ts'
import { assertLogicalDeny, assertSucceedsWithinBudget } from './rulesAssert.ts'

const rules = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'firestore.rules'), 'utf8')
const PORT = Number(process.env.RULES_PORT || process.env.FIRESTORE_EMULATOR_PORT || 8080)
const PROJECT = 'demo-project-planner-own-former-login'
const HOME = 'ofl-home'
const AWAY = 'ofl-away'
const SAM = 'ofl-sam'
const EMAIL = 'ofl-sam@test.com'
/** Sam's login from before: its account is gone. */
const OLD = 'ofl-sam-old'
/** On his list too, but somebody goes by it since. */
const TAKEN = 'ofl-kit'
/** On his list, and Away invited it to another address (Vic's). */
const NOT_HIS = 'ofl-vic-old'
/** On his list, and Away holds nothing about it. */
const UNKNOWN = 'ofl-unknown'
const LEE = 'ofl-lee'
/** A colleague's own login from before: gone, on his colleague's list only. */
const LEE_OLD = 'ofl-lee-old'
const OUT = 'ofl-out'
const MO = 'ofl-mo'
/** Sam's and Kit's line manager, in both companies. */
const LIN = 'ofl-lin'
const ROW = 'ofl-sam-row'
const DAY = Timestamp.fromMillis(Date.parse('2026-12-07T00:00:00Z'))
const SINCE = Timestamp.fromMillis(Date.parse('2026-12-01T00:00:00Z'))
const PEOPLE = [SAM, OLD, TAKEN, NOT_HIS, UNKNOWN, LEE, LEE_OLD, ROW]
const FORMER = [OLD, TAKEN, NOT_HIS, UNKNOWN]
const ON = { privatePay: true, enforcedReads: true, operativeOwnLeave: true }

let env: RulesTestEnvironment

async function seed(app: Record<string, unknown> = ON) {
  await env.clearFirestore()
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore()
    const user = (id: string, email: string, organizationId: string, more: Record<string, unknown> = {}) =>
      setDoc(doc(d, 'users', id), { email, organizationId, passwordSet: true, isActive: true, role: 'operative', operativeMode: true, ...more })
    await setDoc(doc(d, 'platformConfig', 'app'), app)
    await user(SAM, EMAIL, HOME, { formerUserIds: FORMER, assignedManagerUserIds: [LIN] })
    await user(TAKEN, 'ofl-kit@test.com', HOME, { assignedManagerUserIds: [LIN] })
    await user(LIN, 'ofl-lin@test.com', HOME, { role: 'manager', operativeMode: false, manager: true })
    await user(LEE, 'ofl-lee@test.com', HOME, { formerUserIds: [LEE_OLD] })
    await user(OUT, 'ofl-out@test.com', 'ofl-third', { formerUserIds: [OLD] })
    await user(MO, 'ofl-mo@test.com', HOME, { role: 'manager', operativeMode: false, manager: true })
    for (const org of [HOME, AWAY]) {
      await setDoc(doc(d, 'organizations', org), {
        name: org, creatorUserId: `${org}-boss`,
        members: { [`${org}-boss`]: 'admin', [SAM]: 'operative', [TAKEN]: 'operative', [LEE]: 'operative', [LIN]: 'manager', ...(org === HOME ? { [MO]: 'manager' } : {}) },
      })
      for (const person of [SAM, TAKEN]) await setDoc(doc(d, 'organizations', org, 'memberLineManagers', person), { assignedManagerUserIds: [LIN] })
      await setDoc(doc(d, 'organizations', org, 'operatives', ROW), { firstName: 'Sam', lastName: 'M', email: EMAIL, isActive: true })
      for (const person of PEOPLE) {
        await setDoc(doc(d, 'organizations', org, 'settings', `timesheet_${person}_2026-12-07`), { userId: person, weekStart: DAY, weekStartKey: '2026-12-07' })
        await setDoc(doc(d, 'organizations', org, 'bookings', `L-${person}`), { operativeId: person, projectId: 'P', date: DAY, status: 'Confirmed' })
        await setDoc(doc(d, 'organizations', org, 'managerSiteBookings', `M-${person}`), { userId: person, date: DAY, locationType: 'office', status: 'Confirmed' })
        await setDoc(doc(d, 'organizations', org, 'holidayBookings', `H-${person}`), { userId: person, startDate: DAY, endDate: DAY, status: 'approved' })
      }
      // Stored without a name: whose it is, is not known.
      await setDoc(doc(d, 'organizations', org, 'settings', `timesheet_${OLD}_2026-11-30`), { weekStart: DAY, weekStartKey: '2026-11-30' })
      // Another person's sheet whose id names Sam's old login.
      await setDoc(doc(d, 'organizations', org, 'settings', `timesheet_${OLD}_2026-11-23`), { userId: LEE, weekStart: DAY, weekStartKey: '2026-11-23' })
    }
    await setDoc(doc(d, 'organizations', 'ofl-third'), { name: 'Third', creatorUserId: 'ofl-third-boss', members: { [OUT]: 'operative', 'ofl-third-boss': 'admin' } })
    // What Away holds: who it invited, to which address (a membership's invitation id is only ever the accepted one).
    for (const [person, email] of [[SAM, 'OFL-Sam@test.com'], [OLD, EMAIL], [TAKEN, 'ofl-kit@test.com'], [NOT_HIS, 'ofl-vic@test.com'], [LEE, 'ofl-lee@test.com'], [LEE_OLD, 'ofl-lee@test.com']]) {
      await setDoc(doc(d, 'invitations', `INV-${person}`), { email, organizationId: AWAY, isUsed: true, role: 'operative', invitedBy: `${AWAY}-boss` })
      await setDoc(doc(d, 'users', person, 'orgMemberships', AWAY), { organizationId: AWAY, role: 'operative', status: 'active', invitationId: `INV-${person}` })
    }
  })
}

const as = async (uid: string, email = `${uid}@test.com`): Promise<Firestore> =>
  (await claimsContext(env, uid, { email })).firestore() as unknown as Firestore
const sam = () => as(SAM, EMAIL)
const lee = () => as(LEE, 'ofl-lee@test.com')
const sheets = async (d: Firestore, ids: string[], org = HOME) =>
  (await getDocs(query(collection(d, 'organizations', org, 'settings'), where('userId', 'in', ids)))).docs.map((row) => row.id).sort()
/** A refused timesheet query ends at the 1,000-expression limit, before 1.194.0 too; the same sheet by id is refused by the rule. */
const sheetsRefused = (d: Firestore, ids: string[], org = HOME) => assertAnyDeny(sheets(d, ids, org))
const sheet = (d: Firestore, id: string, org = HOME) => getDoc(doc(d, 'organizations', org, 'settings', id))
const bookings = async (d: Firestore, ids: string[], org = AWAY) =>
  (await getDocs(query(collection(d, 'organizations', org, 'bookings'), where('operativeId', 'in', ids), where('date', '>=', SINCE)))).docs.map((row) => row.id).sort()
const allowed = async (pr: Promise<unknown>) => (await assertSucceedsWithinBudget(pr)) as string[]
const change = (run: (d: Firestore) => Promise<unknown>) => env.withSecurityRulesDisabled(async (ctx) => void (await run(ctx.firestore() as unknown as Firestore)))
const tid = (person: string) => `timesheet_${person}_2026-12-07`

test.before(async () => {
  // The website's own Firebase app must be the first one (`lib/firebase/config.ts` takes the first there is).
  process.env.NEXT_PUBLIC_FIREBASE_API_KEY = 'emulator-only-key'
  process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID = PROJECT
  await import('../lib/firebase/config.ts')
  env = await initializeTestEnvironment({ projectId: PROJECT, firestore: { rules, host: '127.0.0.1', port: PORT } })
})
test.after(async () => {
  await env?.cleanup()
})

for (const [label, app] of [
  ['private pay on', ON],
  ['private pay on for this company', { privatePayOrganizationIds: [HOME, AWAY], enforcedReadsOrganizationIds: [HOME, AWAY] }],
  ['private pay off', { enforcedReads: true }],
] as const) {
  test(`${label}: point 23 — his own timesheets under his login from before`, async () => {
    await seed(app)
    const d = await sam()
    assert.deepEqual(await allowed(sheets(d, [OLD])), [tid(OLD)])
    assert.deepEqual(await allowed(sheets(d, [SAM])), [tid(SAM)])
    assert.equal(((await assertSucceedsWithinBudget(sheet(d, tid(OLD)))) as Awaited<ReturnType<typeof sheet>>).exists(), true)
    // A period he has no sheet for is "none", not a refusal (the page tries several ids), its new versions too.
    for (const id of [`timesheet_${OLD}_2026-10-05`, `timesheet_${OLD}_2026-10-05_rev1`])
      assert.equal(((await assertSucceedsWithinBudget(sheet(d, id))) as Awaited<ReturnType<typeof sheet>>).exists(), false)
  })
}

test('point 23: nobody else’s, whoever asks', async () => {
  await seed()
  const d = await sam()
  for (const person of [TAKEN, LEE, LEE_OLD]) {
    await sheetsRefused(d, [person])
    await assertLogicalDeny(sheet(d, tid(person)))
  }
  await assertLogicalDeny(sheet(d, `timesheet_${TAKEN}_2026-10-05`))
  await sheetsRefused(d, [OLD, LEE])
  // His old login in the id does not make a colleague's sheet his; one stored without a name stays with the company.
  await assertLogicalDeny(sheet(d, `timesheet_${OLD}_2026-11-23`))
  await assertLogicalDeny(sheet(d, `timesheet_${OLD}_2026-11-30`))
  await assertAnyDeny(getDocs(collection(d, 'organizations', HOME, 'settings')))
  for (const other of [await lee(), await as(OUT), env.unauthenticatedContext().firestore() as unknown as Firestore]) {
    await sheetsRefused(other, [OLD])
    await assertLogicalDeny(sheet(other, tid(OLD)))
  }
  assert.deepEqual(await allowed(sheets(await lee(), [LEE_OLD])), [tid(LEE_OLD)])
  assert.deepEqual(await allowed(sheets(await as(`${HOME}-boss`), [OLD])), [`timesheet_${OLD}_2026-12-07`])
})

test('reading only: bookings are not written, and he cannot write any of the facts it rests on', async () => {
  await seed()
  const d = await sam()
  for (const field of ['formerUserIds', 'sameEmailUserIds']) await assertLogicalDeny(updateDoc(doc(d, 'users', SAM), { [field]: [...FORMER, LEE_OLD] }))
  await assertLogicalDeny(updateDoc(doc(d, 'organizations', AWAY, 'bookings', `L-${OLD}`), { projectId: 'Q' }))
  await assertLogicalDeny(deleteDoc(doc(d, 'organizations', AWAY, 'bookings', `L-${OLD}`)))
  await assertLogicalDeny(setDoc(doc(d, 'organizations', AWAY, 'bookings', 'L-NEW'), { operativeId: OLD, projectId: 'P', date: DAY, status: 'Confirmed' }))
  // Nor what the other company holds about it.
  await assertLogicalDeny(setDoc(doc(d, 'users', UNKNOWN, 'orgMemberships', AWAY), { organizationId: AWAY, role: 'operative', invitationId: `INV-${SAM}` }))
  await assertLogicalDeny(updateDoc(doc(d, 'users', SAM, 'orgMemberships', AWAY), { invitationId: `INV-${NOT_HIS}` }))
  await assertLogicalDeny(updateDoc(doc(d, 'invitations', `INV-${SAM}`), { email: 'ofl-vic@test.com' }))
  await assertLogicalDeny(updateDoc(doc(d, 'invitations', `INV-${NOT_HIS}`), { email: EMAIL }))
  for (const id of [UNKNOWN, OLD]) await assertLogicalDeny(setDoc(doc(d, 'users', id), { email: EMAIL, organizationId: AWAY }))
  // What the other company holds may be read by its admins, never changed by a colleague either.
  await assertLogicalDeny(updateDoc(doc(await lee(), 'users', SAM, 'orgMemberships', AWAY), { invitationId: `INV-${LEE}` }))
})

test('point 93: in another company, his own bookings and timesheets under his login from before', async () => {
  await seed()
  const d = await sam()
  assert.deepEqual(await allowed(bookings(d, [OLD])), [`L-${OLD}`])
  assert.deepEqual(await allowed(bookings(d, [SAM, ROW])), [`L-${SAM}`, `L-${ROW}`].sort())
  assert.deepEqual(await allowed(sheets(d, [OLD], AWAY)), [tid(OLD)])
  await allowed(sheet(d, tid(OLD), AWAY))
  await allowed(sheet(d, `timesheet_${OLD}_2026-10-05`, AWAY))
  assert.deepEqual(await allowed(bookings(await lee(), [LEE_OLD])), [`L-${LEE_OLD}`])
})

test('point 93: nobody else’s, whoever asks', async () => {
  await seed()
  const d = await sam()
  // Somebody goes by it since; Away invited it to another address; Away holds nothing about it; a colleague's.
  for (const person of [TAKEN, NOT_HIS, UNKNOWN, LEE, LEE_OLD]) {
    await assertLogicalDeny(bookings(d, [person]))
    await assertLogicalDeny(getDoc(doc(d, 'organizations', AWAY, 'bookings', `L-${person}`)))
    await sheetsRefused(d, [person], AWAY)
    await assertLogicalDeny(sheet(d, tid(person), AWAY))
  }
  await assertLogicalDeny(getDocs(collection(d, 'organizations', AWAY, 'bookings')))
  for (const other of [await lee(), await as(OUT), env.unauthenticatedContext().firestore() as unknown as Firestore]) {
    await assertLogicalDeny(bookings(other, [OLD]))
    await sheetsRefused(other, [OLD], AWAY)
  }
  // Leave and days as a manager there are as before.
  await assertLogicalDeny(getDocs(query(collection(d, 'organizations', AWAY, 'managerSiteBookings'), where('userId', 'in', [OLD]))))
  await assertLogicalDeny(getDocs(query(collection(d, 'organizations', AWAY, 'holidayBookings'), where('userId', 'in', [OLD]))))
})

test('point 93: the other company’s own record decides', async () => {
  await seed()
  const d = await sam()
  const refused = async (run: (admin: Firestore) => Promise<unknown>) => {
    await seed()
    await change(run)
    await assertLogicalDeny(bookings(d, [OLD]))
    await sheetsRefused(d, [OLD], AWAY)
    await assertLogicalDeny(sheet(d, tid(OLD), AWAY))
    // His present login is read as before.
    assert.deepEqual(await allowed(bookings(d, [SAM])), [`L-${SAM}`])
  }
  await refused((a) => updateDoc(doc(a, 'invitations', `INV-${OLD}`), { organizationId: HOME }))
  await refused((a) => updateDoc(doc(a, 'invitations', `INV-${SAM}`), { organizationId: HOME }))
  await refused((a) => updateDoc(doc(a, 'invitations', `INV-${SAM}`), { email: 'ofl-vic@test.com' }))
  await refused((a) => deleteDoc(doc(a, 'invitations', `INV-${OLD}`)))
  await refused((a) => deleteDoc(doc(a, 'users', OLD, 'orgMemberships', AWAY)))
  await refused((a) => deleteDoc(doc(a, 'users', SAM, 'orgMemberships', AWAY)))
  await refused((a) => updateDoc(doc(a, 'users', SAM), { formerUserIds: [TAKEN] }))
  await refused((a) => setDoc(doc(a, 'users', OLD), { email: 'ofl-new@test.com', organizationId: HOME, passwordSet: false }))
})

// ---- As before (1.190.0, 24832c33): what was readable stays readable, whatever is stored. The same tests pass on those rules,
// where a refusal of a sheet without a usable `userId` could already end at the expression limit: any refusal counts there. ----

/** `userId` as old or odd sheets carry it; no key at all in the first. */
const STORED: [string, Record<string, unknown>][] = [
  ['nokey', {}], ['null', { userId: null }], ['number', { userId: 7 }], ['list', { userId: ['x'] }], ['map', { userId: { id: 'x' } }],
  ['empty', { userId: '' }], ['slash', { userId: 'a/b' }], ['dots', { userId: '..' }], ['reserved', { userId: '__x__' }],
]
/** Document ids that name nobody (or, the last two, no period), stored without `userId`. */
const ODD_IDS = ['timesheet_rev1', 'timesheet_', 'timesheet__', 'timesheet__rev1', 'timesheet_rev1_rev2', `timesheet_${OLD}`, `timesheet_${OLD}_rev1`]
const admin = (org = HOME) => as(`${org}-boss`)
const has = async (pr: ReturnType<typeof sheet>) => ((await assertSucceedsWithinBudget(pr)) as Awaited<ReturnType<typeof sheet>>).exists()
const seedOdd = (org: string) =>
  change(async (a) => {
    for (const person of [SAM, OLD, LEE]) for (const [name, data] of STORED) await setDoc(doc(a, 'organizations', org, 'settings', `timesheet_${person}_${name}`), { ...data, weekStart: DAY })
    for (const id of ODD_IDS) await setDoc(doc(a, 'organizations', org, 'settings', id), { weekStart: DAY })
  })

for (const org of [HOME, AWAY]) {
  test(`as before, private pay on (${org}): sheets without a usable person's id, and odd document ids`, async () => {
    await seed()
    await seedOdd(org)
    const [boss, line, d, colleague] = [await admin(org), await as(LIN), await sam(), await lee()]
    const mo = org === HOME ? await as(MO) : null
    for (const [name] of STORED) {
      for (const person of [SAM, OLD, LEE]) assert.equal(await has(sheet(boss, `timesheet_${person}_${name}`, org)), true, name)
      // His own document id is enough for him, and only for him.
      assert.equal(await has(sheet(d, `timesheet_${SAM}_${name}`, org)), true, name)
      assert.equal(await has(sheet(colleague, `timesheet_${LEE}_${name}`, org)), true, name)
      for (const [who, person] of [[d, LEE], [d, OLD], [colleague, SAM], [colleague, OLD], [line, SAM], [line, OLD], [mo, SAM], [mo, OLD]] as const)
        if (who) await assertAnyDeny(sheet(who, `timesheet_${person}_${name}`, org))
    }
    for (const id of ODD_IDS) {
      assert.equal(await has(sheet(boss, id, org)), true, id)
      assert.equal(await has(sheet(boss, `${id}_none`, org)), false, id)
      for (const who of [d, colleague, line]) await assertAnyDeny(sheet(who, id, org))
    }
    assert.equal(await has(sheet(boss, 'timesheet_rev9', org)), false)
    for (const who of [d, line, ...(mo ? [mo] : [])]) await assertLogicalDeny(sheet(who, 'timesheet_rev9', org))
    // The line manager's own people, and the period without a sheet.
    for (const person of [SAM, TAKEN]) {
      assert.equal(await has(sheet(line, tid(person), org)), true)
      assert.equal(await has(sheet(line, `timesheet_${person}_2026-10-05`, org)), false)
    }
  })

  test(`as before, private pay off (${org}): everybody in the company reads every sheet`, async () => {
    await seed({ enforcedReads: true })
    await seedOdd(org)
    for (const who of [await admin(org), await as(LIN), await sam(), await lee()]) {
      for (const [name] of STORED) for (const person of [SAM, OLD, LEE]) assert.equal(await has(sheet(who, `timesheet_${person}_${name}`, org)), true, name)
      for (const id of ODD_IDS) assert.equal(await has(sheet(who, id, org)), true, id)
      for (const id of ['timesheet_rev9', 'timesheet__none', `timesheet_${UNKNOWN}_none`]) assert.equal(await has(sheet(who, id, org)), false, id)
      // Each login on his list, whatever the other company holds or does not hold about it.
      for (const person of PEOPLE) assert.equal(await has(sheet(who, tid(person), org)), true, person)
    }
  })
}

test('point 93: odd or missing parts of the other company’s record are "no", never an error for anybody', async () => {
  const membership = (more: Record<string, unknown>) => (a: Firestore) => setDoc(doc(a, 'users', OLD, 'orgMemberships', AWAY), { organizationId: AWAY, role: 'operative', status: 'active', ...more })
  const invitation = (more: Record<string, unknown>) => (a: Firestore) => setDoc(doc(a, 'invitations', `INV-${OLD}`), { isUsed: true, role: 'operative', ...more })
  for (const app of [ON, { enforcedReads: true }]) {
    for (const run of [
      membership({}), membership({ invitationId: null }), membership({ invitationId: 7 }), membership({ invitationId: '' }), membership({ invitationId: 'a/b' }), membership({ invitationId: ['x'] }),
      invitation({ organizationId: AWAY }), invitation({ organizationId: AWAY, email: 7 }), invitation({ organizationId: AWAY, email: null }), invitation({ email: EMAIL }), invitation({ organizationId: 7, email: EMAIL }),
    ]) {
      await seed(app)
      await change(run)
      const [d, boss] = [await sam(), await admin(AWAY)]
      assert.equal(await has(sheet(boss, tid(OLD), AWAY)), true)
      if (app === ON) await assertLogicalDeny(sheet(d, tid(OLD), AWAY))
      else assert.equal(await has(sheet(d, tid(OLD), AWAY)), true)
      await assertLogicalDeny(bookings(d, [OLD]))
      assert.deepEqual(await allowed(bookings(d, [SAM])), [`L-${SAM}`])
    }
  }
})

test('point 93: a row there under the old login with another address, or none, takes nothing away', async () => {
  for (const row of [{ email: 'ofl-vic@test.com' }, { firstName: 'Sam' }]) {
    await seed()
    await change((a) => setDoc(doc(a, 'organizations', AWAY, 'operatives', OLD), row))
    const d = await sam()
    assert.equal(await has(sheet(d, tid(OLD), AWAY)), true)
    assert.deepEqual(await allowed(sheets(d, [OLD], AWAY)), [tid(OLD)])
    assert.deepEqual(await allowed(bookings(d, [OLD])), [`L-${OLD}`])
  }
})

test('as before: a list of former logins of another type, or with odd entries, takes nothing away and gives nothing', async () => {
  for (const app of [ON, { enforcedReads: true }]) {
    await seed(app)
    await seedOdd(HOME)
    for (const formerUserIds of [null, 7, 'ofl-sam-old', { [OLD]: true }, [], ['', 'a/b', '..', '__x__', null, 7, { id: 'x' }]]) {
      await change(async (a) => {
        for (const id of [SAM, LIN]) await updateDoc(doc(a, 'users', id), { formerUserIds })
        await setDoc(doc(a, 'users', `${HOME}-boss`), { email: 'ofl-boss@test.com', organizationId: HOME, role: 'admin', adminAccess: true, passwordSet: true, isActive: true, formerUserIds })
        for (const [name, operativeId] of [['null', null], ['number', 7], ['empty', '']] as const) await setDoc(doc(a, 'organizations', HOME, 'bookings', `odd-${name}`), { operativeId, projectId: 'P', date: DAY })
      })
      const [boss, line, d] = [await as(`${HOME}-boss`, 'ofl-boss@test.com'), await as(LIN), await sam()]
      for (const id of [tid(SAM), tid(OLD), tid(LEE), `timesheet_${OLD}_nokey`, 'timesheet_rev1']) assert.equal(await has(sheet(boss, id)), true, id)
      for (const id of [tid(SAM), tid(TAKEN)]) assert.equal(await has(sheet(line, id)), true, id)
      for (const id of [tid(SAM), `timesheet_${SAM}_nokey`, `timesheet_${SAM}_number`]) assert.equal(await has(sheet(d, id)), true, id)
      assert.deepEqual(await allowed(sheets(d, [SAM])), [tid(SAM)])
      if (app !== ON) continue
      for (const id of [tid(OLD), ...['empty', 'slash', 'dots', 'reserved', 'null', 'number'].map((name) => `timesheet_${LEE}_${name}`)]) await assertLogicalDeny(sheet(d, id))
      for (const id of ['odd-null', 'odd-number', 'odd-empty']) await assertLogicalDeny(getDoc(doc(d, 'organizations', HOME, 'bookings', id)))
    }
  }
})

test('as before: a person row in the other company with his address, beside invitations to two addresses', async () => {
  await seed()
  await change((a) => setDoc(doc(a, 'organizations', AWAY, 'operatives', NOT_HIS), { email: EMAIL }))
  const d = await sam()
  assert.equal(await has(sheet(d, tid(NOT_HIS), AWAY)), true)
  assert.equal(await has(sheet(d, `timesheet_${NOT_HIS}_2026-10-05`, AWAY)), false)
})

test('as before: somebody who once had a colleague’s present login on their list still reviews that colleague', async () => {
  await seed()
  await change((a) => updateDoc(doc(a, 'users', LIN), { formerUserIds: [TAKEN, OLD] }))
  const line = await as(LIN)
  assert.equal(await has(sheet(line, `timesheet_${TAKEN}_2026-10-05`)), false)
  assert.equal(await has(sheet(line, tid(SAM))), true)
})

test('with the switches off every member reads as before', async () => {
  await seed({})
  const d = await sam()
  assert.equal((await allowed(getDocs(collection(d, 'organizations', AWAY, 'bookings')).then((snap) => snap.docs.map((row) => row.id)))).length, PEOPLE.length)
  await allowed(sheet(d, tid(LEE), AWAY))
})

test('the queries the apps run: one login from before each, and a refused one costs nothing else', async () => {
  await seed()
  const account = { id: SAM, email: EMAIL, formerIds: FORMER, homeOrganizationId: HOME }
  const viewer = { role: { isOperativeMode: true }, uid: SAM, ids: [SAM, ...FORMER], email: EMAIL } as never
  const rows = [{ id: ROW, email: EMAIL }]
  const d = await sam()
  const read = async (org: string) => {
    const options = { organizationId: org, ownReadsOnly: true }
    const plan = bookingQueryPlan(viewer, [], { ownBookingIds: ownReadIdsForAccount(account, rows, options), formerLoginIds: formerLoginReadIds(account, rows, options), enforced: true })
    const out: string[] = []
    const refused: string[] = []
    for (const q of plan.queries) {
      assert.equal(q.kind, 'own')
      const part = q as { values: string[]; mayBeRefused?: boolean }
      if (part.mayBeRefused && part.values[0] !== OLD) refused.push(...((await assertLogicalDeny(bookings(d, part.values, org))) ? part.values : []))
      else out.push(...(await allowed(bookings(d, part.values, org))))
    }
    return { out: out.sort(), refused: refused.sort() }
  }
  assert.deepEqual(await read(AWAY), { out: [`L-${SAM}`, `L-${ROW}`, `L-${OLD}`].sort(), refused: [TAKEN, NOT_HIS, UNKNOWN].sort() })
})

// The website's own listeners (`subscribeOrgPlan`). A refused login from before (also: the website is live before the
// rules are published) is no rows and complete, so his other bookings show and the timesheet can still be signed.
test('the website: his bookings under a login from before load, and refused ones hold nothing up', async () => {
  await seed()
  const { db } = await import('../lib/firebase/config.ts')
  const { subscribeOrgPlan, unsubscribeOrgPlan } = await import('../lib/firebase/subscribeOrgPlan.ts')
  const { bookingPlanInputs, bookingPlanParts, setBookingPlanInputs, webJobAccessViewer } = await import('../lib/access/readPlan.ts')
  const { setSecuritySwitchConfigForTests } = await import('../lib/access/securitySwitches.ts')
  const token = { sub: SAM, user_id: SAM, email: EMAIL, ...(await authClaimsFromEmulator(env, SAM)) } as Record<string, unknown>
  connectFirestoreEmulator(db, '127.0.0.1', PORT, { mockUserToken: token as never })
  const user = { id: SAM, email: EMAIL, organizationId: AWAY, homeOrganizationId: HOME, formerUserIds: FORMER, permissions: { operativeMode: true }, role: 'operative' } as never
  const listen = async () => {
    const errors: string[] = []
    let last = { ids: [] as string[], complete: false }
    const inputs = bookingPlanInputs()
    const parts = bookingPlanParts(webJobAccessViewer(user), 'bookings', [], inputs.ownBookingIds, [where('date', '>=', SINCE)], 'since', null, inputs.formerLoginIds)!
    await subscribeOrgPlan('bookings', AWAY, 'bookings', parts, (docs, meta) => { last = { ids: docs.map((row) => row.id).sort(), complete: meta?.authoritative === true } }, (error) => { errors.push(error.code) })
    for (let i = 0; i < 50 && !last.complete && !errors.length; i += 1) await new Promise((resolve) => setTimeout(resolve, 100))
    unsubscribeOrgPlan('bookings')
    return { ...last, errors }
  }
  try {
    setSecuritySwitchConfigForTests(ON)
    setBookingPlanInputs([], user, [{ id: ROW, email: EMAIL }])
    assert.deepEqual(await listen(), { ids: [`L-${SAM}`, `L-${ROW}`, `L-${OLD}`].sort(), complete: true, errors: [] })
    await change((a) => deleteDoc(doc(a, 'users', OLD, 'orgMemberships', AWAY)))
    assert.deepEqual(await listen(), { ids: [`L-${SAM}`, `L-${ROW}`].sort(), complete: true, errors: [] })
  } finally {
    setSecuritySwitchConfigForTests(null)
    setBookingPlanInputs([], null, [])
    // Let the closed listeners finish, then take the client offline (an open one keeps the test process alive).
    await new Promise((resolve) => setTimeout(resolve, 500))
    await disableNetwork(db)
  }
})

/**
 * P727: an operative whose home company is A also works in B and has a login from before. The rules take a former login
 * in the home company only, and one id they refuse refuses the whole query. Each app asks for `ownReadIdsForAccount`,
 * so in B they read what is theirs, at home nothing changes, and with the switches off every id is asked for.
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
import { collection, doc, getDocs, or, query, setDoc, Timestamp, where } from 'firebase/firestore'
import { bookingIdsForAccount, bookingQueryPlan, leaveQueryPlan, ownReadIdsForAccount } from '../lib/canonical/index.ts'
import { claimsContext } from './authClaimsContext.ts'
import { assertLogicalDeny, assertSucceedsWithinBudget } from './rulesAssert.ts'

const rules = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'firestore.rules'), 'utf8')
const HOME = 'orc-home'
const AWAY = 'orc-away'
const JO = 'orc-jo'
const EMAIL = 'orc-jo@test.com'
/** Her login before, and a no-login record of hers that is also a row on her email in both companies. */
const OLD = 'orc-jo-old'
const GHOST = 'orc-jo-ghost'
const ROW = 'orc-jo-row'
const ROWS = [{ id: ROW, email: 'Orc-Jo@Test.com' }, { id: GHOST, email: EMAIL }]
const ACCOUNT = { id: JO, email: EMAIL, formerIds: [OLD, GHOST], homeOrganizationId: HOME }
const VIEWER = { uid: JO, ids: [JO, OLD, GHOST], email: EMAIL, role: { isOperativeMode: true } } as never
const DAY = Timestamp.fromMillis(Date.parse('2026-12-01T00:00:00Z'))

let env: RulesTestEnvironment

async function seed(app: Record<string, unknown>) {
  await env.clearFirestore()
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore()
    await setDoc(doc(d, 'platformConfig', 'app'), app)
    await setDoc(doc(d, 'users', JO), {
      email: EMAIL, organizationId: HOME, passwordSet: true, isActive: true, role: 'operative', operativeMode: true, formerUserIds: [OLD, GHOST],
    })
    await setDoc(doc(d, 'users', JO, 'orgMemberships', AWAY), { organizationId: AWAY, role: 'operative', operativeMode: true })
    for (const org of [HOME, AWAY]) {
      await setDoc(doc(d, 'organizations', org), { name: org, creatorUserId: `${org}-boss`, members: { [`${org}-boss`]: 'admin', [JO]: 'operative' } })
      for (const row of ROWS) await setDoc(doc(d, 'organizations', org, 'operatives', row.id), { firstName: 'Jo', lastName: 'Orc', email: row.email, isActive: true })
      for (const [id, person] of [['UID', JO], ['OLD', OLD], ['GHOST', GHOST], ['ROW', ROW], ['OTHER', 'orc-al']]) {
        await setDoc(doc(d, 'organizations', org, 'bookings', id), { operativeId: person, projectId: 'P', date: DAY, status: 'Confirmed' })
        await setDoc(doc(d, 'organizations', org, 'holidayBookings', id), { userId: person, startDate: DAY, endDate: DAY, status: 'approved' })
      }
    }
  })
}

async function read(org: string, kind: 'bookings' | 'leave', ids: string[], on: boolean): Promise<Promise<string[]>[]> {
  const d = (await claimsContext(env, JO, { email: EMAIL })).firestore()
  const list = async (q: Parameters<typeof getDocs>[0]) => (await getDocs(q)).docs.map((row) => row.id)
  if (kind === 'bookings') {
    const col = collection(d, 'organizations', org, 'bookings')
    return bookingQueryPlan(VIEWER, [], { ownBookingIds: ids, enforced: on }).queries.map((q) => {
      assert.equal(q.kind, 'own')
      return list(query(col, where('operativeId', 'in', (q as { values: string[] }).values)))
    })
  }
  const col = collection(d, 'organizations', org, 'holidayBookings')
  return leaveQueryPlan(VIEWER, { ownIds: ids, email: EMAIL, operativeOwnLeave: on }).queries.map((q) =>
    list(q.kind === 'all' ? col : query(col, or(where('userId', 'in', q.anyOf[0].values), where('operativeId', 'in', q.anyOf[1].values))))
  )
}

async function rows(reads: Promise<string[]>[]): Promise<string[]> {
  const out = (await assertSucceedsWithinBudget(Promise.all(reads))) as string[][]
  return [...new Set(out.flat())].sort()
}

test.before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-project-planner-own-reads-away',
    firestore: { rules, host: '127.0.0.1', port: Number(process.env.RULES_PORT || process.env.FIRESTORE_EMULATOR_PORT || 8080) },
  })
})
test.after(async () => {
  await env?.cleanup()
})

const ALL_IDS = bookingIdsForAccount(ACCOUNT, ROWS)
const askedIn = (org: string, on: boolean) => ownReadIdsForAccount(ACCOUNT, ROWS, { organizationId: org, ownReadsOnly: on })

for (const [label, app] of [
  ['the switches on for everyone', { enforcedReads: true, operativeOwnLeave: true }],
  ['the switches on for this company only', { enforcedReadsOrganizationIds: [HOME, AWAY], operativeOwnLeaveOrganizationIds: [HOME, AWAY] }],
] as const)
  for (const kind of ['bookings', 'leave'] as const)
    test(`${label}: ${kind} in the other company and at home`, async () => {
      await seed(app)
      // Before: every id asked for in the other company, and the whole read refused.
      for (const refused of await read(AWAY, kind, ALL_IDS, true)) await assertLogicalDeny(refused)
      assert.deepEqual(askedIn(AWAY, true), [JO, ROW, GHOST])
      // The row under the login from before is the one the rules refuse; the ghost id is her row there, so it stays.
      assert.deepEqual(await rows(await read(AWAY, kind, askedIn(AWAY, true), true)), ['GHOST', 'ROW', 'UID'])
      await assertLogicalDeny(Promise.all(await read(AWAY, kind, [OLD], true)))
      // At home every id is asked for, as before.
      assert.deepEqual(askedIn(HOME, true), ALL_IDS)
      assert.deepEqual(await rows(await read(HOME, kind, askedIn(HOME, true), true)), ['GHOST', 'OLD', 'ROW', 'UID'])
    })

test('the switches off: every id is asked for in both companies, as before', async () => {
  await seed({ enforcedReads: false, operativeOwnLeave: false })
  for (const org of [HOME, AWAY]) {
    assert.deepEqual(askedIn(org, false), ALL_IDS)
    assert.deepEqual(await rows(await read(org, 'bookings', askedIn(org, false), false)), ['GHOST', 'OLD', 'ROW', 'UID'])
    assert.deepEqual(await rows(await read(org, 'leave', askedIn(org, false), false)), ['GHOST', 'OLD', 'OTHER', 'ROW', 'UID'])
  }
})

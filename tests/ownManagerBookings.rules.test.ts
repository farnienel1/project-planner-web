/**
 * Rulebook 1.180.0 (fault 94, owner 24 Dec): with `enforcedReads` on, somebody at operative level reads their OWN manager
 * site bookings (days booked while they were a manager), under their account or an id they had before. Everything else
 * here is refused, as before. Emulator only (own project id).
 *
 *   npm run test:rules
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { collection, connectFirestoreEmulator, deleteDoc, disableNetwork, doc, getDoc, getDocs, query, setDoc, Timestamp, updateDoc, where, type Firestore } from 'firebase/firestore'
import { bookingQueryPlan, ownReadIdsForAccount } from '../lib/canonical/index.ts'
import { authClaimsFromEmulator, claimsContext } from './authClaimsContext.ts'
import { assertLogicalDeny, assertSucceedsWithinBudget } from './rulesAssert.ts'

const rules = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'firestore.rules'), 'utf8')
const ORG = 'omb-a'
const OTHER_ORG = 'omb-b'
const SAM = 'omb-sam'
const EMAIL = 'omb-sam@test.com'
/** Sam's invite record from before, on his `formerUserIds` (only admins write it). */
const SAM_OLD = 'omb-sam-old'
/** His Operatives row. */
const ROW = 'omb-sam-row'
const VIC = 'omb-vic'
const LEE = 'omb-lee'
const GONE = 'omb-gone'
const OUT = 'omb-out'
const MO = 'omb-mo'
const DAY = Timestamp.fromMillis(Date.parse('2026-12-21T00:00:00Z'))
const SINCE = Timestamp.fromMillis(Date.parse('2026-12-01T00:00:00Z'))
const PEOPLE = [SAM, SAM_OLD, ROW, VIC, LEE, GONE, OUT, MO]

let env: RulesTestEnvironment

async function seed(app: Record<string, unknown>) {
  await env.clearFirestore()
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore()
    const user = (id: string, email: string, organizationId: string, more: Record<string, unknown> = {}) =>
      setDoc(doc(d, 'users', id), { email, organizationId, passwordSet: true, isActive: true, role: 'operative', operativeMode: true, ...more })
    await setDoc(doc(d, 'platformConfig', 'app'), app)
    await user(SAM, EMAIL, ORG, { formerUserIds: [SAM_OLD] })
    await user(SAM_OLD, '', ORG, { passwordSet: false, isActive: false })
    await user(VIC, 'omb-vic@test.com', ORG)
    await user(LEE, 'omb-lee@test.com', ORG)
    await user(GONE, 'omb-gone@test.com', ORG, { isActive: false })
    await user(OUT, 'omb-out@test.com', OTHER_ORG)
    await user(MO, 'omb-mo@test.com', ORG, { role: 'manager', operativeMode: false, manager: true })
    await setDoc(doc(d, 'organizations', ORG), {
      name: ORG, creatorUserId: 'omb-boss', members: { 'omb-boss': 'admin', [SAM]: 'operative', [VIC]: 'operative', [LEE]: 'operative', [GONE]: 'operative', [MO]: 'manager' },
    })
    await setDoc(doc(d, 'organizations', OTHER_ORG), { name: OTHER_ORG, creatorUserId: 'omb-boss-b', members: { 'omb-boss-b': 'admin', [OUT]: 'operative' } })
    const row = (id: string, email: string) => setDoc(doc(d, 'organizations', ORG, 'operatives', id), { firstName: 'S', lastName: 'M', email, isActive: true })
    await row(ROW, EMAIL)
    // Manager bookings are never answered through an Operatives row: this one is under Vic's id.
    await row(VIC, EMAIL)
    for (const person of PEOPLE) {
      await setDoc(doc(d, 'organizations', ORG, 'managerSiteBookings', `M-${person}`), { userId: person, date: DAY, locationType: 'office', status: 'Confirmed' })
      // Vic's labour booking is filed under a row of his own.
      await setDoc(doc(d, 'organizations', ORG, 'bookings', `L-${person}`), { operativeId: person === VIC ? 'omb-vic-row' : person, projectId: 'P', date: DAY, status: 'Confirmed' })
      await setDoc(doc(d, 'organizations', ORG, 'subcontractorBookings', `S-${person}`), { userId: person, operativeId: person, projectId: 'P', date: DAY })
      await setDoc(doc(d, 'organizations', ORG, 'holidayBookings', `H-${person}`), { userId: person, startDate: DAY, endDate: DAY, status: 'approved' })
    }
    // The same id in another letter case is another id to the server.
    await setDoc(doc(d, 'organizations', ORG, 'managerSiteBookings', 'M-CASE'), { userId: SAM.toUpperCase(), date: DAY, locationType: 'office' })
  })
}

type Kind = 'bookings' | 'managerSiteBookings' | 'subcontractorBookings' | 'holidayBookings'
const as = async (uid: string, email = `${uid}@test.com`): Promise<Firestore> =>
  (await claimsContext(env, uid, { email })).firestore() as unknown as Firestore
const sam = () => as(SAM, EMAIL)
const ask = async (d: Firestore, kind: Kind, ids: string[], org = ORG): Promise<string[]> => {
  const field = kind === 'bookings' ? 'operativeId' : 'userId'
  const bound = kind === 'holidayBookings' ? [] : [where('date', '>=', SINCE)]
  return (await getDocs(query(collection(d, 'organizations', org, kind), where(field, 'in', ids), ...bound))).docs.map((row) => row.id).sort()
}
const one = (d: Firestore, kind: Kind, id: string) => getDoc(doc(d, 'organizations', ORG, kind, id))
const allowed = async (pr: Promise<unknown>) => (await assertSucceedsWithinBudget(pr)) as string[]

test.before(async () => {
  // The website's own Firebase app must be the first one (`lib/firebase/config.ts` takes the first there is).
  process.env.NEXT_PUBLIC_FIREBASE_API_KEY = 'emulator-only-key'
  process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID = 'demo-project-planner-own-manager-bookings'
  await import('../lib/firebase/config.ts')
  env = await initializeTestEnvironment({
    projectId: 'demo-project-planner-own-manager-bookings',
    firestore: { rules, host: '127.0.0.1', port: Number(process.env.RULES_PORT || process.env.FIRESTORE_EMULATOR_PORT || 8080) },
  })
})
test.after(async () => {
  await env?.cleanup()
})

for (const [label, app] of [
  ['switch on for everyone', { enforcedReads: true, operativeOwnLeave: true }],
  ['switch on for this company', { enforcedReadsOrganizationIds: [ORG], operativeOwnLeaveOrganizationIds: [ORG] }],
] as const) {
  test(`${label}: fault 94 — his own manager bookings, his invite record’s too`, async () => {
    await seed(app)
    const d = await sam()
    assert.deepEqual(await allowed(ask(d, 'managerSiteBookings', [SAM])), [`M-${SAM}`])
    assert.deepEqual(await allowed(ask(d, 'managerSiteBookings', [SAM, SAM_OLD])), [`M-${SAM}`, `M-${SAM_OLD}`])
    await allowed(one(d, 'managerSiteBookings', `M-${SAM}`))
    assert.deepEqual(await allowed(ask(await as(LEE), 'managerSiteBookings', [LEE])), [`M-${LEE}`])
    // Somebody never booked as a manager is answered with nothing, not refused.
    await env.withSecurityRulesDisabled((ctx) => deleteDoc(doc(ctx.firestore(), 'organizations', ORG, 'managerSiteBookings', `M-${LEE}`)))
    assert.deepEqual(await allowed(ask(await as(LEE), 'managerSiteBookings', [LEE])), [])
  })

  test(`${label}: fault 94 — nobody else’s, whoever asks`, async () => {
    await seed(app)
    const d = await sam()
    await assertLogicalDeny(ask(d, 'managerSiteBookings', [VIC]))
    await assertLogicalDeny(ask(d, 'managerSiteBookings', [SAM, LEE]))
    await assertLogicalDeny(one(d, 'managerSiteBookings', `M-${LEE}`))
    // Vic's manager bookings: not through an Operatives row.
    await assertLogicalDeny(one(d, 'managerSiteBookings', `M-${VIC}`))
    await assertLogicalDeny(one(d, 'managerSiteBookings', 'M-CASE'))
    await assertLogicalDeny(getDocs(collection(d, 'organizations', ORG, 'managerSiteBookings')))
    await assertLogicalDeny(ask(d, 'subcontractorBookings', [SAM]))
    // Another member, somebody of another company (also for their own id), a deactivated person, nobody signed in.
    await assertLogicalDeny(ask(await as(LEE), 'managerSiteBookings', [SAM]))
    await assertLogicalDeny(ask(await as(OUT), 'managerSiteBookings', [OUT]))
    await assertLogicalDeny(ask(await as(OUT), 'managerSiteBookings', [SAM]))
    await assertLogicalDeny(ask(await as(GONE), 'managerSiteBookings', [GONE]))
    await assertLogicalDeny(ask(env.unauthenticatedContext().firestore() as unknown as Firestore, 'managerSiteBookings', [SAM]))
    // A manager reads every booking, as before.
    assert.equal((await allowed(getDocs(collection(await as(MO), 'organizations', ORG, 'managerSiteBookings')).then((snap) => snap.docs.map((row) => row.id)))).length, PEOPLE.length + 1)
  })

  test(`${label}: he cannot make somebody else's bookings his own`, async () => {
    await seed(app)
    const d = await sam()
    for (const field of ['formerUserIds', 'sameEmailUserIds']) await assertLogicalDeny(updateDoc(doc(d, 'users', SAM), { [field]: [SAM_OLD, LEE] }))
    for (const id of [`M-${SAM}`, `M-${LEE}`]) await assertLogicalDeny(updateDoc(doc(d, 'organizations', ORG, 'managerSiteBookings', id), { userId: SAM, locationType: 'site' }))
    await assertLogicalDeny(setDoc(doc(d, 'organizations', ORG, 'managerSiteBookings', 'M-NEW'), { userId: SAM, date: DAY, locationType: 'office' }))
    assert.deepEqual(await allowed(ask(d, 'managerSiteBookings', [SAM, SAM_OLD])), [`M-${SAM}`, `M-${SAM_OLD}`])
  })

  test(`${label}: the queries the apps run (\`bookingQueryPlan\`)`, async () => {
    await seed(app)
    const viewer = { role: { isOperativeMode: true }, uid: SAM, ids: [SAM, SAM_OLD], email: EMAIL } as never
    const account = { id: SAM, email: EMAIL, formerIds: [SAM_OLD], homeOrganizationId: ORG }
    const options = { organizationId: ORG, ownReadsOnly: true }
    const plan = bookingQueryPlan(viewer, [], {
      ownBookingIds: ownReadIdsForAccount(account, [{ id: ROW, email: EMAIL }], options),
      ownManagerBookingIds: ownReadIdsForAccount({ ...account, email: '' }, [], options),
      enforced: true,
    })
    const d = await sam()
    const out: string[] = []
    for (const q of plan.queries) {
      assert.equal(q.kind, 'own')
      const part = q as { collection: Kind; values: string[] }
      out.push(...(await allowed(ask(d, part.collection, part.values))))
    }
    assert.deepEqual(out.sort(), [`L-${SAM}`, `L-${SAM_OLD}`, `L-${ROW}`, `M-${SAM}`, `M-${SAM_OLD}`].sort())
  })
}

test('the switch off: every member reads every booking, as before', async () => {
  await seed({ enforcedReads: false })
  const d = await as(LEE)
  for (const kind of ['bookings', 'managerSiteBookings', 'subcontractorBookings'] as const)
    assert.ok((await allowed(getDocs(collection(d, 'organizations', ORG, kind)).then((snap) => snap.docs.map((row) => row.id)))).length >= PEOPLE.length)
  await assertLogicalDeny(ask(await as(OUT), 'managerSiteBookings', [OUT]))
})

// The website's own listeners (`subscribeOrgPlan`): they load his manager bookings; and with rules that refuse them (the
// website is live before the rules are published) the answer is none and complete, so a timesheet can still be signed.
test('the website: his manager bookings load, and refused ones count as none without holding anything up', async () => {
  await seed({ enforcedReads: true })
  const port = Number(process.env.RULES_PORT || process.env.FIRESTORE_EMULATOR_PORT || 8080)
  const { db } = await import('../lib/firebase/config.ts')
  const { subscribeOrgPlan, unsubscribeOrgPlan } = await import('../lib/firebase/subscribeOrgPlan.ts')
  const { bookingPlanInputs, bookingPlanParts, setBookingPlanInputs, webJobAccessViewer } = await import('../lib/access/readPlan.ts')
  const { setSecuritySwitchConfigForTests } = await import('../lib/access/securitySwitches.ts')
  const claims = await authClaimsFromEmulator(env, SAM)
  const token = { sub: SAM, user_id: SAM, email: EMAIL, ...claims } as Record<string, unknown>
  connectFirestoreEmulator(db, '127.0.0.1', port, { mockUserToken: token as never })
  const user = { id: SAM, email: EMAIL, organizationId: ORG, formerUserIds: [SAM_OLD], permissions: { operativeMode: true }, role: 'operative' } as never
  type Publish = { ids: string[]; complete: boolean }
  const listen = async (kind: 'bookings' | 'managerSiteBookings', refused = false, optional = true) => {
    const errors: string[] = []
    let last: Publish = { ids: [], complete: false }
    const inputs = bookingPlanInputs()
    const parts = bookingPlanParts(webJobAccessViewer(user), kind, [], inputs.ownBookingIds, [where('date', '>=', SINCE)], 'since', kind === 'managerSiteBookings' && refused ? [LEE] : inputs.ownManagerBookingIds)!
    await subscribeOrgPlan(kind, ORG, kind, optional ? parts : parts.map((part) => ({ ...part, optional: false })),
      (docs, meta) => { last = { ids: docs.map((row) => row.id).sort(), complete: meta?.authoritative === true } },
      (error) => { errors.push(error.code) })
    for (let i = 0; i < 50 && !last.complete && !errors.length; i += 1) await new Promise((resolve) => setTimeout(resolve, 100))
    return { ...last, errors }
  }
  try {
    setSecuritySwitchConfigForTests({ enforcedReads: true })
    setBookingPlanInputs([], user, [{ id: ROW, email: EMAIL }])
    assert.deepEqual(await listen('bookings'), { ids: [`L-${SAM}`, `L-${SAM_OLD}`, `L-${ROW}`].sort(), complete: true, errors: [] })
    assert.deepEqual(await listen('managerSiteBookings'), { ids: [`M-${SAM}`, `M-${SAM_OLD}`].sort(), complete: true, errors: [] })
    unsubscribeOrgPlan('managerSiteBookings')
    // Refused, and asked again on the next load: none, complete, never back to waiting.
    for (let load = 0; load < 2; load += 1) assert.deepEqual(await listen('managerSiteBookings', true), { ids: [], complete: true, errors: [] })
    unsubscribeOrgPlan('managerSiteBookings')
    const strict = await listen('managerSiteBookings', true, false)
    assert.deepEqual([strict.complete, strict.errors], [false, ['permission-denied']])
  } finally {
    setSecuritySwitchConfigForTests(null)
    setBookingPlanInputs([], null, [])
    // Let the closed listeners finish, then take the client offline (an open one keeps the test process alive).
    await new Promise((resolve) => setTimeout(resolve, 500))
    await disableNetwork(db)
  }
})

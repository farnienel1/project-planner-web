/**
 * Rulebook 1.194.0 (§16): what an admin of a company does there needs an active access to that company, also for an admin
 * whose own company is another one.
 *   - C1, C2: an active admin writes everything below; somebody whose access is turned off writes and reads none of it;
 *   - C3: the company's own document: an active admin, and somebody whose login has no marks for it yet (they made the
 *     company or joined it a moment ago);
 *   - C4: a person takes their own membership away only while their access is on; an admin of the company always may;
 *   - C5: an account of the company is deleted by an admin whose own access is on;
 *   - a manager with Operatives does what they do for operatives only while their account is on;
 *   - a person makes a membership of their own only under the id of a company as it is written there;
 *   - a login without marks for the company is asked for by its membership, as is an account somebody makes for themselves;
 *   - an account keeps the company it has: nobody takes it off, or writes it another way, on their own account.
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
import { collection, deleteDoc, deleteField, doc, getDoc, getDocs, serverTimestamp, setDoc, Timestamp, updateDoc, writeBatch, type Firestore } from 'firebase/firestore'
import { inviteMembershipWrites, organizationCreateFields, superAdminTransferWrites, userDeleteWrites } from '../lib/canonical/index.ts'
import { claimsContext } from './authClaimsContext.ts'
import { assertLogicalDeny as refused, assertSucceedsWithinBudget as allowed } from './rulesAssert.ts'

type Data = Record<string, unknown>
const rules = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'firestore.rules'), 'utf8')
const PORT = Number(process.env.RULES_PORT || process.env.FIRESTORE_EMULATOR_PORT || 8080)
/** Their own company, the company all of this is about, one that somebody makes in a test. */
const A = '0a11aaaa-1111-4111-8111-aaaaaaaaaaaa'
const C = 'C0C0C0C0-2222-4222-8222-CCCCCCCCCCCC'
const NEW = '3f9d5b10-3333-4333-8333-d0d0d0d0d0d0'
const OP: Data = { role: 'operative', operativeMode: true, permissions: { operativeMode: true } }
const MANAGER: Data = { role: 'manager', manager: true, operatives: true, permissions: { manager: true, operatives: true } }
const ADMIN: Data = { role: 'admin', adminAccess: true, permissions: { adminAccess: true } }

/** The company of their account, what they are there, and in C. */
const PEOPLE: Record<string, { home: string; at: Data; inC?: string; member?: Data }> = {
  ann: { home: C, at: { ...ADMIN, isSuperAdmin: true }, inC: 'admin' },
  bea: { home: C, at: ADMIN, inC: 'admin' },
  hal: { home: C, at: OP, inC: 'operative' },
  hop: { home: C, at: OP, inC: 'operative' },
  mia: { home: C, at: MANAGER, inC: 'manager' },
  // Their own company is A.
  ivy: { home: A, at: ADMIN, inC: 'admin' },
  una: { home: A, at: MANAGER, inC: 'admin' },
  zoe: { home: A, at: OP, inC: 'manager' },
  sam: { home: A, at: OP, inC: 'operative' },
  // Their own company is A, their access to C is turned off.
  dex: { home: A, at: ADMIN, inC: 'admin', member: { accountActive: false } },
  dot: { home: A, at: OP, inC: 'admin', member: { accountActive: false } },
  old: { home: A, at: OP, inC: 'admin', member: { accountActive: deleteField(), isActive: false } },
  zak: { home: A, at: OP, inC: 'manager', member: { accountActive: false } },
  // Turned off in C, their own company.
  off: { home: C, at: { ...ADMIN, isActive: false }, inC: 'admin' },
  ofs: { home: C, at: { ...ADMIN, isSuperAdmin: true, isActive: false }, inC: 'admin' },
  mof: { home: C, at: { ...MANAGER, isActive: false }, inC: 'manager' },
  // Of A alone.
  out: { home: A, at: ADMIN },
  max: { home: A, at: MANAGER },
}
const ON = ['ivy', 'una']
const OFF = ['dex', 'dot', 'old', 'zak', 'off', 'ofs', 'mof', 'out']
const DAY = Timestamp.fromMillis(Date.parse('2026-12-07T00:00:00Z'))

let env: RulesTestEnvironment
test.before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-project-planner-active-admin', firestore: { rules, host: '127.0.0.1', port: PORT } })
})
test.after(async () => env?.cleanup())

const raw = (work: (db: Firestore) => Promise<unknown>) => env.withSecurityRulesDisabled(async (ctx) => void (await work(ctx.firestore() as unknown as Firestore)))
const token = (id: string) => ({ email: `${id}@aa.test`, email_verified: true })
const as = async (id: string) => (await claimsContext(env, id, token(id))).firestore() as unknown as Firestore
/** Signed in, their login has no marks yet. */
const unmarked = (id: string) => env.authenticatedContext(id, token(id)).firestore() as unknown as Firestore
const at = (db: Firestore, ...rest: string[]) => doc(db, 'organizations', C, ...rest)
const membership = (db: Firestore, id: string) => doc(db, 'users', id, 'orgMemberships', C)
const signed = (by: string, fields: Data): Data => ({ ...fields, updatedAt: serverTimestamp(), updatedBy: by, updatedFrom: 'web' })

/** One of each in C. */
const ROWS: Record<string, Data> = {
  'userEmails/hop@aa.test': { userId: 'hop' }, 'operatives/r1': { firstName: 'R', email: 'r@aa.test' }, 'managers/m1': { firstName: 'M', email: 'm@aa.test' },
  'deletedBookings/d1': { bookingId: 'd1' }, 'overtimeReviews/o1': { userId: 'hop' }, 'notifications/n1': { userId: 'hop', isRead: false },
  'materialCatalogue/c1': { name: 'Cable' }, 'payProfiles/hop': { userId: 'hop', dayRate: 1 }, 'operativeProfiles/hop': { userId: 'hop' },
  'operativeDayRateHistory/h1': { userId: 'hop', operativeId: 'hop', dayRate: 1 }, 'variations/v1': { parentId: 'p1', parentType: 'project', isDeleted: false, status: 'draft' },
  'variationTrackers/p1': { parentType: 'project', next: 1 }, 'projects/p1': { name: 'P', managerIds: ['ann'] }, 'bookings/b1': { operativeId: 'hop', date: DAY },
  'memberNames/hop': { firstName: 'Hop' }, 'memberLineManagers/sam': { assignedManagerUserIds: ['ann'] }, 'acceptedBookingClashes/a1': { x: 1 },
  'warningResolutions/w1': { status: 'dismissed' }, 'dismissedWarnings/w1': { x: 1 }, 'settings/general': { a: 1 }, 'settings/variations_p1': { a: 1 },
  'holidayBookings/l1': { userId: 'hop', status: 'pending' }, 'orgCompliance/documents': { documents: [] }, 'clients/c1': { name: 'Client' }, 'memberDetails/sam': { mobileNumber: '1' },
}

async function seed() {
  await env.clearFirestore()
  await raw(async (db) => {
    const batch = writeBatch(db)
    const members = (home?: string) => Object.fromEntries(Object.entries(PEOPLE).flatMap(([id, p]) => (home ? (p.home === home ? [[id, String(p.at.role)]] : []) : p.inC ? [[id, p.inC]] : [])))
    batch.set(doc(db, 'organizations', A), { name: 'A', creatorUserId: 'out', members: members(A) })
    batch.set(doc(db, 'organizations', C), { name: 'C', creatorUserId: 'ann', members: members(), settings: { a: 1 } })
    for (const [id, p] of Object.entries(PEOPLE)) {
      batch.set(doc(db, 'users', id), { email: `${id}@aa.test`, organizationId: p.home, isActive: true, passwordSet: true, firstName: id, surname: 'X', ...p.at })
      const kept = Object.fromEntries(Object.entries({ organizationId: C, role: p.inC, status: 'active', accountActive: true, permissions: p.inC === 'operative' ? {} : { manager: true, operatives: true }, ...p.member }).filter(([k]) => !(id === 'old' && k === 'accountActive')))
      if (p.inC && p.home !== C) batch.set(membership(db, id), kept)
    }
    for (const [key, data] of Object.entries(ROWS)) batch.set(doc(db, `organizations/${C}/${key}`), data)
    batch.set(doc(db, 'invitations', 'i1'), { organizationId: C, email: 'z@aa.test', role: 'operative', isUsed: false, invitedBy: 'ann' })
    await batch.commit()
  })
}
test.beforeEach(seed)

type Ask = (db: Firestore, me: string) => Promise<unknown>
const change = (key: string, fields: Data): Ask => (db) => updateDoc(at(db, ...key.split('/')), fields)
const sign = (key: string, fields: Data): Ask => (db, me) => setDoc(at(db, ...key.split('/')), signed(me, fields), { merge: true })
const remove = (key: string): Ask => (db) => deleteDoc(at(db, ...key.split('/')))
const read = (key: string): Ask => (db) => getDoc(at(db, ...key.split('/')))

const WRITES: Record<string, Ask> = {
  'company: name': (db) => updateDoc(doc(db, 'organizations', C), { name: 'Other' }),
  'company: settings': (db) => updateDoc(doc(db, 'organizations', C), { 'settings.a': 2 }),
  'company: another admin': (db) => updateDoc(doc(db, 'organizations', C), { 'members.new': 'admin' }),
  'company: somebody off the list': (db) => updateDoc(doc(db, 'organizations', C), { 'members.sam': deleteField() }),
  'membership: level': (db) => updateDoc(membership(db, 'sam'), { role: 'admin', permissions: { adminAccess: true } }),
  'membership: on and off': (db) => updateDoc(membership(db, 'sam'), { accountActive: false }),
  'membership: of a colleague, away': (db) => deleteDoc(membership(db, 'sam')),
  'account: name and level': (db) => updateDoc(doc(db, 'users', 'hop'), { firstName: 'Z', role: 'admin', adminAccess: true }),
  'account: off': (db) => updateDoc(doc(db, 'users', 'hop'), { isActive: false }),
  'account: placeholder': (db) => setDoc(doc(db, 'users', 'new1'), { email: 'new1@aa.test', organizationId: C, role: 'admin', passwordSet: false, isActive: true }),
  'invitation: new': (db, me) => setDoc(doc(db, 'invitations', 'i9'), { organizationId: C, email: 'friend@aa.test', role: 'admin', isUsed: false, invitedBy: me }),
  'invitation: away': (db) => deleteDoc(doc(db, 'invitations', 'i1')),
  'account: new operative': (db) => setDoc(doc(db, 'users', 'new2'), { email: 'new2@aa.test', organizationId: C, ...OP, passwordSet: false, isActive: true }),
  'account: tax numbers away': (db) => deleteDoc(doc(db, 'users', 'hop', 'private', 'taxIds')),
  'operatives entry: away': remove('operatives/r1'),
  'email claim: away': remove('userEmails/hop@aa.test'),
  'operatives entry: linked': change('operatives/r1', { userId: 'hop' }),
  'managers entry: change': change('managers/m1', { firstName: 'Q' }),
  'deleted booking: away': remove('deletedBookings/d1'),
  'overtime review: away': remove('overtimeReviews/o1'),
  'notice: away': remove('notifications/n1'),
  'catalogue: change': change('materialCatalogue/c1', { name: 'Y' }),
  'catalogue: away': remove('materialCatalogue/c1'),
  'pay: change': sign('payProfiles/hop', { userId: 'hop', dayRate: 9 }),
  'pay history: new': (db) => setDoc(at(db, 'operativeDayRateHistory', 'h9'), { userId: 'hop', operativeId: 'hop', dayRate: 5, effectiveFrom: DAY, createdAt: DAY }),
  'profile: change': sign('operativeProfiles/hop', { userId: 'hop' }),
  'clash: accepted': change('acceptedBookingClashes/a1', { x: 2 }),
  'clash: away': remove('acceptedBookingClashes/a1'),
  'warning: resolved': (db, me) => setDoc(at(db, 'warningResolutions', 'w9'), { resolutionKey: 'w9', status: 'dismissed', resolvedByUserId: me, resolvedAt: serverTimestamp() }),
  'warning: resolution away': remove('warningResolutions/w1'),
  'warning: dismissed': (db) => setDoc(at(db, 'dismissedWarnings', 'w9'), { a: 1 }),
  'line managers': (db, me) => setDoc(at(db, 'memberLineManagers', 'sam'), { assignedManagerUserIds: ['mia'], updatedBy: me }),
  'name of somebody': (db) => setDoc(at(db, 'memberNames', 'hop'), { firstName: 'Q', surname: '' }),
  'variation: new': (db) => setDoc(at(db, 'variations', 'v9'), { parentId: 'p1', parentType: 'project', isDeleted: false }),
  'variation: change': change('variations/v1', { title: 'T' }),
  'variation numbers': change('variationTrackers/p1', { next: 5 }),
  'variation settings': change('settings/variations_p1', { a: 2 }),
  'job: change': change('projects/p1', { name: 'Q' }),
  'settings: change': change('settings/general', { a: 2 }),
  'client: change': change('clients/c1', { name: 'Q' }),
  'leave: approved': change('holidayBookings/l1', { status: 'approved' }),
  'compliance: change': sign('orgCompliance/documents', { documents: [] }),
  'details of a member: change': sign('memberDetails/sam', { mobileNumber: '2' }),
  'details of a member: away': remove('memberDetails/sam'),
}
const READS: Record<string, Ask> = {
  'membership of a colleague': (db) => getDoc(membership(db, 'sam')),
  ...Object.fromEntries(['variations/v1', 'variationTrackers/p1', 'settings/variations_p1', 'settings/general', 'orgCompliance/documents', 'payProfiles/hop', 'memberDetails/sam', 'bookings/b1', 'projects/p1', 'clients/c1'].map((key) => [key, read(key)])),
  'all variations': (db) => getDocs(collection(at(db), 'variationTrackers')),
}

/** An admin or a manager of their own company does these, no visitor. */
const AT_HOME = ['account: tax numbers away', 'operatives entry: away']

test('an active admin of the company does all of it, whichever company is their own', async () => {
  for (const id of ON) for (const [name, ask] of [...Object.entries(READS), ...Object.entries(WRITES)]) {
    if (AT_HOME.includes(name)) continue
    await allowed(ask(await as(id), id)).catch((error) => assert.fail(`${id}, ${name}: ${(error as Error).message}`))
    if (name in WRITES) await seed()
  }
})

test('somebody whose access to the company is turned off does none of it', async () => {
  for (const id of OFF) {
    const db = await as(id)
    for (const [name, ask] of [...Object.entries(READS), ...Object.entries(WRITES)]) await refused(ask(db, id)).catch((error) => assert.fail(`${id}, ${name}: ${(error as Error).message}`))
  }
})

test('turned on again they do it all again', async () => {
  await raw((db) => updateDoc(membership(db, 'dot'), { accountActive: true }))
  const db = await as('dot')
  for (const ask of [WRITES['company: name'], WRITES['membership: level'], WRITES['variation: change'], WRITES['details of a member: change'], READS['variations/v1']]) await allowed(ask(db, 'dot'))
})

test('a manager and an operative of the company keep what they had', async () => {
  for (const id of ['mia', 'zoe']) {
    const db = await as(id)
    for (const name of ['variation: new', 'variation: change', 'clash: accepted', 'clash: away', 'warning: resolved', 'warning: dismissed', 'managers entry: change', 'variation settings']) await allowed(WRITES[name](db, id))
    for (const name of ['variations/v1', 'variationTrackers/p1', 'settings/variations_p1']) await allowed(READS[name](db, id))
    for (const name of ['company: name', 'membership: level', 'catalogue: change', 'details of a member: change', 'compliance: change', 'orgCompliance/documents']) await refused({ ...WRITES, ...READS }[name](db, id))
    await seed()
  }
  const db = await as('sam')
  await allowed(READS['clients/c1'](db, 'sam'))
  for (const name of ['company: name', 'variation: change', 'clash: accepted', 'variations/v1']) await refused({ ...WRITES, ...READS }[name](db, 'sam'))
})

test('the maker of a company changes it before their login has its marks, and after', async () => {
  const now = new Date()
  const fields = organizationCreateFields({ name: 'New company', creatorUserId: 'ned', planKey: null, createdAt: now, updatedAt: now, settings: {}, setupFields: {} } as never) as Data
  const db = unmarked('ned')
  await allowed(setDoc(doc(db, 'organizations', NEW), fields))
  await allowed(updateDoc(doc(db, 'organizations', NEW), { name: 'Better name' }))
  await allowed(updateDoc(doc(await as('ned'), 'organizations', NEW), { name: 'Best name' }))
  // Somebody who has marks, for the companies they had until now.
  for (const id of ['sam', 'dot']) {
    await seed()
    const before = await as(id)
    await allowed(setDoc(doc(before, 'organizations', NEW), { ...fields, creatorUserId: id, members: { [id]: 'admin' } }))
    await allowed(updateDoc(doc(before, 'organizations', NEW), { name: 'Better name' }))
  }
})

test('somebody made an admin a moment ago changes the company with the login they had', async () => {
  const before = await as('out')
  await raw(async (db) => {
    await setDoc(membership(db, 'out'), { organizationId: C, role: 'admin', status: 'active', accountActive: true })
    await updateDoc(doc(db, 'organizations', C), { 'members.out': 'admin' })
  })
  await allowed(WRITES['company: name'](before, 'out'))
  await allowed(WRITES['company: settings'](await as('out'), 'out'))
})

test('a company is handed on by the person who has it, and by nobody whose access is off', async () => {
  // The whole batch of Change Super Admin.
  const transfer = async (from: string, to: string) => {
    const roster = Object.entries(PEOPLE).filter(([, p]) => p.inC).map(([id, p]) => ({ id, email: `${id}@aa.test`, homeOrganizationId: p.home, organizationId: p.home, isActive: true, ...p.at }))
    const writes = superAdminTransferWrites({ organizationId: C, fromUserId: from, toUserId: to, previousCreatorUserId: from, roster: roster as never })
    const db = await as(from)
    const batch = writeBatch(db)
    for (const { path: where, fields } of writes!) {
      const next: Data = {}
      for (const [key, value] of Object.entries(fields)) {
        const [first, second] = key.split('.')
        next[first] = second ? { ...(next[first] as Data), [second]: value } : value
      }
      batch.set(doc(db, where), next, { merge: true })
    }
    return batch.commit()
  }
  await allowed(transfer('ann', 'bea'))
  // Made by somebody whose own company is another one.
  for (const id of ['una', 'dot']) {
    await seed()
    await raw((db) => updateDoc(doc(db, 'organizations', C), { creatorUserId: id }))
    await (id === 'una' ? allowed : refused)(transfer(id, 'bea'))
  }
})

test('a person leaves a company while their access is on; once it is off only an admin takes the membership away', async () => {
  for (const id of ['una', 'zoe', 'sam']) await allowed(deleteDoc(membership(await as(id), id)))
  // Nothing there, and one whose company is gone.
  await allowed(deleteDoc(membership(await as('sam'), 'sam')))
  await raw((db) => setDoc(doc(db, 'users', 'sam', 'orgMemberships', NEW), { role: 'operative', status: 'active' }))
  await allowed(deleteDoc(doc(await as('sam'), 'users', 'sam', 'orgMemberships', NEW)))
  for (const id of ['dex', 'dot', 'old', 'zak']) {
    const db = await as(id)
    await refused(deleteDoc(membership(db, id)))
    await refused(updateDoc(membership(db, id), { accountActive: true }))
    await refused(setDoc(membership(db, id), { status: 'active' }))
    await refused(READS['clients/c1'](await as(id), id))
    // The other company of theirs is theirs as before.
    await allowed(getDoc(doc(db, 'organizations', A, 'clients', 'none')))
  }
  for (const [admin, id] of [['ann', 'dex'], ['una', 'dot']]) {
    if (admin === 'una') await seed()
    await allowed(deleteDoc(membership(await as(admin), id)))
  }
})

test('an account of the company goes by an admin whose access is on', async () => {
  const run = async (by: string) => {
    const db = await as(by)
    const [account] = userDeleteWrites({ orgId: C, user: { id: 'hop', email: 'hop@aa.test', organizationId: C } as never, actorUserId: by, platform: 'web', nowIso: '2026-12-26T09:00:00Z', tz: 'Europe/London' })
    const batch = writeBatch(db)
    for (const write of account.writes) {
      if (write.op === 'delete') batch.delete(doc(db, write.path))
      if (write.op === 'update') batch.update(doc(db, write.path), Object.fromEntries(write.deleteFields.map((field) => [field, deleteField()])))
    }
    return batch.commit()
  }
  for (const id of ['off', 'ofs', 'mof', 'dex', 'dot', 'out']) {
    await refused(deleteDoc(doc(await as(id), 'users', 'hop')))
    await refused(run(id))
  }
  await allowed(deleteDoc(doc(await as('mia'), 'users', 'hop')))
  await seed()
  await allowed(run('ann'))
  await seed()
  await allowed(run('bea'))
  await allowed(deleteDoc(doc(await as('bea'), 'users', 'hal')))
})

test('an account does not move into a company where its access is off', async () => {
  await refused(updateDoc(doc(await as('dex'), 'users', 'dex'), { organizationId: C }))
  await allowed(updateDoc(doc(await as('ivy'), 'users', 'ivy'), { organizationId: C }))
})

test('a manager with Operatives looks after operatives while their account is on', async () => {
  for (const name of [...AT_HOME, 'account: new operative', 'account: off', 'email claim: away', 'profile: change']) {
    await refused(WRITES[name](await as('mof'), 'mof'))
    await allowed(WRITES[name](await as('mia'), 'mia'))
    await seed()
  }
})

test('a membership of their own is made only under the id of the company as it is written', async () => {
  for (const id of ['dot', 'zak', 'sam', 'ivy']) {
    const db = await as(id)
    for (const other of [C.toLowerCase(), ` ${C}`, `${C} `, NEW]) await refused(setDoc(doc(db, 'users', id, 'orgMemberships', other), { status: 'active' }))
  }
  // Nor for somebody else, by an admin.
  await refused(setDoc(doc(await as('ivy'), 'users', 'dot', 'orgMemberships', C.toLowerCase()), { role: 'admin', status: 'active', accountActive: true }))
  await allowed(setDoc(doc(await as('ivy'), 'users', 'out', 'orgMemberships', C), { role: 'operative', status: 'pending' }))
  // On the list, no membership yet: made as before, also with a new company in one go.
  await raw((db) => deleteDoc(membership(db, 'sam')))
  await allowed(setDoc(membership(await as('sam'), 'sam'), { role: 'operative', status: 'active' }))
  const now = new Date()
  const fields = organizationCreateFields({ name: 'New company', creatorUserId: 'ned', planKey: null, createdAt: now, updatedAt: now, settings: {}, setupFields: {} } as never) as Data
  const db = unmarked('ned')
  const batch = writeBatch(db)
  batch.set(doc(db, 'organizations', NEW), fields)
  batch.set(doc(db, 'users', 'ned', 'orgMemberships', NEW), { status: 'active' })
  await allowed(batch.commit())
  await allowed(setDoc(doc(db, 'users', 'ned', 'orgMemberships', NEW), { role: 'admin' }, { merge: true }))
})

test('a login without marks for the company: the membership says whether the access is on', async () => {
  // Marks are left out of a login for somebody in very many companies.
  for (const id of ['dex', 'dot', 'old']) for (const name of ['company: name', 'company: settings', 'company: another admin', 'company: somebody off the list']) await refused(WRITES[name](unmarked(id), id))
  for (const id of ON) for (const name of ['company: name', 'company: settings', 'company: another admin', 'company: somebody off the list']) await allowed(WRITES[name](unmarked(id), id))
  await raw((db) => updateDoc(membership(db, 'dot'), { accountActive: true }))
  await allowed(WRITES['company: name'](unmarked('dot'), 'dot'))
})

test('an account of their own is made in a company only while their access there is on', async () => {
  const age = { ageConfirmed: true, ageConfirmedYears: 18, ageConfirmedAt: Timestamp.now() }
  const make = async (id: string, level: Data) => setDoc(doc(await as(id), 'users', id), { email: `${id}@aa.test`, organizationId: C, ...level, ...age })
  const joined = { role: 'operative', operativeMode: true }
  await raw(async (db) => {
    for (const id of ['dex', 'dot', 'old', 'ivy', 'zak', 'sam']) await deleteDoc(doc(db, 'users', id))
    for (const id of ['zak', 'sam']) {
      await setDoc(at(db, 'userEmails', `${id}@aa.test`), { userId: id })
      await updateDoc(doc(db, 'organizations', C), { [`members.${id}`]: 'operative' })
    }
  })
  for (const id of ['dex', 'dot', 'old']) await refused(make(id, ADMIN))
  await refused(make('zak', joined))
  await allowed(make('ivy', ADMIN))
  await allowed(make('sam', joined))
  // Turned on again, and with no membership yet.
  await raw(async (db) => {
    await updateDoc(membership(db, 'dex'), { accountActive: true })
    await updateDoc(membership(db, 'zak'), { accountActive: true })
    await deleteDoc(membership(db, 'dot'))
  })
  await allowed(make('dex', ADMIN))
  await allowed(make('dot', ADMIN))
  await allowed(make('zak', joined))
})

test('a manager with Operatives takes away memberships of their own company only', async () => {
  const other = (db: Firestore, id: string) => doc(db, 'users', id, 'orgMemberships', A)
  await raw(async (db) => {
    for (const id of ['dot', 'hop']) await setDoc(other(db, id), { role: 'operative', status: 'active' })
    await setDoc(membership(db, 'hop'), { role: 'operative', status: 'active' })
  })
  for (const id of ['dot', 'old', 'sam', 'zak']) await refused(deleteDoc(membership(await as('max'), id)))
  await refused(deleteDoc(other(await as('mia'), 'hop')))
  await allowed(deleteDoc(other(await as('max'), 'dot')))
  await allowed(deleteDoc(membership(await as('mia'), 'hop')))
})

test('a new login under the same address removes the account before it only while that account is on', async () => {
  const again = (id: string) => env.authenticatedContext(`${id}-2`, token(id)).firestore() as unknown as Firestore
  for (const id of ['off', 'ofs', 'mof']) await refused(deleteDoc(doc(again(id), 'users', id)))
  for (const id of ['bea', 'hop', 'mia']) await allowed(deleteDoc(doc(again(id), 'users', id)))
})

test('an account keeps the company it has', async () => {
  // Somebody turned off who still has a membership of that company, and people whose access is on.
  await raw(async (db) => {
    await updateDoc(doc(db, 'users', 'hop'), { isActive: false })
    await setDoc(membership(db, 'hop'), { organizationId: C, role: 'operative', status: 'active', accountActive: true })
  })
  for (const id of ['off', 'ofs', 'mof', 'hop', 'hal', 'mia']) {
    const db = await as(id)
    for (const organizationId of [deleteField(), null, '', `${C}\u0001`, `${C}\u00a0`, `${C}\t`, `x/${C}`, A, NEW, [C], doc(db, 'organizations', C)]) await refused(updateDoc(doc(db, 'users', id), { organizationId, mobileNumber: '3' })).catch((error) => assert.fail(`${id}, ${JSON.stringify(organizationId)}: ${(error as Error).message}`))
  }
  // As it is, and not named in the save.
  for (const id of ['hal', 'bea', 'mia', 'ivy', 'sam']) {
    const db = await as(id)
    await allowed(updateDoc(doc(db, 'users', id), { organizationId: PEOPLE[id].home, mobileNumber: '1' }))
    await allowed(updateDoc(doc(db, 'users', id), { mobileNumber: '2' }))
    await allowed(setDoc(doc(db, 'users', id), { mobileNumber: '3' }, { merge: true }))
  }
  // Somebody who never had one.
  await raw((db) => setDoc(doc(db, 'users', 'nia'), { email: 'nia@aa.test', isActive: true, passwordSet: true, firstName: 'nia', surname: 'X', ...OP }))
  await allowed(updateDoc(doc(await as('nia'), 'users', 'nia'), { mobileNumber: '1' }))
  await refused(updateDoc(doc(await as('nia'), 'users', 'nia'), { organizationId: C }))
})

test('the first saves of somebody who makes a company, and of somebody invited, pass as before', async () => {
  const age = { ageConfirmed: true, ageConfirmedYears: 18, ageConfirmedAt: Timestamp.now() }
  const now = new Date()
  const first = async (id: string, db: Firestore, organizationId: string) => {
    await allowed(updateDoc(doc(db, 'users', id), { organizationId, firstName: 'New' }))
    await allowed(updateDoc(doc(db, 'users', id), { mobileNumber: '1', updatedAt: serverTimestamp(), updatedBy: id, updatedFrom: 'web' }))
  }
  const ned = unmarked('ned')
  await allowed(setDoc(doc(ned, 'organizations', NEW), organizationCreateFields({ name: 'New company', creatorUserId: 'ned', planKey: null, createdAt: now, updatedAt: now, settings: {}, setupFields: {} } as never) as Data))
  await allowed(setDoc(doc(ned, 'organizations', NEW, 'userEmails', 'ned@aa.test'), { userId: 'ned' }))
  await allowed(setDoc(doc(ned, 'users', 'ned'), { email: 'ned@aa.test', organizationId: NEW, isActive: true, passwordSet: true, firstName: 'ned', surname: 'X', isSuperAdmin: true, ...ADMIN, ...age }))
  await first('ned', ned, NEW)
  await first('ned', await as('ned'), NEW)

  const invitation = { organizationId: C, email: 'ina@aa.test', role: 'operative', isUsed: false, invitedBy: 'ann', permissions: { operativeMode: true } }
  const place = { email: 'ina@aa.test', organizationId: C, firstName: 'ina', surname: 'X', isActive: true, passwordSet: false, ...OP }
  await raw(async (db) => {
    await setDoc(doc(db, 'invitations', 'i2'), invitation)
    await setDoc(doc(db, 'users', 'ina-place'), place)
    await setDoc(at(db, 'userEmails', 'ina@aa.test'), { userId: 'ina-place' })
  })
  const ina = unmarked('ina')
  const joined = inviteMembershipWrites({ invitation, invitationId: 'i2', authUid: 'ina', now, homeAccount: true } as never) as unknown as { organizationId: string; membership: Data }
  const batch = writeBatch(ina)
  batch.set(doc(ina, 'users', 'ina'), { ...place, passwordSet: true, accountConfirmed: true, ...age, formerUserIds: ['ina-place'], invitationId: 'i2' })
  batch.set(doc(ina, 'users', 'ina', 'orgMemberships', joined.organizationId), joined.membership)
  batch.update(doc(ina, 'invitations', 'i2'), { isUsed: true, usedAt: Timestamp.now() })
  await allowed(batch.commit())
  await first('ina', ina, C)
  await first('ina', await as('ina'), C)
})

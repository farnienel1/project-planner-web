/**
 * Rulebook 1.197.0 (§16): saves of somebody else's account when both accounts carry everything a real one does.
 * The rules may take 1,000 steps for a save. An account with every field, and an admin whose own account also has the
 * manager and Operatives toggles on, take the most of them: small accounts in the other suites do not show it.
 * Every save is made with the pay switches off and on, by the founder, a Super Admin, an admin and an admin whose own
 * company is another one, from the website and from the iPhone.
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
import { arrayUnion, doc, serverTimestamp, setDoc, Timestamp, updateDoc, writeBatch, type Firestore } from 'firebase/firestore'
import { accountTypeChangeWrites, ORG_MEMBERSHIP_PERMISSION_KEYS, USER_PERMISSION_FIELDS } from '../lib/canonical/index.ts'
import { claimsContext } from './authClaimsContext.ts'
import { assertLogicalDeny as refused, assertSucceedsWithinBudget as allowed } from './rulesAssert.ts'

type Data = Record<string, unknown>
type Level = 'admin' | 'manager' | 'operative'
const rules = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'firestore.rules'), 'utf8')
const PORT = Number(process.env.RULES_PORT || process.env.FIRESTORE_EMULATOR_PORT || 8080)
const A = '0a11aaaa-1111-4111-8111-aaaaaaaaaaaa'
const C = 'C0C0C0C0-2222-4222-8222-CCCCCCCCCCCC'
const DAY = Timestamp.fromMillis(Date.parse('2026-12-01T00:00:00Z'))
const KEYS = [...USER_PERMISSION_FIELDS].filter((key) => key !== ('isSuperAdmin' as string)) as string[]

const flags = (level: Level, change: Data = {}): Data => ({
  ...Object.fromEntries(KEYS.map((key) => [key, level === 'operative' ? ['operativeMode', 'materials', 'siteAudit', 'projects'].includes(key) : key !== 'operativeMode' && (key !== 'adminAccess' || level === 'admin')])),
  ...change,
})
/** An account with everything on it that the apps write. An admin has the manager and Operatives toggles on as well. */
const full = (id: string, level: Level, change: Data = {}): Data => ({
  email: `${id}@fu.test`, organizationId: C, role: level, firstName: id, surname: 'Longname', lastName: 'Longname', name: `${id} Longname`, displayName: `${id} Longname`,
  mobileNumber: '07700 900001', phone: '07700 900001', status: 'active', isActive: true, passwordSet: true, isSuperAdmin: false, accountConfirmed: true, accountConfirmedAt: DAY,
  ageConfirmed: true, ageConfirmedYears: 18, ageConfirmedAt: DAY, policyAccepted: true, policyAcceptedAt: DAY, legalPackVersion: '3', legalAcceptances: { terms: '3', privacy: '3' },
  ...flags(level), skills: false, permissions: { ...flags(level), skills: false, isSuperAdmin: false }, assignedManagerUserId: 'mia', assignedManagerUserIds: ['mia', 'ann'], hasNoLineManager: false,
  dayRate: 180, hourlyRate: 22.5, payBasis: 'day_rate', tradeTypePreset: 'Electrician', tradeTypeCustom: 'Alarms', employmentType: 'paye', employmentStartDate: '2024-02-01',
  annualLeaveEnabled: true, annualLeaveDaysPerYear: 28, annualLeaveYearStartMonth: 4, annualLeaveYearEndMonth: 3, annualLeaveCarriesOver: true, annualLeaveYearAllowance: 30, annualLeaveYearAllowanceKey: '2026-04', timesheetsEnabled: true,
  lastSeenAt: DAY, profilePhotoURL: 'https://x.test/a.jpg', profilePhotoUpdatedAt: DAY, pushTokens: ['a', 'b', 'c'], pushTokenUpdatedAt: DAY, notificationPreferences: Object.fromEntries(Array.from({ length: 30 }, (_, at) => [`n${at}`, true])),
  formerUserIds: Array.from({ length: 8 }, (_, at) => `${id}-old-${at}`), sameEmailUserIds: [`${id}-two`, `${id}-three`], invitationId: `inv-${id}`, webDashboardLayout: { a: [1, 2] },
  createdAt: DAY, updatedAt: DAY, updatedBy: 'ann', updatedFrom: 'ios', ...change,
})
const without = (data: Data, keys: string[]): Data => Object.fromEntries(Object.entries(data).filter(([key]) => !keys.includes(key)))
const LEVELS: Record<string, Level> = { hop: 'operative', max: 'manager', bea: 'admin', pen: 'operative', nof: 'operative', nul: 'operative' }
const PEOPLE: Record<string, Data> = {
  ann: full('ann', 'admin', { isSuperAdmin: true }), sue: full('sue', 'admin', { isSuperAdmin: true }), sam: full('sam', 'admin'), mia: full('mia', 'manager'),
  ivy: full('ivy', 'manager', { organizationId: A }),
  hop: full('hop', 'operative'), max: full('max', 'manager'), bea: full('bea', 'admin'),
  // Not signed up yet; the toggles in the map only; the toggles on top there, but empty.
  pen: without(full('pen', 'operative', { passwordSet: false }), ['invitationId', 'accountConfirmed', 'accountConfirmedAt']),
  nof: without(full('nof', 'operative'), [...KEYS, 'isSuperAdmin']),
  nul: full('nul', 'operative', Object.fromEntries([...KEYS, 'isSuperAdmin'].map((key) => [key, null]))),
}
const ADMINS = ['ann', 'sue', 'sam', 'ivy']
const members: Data = { ann: 'admin', sue: 'admin', sam: 'admin', mia: 'manager', ivy: 'admin', ...LEVELS }

let env: RulesTestEnvironment
test.before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-project-planner-full-documents', firestore: { rules, host: '127.0.0.1', port: PORT } })
})
test.after(async () => env?.cleanup())
const raw = (work: (db: Firestore) => Promise<unknown>) => env.withSecurityRulesDisabled(async (ctx) => void (await work(ctx.firestore() as unknown as Firestore)))
const as = async (id: string) => (await claimsContext(env, id, { email: `${id}@fu.test`, email_verified: true })).firestore() as unknown as Firestore
const user = (db: Firestore, id: string) => doc(db, 'users', id)

async function seed(switches: boolean) {
  await env.clearFirestore()
  await raw(async (db) => {
    const batch = writeBatch(db)
    const on = switches ? [A, C] : []
    batch.set(doc(db, 'platformConfig', 'app'), { privatePayOrganizationIds: on, enforcedReadsOrganizationIds: on })
    batch.set(doc(db, 'organizations', A), { name: 'A', creatorUserId: 'aa', members: { ivy: 'manager' } })
    batch.set(doc(db, 'organizations', C), { name: 'C', creatorUserId: 'ann', members, billing: { accessOpen: true, status: 'active' } })
    for (const [id, data] of Object.entries(PEOPLE)) {
      batch.set(user(db, id), data)
      batch.set(doc(db, 'users', id, 'orgMemberships', C), { organizationId: C, role: members[id], status: 'active', accountActive: true, permissions: flags(members[id] as Level) })
    }
    await batch.commit()
  })
}
/** Every save starts from the accounts as they are above. */
const again = (id: string) => raw(async (db) => {
  await setDoc(user(db, id), PEOPLE[id])
  await updateDoc(doc(db, 'organizations', C), { members })
})
const signed = (by: string, from: string, fields: Data): Data => ({ ...fields, updatedAt: serverTimestamp(), updatedBy: by, updatedFrom: from })
const NEW_MANAGERS: Data = { hasNoLineManager: false, assignedManagerUserId: 'sam', assignedManagerUserIds: ['sam'] }
const NAMES: Data = { firstName: 'New', surname: 'Name', lastName: 'Name', name: 'New Name', displayName: 'New Name', mobileNumber: '07700 900009' }
const LEAVE: Data = { annualLeaveEnabled: false, annualLeaveDaysPerYear: 20, annualLeaveYearStartMonth: 1, annualLeaveYearEndMonth: 12, annualLeaveCarriesOver: false, annualLeaveYearAllowance: 21, annualLeaveYearAllowanceKey: '2026-01', timesheetsEnabled: false }
/** The toggles as Edit user saves them: on the account and in its map. The level keeps its own three. */
const toggles = (level: Level, value: boolean): Data => {
  const given = Object.fromEntries(KEYS.filter((key) => !['adminAccess', 'manager', 'operativeMode'].includes(key)).map((key) => [key, level === 'operative' && key === 'operatives' ? false : value]))
  return { ...flags(level, given), permissions: flags(level, given) }
}

for (const switches of [false, true]) {
  const label = switches ? 'pay switches on' : 'pay switches off'

  test(`an admin changes the user type of somebody with a full account (${label})`, async () => {
    await seed(switches)
    for (const by of ADMINS) {
      const db = await as(by)
      for (const [id, kind] of [['hop', 'manager'], ['hop', 'admin'], ['max', 'operative'], ['max', 'admin'], ['bea', 'operative'], ['bea', 'manager'], ['pen', 'manager'], ['nof', 'admin'], ['nul', 'manager']] as Array<[string, Level]>) {
        for (const from of by === 'sam' ? ['web', 'ios'] : ['web']) for (const permissions of [null, Object.fromEntries(KEYS.map((key) => [key, true])), Object.fromEntries(KEYS.map((key) => [key, false]))]) {
          const plan = accountTypeChangeWrites({ person: { ...PEOPLE[id], id }, kind, organizationId: C, roster: [], permissions, members, creatorUserId: 'ann' })
          if (!plan.ok) throw new Error(plan.message)
          const batch = writeBatch(db)
          for (const write of plan.writes) {
            const ref = doc(db, write.path)
            if (write.kind === 'membership') {
              const kept = Object.fromEntries(ORG_MEMBERSHIP_PERMISSION_KEYS.map((key) => [key, (write.permissions as Data)[key]]).filter(([, value]) => typeof value === 'boolean'))
              batch.set(ref, { organizationId: C, role: write.role, permissions: kept, updatedAt: serverTimestamp() }, { merge: true })
            } else batch.update(ref, write.kind === 'userProfile' ? signed(by, from, write.fields) : write.fields)
          }
          await allowed(batch.commit()).catch((error) => assert.fail(`${by}, ${from}: ${id} to ${kind}: ${(error as Error).message}`))
          await again(id)
        }
      }
    }
  })

  test(`an admin edits a full account (${label})`, async () => {
    await seed(switches)
    for (const by of ADMINS) {
      const db = await as(by)
      for (const [id, level] of Object.entries(LEVELS)) {
        const saves: Record<string, Data> = {
          'toggles off': toggles(level, false), 'toggles on': toggles(level, true), 'toggles and line managers': { ...toggles(level, false), ...NEW_MANAGERS },
          'line managers': NEW_MANAGERS, 'names, trade and leave': { ...NAMES, ...LEAVE, tradeTypePreset: 'Plumber' },
          'every field': { ...toggles(level, false), ...NEW_MANAGERS, ...NAMES, ...LEAVE, email: `${id}@fu.test`, role: level, isActive: true, isSuperAdmin: false, tradeTypePreset: 'Plumber', employmentStartDate: '2025-01-01', policyAccepted: true },
          // The apps send five ids in one save (`formerPersonLinkSaves`).
          'five logins from before': { formerUserIds: arrayUnion('n1', 'n2', 'n3', 'n4', 'n5') },
          'access off': { isActive: false },
        }
        for (const [name, fields] of Object.entries(saves)) {
          await allowed(updateDoc(user(db, id), signed(by, 'web', fields))).catch((error) => assert.fail(`${by}: ${id}, ${name}: ${(error as Error).message}`))
          await again(id)
        }
      }
    }
  })

  test(`a manager with Operatives edits an operative with a full account (${label})`, async () => {
    await seed(switches)
    const db = await as('mia')
    for (const id of ['hop', 'pen', 'nof', 'nul']) {
      const { permissions } = toggles('operative', false) as { permissions: Data }
      const saves: Record<string, Data> = {
        'names, trade and leave': { ...NAMES, ...LEAVE, tradeTypePreset: 'Plumber' }, toggles: { permissions, materials: false, siteAudit: false },
        'toggles, names, trade and leave': { permissions, materials: false, siteAudit: false, ...NAMES, ...LEAVE, tradeTypePreset: 'Plumber' },
        'line managers as they are': { ...NAMES, hasNoLineManager: false, assignedManagerUserId: 'mia', assignedManagerUserIds: ['mia', 'ann'] }, 'access off': { isActive: false },
      }
      for (const [name, fields] of Object.entries(saves)) {
        await allowed(updateDoc(user(db, id), signed('mia', 'web', fields))).catch((error) => assert.fail(`${id}, ${name}: ${(error as Error).message}`))
        await again(id)
      }
    }
    // And no more than that: a colleague of the same level, an admin, or a level.
    for (const id of ['max', 'bea']) await refused(updateDoc(user(db, id), signed('mia', 'web', NAMES)))
    await refused(updateDoc(user(db, 'hop'), signed('mia', 'web', { role: 'manager' })))
  })
}

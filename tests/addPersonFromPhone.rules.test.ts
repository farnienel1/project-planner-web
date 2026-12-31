/**
 * Adding a person as each kind of account that may, never as the platform owner: a test signed in as that account saw
 * nothing wrong while nobody else could add anybody from the iPhone (owner's phone test, 31 December 2026).
 *
 * Two things the rules refuse, so no app may do them:
 *   - look a person up before they exist: a users document that is not there names no company to allow the look by;
 *   - as an Operatives manager, claim an email without its person in the same save.
 * The invitation, the person and the claim are one batch (rulebook 1.31.0 §11), then the pay and the tax numbers.
 * Emulator only (own project id).
 *
 *   npm run test:rules
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import test from 'node:test'
import { assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { assertFails } from './rulesAssert.ts'
import { claimsContext } from './authClaimsContext.ts'
import { doc, getDoc, getDocFromServer, runTransaction, serverTimestamp, setDoc, Timestamp, writeBatch } from 'firebase/firestore'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const rules = readFileSync(path.join(root, 'firestore.rules'), 'utf8')
const ORG = '1B7F0C52-93AA-4D0C-8E55-6B1D2C3E4F50'
const NEW = '5E0D7A11-2B3C-4D5E-8F90-A1B2C3D4E5F6'
const INVITATION = '9C1D2E3F-0000-4000-8000-000000000001'
const EMAIL = 'new.person@test.com'

const none = {
  adminAccess: false, manager: false, operatives: false, skills: false, qualifications: false, materials: false, projects: true,
  smallWorks: true, operativeMode: false, siteAudit: false, subContractors: false, wholesalersOrderHistory: false,
  annualLeaveSelfBook: false, timesheetSelfSign: false, weeklyReports: false, dailyOverview: false,
}
const manager = { ...none, manager: true, qualifications: true, materials: true, siteAudit: true }
const everything = {
  ...manager, operatives: true, subContractors: true, wholesalersOrderHistory: true, weeklyReports: true, dailyOverview: true,
}
/** What can be chosen at Add user. */
const LEVELS = {
  admin: { role: 'admin', flags: { ...everything, adminAccess: true } },
  manager: { role: 'manager', flags: manager },
  'manager with Operatives': { role: 'manager', flags: everything },
  operative: { role: 'operative', flags: { ...none, operativeMode: true } },
} as const
type Level = keyof typeof LEVELS

/** Who may add people, and whom. */
const ADDERS: Record<string, { profile: Record<string, unknown>; adds: Level[] }> = {
  superadmin: { profile: { role: 'admin', isSuperAdmin: true, adminAccess: true, permissions: { adminAccess: true } }, adds: Object.keys(LEVELS) as Level[] },
  admin: { profile: { role: 'admin', adminAccess: true, permissions: { adminAccess: true } }, adds: Object.keys(LEVELS) as Level[] },
  opsmanager: { profile: { role: 'manager', manager: true, operatives: true, permissions: { manager: true, operatives: true } }, adds: ['operative'] },
}

const pay = { payBasis: 'day', dayRate: 160, employmentType: 'selfEmployed' }
let env: RulesTestEnvironment

const signedIn = async (uid: string) => (await claimsContext(env, uid, { email: `${uid}@test.com` })).firestore()

async function seed(privatePay: boolean, leftover: 'none' | 'claim' | 'person') {
  await env.clearFirestore()
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore()
    await setDoc(doc(db, 'platformConfig/app'), { privatePay })
    await setDoc(doc(db, `organizations/${ORG}`), {
      name: 'Test', creatorUserId: 'superadmin', members: { superadmin: 'admin', admin: 'admin', opsmanager: 'manager' },
    })
    for (const [uid, { profile }] of Object.entries(ADDERS)) {
      await setDoc(doc(db, `users/${uid}`), { email: `${uid}@test.com`, organizationId: ORG, isActive: true, passwordSet: true, ...profile })
    }
    // What an earlier try that was refused half way left behind.
    if (leftover === 'claim') {
      await setDoc(doc(db, `organizations/${ORG}/userEmails/${EMAIL}`), { userId: NEW })
      await setDoc(doc(db, 'invitations/earlier-try'), { email: EMAIL, organizationId: ORG, invitedBy: 'superadmin', isUsed: false })
    }
    // An invited person whose claim is gone: their document is used again.
    if (leftover === 'person') {
      await setDoc(doc(db, `users/${NEW}`), {
        email: EMAIL, organizationId: ORG, role: 'operative', operativeMode: true, isActive: true, passwordSet: false, firstName: 'New', surname: 'Person',
      })
    }
  })
}

function documents(by: string, level: Level, privatePay: boolean) {
  const { role, flags } = LEVELS[level]
  const shared = {
    email: EMAIL, organizationId: ORG, firstName: 'New', surname: 'Person', permissions: flags, mobileNumber: '07000000000',
    assignedManagerUserId: by, assignedManagerUserIds: [by], tradeTypePreset: 'Carpenter', timesheetsEnabled: true,
    annualLeaveEnabled: true, annualLeaveDaysPerYear: 25, annualLeaveYearStartMonth: 1, annualLeaveYearEndMonth: 12, annualLeaveCarriesOver: false,
  }
  return {
    invitation: { ...shared, ...pay, invitedBy: by, createdAt: Timestamp.now(), isUsed: false },
    person: {
      ...shared, ...flags, ...(privatePay ? {} : pay), role, isActive: true, passwordSet: false, policyAccepted: false,
      createdAt: serverTimestamp(), updatedAt: serverTimestamp(), updatedBy: by, updatedFrom: 'ios',
    },
  }
}

test.before(async () => {
  env = await initializeTestEnvironment({ projectId: 'add-person-phone', firestore: { rules, host: '127.0.0.1', port: 8080 } })
})
test.after(() => env.cleanup())

for (const [by, { adds }] of Object.entries(ADDERS)) {
  for (const level of adds) {
    for (const privatePay of [false, true]) {
      for (const leftover of ['none', 'claim', 'person'] as const) {
        // An invited person's own document is an admin's to use again: tested below.
        if (by === 'opsmanager' && leftover === 'person') continue
        test(`${by} adds: ${level} (pay kept apart: ${privatePay}; left behind before: ${leftover})`, async () => {
          await seed(privatePay, leftover)
          const db = await signedIn(by)
          const { invitation, person } = documents(by, level, privatePay)
          const batch = writeBatch(db)
          batch.set(doc(db, 'invitations', INVITATION), invitation)
          batch.set(doc(db, 'users', NEW), person)
          batch.set(doc(db, 'organizations', ORG, 'userEmails', EMAIL), { userId: NEW })
          await assertSucceeds(batch.commit())
          const stamp = { updatedAt: serverTimestamp(), updatedBy: by, updatedFrom: 'ios' }
          const payProfile = doc(db, 'organizations', ORG, 'payProfiles', NEW)
          if (privatePay) await assertSucceeds(setDoc(payProfile, { ...pay, ...stamp }, { merge: true }))
          // The iPhone writes the rate once more, by the day or by the hour.
          for (const rate of [{ payBasis: 'day', dayRate: 160 }, { payBasis: 'hourly', dayRate: 0, hourlyRate: 20 }]) {
            await assertSucceeds(
              privatePay ? setDoc(payProfile, { ...rate, ...stamp }, { merge: true }) : setDoc(doc(db, 'users', NEW), rate, { merge: true })
            )
          }
          if (by !== 'opsmanager') {
            const taxIds = doc(db, 'users', NEW, 'private', 'taxIds')
            await assertSucceeds(
              runTransaction(db, async (transaction) => {
                await transaction.get(taxIds)
                transaction.set(taxIds, { utrNumber: '1234567890', vatNumber: '', updatedByUserId: by, updatedAt: serverTimestamp() })
              })
            )
          }
          await assertSucceeds(getDocFromServer(doc(db, 'users', NEW)))
        })
      }
    }
  }
  test(`${by} may not look a person up who does not exist yet`, async () => {
    await seed(true, 'none')
    await assertFails(getDocFromServer(doc(await signedIn(by), 'users', NEW)))
  })
}

test('an Operatives manager may not claim an email before its person is there', async () => {
  await seed(true, 'none')
  await assertFails(setDoc(doc(await signedIn('opsmanager'), 'organizations', ORG, 'userEmails', EMAIL), { userId: NEW }))
})

test("an Operatives manager may not start an invited person's document again: refused, and nothing is saved", async () => {
  await seed(true, 'person')
  const db = await signedIn('opsmanager')
  const { invitation, person } = documents('opsmanager', 'operative', true)
  const batch = writeBatch(db)
  batch.set(doc(db, 'invitations', INVITATION), invitation)
  batch.set(doc(db, 'users', NEW), person)
  batch.set(doc(db, 'organizations', ORG, 'userEmails', EMAIL), { userId: NEW })
  await assertFails(batch.commit())
  await env.withSecurityRulesDisabled(async (context) => {
    assert.equal((await getDoc(doc(context.firestore(), 'invitations', INVITATION))).exists(), false)
  })
})

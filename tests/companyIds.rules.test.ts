/**
 * Rulebook 1.194.1 (§16): company ids. A new company's id is a UUID, all in capitals (iPhone) or all in small letters
 * (website), that no company has yet in either form; two ids are the same company whatever their capitals or the
 * blanks around them (`orgIdsMatch`).
 */
import { readFileSync } from 'node:fs'
import { after, before, beforeEach, test } from 'node:test'
import { assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { doc, setDoc, updateDoc, type Firestore } from 'firebase/firestore'
import { organizationCreateFields } from '../lib/canonical/index'
import { claimsContext } from './authClaimsContext'
import { assertFails } from './rulesAssert'

const CAPITAL = '4D0B2C1E-7A35-4F1C-9E08-B6A1C2D3E4F5'
const SMALL = '8c6f1a2b-3d4e-4f50-a1b2-c3d4e5f60718'
const FREE = 'A1B2C3D4-E5F6-4789-ABCD-0123456789AB'

let env: RulesTestEnvironment
before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-company-ids', firestore: { rules: readFileSync('firestore.rules', 'utf8') } })
})
after(async () => env?.cleanup())

/** `organizationId` as given for the manager and the operative of company CAPITAL. */
async function seed(managerOrganizationId = CAPITAL, operativeOrganizationId = CAPITAL) {
  await env.clearFirestore()
  await env.withSecurityRulesDisabled(async (context) => {
    const d = context.firestore() as unknown as Firestore
    await setDoc(doc(d, 'organizations', CAPITAL), { name: 'Capital', creatorUserId: 'owner', members: { owner: 'admin', mia: 'manager', ola: 'operative' } })
    await setDoc(doc(d, 'organizations', SMALL), { name: 'Small', creatorUserId: 'other', members: { other: 'admin', pia: 'operative' } })
    const operative = { role: 'operative', operativeMode: true, isActive: true, passwordSet: true, firstName: 'Op' }
    await setDoc(doc(d, 'users', 'mia'), { email: 'mia@x.test', organizationId: managerOrganizationId, role: 'manager', manager: true, operatives: true, isActive: true, passwordSet: true })
    await setDoc(doc(d, 'users', 'ola'), { ...operative, email: 'ola@x.test', organizationId: operativeOrganizationId })
    await setDoc(doc(d, 'users', 'pia'), { ...operative, email: 'pia@x.test', organizationId: SMALL })
  })
}
beforeEach(() => seed())

const as = async (uid: string) => (await claimsContext(env, uid, { email: `${uid}@x.test`, email_verified: true })).firestore() as unknown as Firestore
/** The document both apps write for a new company. */
const create = async (uid: string, id: string) => {
  const now = new Date()
  const fields = organizationCreateFields({ name: 'New company', creatorUserId: uid, planKey: null, createdAt: now, updatedAt: now, settings: {}, setupFields: {} } as never)
  return setDoc(doc(await as(uid), 'organizations', id), fields as Record<string, unknown>)
}

test('a new company with a UUID in capitals or in small letters is made', async () => {
  await assertSucceeds(create('ned', FREE))
  await assertSucceeds(create('ned', '0f9e8d7c-6b5a-4c3d-8e2f-1a0b9c8d7e6f'))
  await assertSucceeds(create('mia', '11111111-2222-4333-8444-555555555555'))
})

test('any other form of id is refused for a new company', async () => {
  const mixed = FREE.slice(0, 18) + FREE.slice(18).toLowerCase()
  for (const id of [mixed, ` ${FREE}`, `${FREE} `, `${FREE}\n`, FREE.replaceAll('-', ''), `${FREE}-1`, `x${FREE}`, 'aB3dEfGh1JkLmN0pQrSt', 'company', 'a.b', 'a b', '*']) {
    await assertFails(create('ned', id))
  }
})

test('an id that is in use, in capitals or in small letters, is refused for a new company', async () => {
  for (const id of [CAPITAL, SMALL]) for (const form of [id.toUpperCase(), id.toLowerCase()]) await assertFails(create('ned', form))
  await assertFails(create('ola', CAPITAL.toLowerCase()))
})

test('an id with blanks around it, or in the other letters, is still the same company', async () => {
  const forms = [CAPITAL, `${CAPITAL} `, ` ${CAPITAL}`, CAPITAL.toLowerCase()]
  for (const manager of forms) for (const operative of forms) {
    await seed(manager, operative)
    await assertSucceeds(updateDoc(doc(await as('mia'), 'users', 'ola'), { firstName: 'Olga' }))
    await assertFails(updateDoc(doc(await as('mia'), 'users', 'pia'), { firstName: 'Olga' }))
  }
})

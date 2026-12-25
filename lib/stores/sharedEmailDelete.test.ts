/**
 * P812: deleting a person whose email somebody else in the company also has, through web's own store on the in-memory
 * Firestore: the company's claim on that email stays with the person it names.
 */
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import type { User } from '../../types/index.ts'
import { USER_DELETE_EMAIL_UNREAD_MESSAGE } from '../canonical/userDelete.ts'
import { loadWithFakeFirestore, resetFirestore, signInAs, store, unreadable, writes } from '../testing/firestoreFake.ts'

type Data = Record<string, unknown>
const { useUserStore } = loadWithFakeFirestore<typeof import('./userStore.ts')>('../stores/userStore.ts')
const { useAuthStore } = loadWithFakeFirestore<typeof import('./authStore.ts')>('../stores/authStore.ts')

const ORG = 'org-1'
const EMAIL = 'office@site.example'
const CLAIM = `organizations/${ORG}/userEmails/${EMAIL}`
const admin = { id: 'u-admin', email: 'ann@site.example', firstName: 'Ann', surname: 'Roe', role: 'admin', isSuperAdmin: true, isActive: true, permissions: { adminAccess: true }, formerUserIds: [] } as unknown as User
const person = (firstName: string, over: Data = {}): Data => ({
  firstName, surname: 'Lee', email: EMAIL, organizationId: ORG, role: 'operative', isActive: true, passwordSet: true, operativeMode: true, permissions: { operativeMode: true }, ...over,
})

async function deleteSam(claim: Data | null, sam: Data = {}, roster: string[] = ['u-sam', 'u-kim']): Promise<Data | undefined> {
  resetFirestore({
    [`organizations/${ORG}`]: { name: 'Site Ltd', members: { 'u-sam': 'operative', 'u-kim': 'operative' } },
    'users/u-sam': person('Sam', sam),
    'users/u-kim': person('Kim'),
    ...(claim ? { [CLAIM]: claim } : {}),
  })
  useAuthStore.setState({ user: admin })
  await useUserStore.getState().deleteUser('u-sam', { organizationId: ORG, email: EMAIL, roster: roster.map((id) => ({ id }) as User) })
  assert.equal(store.has('users/u-sam'), false, 'Sam is deleted')
  assert.equal(store.has('users/u-kim'), true, 'Kim is not')
  return store.get(CLAIM)
}

beforeEach(() => signInAs('u-admin'))

test('P812: the claim on an address two people share stays when it is the other one\'s', async () => {
  assert.deepEqual(await deleteSam({ userId: 'u-kim' }), { userId: 'u-kim' })
  assert.deepEqual(await deleteSam({ userId: 'U-KIM' }), { userId: 'U-KIM' }, 'whatever the letter case')
  assert.deepEqual(await deleteSam({ userId: 'u-kim' }, {}, []), { userId: 'u-kim' }, 'and when the page has no list of people')
})

test('P812: a claim of the person themself, of an old id of theirs, or of nobody goes with them, as before', async () => {
  assert.equal(await deleteSam({ userId: 'u-sam' }), undefined)
  assert.equal(await deleteSam({ userId: 'old-sam' }, { formerUserIds: ['old-sam'] }), undefined, 'the id of their invitation')
  assert.equal(await deleteSam({}), undefined, 'a claim that names nobody')
  assert.equal(await deleteSam({ userId: 'u-gone' }), undefined, 'a claim of an account the company does not have')
  assert.equal(await deleteSam(null), undefined)
})

test('P812: nothing is deleted when the claim cannot be read', async () => {
  resetFirestore({ [`organizations/${ORG}`]: { name: 'Site Ltd' }, 'users/u-sam': person('Sam'), [CLAIM]: { userId: 'u-kim' } })
  useAuthStore.setState({ user: admin })
  unreadable.add(CLAIM)
  await assert.rejects(useUserStore.getState().deleteUser('u-sam', { organizationId: ORG, email: EMAIL, roster: [] }), { message: USER_DELETE_EMAIL_UNREAD_MESSAGE })
  assert.deepEqual([store.has('users/u-sam'), store.has(CLAIM), writes.length], [true, true, 0])
})

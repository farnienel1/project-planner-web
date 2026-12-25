/**
 * P776: the website's save of a person writes a changed name, email and mobile where `personIdentityWrites` says, through
 * web's own store on the in-memory Firestore.
 */
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import type { User } from '../../types/index.ts'
import { loadWithFakeFirestore, resetFirestore, signInAs, store, writes } from '../testing/firestoreFake.ts'

type Data = Record<string, unknown>
const { useUserStore } = loadWithFakeFirestore<typeof import('./userStore.ts')>('../stores/userStore.ts')
const { useAuthStore } = loadWithFakeFirestore<typeof import('./authStore.ts')>('../stores/authStore.ts')
const switches = loadWithFakeFirestore<typeof import('../access/securitySwitches.ts')>('../access/securitySwitches.ts')

const ORG = 'organizations/org-1'
const signedIn = (id: string, over: Data = {}) =>
  ({ id, email: `${id}@site.example`, firstName: 'Ann', surname: 'Roe', role: 'admin', isSuperAdmin: true, isActive: true, permissions: { adminAccess: true }, formerUserIds: [], ...over }) as unknown as User
const person = (over: Data = {}): Data => ({
  email: 'sam@site.example', firstName: 'Sam', surname: 'Lee', organizationId: 'org-1', role: 'operative', isActive: true, passwordSet: true,
  operativeMode: true, permissions: { operativeMode: true }, mobileNumber: '07700 900001', ...over,
})

async function save(saver: User, change: (user: User) => User): Promise<string> {
  signInAs(saver.id)
  useAuthStore.setState({ user: saver })
  const opened = (await useUserStore.getState().getUser('u-sam')) as User
  writes.length = 0
  try {
    // As Edit user calls it: its "previous" email is the one on the form.
    const edited = change(opened)
    await useUserStore.getState().saveUser(edited, 'org-1', edited.email, { baseline: opened })
    return 'saved'
  } catch (error) {
    return (error as Error).message
  }
}
const name = (path: string) => store.get(path)?.firstName

beforeEach(() => {
  switches.setSecuritySwitchConfigForTests({ privatePay: false })
  resetFirestore({
    'users/u-sam': person(),
    'users/old-sam': person(),
    'users/invite-sam': person({ passwordSet: false }),
    'users/far-sam': person({ organizationId: 'org-2' }),
    [`${ORG}/userEmails/sam@site.example`]: { userId: 'u-sam' },
    [`${ORG}/operatives/row-1`]: { email: 'Sam@site.example', firstName: 'Sam' },
    [`${ORG}/managers/row-2`]: { email: 'sam@site.example', firstName: 'Sam', mobileNumber: '07700 900001' },
    [`${ORG}/managers/row-3`]: { email: 'kim@site.example', firstName: 'Kim' },
  })
})

test('a new name reaches the person, the name kept here, the other accounts here and the rows on their address', async () => {
  assert.equal(await save(signedIn('u-admin'), (user) => ({ ...user, firstName: 'Samuel' })), 'saved')
  for (const path of ['users/u-sam', 'users/old-sam', 'users/invite-sam', `${ORG}/operatives/row-1`, `${ORG}/managers/row-2`, `${ORG}/memberNames/u-sam`]) {
    assert.equal(name(path), 'Samuel', path)
  }
  assert.deepEqual([name('users/far-sam'), name(`${ORG}/managers/row-3`)], ['Sam', 'Kim'])
})

test('1.31.1 (F5): an invitation nobody has accepted takes an admin\'s change only', async () => {
  const boss = signedIn('u-boss', { role: 'manager', isSuperAdmin: false, permissions: { manager: true, operatives: true } })
  assert.equal(await save(boss, (user) => ({ ...user, firstName: 'Samuel' })), 'saved')
  assert.deepEqual([name('users/old-sam'), name('users/invite-sam')], ['Samuel', 'Sam'])
})

test('a new email and mobile: the person and the claim, and the old claim, the rows and the other accounts stay', async () => {
  assert.equal(await save(signedIn('u-admin'), (user) => ({ ...user, email: 'sam.lee@site.example', mobileNumber: '07700 900002' })), 'saved')
  const sam = store.get('users/u-sam')!
  assert.deepEqual([sam.email, sam.mobileNumber], ['sam.lee@site.example', '07700 900002'])
  assert.deepEqual([store.get(`${ORG}/userEmails/sam.lee@site.example`), store.get(`${ORG}/userEmails/sam@site.example`)], [{ userId: 'u-sam' }, { userId: 'u-sam' }])
  assert.deepEqual([store.get('users/old-sam')?.email, store.get(`${ORG}/managers/row-2`)?.mobileNumber], ['sam@site.example', '07700 900001'])
})

test('a changed email never renames a colleague who has the old address too', async () => {
  store.set('users/u-kim', person({ firstName: 'Kim' }))
  store.set(`${ORG}/operatives/kim-1`, { email: 'sam@site.example', firstName: 'Kim', linkedUserId: 'u-kim' })
  store.set(`${ORG}/managers/kim-2`, { email: 'sam@site.example', firstName: 'Kim' })
  for (const email of ['sam.lee@site.example', '']) {
    assert.equal(await save(signedIn('u-admin'), (user) => ({ ...user, firstName: 'Samuel', email })), 'saved')
    assert.deepEqual([name('users/u-kim'), name(`${ORG}/operatives/kim-1`), name(`${ORG}/managers/kim-2`)], ['Kim', 'Kim', 'Kim'], email)
  }
})

test('a name nobody may give is refused, and nothing is written', async () => {
  assert.equal(await save(signedIn('u-admin'), (user) => ({ ...user, firstName: ' ' })), 'Enter a first name.')
  const outsider = signedIn('u-x', { role: 'manager', isSuperAdmin: false, permissions: { manager: true } })
  assert.equal(await save(outsider, (user) => ({ ...user, firstName: 'Samuel' })), "Only an admin can change this person's name in this company.")
  assert.equal(writes.length, 0)
})

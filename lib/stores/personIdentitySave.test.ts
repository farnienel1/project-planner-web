/**
 * P776: the website's save of a person writes a changed name, email and mobile where `personIdentityWrites` says, through
 * web's own store on the in-memory Firestore.
 */
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import type { User } from '../../types/index.ts'
import { hidden, loadWithFakeFirestore, resetFirestore, signInAs, store, unreadable, writes } from '../testing/firestoreFake.ts'

type Data = Record<string, unknown>
const { ownNewEmailRefusal, useUserStore } = loadWithFakeFirestore<typeof import('./userStore.ts')>('../stores/userStore.ts')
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
  assert.equal(await save(signedIn('u-admin'), (user) => ({ ...user, firstName: 'Samuel', email: 'sam.lee@site.example' })), 'saved')
  assert.deepEqual([name('users/u-kim'), name(`${ORG}/operatives/kim-1`), name(`${ORG}/managers/kim-2`)], ['Kim', 'Kim', 'Kim'])
})

// 1.186.0 (owner 26 Dec): within one company an email belongs to one user.

const KIM = 'kim@site.example'
const TAKEN = `A user with email ${KIM} already exists in this organisation.`
const UNREAD = 'Nothing was saved: the new email could not be checked. Check your connection and try again.'
const kim = (over: Data = {}) => person({ firstName: 'Kim', email: KIM, ...over })
/** Sam takes Kim's address, with a new name too: refused, nothing of it may be written. */
const takeKims = () => save(signedIn('u-admin'), (user) => ({ ...user, firstName: 'Samuel', email: ' Kim@site.example ' }))

test('1.186.0: an email somebody else here has is refused, and nothing at all is written', async () => {
  const taken: Record<string, () => void> = {
    'a colleague': () => store.set('users/u-kim', kim()),
    'a second account with their own name that has signed in': () => store.set('users/u-kim', person({ email: KIM })),
    'a colleague, stored with capitals': () => store.set('users/u-kim', kim({ email: 'Kim@Site.example' })),
    'somebody inactive': () => store.set('users/u-kim', kim({ isActive: false })),
    'an invitation nobody has accepted': () => {
      store.set('users/u-kim', kim({ passwordSet: false }))
      store.set(`${ORG}/userEmails/${KIM}`, { userId: 'u-kim' })
    },
    'a member whose own company is another one': () => {
      store.set('users/u-kim', kim({ organizationId: 'org-2' }))
      store.set(ORG, { name: 'Site Ltd', members: { 'u-kim': 'manager' } })
    },
    'the creator, whose own company is another one': () => {
      store.set('users/u-kim', kim({ organizationId: 'org-2' }))
      store.set(ORG, { name: 'Site Ltd', creatorUserId: 'u-kim' })
    },
    'a member the rules hide, who the claim names': () => {
      store.set(ORG, { name: 'Site Ltd', members: { 'u-kim': 'manager' } })
      store.set(`${ORG}/userEmails/${KIM}`, { userId: 'u-kim' })
      hidden.add('users/u-kim')
    },
  }
  for (const [who, add] of Object.entries(taken)) {
    add()
    assert.deepEqual([await takeKims(), writes.length, store.get('users/u-sam')?.email], [TAKEN, 0, 'sam@site.example'], who)
    for (const path of ['users/u-kim', ORG, `${ORG}/userEmails/${KIM}`]) store.delete(path)
    hidden.clear()
  }
})

test('1.186.0: an empty email or one that is no address is refused', async () => {
  for (const [email, words] of [['', 'Email cannot be empty.'], ['sam at site', 'Enter a valid email address.']]) {
    assert.deepEqual([await save(signedIn('u-admin'), (user) => ({ ...user, email })), writes.length], [words, 0])
  }
})

test('1.186.0: free to take: another company\'s, a deleted person\'s, an account or invitation of their own, an invitation taken back', async () => {
  const free: Record<string, () => void> = {
    'somebody of another company': () => store.set('users/u-kim', kim({ organizationId: 'org-2' })),
    'a deleted profile': () => store.set('users/u-kim', person({ firstName: 'Deleted', surname: 'user', email: '' })),
    'an invitation in their own name': () => {
      store.set('users/u-kim', person({ email: KIM, passwordSet: false }))
      store.set(`${ORG}/userEmails/${KIM}`, { userId: 'u-kim' })
    },
    'an account that names theirs as its old one': () => store.set('users/u-kim', kim({ formerUserIds: ['u-sam'] })),
    'an invitation that was taken back': () => store.set('users/u-kim', kim({ passwordSet: false })),
    'a claim of a deleted account, which the rules hide': () => {
      store.set(`${ORG}/userEmails/${KIM}`, { userId: 'u-gone' })
      hidden.add('users/u-gone')
    },
  }
  for (const [who, add] of Object.entries(free)) {
    store.set('users/u-sam', person())
    add()
    assert.equal(await takeKims(), 'saved', who)
    assert.deepEqual([store.get('users/u-sam')?.email, store.get(`${ORG}/userEmails/${KIM}`)], [KIM, { userId: 'u-sam' }], who)
    for (const path of ['users/u-kim', `${ORG}/userEmails/${KIM}`]) store.delete(path)
  }
})

test('1.186.0: a new email is refused while who has it cannot be read, and only a new one', async () => {
  for (const path of ['users', ORG, `${ORG}/userEmails/${KIM}`]) {
    unreadable.add(path)
    assert.deepEqual([await takeKims(), writes.length], [UNREAD, 0], path)
    unreadable.clear()
  }
  unreadable.add(`${ORG}/userEmails/sam@site.example`)
  store.set(`${ORG}/userEmails/sam@site.example`, { userId: 'u-kim' })
  assert.equal(await save(signedIn('u-admin'), (user) => ({ ...user, firstName: 'Samuel' })), 'saved')
  assert.deepEqual([name('users/u-sam'), store.get(`${ORG}/userEmails/sam@site.example`)], ['Samuel', { userId: 'u-kim' }], 'the claim is left alone')
})

test('1.186.0: two who already share an email stay editable; the other keeps the claim, their name and their rows', async () => {
  const shared = 'sam@site.example'
  for (const [who, account] of Object.entries({ here: kim({ email: shared }), 'whose own company is another one': kim({ email: shared, organizationId: 'org-2' }) })) {
    store.set('users/u-sam', person())
    store.set('users/u-kim', account)
    store.set(`${ORG}/userEmails/${shared}`, { userId: 'u-kim' })
    store.set(`${ORG}/operatives/kim-1`, { email: shared, firstName: 'Kim', linkedUserId: 'u-kim' })
    assert.equal(await save(signedIn('u-admin'), (user) => ({ ...user, firstName: 'Samuel' })), 'saved', who)
    assert.deepEqual([name('users/u-sam'), name('users/u-kim'), name(`${ORG}/operatives/kim-1`)], ['Samuel', 'Kim', 'Kim'], who)
    assert.deepEqual(store.get(`${ORG}/userEmails/${shared}`), { userId: 'u-kim' }, who)
  }
  store.delete('users/u-kim')
  assert.equal(await save(signedIn('u-admin'), (user) => ({ ...user, firstName: 'Sam' })), 'saved')
  assert.deepEqual(store.get(`${ORG}/userEmails/${shared}`), { userId: 'u-sam' }, 'a claim of nobody here is theirs again')
})

test('1.186.0: a new name goes to the row that has the name before it, never to the row of the other, whoever the claim names', async () => {
  const shared = 'sam@site.example'
  for (const claim of ['u-sam', 'u-kim']) {
    store.set('users/u-sam', person())
    store.set('users/u-kim', kim({ email: shared }))
    store.set(`${ORG}/userEmails/${shared}`, { userId: claim })
    // As web writes a row: a name and no link.
    store.set(`${ORG}/operatives/r-sam`, { email: shared, firstName: 'Sam', lastName: 'Lee' })
    store.set(`${ORG}/operatives/r-kim`, { email: shared, firstName: 'Kim', lastName: 'Lee' })
    assert.equal(await save(signedIn('u-admin'), (user) => ({ ...user, firstName: 'Samuel' })), 'saved')
    assert.deepEqual([name(`${ORG}/operatives/r-sam`), name(`${ORG}/operatives/r-kim`), name('users/u-kim')], ['Samuel', 'Kim', 'Kim'], claim)
  }
})

test('1.186.0: a new name leaves the row of the other alone when it is under the company\'s own name for them', async () => {
  const shared = 'sam@site.example'
  store.set('users/u-kim', kim({ email: shared }))
  store.set(`${ORG}/userEmails/${shared}`, { userId: 'u-sam' })
  store.set(`${ORG}/memberNames/u-kim`, { firstName: 'Kimberley', surname: 'Lee' })
  store.set(`${ORG}/operatives/r-kim`, { email: shared, firstName: 'Kimberley', lastName: 'Lee' })
  store.set(`${ORG}/operatives/r-sam`, { email: shared, firstName: 'Sam', lastName: 'Lee' })
  assert.equal(await save(signedIn('u-admin'), (user) => ({ ...user, firstName: 'Samuel' })), 'saved')
  assert.deepEqual([name(`${ORG}/operatives/r-sam`), name(`${ORG}/operatives/r-kim`)], ['Samuel', 'Kimberley'])
})

test('1.186.0: a person\'s own new sign-in email is refused the same way, before it is asked to confirm', async () => {
  const sam = (await useUserStore.getState().getUser('u-sam')) as User
  const refusal = (email: string) => ownNewEmailRefusal({ ...sam, email }, 'org-1', sam)
  assert.deepEqual([await refusal(KIM), await refusal('sam@site.example')], [null, null])
  store.set('users/u-kim', kim())
  assert.equal(await refusal(KIM), TAKEN)
  unreadable.add('users')
  assert.equal(await refusal(KIM), UNREAD)
  assert.equal(writes.length, 0)
})

test('a name nobody may give is refused, and nothing is written', async () => {
  assert.equal(await save(signedIn('u-admin'), (user) => ({ ...user, firstName: ' ' })), 'Enter a first name.')
  const outsider = signedIn('u-x', { role: 'manager', isSuperAdmin: false, permissions: { manager: true } })
  assert.equal(await save(outsider, (user) => ({ ...user, firstName: 'Samuel' })), "Only an admin can change this person's name in this company.")
  assert.equal(writes.length, 0)
})

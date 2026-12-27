/**
 * Point 36 of the owner's list: "Delete user" said it failed although the person was gone. Through web's own store on the
 * in-memory Firestore: a step whose answer is lost is looked at and the plan carries on; what does not finish is said and
 * a second press finishes the same plan.
 */
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import type { User } from '../../types/index.ts'
import { loadWithFakeFirestore, refused, resetFirestore, serverSays, signInAs, store, unreadable, weakSignal } from '../testing/firestoreFake.ts'

type Data = Record<string, unknown>
const { useUserStore } = loadWithFakeFirestore<typeof import('./userStore.ts')>('../stores/userStore.ts')
const { useAuthStore } = loadWithFakeFirestore<typeof import('./authStore.ts')>('../stores/authStore.ts')

const ORG = 'org-1'
const EMAIL = 'sam@site.example'
const at = (path: string) => `organizations/${ORG}/${path}`
const DAY = new Date(Date.now() + 10 * 864e5).toISOString()
const booking = { operativeId: 'u-sam', projectId: 'job-1', date: DAY, timeSlot: 'FULL DAY', status: 'Confirmed', bookedBy: 'Ann', createdAt: DAY, updatedAt: DAY }
const admin = { id: 'u-admin', email: 'ann@site.example', firstName: 'Ann', surname: 'Roe', role: 'admin', isSuperAdmin: true, isActive: true, permissions: { adminAccess: true }, formerUserIds: [] } as unknown as User
const other = { ...admin, id: 'u-bea', email: 'bea@site.example' } as User
const press = (onQueued?: () => void) => useUserStore.getState().deleteUser('u-sam', { organizationId: ORG, email: EMAIL, roster: [admin, other, { id: 'u-sam' } as User], onQueued })
const here = () => ({
  account: store.has('users/u-sam'),
  booking: store.has(at('bookings/B-1')),
  row: store.has(at('operatives/R-1')),
  invitation: store.has('invitations/I-1'),
})
const GONE = { account: false, booking: false, row: false, invitation: false }
const notices = () => [...store.keys()].filter((path) => path.startsWith(at('notifications/'))).length
const settle = () => new Promise((resolve) => setTimeout(resolve, 5))
/** The rules show nothing of an account that is gone. */
const accountHidden = () => {
  for (const path of ['users/u-sam', 'users/u-sam/private/taxIds', `users/u-sam/orgMemberships/${ORG}`]) serverSays.set(path, 'permission-denied')
}

beforeEach(() => {
  signInAs('u-admin')
  useAuthStore.setState({ user: admin })
  resetFirestore({
    [`organizations/${ORG}`]: { name: 'Site Ltd', members: { 'u-admin': 'admin', 'u-sam': 'operative' } } as Data,
    'users/u-sam': { firstName: 'Sam', surname: 'Lee', email: EMAIL, organizationId: ORG, role: 'operative', isActive: true, passwordSet: true, operativeMode: true, permissions: { operativeMode: true } },
    [at(`userEmails/${EMAIL}`)]: { userId: 'u-sam' },
    [at('bookings/B-1')]: booking,
    [at('operatives/R-1')]: { email: EMAIL, firstName: 'Sam' },
    'invitations/I-1': { email: EMAIL, organizationId: ORG },
  })
})

test('nothing goes wrong: everything goes and nothing is left to say', async () => {
  const result = await press()
  assert.deepEqual([result.gone, result.left], [true, null])
  assert.deepEqual(here(), GONE)
})

test('the answer to every step is lost: each is looked at, the plan carries on, and the admins are told once', async () => {
  accountHidden()
  // Their details, the account, the notice to the other admin, the booking, their row and the invitation.
  weakSignal.lostAnswers = 6
  const result = await press()
  assert.equal(weakSignal.lostAnswers, 0)
  assert.deepEqual([result.gone, result.goneNow, result.left, result.formerRecordSkipped], [true, true, null, false])
  assert.deepEqual(here(), GONE)
  assert.ok(store.has(at('deletedPeople/u-sam')), 'their record was kept: the first sending was the one saved')
  await settle()
  assert.equal(notices(), 1)
})

test('refused while the person is there: the refusal is said, nothing is deleted, and the next press starts afresh', async () => {
  refused.add('users/u-sam')
  await assert.rejects(press())
  assert.deepEqual(here(), { account: true, booking: true, row: true, invitation: true })
  refused.clear()
  store.set(at('bookings/B-3'), booking)
  assert.deepEqual([(await press()).left, store.has(at('bookings/B-3'))], [null, false], 'a booking made since goes too')
})

test('a later step is refused: they are deleted, what is left is named, and a second press finishes the same plan', async () => {
  refused.add(at('bookings/B-1'))
  // Their record is refused as well: the delete goes on without it, and that is said once.
  refused.add(at('deletedPeople/u-sam'))
  const first = await press()
  assert.deepEqual([first.gone, first.goneNow, first.formerRecordSkipped], [true, true, true])
  assert.deepEqual([first.left?.steps, first.left?.outcome], [['bookings', 'rosterRows', 'invitations'], 'notDone'])
  assert.deepEqual(here(), { account: false, booking: true, row: true, invitation: true })
  refused.clear()
  accountHidden()
  // The person's own document cannot be read any more, which is what stopped a second press before.
  unreadable.add('users/u-sam')
  const second = await press()
  assert.deepEqual([second.gone, second.left], [true, null])
  assert.deepEqual([second.goneNow, second.formerRecordSkipped], [false, false], 'their jobs are not cleared again, and nothing is said twice')
  assert.deepEqual(here(), GONE)
  await settle()
  assert.equal(notices(), 1, 'the admins are told once')
  await assert.rejects(press(), 'nothing is left to finish')
})

test('a server that does not know the record of their details yet: that alone stays behind, and the rest goes as before', async () => {
  store.set(at('memberDetails/u-sam'), { mobileNumber: '07700 900001' })
  store.set(at('memberNames/u-sam'), { firstName: 'Samuel', surname: 'Lee' })
  refused.add(at('memberDetails/u-sam'))
  const result = await press()
  assert.deepEqual([result.gone, result.left, result.formerRecordSkipped], [true, null, false])
  assert.deepEqual(here(), GONE)
  assert.deepEqual([store.has(at('deletedPeople/u-sam')), store.has(at('memberNames/u-sam')), store.has(at('memberDetails/u-sam'))], [true, false, true])
})

test('the answer is lost and the server cannot be reached: not known, never failed, and a second press carries on', async () => {
  weakSignal.lostAnswers = 3
  serverSays.set('users/u-sam', 'unavailable')
  const first = await press()
  assert.deepEqual([first.gone, first.goneNow, first.left?.outcome, first.left?.steps[0]], [false, false, 'unknown', 'account'])
  accountHidden()
  weakSignal.lostAnswers = 1
  const second = await press()
  assert.deepEqual([second.gone, second.goneNow, second.left], [true, true, null])
  assert.deepEqual(here(), GONE)
})

test('an invitation nobody took up, on no list of the company: the list of people shows they are gone', async () => {
  store.set(`organizations/${ORG}`, { name: 'Site Ltd', members: { 'u-admin': 'admin' } })
  store.delete(at(`userEmails/${EMAIL}`))
  accountHidden()
  weakSignal.lostAnswers = 3
  const result = await press(() => {
    serverSays.set(`organizations/${ORG}`, 'permission-denied')
    serverSays.set(at(`userEmails/${EMAIL}`), 'permission-denied')
  })
  assert.deepEqual([result.gone, result.left], [true, null])
  assert.deepEqual(here(), GONE)
})

test('two presses at once run one plan', async () => {
  let release = () => undefined as void
  weakSignal.held = new Promise((resolve) => { release = resolve })
  const first = press()
  await settle()
  const second = press()
  await settle()
  release()
  assert.deepEqual(await first, await second)
  await settle()
  assert.equal(notices(), 1)
})

test('1.202.0: a manager with Operatives deletes somebody whose entry has the account\'s own id: no record is missing', async () => {
  const manager = { ...admin, id: 'u-max', email: 'max@site.example', role: 'manager', isSuperAdmin: false, permissions: { manager: true, operatives: true } } as unknown as User
  signInAs('u-max')
  useAuthStore.setState({ user: manager })
  store.set('users/u-max', { ...manager, organizationId: ORG, passwordSet: true } as unknown as Data)
  const entry = store.get(at('operatives/R-1')) as Data
  const skipped = (await press()).formerRecordSkipped
  assert.equal(skipped, true, 'an entry with an id of its own: an admin has to link it')
  resetFirestore({
    [`organizations/${ORG}`]: { name: 'Site Ltd', members: { 'u-max': 'manager', 'u-sam': 'operative' } } as Data,
    'users/u-max': { ...manager, organizationId: ORG, passwordSet: true } as unknown as Data,
    'users/u-sam': { firstName: 'Sam', surname: 'Lee', email: EMAIL, organizationId: ORG, role: 'operative', isActive: true, passwordSet: true, operativeMode: true, permissions: { operativeMode: true } },
    [at('bookings/B-1')]: booking,
    [at('operatives/u-sam')]: entry,
  })
  const result = await press()
  assert.deepEqual([result.gone, result.formerRecordSkipped, store.has(at('deletedPeople/u-sam')), store.has(at('operatives/u-sam'))], [true, false, true, false])
})

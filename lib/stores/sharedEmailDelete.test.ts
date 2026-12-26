/**
 * P812: deleting a person whose email somebody else in the company also has, through web's own store on the in-memory
 * Firestore: the company's claim on that email stays with the person it names.
 */
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import type { User } from '../../types/index.ts'
import { USER_DELETE_EMAIL_UNREAD_MESSAGE, USER_DELETE_ROWS_UNREAD_MESSAGE } from '../canonical/userDelete.ts'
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

// 1.186.0: everything else on the address.

const org = (path: string) => `organizations/${ORG}/${path}`
const nextWeek = Date.now() + 7 * 86_400_000
const booking = (operativeId: string): Data => ({ operativeId, projectId: 'job-1', date: nextWeek, slot: 'Full Day', status: 'Confirmed' })
const siteBooking = (userId: string): Data => ({ userId, locationId: 'job-1', locationType: 'project', date: nextWeek, timeSlot: 'Full Day', status: 'Confirmed' })
const row = (over: Data = {}): Data => ({ email: EMAIL, firstName: 'A', lastName: 'Lee', ...over })

function company(kim: Data = {}, claim = 'u-kim') {
  resetFirestore({
    [`organizations/${ORG}`]: { name: 'Site Ltd', members: { 'u-sam': 'operative', 'u-kim': 'operative' } },
    'users/u-sam': person('Sam'),
    'users/u-kim': person('Kim', kim),
    [CLAIM]: { userId: claim },
    [org('operatives/row-sam')]: row({ linkedUserId: 'u-sam' }),
    [org('operatives/row-kim')]: row({ linkedUserId: 'u-kim' }),
    [org('operatives/row-bare')]: row(),
    [org('managers/man-kim')]: row({ userId: 'u-kim' }),
    ...Object.fromEntries(['u-sam', 'row-sam', 'u-kim', 'row-kim', 'row-bare'].map((id) => [org(`bookings/b-${id}`), booking(id)])),
    ...Object.fromEntries(['u-sam', 'u-kim', 'man-kim'].map((id) => [org(`managerSiteBookings/m-${id}`), siteBooking(id)])),
    'invitations/invite-1': { email: EMAIL, organizationId: ORG, isUsed: false },
  })
  useAuthStore.setState({ user: admin })
}
const KIMS = ['users/u-kim', org('operatives/row-kim'), org('managers/man-kim'), ...['u-kim', 'row-kim'].map((id) => org(`bookings/b-${id}`)), ...['u-kim', 'man-kim'].map((id) => org(`managerSiteBookings/m-${id}`))]
const SAMS = ['users/u-sam', org('operatives/row-sam'), org('bookings/b-u-sam'), org('bookings/b-row-sam'), org('managerSiteBookings/m-u-sam')]
const BARE = [org('operatives/row-bare'), org('bookings/b-row-bare')]
const left = (paths: string[]) => paths.filter((path) => store.has(path))
const deleteWith = (roster: string[] = ['u-sam', 'u-kim']) =>
  useUserStore.getState().deleteUser('u-sam', { organizationId: ORG, email: EMAIL, roster: roster.map((id) => ({ id }) as User) })

test('1.186.0, P812: the rows, bookings and invitation of the other person on the address stay', async () => {
  const kims: Record<string, Data> = {
    'here': {},
    'inactive': { isActive: false },
    'whose own company is another one': { organizationId: 'org-2' },
    'not accepted yet': { passwordSet: false },
  }
  for (const [who, over] of Object.entries(kims)) {
    // While the page still loads its people it can hold one row per email, or none: nothing is worked out from it.
    for (const roster of [['u-sam', 'u-kim'], ['u-sam'], []]) {
      company(over)
      await deleteWith(roster)
      assert.deepEqual([left(KIMS), left(SAMS)], [KIMS, []], `${who}, ${roster.length} on the page`)
      assert.deepEqual([left(BARE), store.get(CLAIM)], [BARE, { userId: 'u-kim' }], 'a row with only the address stays with the claim')
      assert.equal(store.has('invitations/invite-1'), who === 'not accepted yet', who)
    }
  }
})

test('1.186.0, P812: a row with only the address goes with the person the claim names, and with the last one on it', async () => {
  company({}, 'u-sam')
  await deleteWith()
  assert.deepEqual([left(KIMS), left(SAMS), left(BARE), store.has(CLAIM)], [KIMS, [], [], false])
  company({ email: '' })
  await deleteWith()
  assert.deepEqual([left(BARE), store.has(CLAIM), store.has('users/u-kim')], [[], true, true], 'a claim of somebody who is still here stays')
})

test('1.186.0, P812: a row with a name and no link, as web writes it, goes with the person of that name, whoever the claim names', async () => {
  for (const claim of ['u-sam', 'u-kim']) {
    company({}, claim)
    for (const [id, firstName] of [['r-sam', 'Sam'], ['r-kim', 'Kim']]) {
      store.set(org(`operatives/${id}`), row({ firstName }))
      store.set(org(`managers/m-${id}`), row({ firstName }))
      store.set(org(`bookings/b-${id}`), booking(id))
      store.set(org(`projects/job-${id}`), { managerIds: [`m-${id}`, 'man-x'] })
    }
    const { onEmail } = await deleteWith()
    const filed = (id: string) => [org(`operatives/${id}`), org(`managers/m-${id}`), org(`bookings/b-${id}`)]
    assert.deepEqual([left(filed('r-sam')), left(filed('r-kim')), left(KIMS)], [[], filed('r-kim'), KIMS], claim)
    const roster = ['u-sam', 'u-kim'].map((id) => ({ id, email: EMAIL, isActive: true, formerUserIds: [] }) as unknown as User)
    for (const [id, firstName] of [['r-sam', 'Sam'], ['r-kim', 'Kim']]) store.set(org(`managers/m-${id}`), row({ firstName }))
    const sam = { id: 'u-sam', email: EMAIL, role: 'manager', firstName: 'Sam', surname: 'Lee', formerUserIds: [], permissions: { manager: true } } as unknown as User
    await useUserStore.getState().removeFromManagedJobs(sam, { kind: 'delete' }, ORG, roster, onEmail)
    assert.deepEqual([store.get(org('projects/job-r-sam'))?.managerIds, store.get(org('projects/job-r-kim'))?.managerIds], [['man-x'], ['m-r-kim', 'man-x']], claim)
  }
})

test('1.186.0, P812: a row under the company\'s own name for somebody is theirs, whoever the claim names', async () => {
  for (const claim of ['u-sam', 'u-kim']) {
    company({}, claim)
    for (const [id, firstName] of [['u-sam', 'Samuel'], ['u-kim', 'Kimberley']]) {
      store.set(org(`memberNames/${id}`), { firstName, surname: 'Lee' })
      store.set(org(`operatives/r-${id}`), row({ firstName }))
      store.set(org(`bookings/b-r-${id}`), booking(`r-${id}`))
    }
    await deleteWith()
    const filed = (id: string) => [org(`operatives/r-${id}`), org(`bookings/b-r-${id}`)]
    assert.deepEqual([left(filed('u-sam')), left(filed('u-kim')), left(KIMS)], [[], filed('u-kim'), KIMS], claim)
  }
})

test('1.186.0, P812: an old invitation of the person themselves is nobody else: its row, bookings and invitation go, as before', async () => {
  const invited = async (claim: string) => {
    resetFirestore({
      [`organizations/${ORG}`]: { name: 'Site Ltd', members: { 'u-sam': 'operative' } },
      'users/u-sam': person('Sam'),
      'users/old-sam': person('Sam', { passwordSet: false }),
      [CLAIM]: { userId: claim },
      [org('operatives/old-sam')]: row({ firstName: 'Sam' }),
      [org('bookings/b-1')]: booking('old-sam'),
      'invitations/invite-1': { email: EMAIL, organizationId: ORG, isUsed: false },
    })
    useAuthStore.setState({ user: admin })
    await deleteWith(['u-sam'])
    return left([org('operatives/old-sam'), org('bookings/b-1'), 'invitations/invite-1', CLAIM])
  }
  assert.deepEqual(await invited('u-sam'), [])
  assert.deepEqual(await invited('old-sam'), [org('operatives/old-sam'), org('bookings/b-1'), 'invitations/invite-1', CLAIM], 'the claim names it: an invitation still open')
})

test('1.186.0, P812: nothing is deleted when the people of the company cannot be read', async () => {
  for (const path of ['users', 'users/u-kim']) {
    company({ organizationId: 'org-2' })
    const before = store.size
    unreadable.add(path)
    await assert.rejects(deleteWith(), { message: USER_DELETE_EMAIL_UNREAD_MESSAGE }, path)
    assert.deepEqual([store.size, writes.length], [before, 0], path)
  }
})

test('point 81: nothing is deleted when the Operatives or Managers rows cannot be read', async () => {
  for (const path of [org('operatives'), org('managers'), org('operatives/u-sam')]) {
    company()
    const before = store.size
    unreadable.add(path)
    await assert.rejects(deleteWith(), { message: USER_DELETE_ROWS_UNREAD_MESSAGE }, path)
    assert.deepEqual([store.size, writes.length], [before, 0], path)
  }
})

test('1.186.0, P812: the other person keeps the jobs both managed', async () => {
  company()
  store.set(org('managers/man-sam'), row({ userId: 'u-sam' }))
  store.set(org('projects/job-1'), { managerId: 'man-kim', managerIds: ['man-kim', 'u-sam'], managerUserIds: ['u-kim', 'u-sam'] })
  const sam = { id: 'u-sam', email: EMAIL, role: 'manager', firstName: 'Sam', surname: 'Lee', formerUserIds: [], permissions: { manager: true } } as unknown as User
  const roster = ['u-sam', 'u-kim'].map((id) => ({ id, email: EMAIL, isActive: true, formerUserIds: [] }) as unknown as User)
  const { onEmail } = await deleteWith()
  assert.equal(await useUserStore.getState().removeFromManagedJobs(sam, { kind: 'delete' }, ORG, roster, onEmail), 1)
  const job = store.get(org('projects/job-1'))!
  assert.deepEqual([job.managerId, job.managerIds, job.managerUserIds], ['man-kim', ['man-kim'], ['u-kim']])
})

/** What Add user writes (web's own code on the in-memory Firestore): the server's clock, one batch, pay where it belongs. */
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { loadWithFakeFirestore, refused, resetFirestore, signInAs, writes } from '../testing/firestoreFake.ts'

const { inviteUserCore } = loadWithFakeFirestore<typeof import('./inviteUserCore.ts')>('../orgSetup/inviteUserCore.ts')
const { createGhostOperative } = loadWithFakeFirestore<typeof import('../staff/ghostWrites.ts')>('../staff/ghostWrites.ts')

const ORG = 'org-a'
const SERVER_TIME = { _methodName: 'serverTimestamp' }
const written = (part: string) => writes.filter((write) => write.path.includes(part)).map((write) => write.data as Record<string, unknown>)

beforeEach(() => {
  resetFirestore({ [`organizations/${ORG}`]: { name: 'Alder', creatorUserId: 'ada', members: { ada: 'admin' } }, 'users/ada': { organizationId: ORG, role: 'admin' } })
  signInAs('ada')
})

const SUE = {
  email: 'Sue@Alder.test', organizationId: ORG, invitedBy: 'ada', firstName: 'Sue', surname: 'Here', role: 'operative',
  permissions: { operativeMode: true, materials: true }, employmentType: 'self_employed', payBasis: 'day', dayRate: 180,
  assignedManagerUserId: 'ada', assignedManagerUserIds: ['ada'], hasNoLineManager: false,
} as unknown as Parameters<typeof inviteUserCore>[0]

test("the new person's times are the server's: with the computer's clock the security rules never answered (27 Dec)", async () => {
  const result = await inviteUserCore(SUE)
  assert.equal(result.notSaved, '')
  const [person] = written(`users/${result.userId}`)
  assert.deepEqual([person.createdAt, person.updatedAt], [SERVER_TIME, SERVER_TIME])
  assert.equal(person.email, 'sue@alder.test')
  assert.deepEqual(written('userEmails/'), [{ userId: result.userId }])
  assert.equal(written('invitations/').length, 1)
})

test('a ghost has the server times too', async () => {
  const ada = { id: 'ada', email: 'ada@alder.test', firstName: 'Ada', surname: 'Admin', organizationId: ORG, role: 'admin', adminAccess: true, isActive: true, passwordSet: true, permissions: { adminAccess: true } }
  const { id, notSaved } = await createGhostOperative({
    organizationId: ORG, actor: ada as never, roster: [ada] as never,
    draft: { firstName: 'Gus', surname: 'Ghost', payBasis: 'day', dayRate: 150, employmentType: 'self_employed', lineManagerIds: ['ada'] } as never,
  })
  assert.equal(notSaved, '')
  const [person] = written(`users/${id}`)
  assert.deepEqual([person.createdAt, person.updatedAt], [SERVER_TIME, SERVER_TIME])
})

test('tax numbers that are too long stop the save before anything is written', async () => {
  await assert.rejects(inviteUserCore({ ...SUE, utrNumber: '1'.repeat(21) }), /20 characters at most/)
  assert.equal(writes.length, 0)
})

test('the person is added and invited when only their tax numbers were refused, and the note says so', async () => {
  // The new person's id is not known before the save, so every private document is refused.
  const plain = refused.has.bind(refused)
  refused.has = (path) => path.endsWith('/private/taxIds') || plain(path)
  const result = await inviteUserCore({ ...SUE, utrNumber: '1234567890' }).finally(() => Reflect.deleteProperty(refused, 'has'))
  assert.equal(result.notSaved, 'Their VAT and UTR numbers were not saved. Open their profile and add them.')
  assert.equal(written(`users/${result.userId}`).length, 1)
  assert.equal(written('invitations/').length, 1)
})

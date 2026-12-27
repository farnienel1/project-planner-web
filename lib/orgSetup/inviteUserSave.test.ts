/** What Add user writes (web's own code on the in-memory Firestore): the server's clock, one batch, pay where it belongs. */
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { loadWithFakeFirestore, resetFirestore, signInAs, writes } from '../testing/firestoreFake.ts'

const { inviteUserCore } = loadWithFakeFirestore<typeof import('./inviteUserCore.ts')>('../orgSetup/inviteUserCore.ts')
const { createGhostOperative } = loadWithFakeFirestore<typeof import('../staff/ghostWrites.ts')>('../staff/ghostWrites.ts')

const ORG = 'org-a'
const SERVER_TIME = { _methodName: 'serverTimestamp' }
const written = (part: string) => writes.filter((write) => write.path.includes(part)).map((write) => write.data as Record<string, unknown>)

beforeEach(() => {
  resetFirestore({ [`organizations/${ORG}`]: { name: 'Alder', creatorUserId: 'ada', members: { ada: 'admin' } }, 'users/ada': { organizationId: ORG, role: 'admin' } })
  signInAs('ada')
})

test("the new person's times are the server's: with the computer's clock the security rules never answered (27 Dec)", async () => {
  const result = await inviteUserCore({
    email: 'Sue@Alder.test', organizationId: ORG, invitedBy: 'ada', firstName: 'Sue', surname: 'Here', role: 'operative',
    permissions: { operativeMode: true, materials: true }, employmentType: 'self_employed', payBasis: 'day', dayRate: 180,
    assignedManagerUserId: 'ada', assignedManagerUserIds: ['ada'], hasNoLineManager: false,
  } as unknown as Parameters<typeof inviteUserCore>[0])
  const [person] = written(`users/${result.userId}`)
  assert.deepEqual([person.createdAt, person.updatedAt], [SERVER_TIME, SERVER_TIME])
  assert.equal(person.email, 'sue@alder.test')
  assert.deepEqual(written('userEmails/'), [{ userId: result.userId }])
  assert.equal(written('invitations/').length, 1)
})

test('a ghost has the server times too', async () => {
  const ada = { id: 'ada', email: 'ada@alder.test', firstName: 'Ada', surname: 'Admin', organizationId: ORG, role: 'admin', adminAccess: true, isActive: true, passwordSet: true, permissions: { adminAccess: true } }
  const id = await createGhostOperative({
    organizationId: ORG, actor: ada as never, roster: [ada] as never,
    draft: { firstName: 'Gus', surname: 'Ghost', payBasis: 'day', dayRate: 150, employmentType: 'self_employed', lineManagerIds: ['ada'] } as never,
  })
  const [person] = written(`users/${id}`)
  assert.deepEqual([person.createdAt, person.updatedAt], [SERVER_TIME, SERVER_TIME])
})

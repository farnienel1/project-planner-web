import assert from 'node:assert/strict'
import test from 'node:test'
import { materialAddedNotices } from '../canonical/materialLines.ts'
import { rulebookPerson, rulebookRoster } from '../staff/rulebookPeople.ts'
import type { User } from '../../types/index.ts'

function person(id: string, email: string, extra: Partial<User> = {}): User {
  return {
    id,
    email,
    firstName: 'TEST',
    surname: id,
    organizationId: 'org',
    role: 'manager',
    isActive: true,
    passwordSet: true,
    isSuperAdmin: false,
    policyAccepted: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    permissions: { manager: true } as User['permissions'],
    ...extra,
  } as User
}

test('a new web material line notifies the job managers only, never an admin off the job or the adder', () => {
  const pat = person('pat-uid', 'pat@test.com')
  const admin = person('admin-uid', 'admin@test.com', {
    role: 'admin',
    permissions: { adminAccess: true } as User['permissions'],
  })
  const adder = person('adder-uid', 'adder@test.com', { formerUserIds: ['adder-invite'] })
  const adderTwin = person('adder-twin', 'ADDER@test.com')
  const users = [admin, pat, adder, adderTwin]
  const notices = materialAddedNotices({
    organizationId: 'org',
    job: { id: 'J1', siteName: 'TEST-Site', managerIds: ['ROW-PAT', 'ROW-ADDER'], collection: 'smallWorks' },
    materialName: 'Pipe',
    addedByName: 'Ada',
    managers: [
      { id: 'row-pat', email: 'Pat@test.com' },
      { id: 'row-adder', email: 'adder@test.com' },
    ],
    roster: rulebookRoster(users),
    adder: rulebookPerson(adder, users),
  })
  assert.deepEqual(notices.map((row) => row.userId), ['pat-uid'])
  assert.deepEqual([notices[0].type, notices[0].relatedId, notices[0].catalogue, notices[0].actorUserId], ['material_order_placed', 'J1', 'smallWorks', 'adder-uid'])
  // The adder is the job's manager under each of their ids: a former invite id and the account on the same email.
  for (const managerId of ['adder-uid', 'adder-invite', 'adder-twin']) {
    const own = materialAddedNotices({ organizationId: 'org', job: { id: 'J1', siteName: 'S', managerIds: [managerId] }, addedByName: 'Ada', managers: [], roster: rulebookRoster(users), adder: rulebookPerson(adder, users) })
    assert.deepEqual(own, [], managerId)
  }
})

test('material_order_placed copy matches iOS', () => {
  const pat = person('pat-uid', 'pat@test.com')
  const adder = person('adder-uid', 'adder@test.com')
  const copy = (materialName: string, siteName: string) => {
    const [row] = materialAddedNotices({ organizationId: 'org', job: { id: 'J1', siteName, managerIds: ['pat-uid'] }, materialName, addedByName: 'Ada', managers: [], roster: rulebookRoster([pat, adder]), adder: 'adder-uid' })
    return { title: row.title, message: row.message }
  }
  assert.deepEqual(copy(' Pipe ', 'TEST-Site'), { title: 'Material added', message: 'Ada added Pipe on TEST-Site.' })
  assert.equal(copy('', 'S').message, 'Ada added a material on S.')
})
